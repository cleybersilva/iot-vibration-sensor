// Referência da API HTTP que o dashboard (../../dashboard) usa para comandar o alarme e o atuador (flap).
// ATENÇÃO: a placa 172.26.71.219 roda o firmware HUMS (../src). Gravar este sketch nela PARARIA o envio ao
// Firebase. Use-o numa placa de teste, ou copie as rotas para dentro do firmware HUMS.
//
//   GET /api/status        -> {"alarm":false,"flap":false,"rssi":-57,"up_s":12}
//   GET /api/alarm?on=1|0  -> mesmo JSON, já com o novo estado
//   GET /api/flap?on=1|0   -> idem
//
// Wi-Fi: usa WIFI_SSID / WIFI_PASSWORD de ../include/secrets.h (copie-o para a pasta do sketch no Arduino IDE).
#include <WebServer.h>
#include <WiFi.h>

#include "secrets.h"

#define ALARM_PIN 2    // [AJUSTAR] buzzer/LED do alarme
#define FLAP_PIN  33   // [AJUSTAR] saída do atuador (relé/driver). Servo: troque digitalWrite por ESP32Servo
#define ACTIVE_HIGH true

WebServer server(80);
bool alarmOn = false, flapOn = false;

static void cors() {
  server.sendHeader("Access-Control-Allow-Origin", "*");  // o dashboard roda em outra origem (localhost)
  server.sendHeader("Access-Control-Allow-Private-Network", "true");
}

static void apply() {
  digitalWrite(ALARM_PIN, alarmOn == ACTIVE_HIGH);
  digitalWrite(FLAP_PIN, flapOn == ACTIVE_HIGH);
}

static void reply() {
  char b[96];
  snprintf(b, sizeof b, "{\"alarm\":%s,\"flap\":%s,\"rssi\":%d,\"up_s\":%lu}", alarmOn ? "true" : "false",
           flapOn ? "true" : "false", WiFi.RSSI(), millis() / 1000);
  cors();
  server.send(200, "application/json", b);
}

// on ausente ou inválido = 400 (nunca muda o estado por engano)
static void setter(bool& state) {
  if (!server.hasArg("on") || (server.arg("on") != "0" && server.arg("on") != "1")) {
    cors();
    server.send(400, "application/json", "{\"erro\":\"use on=0 ou on=1\"}");
    return;
  }
  state = server.arg("on") == "1";
  apply();
  reply();
}

void setup() {
  Serial.begin(115200);
  pinMode(ALARM_PIN, OUTPUT);
  pinMode(FLAP_PIN, OUTPUT);
  apply();
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  while (WiFi.status() != WL_CONNECTED) delay(300);
  Serial.printf("IP: %s\n", WiFi.localIP().toString().c_str());
  server.on("/api/status", reply);
  server.on("/api/alarm", [] { setter(alarmOn); });
  server.on("/api/flap", [] { setter(flapOn); });
  server.onNotFound([] {  // preflight CORS (OPTIONS) e rotas desconhecidas
    cors();
    server.send(server.method() == HTTP_OPTIONS ? 204 : 404);
  });
  server.begin();
}

void loop() { server.handleClient(); }
