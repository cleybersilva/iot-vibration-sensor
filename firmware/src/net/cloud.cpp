#include "cloud.h"

#include <Arduino.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>

#if __has_include("secrets.h")
#include "secrets.h"
#else
// Clone novo: sem credenciais, compila com o modelo e a nuvem fica desligada (WIFI_SSID vazio).
#warning "include/secrets.h ausente: copie include/secrets.example.h para include/secrets.h e preencha"
#include "secrets.example.h"
#endif
#include "spectrum_codec.h"

using hums::levelName;

namespace cloud {
namespace {

// ------------------------------------------------------------------ estado compartilhado com o loop

SemaphoreHandle_t mtx;
Frame shared;             // último retrato publicado pelo loop
bool frameNew = false;
Frame work;               // cópia de trabalho da tarefa (fora do mutex)
QueueHandle_t events;
hums::Baseline baseVib, baseSnd;
bool baseVibDirty = false, baseSndDirty = false;
Status st;
char devId[20] = "esp32";

// ------------------------------------------------------------------ HTTP

WiFiClientSecure tls;
HTTPClient http;
String idToken, refreshToken;
uint32_t tokenExpiresAt = 0;  // millis
bool authTried = false;
uint32_t authRetryAt = 0;   // próxima tentativa de login permitida
uint32_t backoffUntil = 0;  // após uma falha, espera antes de tentar de novo

char body[2048];  // maior payload: espectro do som (1024 hex + cabeçalho)

const char* kSv = "{\".sv\":\"timestamp\"}";  // ServerValue.TIMESTAMP do Firebase (ms desde 1970)

void setNet(Net n) {
  xSemaphoreTake(mtx, portMAX_DELAY);
  st.net = n;
  xSemaphoreGive(mtx);
}

// Extrai "chave": "valor" (string) de uma resposta JSON simples.
String jsonStr(const String& s, const char* key) {
  const String k = String("\"") + key + "\"";
  int i = s.indexOf(k);
  if (i < 0) return "";
  i = s.indexOf(':', i + k.length());
  i = s.indexOf('"', i);
  if (i < 0) return "";
  const int j = s.indexOf('"', i + 1);
  return j < 0 ? "" : s.substring(i + 1, j);
}

void saveRefresh() {
  Preferences p;
  if (p.begin("cloud", false)) {
    p.putString("refresh", refreshToken);
    p.end();
  }
}

// Login anônimo (Firebase Auth). Reaproveita o refresh token salvo para não criar um usuário por boot.
// Se o projeto não habilitou login anônimo, segue sem token ("aberto"): funciona só com regras abertas.
bool authenticate() {
  authTried = true;
  if (strlen(FIREBASE_API_KEY) == 0) {
    strcpy(st.auth, "aberto");
    return false;
  }
  if (refreshToken.isEmpty()) {
    Preferences p;
    if (p.begin("cloud", true)) {
      refreshToken = p.getString("refresh", "");
      p.end();
    }
  }
  String resp;
  int code;
  if (!refreshToken.isEmpty()) {
    http.begin(tls, String("https://securetoken.googleapis.com/v1/token?key=") + FIREBASE_API_KEY);
    http.addHeader("Content-Type", "application/x-www-form-urlencoded");
    code = http.POST("grant_type=refresh_token&refresh_token=" + refreshToken);
    resp = http.getString();
    http.end();
    if (code == 200) {
      idToken = jsonStr(resp, "id_token");
      refreshToken = jsonStr(resp, "refresh_token");
      tokenExpiresAt = millis() + (jsonStr(resp, "expires_in").toInt() - 300) * 1000UL;
      saveRefresh();
      strcpy(st.auth, "anon");
      return true;
    }
    refreshToken = "";
  }
  http.begin(tls, String("https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=") + FIREBASE_API_KEY);
  http.addHeader("Content-Type", "application/json");
  code = http.POST("{\"returnSecureToken\":true}");
  resp = http.getString();
  http.end();
  if (code == 200) {
    idToken = jsonStr(resp, "idToken");
    refreshToken = jsonStr(resp, "refreshToken");
    tokenExpiresAt = millis() + (jsonStr(resp, "expiresIn").toInt() - 300) * 1000UL;
    saveRefresh();
    strcpy(st.auth, "anon");
    Serial.println("{\"cloud\":\"login anonimo ok\"}");
    return true;
  }
  idToken = "";
  strcpy(st.auth, "aberto");
  Serial.printf("{\"cloud\":\"sem login anonimo (%s), gravando sem token\"}\n", jsonStr(resp, "message").c_str());
  return false;
}

// PUT/POST/PATCH em <db>/hums/<id>/<path>.json
int request(const char* method, const char* path, const char* payload, size_t len) {
  String url = String(FIREBASE_DATABASE_URL) + "/hums/" + devId + "/" + path + ".json?print=silent";
  if (!idToken.isEmpty()) url += "&auth=" + idToken;
  http.begin(tls, url);
  http.setTimeout(8000);
  http.addHeader("Content-Type", "application/json");
  const int code = http.sendRequest(method, (uint8_t*)payload, len);
  http.end();

  xSemaphoreTake(mtx, portMAX_DELAY);
  st.lastHttp = code;
  if (code >= 200 && code < 300) {
    st.sent++;
    st.net = Net::Ok;
  } else {
    st.failed++;
    st.net = Net::Error;
  }
  xSemaphoreGive(mtx);

  if (code < 200 || code >= 300) backoffUntil = millis() + 5000;  // sem martelar o servidor
  if (code == 401 || code == 403) {  // token expirou ou regras mudaram: tenta logar de novo (no máx. 1x/min)
    idToken = "";
    authTried = false;
  }
  return code;
}

// ------------------------------------------------------------------ payloads

int liveJson(char* o, size_t cap, const Frame& f, bool full) {
  const Model& m = f.m;
  const float dbfs = 20 * log10f(m.snd.rms > 1e-6f ? m.snd.rms : 1e-6f);
  int n = snprintf(o, cap,
                   "{\"ts\":%s,\"up_ms\":%lu,\"nivel\":\"%s\",\"diag\":\"%s\","
                   "\"vib\":{\"lvl\":\"%s\",\"rms_g\":%.5f,\"delta_db\":%.2f,\"f_hz\":%.1f",
                   kSv, (unsigned long)millis(), levelName(m.diag.overall), m.diag.text, levelName(m.vib.level),
                   m.vib.rms, m.vib.deltaDb, m.vib.domFreq);
  if (full)
    n += snprintf(o + n, cap - n, ",\"fs_hz\":%.1f,\"travado\":%s,\"causa\":\"%s\",\"calibrando\":%s", f.vibFs,
                  m.vib.latched ? "true" : "false", m.vib.cause, m.vib.calibrating ? "true" : "false");
  n += snprintf(o + n, cap - n, "},\"som\":{\"lvl\":\"%s\",\"dbfs\":%.1f,\"delta_db\":%.2f,\"f_hz\":%.0f",
                levelName(m.snd.level), dbfs, m.snd.deltaDb, m.snd.domFreq);
  if (full)
    n += snprintf(o + n, cap - n, ",\"travado\":%s,\"causa\":\"%s\",\"calibrando\":%s",
                  m.snd.latched ? "true" : "false", m.snd.cause, m.snd.calibrating ? "true" : "false");
  n += snprintf(o + n, cap - n, "},\"cor\":{\"lvl\":\"%s\",\"a\":%.3f,\"pct\":%.0f,\"i2t_pct\":%.0f",
                levelName(m.cur.level), m.cur.amps, m.cur.ratio * 100, m.cur.heatPct);
  if (full)
    n += snprintf(o + n, cap - n, ",\"travado\":%s,\"causa\":\"%s\"", m.cur.latched ? "true" : "false",
                  m.cur.cause);
  n += snprintf(o + n, cap - n, "}}");
  return n;
}

int baselineJson(char* o, size_t cap, const hums::Baseline& b, const char* unit) {
  int n = snprintf(o, cap, "{\"ts\":%s,\"unidade\":\"%s\",\"rms_media\":%.6f,\"rms_desvio\":%.6f,\"f_dom_hz\":%.2f,"
                   "\"amp_dom\":%.6f,\"picos_hz\":[",
                   kSv, unit, b.rmsMean, b.rmsStd, b.domFreq, b.domAmp);
  for (int i = 0; i < b.nPeaks; i++) n += snprintf(o + n, cap - n, "%s%.2f", i ? "," : "", b.peakFreq[i]);
  n += snprintf(o + n, cap - n, "]}");
  return n;
}

int configJson(char* o, size_t cap) {
  return snprintf(
      o, cap,
      "{\"fw\":\"%s\",\"vib\":{\"n\":%d,\"odr_hz\":%.0f,\"piso_g\":%.4f,\"advisory_db\":%.1f,\"caution_db\":%.1f,"
      "\"warning_db\":%.1f,\"histerese_db\":%.1f,\"escalonamento_s\":%.0f},"
      "\"som\":{\"n\":%d,\"fs_hz\":%d,\"advisory_db\":%.1f,\"caution_db\":%.1f,\"warning_db\":%.1f,"
      "\"histerese_db\":%.1f,\"escalonamento_s\":%.0f},"
      "\"cor\":{\"nominal_a\":%.2f,\"fundo_escala_a\":%.2f,\"advisory_pct\":%.0f,\"caution_pct\":%.0f,"
      "\"instantaneo_pct\":%.0f,\"i2t_limite\":%.1f},"
      "\"periodos_ms\":{\"live\":%d,\"spectrum\":%d,\"history\":%d,\"status\":%d}}",
      FW_VERSION, VIB_N, VIB_FS_NOMINAL, VIB_FLOOR_G, VIB_ADV_DB, VIB_CAU_DB, VIB_WARN_DB, VIB_HYST_DB,
      VIB_ESCALATE_S, SND_N, SND_FS, SND_ADV_DB, SND_CAU_DB, SND_WARN_DB, SND_HYST_DB, SND_ESCALATE_S,
      CUR_NOMINAL_A, CUR_FULLSCALE_A, CUR_ADV_RATIO * 100, CUR_CAU_RATIO * 100, CUR_INST_RATIO * 100,
      CUR_HEAT_LIMIT, CLOUD_LIVE_MS, CLOUD_SPECTRUM_MS, CLOUD_HISTORY_MS, CLOUD_STATUS_MS);
}

// ------------------------------------------------------------------ tarefa

// Diagnóstico de Wi-Fi: a rede é visível? em 2,4 GHz? qual o motivo de cada desconexão?
void wifiDiagnostics() {
  WiFi.onEvent(
      [](WiFiEvent_t, WiFiEventInfo_t info) {
        const uint8_t r = info.wifi_sta_disconnected.reason;
        Serial.printf("{\"cloud\":\"wifi desconectado\",\"motivo\":%u,\"texto\":\"%s\"}\n", r,
                      WiFi.disconnectReasonName((wifi_err_reason_t)r));
      },
      ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
  WiFi.onEvent([](WiFiEvent_t, WiFiEventInfo_t) {
    Serial.printf("{\"cloud\":\"wifi conectado\",\"ip\":\"%s\",\"rssi\":%d}\n", WiFi.localIP().toString().c_str(),
                  WiFi.RSSI());
  }, ARDUINO_EVENT_WIFI_STA_GOT_IP);

  const int n = WiFi.scanNetworks();
  bool found = false;
  for (int i = 0; i < n; i++) {
    if (WiFi.SSID(i) != WIFI_SSID) continue;
    found = true;
    Serial.printf("{\"cloud\":\"rede encontrada\",\"rssi\":%d,\"canal\":%d,\"seguranca\":%d}\n", WiFi.RSSI(i),
                  WiFi.channel(i), (int)WiFi.encryptionType(i));
  }
  if (!found)
    Serial.printf("{\"cloud\":\"rede '%s' NAO encontrada entre %d redes (o ESP32 so enxerga 2,4 GHz)\"}\n",
                  WIFI_SSID, n);
  WiFi.scanDelete();
}

void task(void*) {
  WiFi.mode(WIFI_STA);
  wifiDiagnostics();
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  tls.setInsecure();  // TODO: fixar o certificado raiz do Google (GTS Root R1/R4). Ver docs.
  http.setReuse(true);  // mantém a conexão TLS aberta entre envios (evita handshake a cada 2 s)

  uint32_t tLive = 0, tSpec = 0, tHist = 0, tStat = 0;
  bool configSent = false;

  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(100));
    if (WiFi.status() != WL_CONNECTED) {
      setNet(Net::NoWifi);
      configSent = false;
      continue;
    }
    xSemaphoreTake(mtx, portMAX_DELAY);
    st.rssi = WiFi.RSSI();
    if (st.net == Net::NoWifi || st.net == Net::Off) st.net = Net::Wifi;
    xSemaphoreGive(mtx);

    const uint32_t now = millis();
    if ((int32_t)(now - backoffUntil) < 0) continue;
    const bool expired = !idToken.isEmpty() && (int32_t)(now - tokenExpiresAt) > 0;
    if ((!authTried || expired) && (int32_t)(now - authRetryAt) >= 0) {
      authRetryAt = now + 60000;
      authenticate();
    }
    int len;

    // 1. eventos (prioridade: mudanças de nível)
    Event e;
    while (xQueuePeek(events, &e, 0) == pdTRUE) {
      len = snprintf(body, sizeof body,
                     "{\"ts\":%s,\"up_ms\":%lu,\"canal\":\"%s\",\"de\":\"%s\",\"para\":\"%s\",\"causa\":\"%s\","
                     "\"valor\":%.2f}",
                     kSv, (unsigned long)e.upMs, e.canal, e.de, e.para, e.causa, e.valor);
      if (request("POST", "events", body, len) / 100 != 2) break;  // tenta de novo depois
      xQueueReceive(events, &e, 0);
    }

    // 2. configuração (uma vez por conexão) e referências (quando mudam)
    if (!configSent) {
      len = configJson(body, sizeof body);
      configSent = request("PUT", "config", body, len) / 100 == 2;
    }
    hums::Baseline b;
    bool dv = false, ds = false;
    xSemaphoreTake(mtx, portMAX_DELAY);
    if (baseVibDirty) { b = baseVib; dv = true; }
    xSemaphoreGive(mtx);
    if (dv) {
      len = baselineJson(body, sizeof body, b, "g");
      if (request("PUT", "baseline/vib", body, len) / 100 == 2) baseVibDirty = false;
    }
    xSemaphoreTake(mtx, portMAX_DELAY);
    if (baseSndDirty) { b = baseSnd; ds = true; }
    xSemaphoreGive(mtx);
    if (ds) {
      len = baselineJson(body, sizeof body, b, "fs");
      if (request("PUT", "baseline/som", body, len) / 100 == 2) baseSndDirty = false;
    }

    // 3. dados periódicos a partir do último retrato
    xSemaphoreTake(mtx, portMAX_DELAY);
    const bool have = frameNew || work.vibDf > 0;
    if (frameNew) {
      work = shared;
      frameNew = false;
    }
    xSemaphoreGive(mtx);
    if (!have) continue;

    if (now - tLive >= CLOUD_LIVE_MS) {
      tLive = now;
      len = liveJson(body, sizeof body, work, true);
      request("PUT", "live", body, len);
    }
    if (now - tSpec >= CLOUD_SPECTRUM_MS) {
      tSpec = now;
      char extra[48];
      snprintf(extra, sizeof extra, ",\"ts\":%s", kSv);
      if ((len = spectrumJson(body, sizeof body, work.vibMag, VIB_N / 2, work.vibDf, work.vib, extra)))
        request("PUT", "spectrum/vib", body, len);
      if (work.sndDf > 0 && (len = spectrumJson(body, sizeof body, work.sndMag, SND_N / 2, work.sndDf, work.snd, extra)))
        request("PUT", "spectrum/som", body, len);
    }
    if (now - tHist >= CLOUD_HISTORY_MS) {
      tHist = now;
      len = liveJson(body, sizeof body, work, false);
      request("POST", "history", body, len);
    }
    if (now - tStat >= CLOUD_STATUS_MS) {
      tStat = now;
      Status s = status();
      len = snprintf(body, sizeof body,
                     "{\"online\":true,\"ts\":%s,\"up_s\":%lu,\"fw\":\"%s\",\"ip\":\"%s\",\"rssi_dbm\":%d,"
                     "\"auth\":\"%s\",\"enviados\":%lu,\"falhas\":%lu,\"eventos_na_fila\":%lu,"
                     "\"eventos_descartados\":%lu,\"overruns\":%lu}",
                     kSv, (unsigned long)(millis() / 1000), FW_VERSION, WiFi.localIP().toString().c_str(), s.rssi,
                     s.auth, (unsigned long)s.sent, (unsigned long)s.failed, (unsigned long)s.queued,
                     (unsigned long)s.dropped, (unsigned long)work.m.overruns);
      request("PUT", "status", body, len);
    }
  }
}

}  // namespace

// ------------------------------------------------------------------ API

void begin() {
  mtx = xSemaphoreCreateMutex();
  events = xQueueCreate(CLOUD_EVENT_QUEUE, sizeof(Event));
  const uint64_t mac = ESP.getEfuseMac();  // MAC de fábrica, disponível antes do Wi-Fi iniciar
  snprintf(devId, sizeof devId, "esp32-%02x%02x%02x", (unsigned)(mac >> 24) & 0xff, (unsigned)(mac >> 32) & 0xff,
           (unsigned)(mac >> 40) & 0xff);
  if (strlen(WIFI_SSID) == 0) {
    st.net = Net::Off;
    Serial.printf("{\"cloud\":\"desligada (WIFI_SSID vazio em secrets.h)\",\"device\":\"%s\"}\n", devId);
    return;
  }
  st.net = Net::NoWifi;
  Serial.printf("{\"cloud\":\"ligando\",\"device\":\"%s\",\"ssid\":\"%s\"}\n", devId, WIFI_SSID);
  // core 1, prioridade 1: abaixo do loop (3), que precisa atender o acelerômetro a cada 1,23 ms
  xTaskCreatePinnedToCore(task, "cloud", 12288, nullptr, 1, nullptr, 1);
}

void publishFrame(const Frame& f) {
  if (st.net == Net::Off) return;
  xSemaphoreTake(mtx, portMAX_DELAY);
  shared = f;
  frameNew = true;
  xSemaphoreGive(mtx);
}

void pushEvent(const Event& e) {
  if (!events) return;
  if (xQueueSend(events, &e, 0) != pdTRUE) {  // fila cheia: descarta o mais antigo (RF-56)
    Event old;
    xQueueReceive(events, &old, 0);
    xQueueSend(events, &e, 0);
    xSemaphoreTake(mtx, portMAX_DELAY);
    st.dropped++;
    xSemaphoreGive(mtx);
  }
}

void publishBaseline(const char* canal, const hums::Baseline& b) {
  if (!mtx) return;
  xSemaphoreTake(mtx, portMAX_DELAY);
  if (!strcmp(canal, "vib")) { baseVib = b; baseVibDirty = true; }
  else { baseSnd = b; baseSndDirty = true; }
  xSemaphoreGive(mtx);
}

Status status() {
  Status s;
  if (!mtx) return s;
  xSemaphoreTake(mtx, portMAX_DELAY);
  s = st;
  s.queued = events ? uxQueueMessagesWaiting(events) : 0;
  xSemaphoreGive(mtx);
  return s;
}

const char* deviceId() { return devId; }

const char* netName(Net n) {
  switch (n) {
    case Net::Off: return "off";
    case Net::NoWifi: return "sem_wifi";
    case Net::Wifi: return "wifi";
    case Net::Ok: return "ok";
    case Net::Error: return "erro";
  }
  return "?";
}

}  // namespace cloud
