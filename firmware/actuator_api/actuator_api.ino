// API HTTP da placa para o dashboard (../../dashboard): alarme e atuador (flap). Protocolo em ../../docs/seguranca.md.
// ATENÇÃO: a placa 172.26.71.219 roda o firmware HUMS (../src). Gravar este sketch nela PARARIA o envio ao
// Firebase. Use numa placa de teste ou integre estas rotas ao firmware HUMS.
//
//   GET  /api/status                      -> {"alarm":b,"flap":b,"pend":b,"lock":b,"rssi":n,"up_s":n}   (só leitura)
//   GET  /api/challenge                   -> {"n":"<32 hex>"}   nonce de uso único, válido por 10 s
//   POST /api/alarm?on=0|1&n=<nonce>&sig=<hmac>
//   POST /api/flap?on=0|1&n=<nonce>&sig=<hmac>
//        sig = HMAC-SHA256(CMD_SECRET, "<nonce>|<alarm|flap>|<0|1>") em hex minúsculo
//
// Defesas: só POST muda estado; assinatura com nonce de uso único (anti-replay, sem relógio); origem restrita;
// bloqueio após falhas; flap só liga com o botão físico; dead-man switch; tudo desligado no boot.
// Limite conhecido: HTTP puro, então o tráfego é legível na rede (não é segredo), mas não é forjável nem repetível.
#include <Preferences.h>
#include <WebServer.h>
#include <WiFi.h>

#include "mbedtls/md.h"
#include "secrets.h"  // WIFI_SSID, WIFI_PASSWORD, CMD_SECRET, ALLOWED_ORIGIN

#define ALARM_PIN   2    // [AJUSTAR] buzzer/LED do alarme
#define FLAP_PIN    33   // [AJUSTAR] saída do atuador (relé/driver). Servo: troque digitalWrite por ESP32Servo
#define CONFIRM_PIN 27   // [AJUSTAR] botão da placa (INPUT_PULLUP, ativo em LOW) que confirma o acionamento do flap
#define ACTIVE_HIGH true

static const uint32_t DEADMAN_MS = 10000;         // sem contato do dashboard: alarme e flap desligam
static const uint32_t CONFIRM_WINDOW_MS = 10000;  // tempo para apertar o botão depois do comando do flap
static const uint32_t NONCE_TTL_MS = 10000;
static const uint8_t MAX_FAILS = 5;               // falhas de assinatura dentro de FAIL_WINDOW_MS bloqueiam
static const uint32_t FAIL_WINDOW_MS = 60000, LOCK_MS = 60000;

WebServer server(80);
Preferences prefs;
String secret;
bool alarmOn = false, flapOn = false, pending = false;
uint32_t pendingUntil = 0, lastContact = 0, lockUntil = 0, failStart = 0;
uint8_t fails = 0;

struct Nonce { char hex[33]; uint32_t exp; };  // exp == 0: slot livre
Nonce nonces[4];

// ---------------------------------------------------------------- utilitários
static bool before(uint32_t now, uint32_t t) { return (int32_t)(now - t) < 0; }  // seguro contra overflow do millis
static bool locked() { return lockUntil && before(millis(), lockUntil); }

static void toHex(const uint8_t* b, size_t n, char* out) {
  static const char* h = "0123456789abcdef";
  for (size_t i = 0; i < n; i++) { out[2 * i] = h[b[i] >> 4]; out[2 * i + 1] = h[b[i] & 15]; }
  out[2 * n] = 0;
}

static bool hmacHex(const char* msg, char out[65]) {
  uint8_t mac[32];
  const mbedtls_md_info_t* info = mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
  if (mbedtls_md_hmac(info, (const uint8_t*)secret.c_str(), secret.length(), (const uint8_t*)msg, strlen(msg), mac)) return false;
  toHex(mac, 32, out);
  return true;
}

static bool sameBytes(const char* a, const char* b, size_t n) {  // tempo constante
  uint8_t d = 0;
  for (size_t i = 0; i < n; i++) d |= a[i] ^ b[i];
  return d == 0;
}

static void registerFail() {
  const uint32_t now = millis();
  if (!fails || now - failStart > FAIL_WINDOW_MS) { fails = 0; failStart = now; }
  if (++fails >= MAX_FAILS) { lockUntil = now + LOCK_MS; fails = 0; Serial.println("bloqueado por falhas de assinatura"); }
}

// ---------------------------------------------------------------- saídas e respostas
static void apply() {
  digitalWrite(ALARM_PIN, alarmOn == ACTIVE_HIGH);
  digitalWrite(FLAP_PIN, flapOn == ACTIVE_HIGH);
}

static void headers() {
  server.sendHeader("Access-Control-Allow-Origin", ALLOWED_ORIGIN);
  server.sendHeader("Vary", "Origin");
  server.sendHeader("Cache-Control", "no-store");
}

static void deny(int code, const char* msg) {
  headers();
  char b[64];
  snprintf(b, sizeof b, "{\"erro\":\"%s\"}", msg);
  server.send(code, "application/json", b);
}

static bool originOk() {  // sem Origin (curl, app) passa: a assinatura é quem autentica
  const String o = server.header("Origin");
  return o.length() == 0 || o == ALLOWED_ORIGIN;
}

static void reply() {
  char b[112];
  snprintf(b, sizeof b, "{\"alarm\":%s,\"flap\":%s,\"pend\":%s,\"lock\":%s,\"rssi\":%d,\"up_s\":%lu}", alarmOn ? "true" : "false",
           flapOn ? "true" : "false", pending ? "true" : "false", locked() ? "true" : "false", WiFi.RSSI(), millis() / 1000);
  headers();
  server.send(200, "application/json", b);
}

// ---------------------------------------------------------------- rotas
static void handleStatus() {
  if (!originOk()) return deny(403, "origem");
  if (server.method() != HTTP_GET) return deny(405, "use GET");
  lastContact = millis();  // o polling do dashboard é o heartbeat do dead-man switch
  reply();
}

static void handleChallenge() {
  if (!originOk()) return deny(403, "origem");
  if (server.method() != HTTP_GET) return deny(405, "use GET");
  if (locked()) return deny(429, "bloqueado");
  const uint32_t now = millis();
  Nonce* s = &nonces[0];
  for (auto& x : nonces) {  // slot livre ou expirado; senão o que expira primeiro
    if (!x.exp || !before(now, x.exp)) { s = &x; break; }
    if (before(x.exp, s->exp)) s = &x;
  }
  uint8_t r[16];
  esp_fill_random(r, sizeof r);
  toHex(r, sizeof r, s->hex);
  s->exp = now + NONCE_TTL_MS;
  char b[48];
  snprintf(b, sizeof b, "{\"n\":\"%s\"}", s->hex);
  headers();
  server.send(200, "application/json", b);
}

static void handleCommand(const char* name, bool isFlap) {
  if (!originOk()) return deny(403, "origem");
  if (server.method() != HTTP_POST) return deny(405, "use POST");  // GET nunca muda estado (CSRF)
  if (secret.length() < 32) return deny(503, "segredo nao configurado");
  if (locked()) return deny(429, "bloqueado");

  const String on = server.arg("on"), n = server.arg("n"), sig = server.arg("sig");
  if ((on != "0" && on != "1") || n.length() != 32 || sig.length() != 64) { registerFail(); return deny(400, "parametros"); }

  Nonce* s = nullptr;
  for (auto& x : nonces) if (x.exp && n == x.hex) { s = &x; break; }
  const bool fresh = s && before(millis(), s->exp);
  if (s) s->exp = 0;  // uso único, mesmo se a assinatura falhar

  char msg[64], want[65];
  snprintf(msg, sizeof msg, "%s|%s|%s", n.c_str(), name, on.c_str());
  if (!fresh || !hmacHex(msg, want) || !sameBytes(want, sig.c_str(), 64)) { registerFail(); return deny(401, "assinatura"); }

  lastContact = millis();
  if (!isFlap) alarmOn = on == "1";
  else if (on == "0") { flapOn = false; pending = false; }  // recolher é o sentido seguro: sem confirmação
  else { pending = true; pendingUntil = millis() + CONFIRM_WINDOW_MS; }  // acionar espera o botão físico
  apply();
  Serial.printf("comando %s=%s aceito\n", name, on.c_str());
  reply();
}

// ---------------------------------------------------------------- setup e loop
static void provisionSecretFromSerial() {  // "setsecret <segredo com 32+ caracteres>"
  if (!Serial.available()) return;
  String l = Serial.readStringUntil('\n');
  l.trim();
  if (!l.startsWith("setsecret ")) return;
  const String s = l.substring(10);
  if (s.length() < 32) { Serial.println("segredo curto: use 32 ou mais caracteres"); return; }
  prefs.putString("secret", s);
  secret = s;
  Serial.println("segredo salvo na NVS");
}

void setup() {
  Serial.begin(115200);
  pinMode(ALARM_PIN, OUTPUT);
  pinMode(FLAP_PIN, OUTPUT);
  pinMode(CONFIRM_PIN, INPUT_PULLUP);
  apply();  // estado seguro no boot: tudo desligado
  prefs.begin("cmd", false);
  secret = prefs.getString("secret", CMD_SECRET);
  if (secret.length() < 32) Serial.println("AVISO: segredo ausente ou curto, comandos desabilitados");

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  while (WiFi.status() != WL_CONNECTED) delay(300);
  Serial.printf("IP: %s\n", WiFi.localIP().toString().c_str());

  const char* keys[] = {"Origin"};
  server.collectHeaders(keys, 1);
  server.on("/api/status", handleStatus);
  server.on("/api/challenge", handleChallenge);
  server.on("/api/alarm", [] { handleCommand("alarm", false); });
  server.on("/api/flap", [] { handleCommand("flap", true); });
  server.onNotFound([] { deny(server.method() == HTTP_OPTIONS ? 405 : 404, "nao encontrado"); });
  server.begin();
  lastContact = millis();
}

void loop() {
  server.handleClient();
  provisionSecretFromSerial();
  const uint32_t now = millis();

  if (pending) {
    if (digitalRead(CONFIRM_PIN) == LOW) { flapOn = true; pending = false; apply(); Serial.println("flap confirmado pelo botao"); }
    else if (!before(now, pendingUntil)) { pending = false; Serial.println("confirmacao do flap expirou"); }
  }
  if ((alarmOn || flapOn || pending) && !before(now, lastContact + DEADMAN_MS)) {  // dashboard sumiu
    alarmOn = flapOn = pending = false;
    apply();
    Serial.println("dead-man: sem contato, alarme e flap desligados");
  }
}
