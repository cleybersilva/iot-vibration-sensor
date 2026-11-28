/*
 * Monitor HUMS: vibração + ruído + corrente simulada, com FFT na borda.
 * Placa RoboCore ESP32. Requisitos em ../REQUISITOS.md.
 *
 * Tarefas
 *   loop()   core 1  acelerômetro MMA8452Q (I2C, 800 Hz por interrupção) → FFT → detector → display.
 *                    O display está no MESMO barramento I2C, por isso é desenhado entre janelas:
 *                    cada janela de 512 amostras é contínua; o intervalo entre janelas fica no log.
 *   micTask  core 0  microfone (ADC, 8 kHz) → FFT → detector; slider → corrente → proteção térmica.
 *   btnTask  core 1  botão D27 a cada 10 ms: toque curto = reconhece alarme / troca de tela,
 *                    pressão >= 3 s = calibra vibração e ruído.
 *
 * Saídas: OLED (4 telas), LED RGB, bar graph, relé (abre em WARNING), JSON na serial (1 linha/janela).
 */
#include <Arduino.h>
#include <Wire.h>

#include <atomic>
#include <cmath>

#include "config.h"
#include "current.h"
#include "detector.h"
#include "diagnosis.h"
#include "hal/analog.h"
#include "actuators.h"
#include "hal/buzzer.h"
#include "hal/servo.h"
#include "hal/mma8452.h"
#include "hal/storage.h"
#include "model.h"
#include "net/cloud.h"
#include "spectrum_codec.h"
#include "spectrum.h"
#include "ui/ui.h"

using namespace hums;

// ------------------------------------------------------------------ núcleo

static DetectorParams vibParams() {
  DetectorParams p;
  p.useStopped = true;
  p.floorRms = VIB_FLOOR_G;
  p.advDb = VIB_ADV_DB;
  p.cauDb = VIB_CAU_DB;
  p.warnDb = VIB_WARN_DB;
  p.hystDb = VIB_HYST_DB;
  p.persistUp = VIB_PERSIST_UP;
  p.persistDown = VIB_PERSIST_DOWN;
  p.escalateSec = VIB_ESCALATE_S;
  p.newPeak = VIB_NEWPEAK;
  p.newPeakTolHz = VIB_NEWPEAK_TOL;
  p.newPeakMinRel = VIB_NEWPEAK_REL;
  return p;
}

static DetectorParams sndParams() {
  DetectorParams p;
  p.useStopped = false;  // sempre há ruído ambiente
  p.advDb = SND_ADV_DB;
  p.cauDb = SND_CAU_DB;
  p.warnDb = SND_WARN_DB;
  p.hystDb = SND_HYST_DB;
  p.persistUp = SND_PERSIST_UP;
  p.persistDown = SND_PERSIST_DOWN;
  p.escalateSec = SND_ESCALATE_S;
  p.newPeak = false;  // o espectro do ambiente muda demais
  return p;
}

static CurrentParams curParams() {
  CurrentParams p;
  p.nominalA = CUR_NOMINAL_A;
  p.advRatio = CUR_ADV_RATIO;
  p.cauRatio = CUR_CAU_RATIO;
  p.instRatio = CUR_INST_RATIO;
  p.heatLimit = CUR_HEAT_LIMIT;
  return p;
}

static Detector vibDet(vibParams());
static Detector sndDet(sndParams());
static CurrentMonitor curMon(curParams());
static SpectrumAnalyzer vibAna(VIB_N, 8, VIB_FMIN, VIB_FMAX, 0.2f);
static SpectrumAnalyzer sndAna(SND_N, 8, SND_FMIN, SND_FMAX, 0.2f);

static Mma8452 acc;
static float vx[VIB_N], vy[VIB_N], vz[VIB_N];
static float micBuf[SND_N];
static float sndMagShared[SND_N / 2];  // último espectro do som, copiado sob o lock para a serial
static Spectrum sndSpecShared;
static float sndBinHz = 0;

// ------------------------------------------------------------------ estado compartilhado

static SemaphoreHandle_t lock;
static Model model;  // protegido por lock

static std::atomic<bool> ackReq{false};      // botão → micTask (ruído e corrente)
static std::atomic<bool> calibSndReq{false};  // botão → micTask
static std::atomic<bool> btnShort{false}, btnLong{false};
static std::atomic<uint32_t> btnHoldMs{0};

// Espectro → alturas de coluna em escala log (dB), para o OLED.
static void toPixels(const SpectrumAnalyzer& a, uint8_t* out, float topAmp, float rangeDb) {
  const float* mag = a.magnitude();
  const size_t per = a.bins() / kSpecPx;
  for (int x = 0; x < kSpecPx; x++) {
    float m = 0;
    for (size_t k = x * per; k < (x + 1) * per; k++)
      if (mag[k] > m) m = mag[k];
    const float db = 20 * log10f(m > 1e-9f ? m : 1e-9f) - 20 * log10f(topAmp);
    float h = (db + rangeDb) / rangeDb * kSpecH;
    out[x] = h < 0 ? 0 : h > kSpecH ? kSpecH : (uint8_t)h;
  }
}

static void fillChannel(ChannelView& v, const Detector& d, const Spectrum& s, float fs) {
  v.level = d.level();
  v.deltaDb = d.deltaDb();
  v.rms = s.rms;
  v.domFreq = s.domFreq;
  v.fs = fs;
  v.latched = d.latched();
  snprintf(v.cause, sizeof v.cause, "%s", d.cause());
}

static void finishCalib(const char* key, const char* name, BaselineBuilder& bb, Detector& det, ChannelView& view,
                        float floor, float maxCv) {
  Baseline b;
  const CalibResult r = bb.finish(b, floor, maxCv);
  if (r == CalibResult::Ok) {
    det.setBaseline(b);
    storageSave(key, b);
    cloud::publishBaseline(key, b);
    Serial.printf("{\"calib\":\"%s\",\"ok\":true,\"rms\":%.5f,\"std\":%.5f,\"f\":%.1f,\"peaks\":%d}\n", name,
                  b.rmsMean, b.rmsStd, b.domFreq, (int)b.nPeaks);
  } else {
    Serial.printf("{\"calib\":\"%s\",\"ok\":false,\"motivo\":\"%s\"}\n", name, calibResultText(r));
  }
  cloud::Event ev{};
  ev.upMs = millis();
  snprintf(ev.canal, sizeof ev.canal, "calib");
  snprintf(ev.de, sizeof ev.de, "%s", name);
  snprintf(ev.para, sizeof ev.para, "%s", r == CalibResult::Ok ? "OK" : "FALHOU");
  snprintf(ev.causa, sizeof ev.causa, "%s", calibResultText(r));
  cloud::pushEvent(ev);
  xSemaphoreTake(lock, portMAX_DELAY);
  view.calibrating = false;
  snprintf(view.calibMsg, sizeof view.calibMsg, "%s", calibResultText(r));
  xSemaphoreGive(lock);
}

// Espectro completo na serial (mesmo formato do Firebase, ver spectrum_codec.h), para tools/fft_plot.py.
static void printSpectrum(const char* name, const float* mag, size_t bins, float df, const Spectrum& s) {
  static char buf[2304];
  char extra[24];
  snprintf(extra, sizeof extra, ",\"spec\":\"%s\"", name);
  if (spectrumJson(buf, sizeof buf, mag, bins, df, s, extra)) {
    Serial.print(buf);
    Serial.print('\n');
  }
}

// ------------------------------------------------------------------ microfone + corrente (core 0)

static void micTask(void*) {
  BaselineBuilder bb;
  bool calib = false;
  uint32_t calibStart = 0, last = millis();
  float amps = -1;

  for (;;) {
    const float fs = micCapture(PIN_MIC, micBuf, SND_N, SND_FS, SND_ADC_FS);
    sndAna.begin(fs);
    sndAna.addChannel(micBuf);
    Spectrum s;
    sndAna.finish(s);

    const uint32_t now = millis();
    const float dt = (now - last) / 1000.0f;
    last = now;

    // corrente simulada: slider 0..CUR_ADC_MAX_MV → 0..CUR_FULLSCALE_A, com filtro passa-baixa
    float a = (float)sliderReadMv(PIN_SLIDER) / CUR_ADC_MAX_MV;
    a = a < 0 ? 0 : a > 1 ? 1 : a;
    if (CUR_SLIDER_INVERT) a = 1 - a;
    a *= CUR_FULLSCALE_A;
    // As primeiras leituras do ADC após o boot podem vir 0 V; com o slider invertido isso vira 200%
    // e dispararia o desarme instantâneo. Descarta ~1 s antes de alimentar a proteção.
    static int warmup = 8;
    if (warmup > 0) {
      warmup--;
      amps = -1;
    } else {
      amps = amps < 0 ? a : amps + 0.3f * (a - amps);
    }

    if (ackReq.exchange(false)) {
      sndDet.ack();
      curMon.ack();
    }
    if (calibSndReq.exchange(false)) {
      calib = true;
      calibStart = now;
      bb.reset(30);
    }
    // Com o buzzer tocando, o microfone ouviria o próprio alarme: congela a detecção e a calibração do som.
    const bool muted = buzzer::micMuted();
    if (calib) {
      if (!muted) bb.add(s);
      if (now - calibStart >= CALIB_SECONDS * 1000UL) {
        calib = false;
        finishCalib("snd", "som", bb, sndDet, model.snd, 1e-5f, SND_CALIB_MAX_CV);
      }
    } else if (!muted) {
      sndDet.update(s, dt);
    }
    if (amps >= 0) curMon.update(amps, dt);

    xSemaphoreTake(lock, portMAX_DELAY);
    fillChannel(model.snd, sndDet, s, fs);
    model.sndMuted = muted;
    toPixels(sndAna, model.snd.spec, 0.5f, 60);
    memcpy(sndMagShared, sndAna.magnitude(), sizeof sndMagShared);
    sndSpecShared = s;
    sndBinHz = sndAna.binHz();
    if (calib) model.snd.calibProgress = (now - calibStart) / (CALIB_SECONDS * 1000.0f);
    model.cur.level = curMon.level();
    model.cur.amps = curMon.amps();
    model.cur.ratio = curMon.ratio();
    model.cur.heatPct = curMon.heatPct();
    model.cur.latched = curMon.latched();
    snprintf(model.cur.cause, sizeof model.cur.cause, "%s", curMon.cause());
    xSemaphoreGive(lock);

    vTaskDelay(1);  // deixa a tarefa idle do core 0 rodar (watchdog)
  }
}

// ------------------------------------------------------------------ botão (core 1)

static void btnTask(void*) {
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  vTaskDelay(pdMS_TO_TICKS(5));
  const int idle = digitalRead(PIN_BUTTON);  // nível de repouso lido no boot (pull-up ou pull-down)
  bool down = false;
  uint32_t since = 0;
  for (;;) {
    const bool pressed = digitalRead(PIN_BUTTON) != idle;
    const uint32_t now = millis();
    if (pressed && !down) {
      down = true;
      since = now;
    } else if (!pressed && down) {
      down = false;
      const uint32_t d = now - since;
      if (d >= LONG_PRESS_MS) btnLong = true;
      else if (d >= 30) btnShort = true;  // < 30 ms = repique
    }
    btnHoldMs = down ? now - since : 0;
    vTaskDelay(pdMS_TO_TICKS(10));
  }
}

// ------------------------------------------------------------------ setup / loop

void setup() {
  Serial.setTxBufferSize(4096);  // o espectro (~2 kB/janela) não pode travar a aquisição
  Serial.begin(115200);
  delay(200);
  Serial.println("\n{\"boot\":\"hums-monitor\",\"versao\":\"" FW_VERSION "\"}");
  // o loop atende o acelerômetro a cada 1,23 ms: precisa preemptar a tarefa da nuvem (TLS é pesado)
  vTaskPrioritySet(nullptr, 3);

  lock = xSemaphoreCreateMutex();
  Wire.begin(PIN_SDA, PIN_SCL);
  Wire.setClock(I2C_HZ);
  if (!uiBegin()) Serial.println("{\"erro\":\"OLED nao encontrado\"}");
  buzzer::begin();  // depois do uiBegin: os canais PWM do LED já estão fixos
  servo::begin();
  act::begin();

  analogReadResolution(12);
  analogSetPinAttenuation(PIN_MIC, ADC_11db);
  analogSetPinAttenuation(PIN_SLIDER, ADC_11db);

  if (!acc.begin(Wire, ACC_ADDR, PIN_ACC_INT1)) {  // RF-01
    Serial.printf("{\"erro\":\"acelerometro nao respondeu\",\"who\":\"0x%02X\"}\n", acc.whoAmI());
    uiFatal("ERRO SENSOR", "MMA8452Q em 0x1D", "nao respondeu");
    for (;;) delay(1000);
  }

  Baseline b;
  if (storageLoad("vib", b)) vibDet.setBaseline(b);
  if (storageLoad("snd", b)) sndDet.setBaseline(b);
  Serial.printf("{\"ref_vib\":%s,\"ref_som\":%s}\n", vibDet.baseline().valid() ? "true" : "false",
                sndDet.baseline().valid() ? "true" : "false");

  cloud::begin();
  if (vibDet.baseline().valid()) cloud::publishBaseline("vib", vibDet.baseline());
  if (sndDet.baseline().valid()) cloud::publishBaseline("snd", sndDet.baseline());
  cloud::Event ev{};
  ev.upMs = millis();
  snprintf(ev.canal, sizeof ev.canal, "boot");
  snprintf(ev.causa, sizeof ev.causa, "fw %s", FW_VERSION);
  cloud::pushEvent(ev);

  xTaskCreatePinnedToCore(micTask, "mic", 6144, nullptr, 2, nullptr, 0);
  xTaskCreatePinnedToCore(btnTask, "btn", 2048, nullptr, 2, nullptr, 1);
}

void loop() {
  static Screen screen = Screen::Resumo;
  static BaselineBuilder bb;
  static bool calib = false;
  static uint32_t calibStart = 0, lastWin = millis(), i2cErr = 0;

  // 1. janela contínua de VIB_N amostras
  acc.sync();
  uint32_t t0 = 0;
  for (int i = 0; i < VIB_N; i++) {
    if (!acc.read(vx[i], vy[i], vz[i])) {
      i2cErr++;
      vx[i] = i ? vx[i - 1] : 0;
      vy[i] = i ? vy[i - 1] : 0;
      vz[i] = i ? vz[i - 1] : 0;
    }
    if (i == 0) t0 = micros();
  }
  const float fs = (VIB_N - 1) * 1e6f / (micros() - t0);  // ODR real (o oscilador do sensor tem erro de %)

  // 2. FFT dos três eixos (espectros de potência somados)
  vibAna.begin(fs);
  vibAna.addChannel(vx);
  vibAna.addChannel(vy);
  vibAna.addChannel(vz);
  Spectrum s;
  vibAna.finish(s);

  const uint32_t now = millis();
  const float dt = (now - lastWin) / 1000.0f;
  lastWin = now;

  // 3a. comandos pela serial (RF-57), para testar sem rede:  "buzzer 5"  |  "buzzer parar"
  static String serLine;
  while (Serial.available()) {
    const char ch = Serial.read();
    if (ch != '\n' && ch != '\r') {
      if (serLine.length() < 64) serLine += ch;
      continue;
    }
    serLine.trim();
    if (serLine.startsWith("flap") || serLine.startsWith("alarme")) {
      // teste sem dashboard: simula um controlador (vale ACT_LEASE_S, como um comando real)
      static bool sf = false, sa = false;
      const bool on = serLine.endsWith("1");
      (serLine.startsWith("flap") ? sf : sa) = on;
      act::command(sa, sf, String(millis()).c_str(), "serial", "teste");
      Serial.printf("{\"cmd\":\"%s\",\"origem\":\"serial\"}\n", serLine.c_str());
    } else if (serLine.startsWith("buzzer")) {
      const String arg = serLine.substring(6);
      if (arg.indexOf("parar") >= 0) buzzer::stop("serial");
      else buzzer::play(arg.toInt(), "serial");
      Serial.printf("{\"cmd\":\"%s\",\"origem\":\"serial\"}\n", serLine.c_str());
    }
    serLine = "";
  }

  // 3. botão
  if (btnLong.exchange(false) && !calib) {
    calib = true;
    calibStart = now;
    bb.reset(VIB_NEWPEAK_TOL);
    calibSndReq = true;
    xSemaphoreTake(lock, portMAX_DELAY);
    model.vib.calibrating = model.snd.calibrating = true;
    model.vib.calibProgress = model.snd.calibProgress = 0;
    xSemaphoreGive(lock);
  }
  if (btnShort.exchange(false)) {
    xSemaphoreTake(lock, portMAX_DELAY);
    const bool anyLatched = vibDet.latched() || model.snd.latched || model.cur.latched;
    xSemaphoreGive(lock);
    if (act::buttonSilence()) {
      // silenciou o alarme da asa (fica mudo até o dashboard desligar e religar o alarme)
    } else if (buzzer::active()) {
      buzzer::stop("botao");  // o botão físico manda: silencia o buzzer antes de qualquer outra coisa
    } else if (anyLatched) {
      vibDet.ack();
      ackReq = true;
    } else {
      screen = (Screen)(((int)screen + 1) % (int)Screen::Count);
    }
  }

  // 4. calibração ou detecção
  if (calib) {
    bb.add(s);
    if (now - calibStart >= CALIB_SECONDS * 1000UL) {
      calib = false;
      finishCalib("vib", "vib", bb, vibDet, model.vib, VIB_FLOOR_G, VIB_CALIB_MAX_CV);
    }
  } else {
    vibDet.update(s, dt);
  }

  // 5. junta tudo, diagnostica e desenha
  static Model snap;
  xSemaphoreTake(lock, portMAX_DELAY);
  fillChannel(model.vib, vibDet, s, fs);
  toPixels(vibAna, model.vib.spec, 0.25f, 50);
  if (calib) model.vib.calibProgress = (now - calibStart) / (CALIB_SECONDS * 1000.0f);
  model.overruns = acc.overruns();
  model.diag = diagnose(model.vib.level, model.snd.level, model.cur.level);
  model.net = (uint8_t)cloud::status().net;
  act::tick();
  const act::State as = act::state();
  model.alarmeAsa = as.alarmeSoando;
  model.flap = as.flap;
  model.ctrlPerdido = as.ctrl == act::Ctrl::Perdido;
  model.buzzerOn = buzzer::active();
  model.buzzerRemS = buzzer::remainingS();
  snap = model;
  static float sndMag[SND_N / 2];
  static Spectrum sndSpec;
  memcpy(sndMag, sndMagShared, sizeof sndMag);
  sndSpec = sndSpecShared;
  const float sndHz = sndBinHz;
  xSemaphoreGive(lock);

  // eventos de mudança de nível (RF-34) → fila da nuvem
  static Level prev[4];
  static bool first = true;
  const Level curLv[4] = {snap.vib.level, snap.snd.level, snap.cur.level, snap.diag.overall};
  static const char* const canal[4] = {"vib", "som", "cor", "geral"};
  const float valor[4] = {snap.vib.deltaDb, snap.snd.deltaDb, snap.cur.ratio * 100, 0};
  const char* causa[4] = {snap.vib.cause, snap.snd.cause, snap.cur.cause, snap.diag.text};
  for (int i = 0; i < 4; i++) {
    if (!first && curLv[i] != prev[i]) {
      cloud::Event ev{};
      ev.upMs = now;
      snprintf(ev.canal, sizeof ev.canal, "%s", canal[i]);
      snprintf(ev.de, sizeof ev.de, "%s", levelName(prev[i]));
      snprintf(ev.para, sizeof ev.para, "%s", levelName(curLv[i]));
      snprintf(ev.causa, sizeof ev.causa, "%s", causa[i]);
      ev.valor = valor[i];
      cloud::pushEvent(ev);
      Serial.printf("{\"evento\":\"%s\",\"de\":\"%s\",\"para\":\"%s\",\"causa\":\"%s\"}\n", ev.canal, ev.de,
                    ev.para, ev.causa);
    }
    prev[i] = curLv[i];
  }
  first = false;

  // atuadores da asa: flap, alarme e controlador viram eventos
  static act::State prevAct;
  {
    const act::State a = act::state();
    auto evt = [&](const char* canal, const char* de, const char* para, const char* causa) {
      cloud::Event ev{};
      ev.upMs = now;
      snprintf(ev.canal, sizeof ev.canal, "%s", canal);
      snprintf(ev.de, sizeof ev.de, "%s", de);
      snprintf(ev.para, sizeof ev.para, "%s", para);
      snprintf(ev.causa, sizeof ev.causa, "%s", causa);
      cloud::pushEvent(ev);
      Serial.printf("{\"evento\":\"%s\",\"de\":\"%s\",\"para\":\"%s\",\"causa\":\"%s\"}\n", canal, de, para, causa);
    };
    if (a.flap != prevAct.flap) evt("flap", prevAct.flap ? "ACIONADO" : "RECOLHIDO", a.flap ? "ACIONADO" : "RECOLHIDO", a.ctrl == act::Ctrl::Perdido ? "sem controlador" : a.origem);
    if (a.alarmeSoando != prevAct.alarmeSoando) evt("alarme", prevAct.alarmeSoando ? "SOANDO" : "MUDO", a.alarmeSoando ? "SOANDO" : "MUDO", a.silenciado ? "botao" : a.fluxo);
    if (a.ctrl != prevAct.ctrl) evt("controle", act::ctrlName(prevAct.ctrl), act::ctrlName(a.ctrl), a.origem);
    prevAct = a;
  }

  // buzzer: acionamento/parada vira evento (quem acionou ou quem parou)
  static bool prevBuz = false;
  if (snap.buzzerOn != prevBuz) {
    cloud::Event ev{};
    ev.upMs = now;
    snprintf(ev.canal, sizeof ev.canal, "buzzer");
    snprintf(ev.de, sizeof ev.de, "%s", prevBuz ? "TOCANDO" : "PARADO");
    snprintf(ev.para, sizeof ev.para, "%s", snap.buzzerOn ? "TOCANDO" : "PARADO");
    buzzer::origin(ev.causa, sizeof ev.causa);
    ev.valor = snap.buzzerRemS;
    cloud::pushEvent(ev);
    Serial.printf("{\"evento\":\"buzzer\",\"para\":\"%s\",\"causa\":\"%s\"}\n", ev.para, ev.causa);
    prevBuz = snap.buzzerOn;
  }

  // retrato para a nuvem (a tarefa da nuvem decide quando enviar)
  static cloud::Frame frame;
  frame.m = snap;
  frame.vib = s;
  frame.snd = sndSpec;
  memcpy(frame.vibMag, vibAna.magnitude(), sizeof frame.vibMag);
  memcpy(frame.sndMag, sndMag, sizeof frame.sndMag);
  frame.vibDf = vibAna.binHz();
  frame.sndDf = sndHz;
  frame.vibFs = fs;
  cloud::publishFrame(frame);

  uiRender(snap, screen, btnHoldMs);

  // 6. telemetria (RF-57): uma linha JSON por janela
  const cloud::Status ns = cloud::status();
  Serial.printf(
      "{\"t\":%lu,\"nivel\":\"%s\",\"diag\":\"%s\","
      "\"vib\":{\"lvl\":\"%s\",\"rms\":%.5f,\"db\":%.2f,\"f\":%.1f,\"a\":%.5f,\"np\":%d,\"fs\":%.1f,\"ovr\":%lu,"
      "\"poll\":%lu,\"i2cerr\":%lu,\"causa\":\"%s\"},"
      "\"som\":{\"lvl\":\"%s\",\"rms\":%.5f,\"db\":%.2f,\"f\":%.0f,\"fs\":%.0f},"
      "\"cor\":{\"lvl\":\"%s\",\"A\":%.3f,\"pct\":%.0f,\"i2t\":%.0f},"
      "\"buz\":{\"on\":%d,\"rest\":%lu,\"mudo\":%d},\"act\":{\"alarme\":%d,\"flap\":%d,\"servo\":%.0f,\"ctrl\":\"%s\"},"
      "\"net\":{\"st\":\"%s\",\"auth\":\"%s\",\"http\":%d,\"env\":%lu,\"falhas\":%lu,\"fila\":%lu}}\n",
      now, levelName(snap.diag.overall), snap.diag.text, levelName(snap.vib.level), s.rms, snap.vib.deltaDb,
      s.domFreq, s.domAmp, s.nPeaks, fs, acc.overruns(), acc.polled(), i2cErr, snap.vib.cause,
      levelName(snap.snd.level), snap.snd.rms, snap.snd.deltaDb, snap.snd.domFreq, snap.snd.fs,
      levelName(snap.cur.level), snap.cur.amps, snap.cur.ratio * 100, snap.cur.heatPct, snap.buzzerOn,
      (unsigned long)snap.buzzerRemS, snap.sndMuted, as.alarmeSoando, as.flap, as.servoGraus, act::ctrlName(as.ctrl),
      cloud::netName(ns.net),
      ns.auth, ns.lastHttp, (unsigned long)ns.sent, (unsigned long)ns.failed, (unsigned long)ns.queued);

  if (SERIAL_SPECTRUM) {
    printSpectrum("vib", vibAna.magnitude(), vibAna.bins(), vibAna.binHz(), s);
    if (sndHz > 0) printSpectrum("som", sndMag, SND_N / 2, sndHz, sndSpec);
  }
}
