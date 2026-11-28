#include "ui.h"

#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Wire.h>

#include "config.h"

using hums::Level;

// clkAfter = 400 kHz: a biblioteca voltaria o barramento para 100 kHz depois de cada
// display(), e a 100 kHz a leitura do acelerômetro não acompanha os 800 Hz.
static Adafruit_SSD1306 oled(128, 64, &Wire, -1, I2C_HZ, I2C_HZ);
static bool oledOk = false;
static uint32_t frame = 0;

// ------------------------------------------------------------------ LEDs e relé

static void rgb(uint8_t r, uint8_t g, uint8_t b) {
  ledcWrite(PIN_LED_R, (uint32_t)r * LED_BRIGHTNESS / 255);
  ledcWrite(PIN_LED_G, (uint32_t)g * LED_BRIGHTNESS / 255);
  ledcWrite(PIN_LED_B, (uint32_t)b * LED_BRIGHTNESS / 255);
}

static void outputs(Level overall) {
  const bool blink = frame & 1;
  switch (overall) {
    case Level::SemRef:   blink ? rgb(255, 255, 255) : rgb(0, 0, 0); break;
    case Level::Parado:   rgb(0, 0, 0); break;
    case Level::Normal:   rgb(0, 255, 0); break;
    case Level::Advisory: rgb(0, 0, 255); break;
    case Level::Caution:  rgb(255, 160, 0); break;
    case Level::Warning:  blink ? rgb(255, 0, 0) : rgb(0, 0, 0); break;
  }
  int lit = overall == Level::Normal ? 1 : hums::severity(overall) + (hums::severity(overall) ? 1 : 0);
  for (int i = 0; i < 4; i++) digitalWrite(PIN_BAR[i], i < lit ? HIGH : LOW);
  if (RELAY_ENABLED) {
    const bool machineOn = overall != Level::Warning;  // relé fechado = máquina ligada
    digitalWrite(PIN_RELAY, machineOn == RELAY_ACTIVE_HIGH ? HIGH : LOW);
  }
}

// ------------------------------------------------------------------ OLED

static const char* shortName(Level l) {
  switch (l) {
    case Level::SemRef:   return "S/REF";
    case Level::Parado:   return "PARADO";
    case Level::Normal:   return "NORMAL";
    case Level::Advisory: return "ADVSRY";
    case Level::Caution:  return "CAUTN";
    case Level::Warning:  return "WARN";
  }
  return "?";
}

// Faixa de título: invertida quando há alerta, piscando no WARNING.
static void header(const char* title, Level lvl, bool latched) {
  const bool alert = hums::severity(lvl) > 0;
  const bool inv = alert && !(lvl == Level::Warning && (frame & 1));
  if (inv) oled.fillRect(0, 0, 128, 10, SSD1306_WHITE);
  oled.setTextColor(inv ? SSD1306_BLACK : SSD1306_WHITE);
  oled.setCursor(1, 1);
  oled.print(title);
  char buf[16];
  snprintf(buf, sizeof buf, "%s%s", latched ? "*" : "", hums::levelName(lvl));
  oled.setCursor(127 - 6 * strlen(buf), 1);
  oled.print(buf);
  oled.setTextColor(SSD1306_WHITE);
  if (!inv) oled.drawFastHLine(0, 10, 128, SSD1306_WHITE);
}

// Linha do resumo: rótulo, nível curto (invertido se em alerta) e valor.
static void row(int y, const char* label, Level lvl, const char* value) {
  oled.setCursor(0, y);
  oled.print(label);
  const bool alert = hums::severity(lvl) > 0;
  const char* n = shortName(lvl);
  if (alert) oled.fillRect(23, y - 1, 6 * strlen(n) + 2, 9, SSD1306_WHITE);
  oled.setTextColor(alert ? SSD1306_BLACK : SSD1306_WHITE);
  oled.setCursor(24, y);
  oled.print(n);
  oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(127 - 6 * strlen(value), y);
  oled.print(value);
}

// Resumo: uma linha por sinal, linha de detalhe e o diagnóstico em destaque no rodapé.
static void drawResumo(const Model& m) {
  static const char* const net[] = {"HUMS", "HUMS -", "HUMS w", "HUMS FB", "HUMS FB!"};
  header(net[m.net < 5 ? m.net : 0], m.diag.overall, m.vib.latched || m.snd.latched || m.cur.latched);
  char v[24];

  // sem referência ainda não existe dB relativo: mostra o valor absoluto
  if (m.vib.level == Level::SemRef) snprintf(v, sizeof v, "%.3fg", m.vib.rms);
  else snprintf(v, sizeof v, "%+.1fdB", m.vib.deltaDb);
  row(13, "VIB", m.vib.level, v);
  if (m.sndMuted) snprintf(v, sizeof v, "(buzzer)");  // detecção de som pausada
  else if (m.snd.level == Level::SemRef) snprintf(v, sizeof v, "%.0fdBFS", 20 * log10f(m.snd.rms > 1e-6f ? m.snd.rms : 1e-6f));
  else snprintf(v, sizeof v, "%+.1fdB", m.snd.deltaDb);
  row(22, "SOM", m.snd.level, v);
  snprintf(v, sizeof v, "%.2fA %3.0f%%", m.cur.amps, m.cur.ratio * 100);
  row(31, "COR", m.cur.level, v);

  // detalhe: frequência e RMS da vibração, nível sonoro absoluto
  snprintf(v, sizeof v, "%.0fHz %.3fg %.0fdBFS", m.vib.domFreq, m.vib.rms,
           20 * log10f(m.snd.rms > 1e-6f ? m.snd.rms : 1e-6f));
  oled.setCursor(0, 41);
  oled.print(v);

  // diagnóstico
  const bool alert = hums::severity(m.diag.overall) > 0;
  const bool latched = m.vib.latched || m.snd.latched || m.cur.latched;
  char buz[22];
  snprintf(buz, sizeof buz, "BUZZER %lus: BOTAO", (unsigned long)m.buzzerRemS);
  const char* text = !(frame & 1)       ? (m.flap ? "FLAP ACIONADO" : m.diag.text)
                     : m.alarmeAsa       ? "ALARME ASA: BOTAO"
                     : m.buzzerOn        ? buz
                     : latched           ? "BOTAO: RECONHECER"
                     : m.ctrlPerdido     ? "SEM CONTROLADOR"
                     : m.flap            ? "FLAP ACIONADO"
                                         : m.diag.text;
  if (alert) oled.fillRect(0, 51, 128, 13, SSD1306_WHITE);
  else oled.drawRect(0, 51, 128, 13, SSD1306_WHITE);
  oled.setTextColor(alert ? SSD1306_BLACK : SSD1306_WHITE);
  oled.setCursor((128 - 6 * (int)strlen(text)) / 2, 54);
  oled.print(text);
  oled.setTextColor(SSD1306_WHITE);
}

// Espectro em barras (uma coluna por pixel), com marcações de frequência.
static void drawSpectrum(const ChannelView& c, const char* title, const char* const ticks[], int nTicks) {
  char t[22];
  snprintf(t, sizeof t, "%s %.0fHz", title, c.domFreq);
  header(t, c.level, c.latched);
  const int base = 10 + 2 + kSpecH;  // linha de base do gráfico
  for (int x = 0; x < kSpecPx; x++)
    if (c.spec[x]) oled.drawFastVLine(x, base - c.spec[x], c.spec[x], SSD1306_WHITE);
  oled.drawFastHLine(0, base, 128, SSD1306_WHITE);
  for (int i = 0; i < nTicks; i++) {
    const int x = (int)(127.0f * i / (nTicks - 1));
    oled.drawPixel(x, base + 1, SSD1306_WHITE);
    const int w = 6 * strlen(ticks[i]);
    int tx = x - w / 2;
    if (tx < 0) tx = 0;
    if (tx + w > 128) tx = 128 - w;
    oled.setCursor(tx, base + 3);
    oled.print(ticks[i]);
  }
  // valor do desvio no canto superior do gráfico
  snprintf(t, sizeof t, "%+.1fdB", c.deltaDb);
  if (c.level != Level::SemRef) {
    oled.setCursor(127 - 6 * strlen(t), 13);
    oled.print(t);
  }
}

static void bar(int y, float frac, const char* label) {
  if (frac < 0) frac = 0;
  if (frac > 1) frac = 1;
  oled.setCursor(0, y);
  oled.print(label);
  oled.drawRect(30, y, 98, 8, SSD1306_WHITE);
  oled.fillRect(31, y + 1, (int)(96 * frac), 6, SSD1306_WHITE);
}

static void drawCorrente(const Model& m) {
  header("CORRENTE", m.cur.level, m.cur.latched);
  char v[22];
  oled.setTextSize(2);
  snprintf(v, sizeof v, "%.2f A", m.cur.amps);
  oled.setCursor(0, 14);
  oled.print(v);
  oled.setTextSize(1);
  snprintf(v, sizeof v, "In=%.2fA", CUR_NOMINAL_A);
  oled.setCursor(127 - 6 * strlen(v), 14);
  oled.print(v);
  snprintf(v, sizeof v, "%.0f%%", m.cur.ratio * 100);
  oled.setCursor(127 - 6 * strlen(v), 23);
  oled.print(v);

  // barra de carga: escala até 200%, com marca na nominal
  bar(34, m.cur.ratio / 2.0f, "CARGA");
  const int xn = 31 + 96 / 2;
  oled.drawFastVLine(xn, 32, 12, SSD1306_WHITE);
  bar(46, m.cur.heatPct / 100.0f, "I2t");
  oled.setCursor(0, 56);
  oled.print(m.cur.cause);
}

static void drawCalibrating(const Model& m) {
  header("CALIBRANDO", Level::Normal, false);
  oled.setCursor(0, 14);
  oled.print("1 celular vibrando");
  oled.setCursor(0, 23);
  oled.print("ambiente em silencio");
  float p = m.vib.calibrating ? m.vib.calibProgress : 1.0f;
  if (m.snd.calibrating && m.snd.calibProgress < p) p = m.snd.calibProgress;
  oled.drawRect(0, 36, 128, 10, SSD1306_WHITE);
  oled.fillRect(2, 38, (int)(124 * p), 6, SSD1306_WHITE);
  char v[22];
  snprintf(v, sizeof v, "%d s restantes", (int)((1 - p) * CALIB_SECONDS + 0.99f));
  oled.setCursor(0, 52);
  oled.print(v);
}

static void drawHold(uint32_t holdMs) {
  // feedback de pressão longa: barra no rodapé
  const float p = (float)holdMs / LONG_PRESS_MS;
  oled.fillRect(0, 54, 128, 10, SSD1306_BLACK);
  oled.setCursor(0, 56);
  oled.print(p >= 1 ? "SOLTE p/ calibrar" : "segure p/ calibrar");
  oled.fillRect(0, 63, (int)(128 * (p > 1 ? 1 : p)), 1, SSD1306_WHITE);
}

bool uiBegin() {
  if (RELAY_ENABLED) pinMode(PIN_RELAY, OUTPUT);
  for (int p : PIN_BAR) pinMode(p, OUTPUT);
  // canais fixos (0-2, timers 0-1): o buzzer muda a frequência do timer dele sem afetar o LED
  ledcAttachChannel(PIN_LED_R, 5000, 8, 0);
  ledcAttachChannel(PIN_LED_G, 5000, 8, 1);
  ledcAttachChannel(PIN_LED_B, 5000, 8, 2);
  rgb(0, 0, 0);
  oledOk = oled.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR);
  if (oledOk) {
    oled.setTextWrap(false);
    oled.setTextColor(SSD1306_WHITE);
    oled.clearDisplay();
    oled.display();
  }
  return oledOk;
}

void uiFatal(const char* title, const char* l1, const char* l2) {
  rgb(255, 0, 0);
  if (!oledOk) return;
  oled.clearDisplay();
  oled.fillRect(0, 0, 128, 10, SSD1306_WHITE);
  oled.setTextColor(SSD1306_BLACK);
  oled.setCursor(1, 1);
  oled.print(title);
  oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(0, 20);
  oled.print(l1);
  oled.setCursor(0, 32);
  oled.print(l2);
  oled.display();
}

void uiRender(const Model& m, Screen s, uint32_t holdMs) {
  frame++;
  outputs(m.diag.overall);
  if (!oledOk) return;
  oled.clearDisplay();
  oled.setTextSize(1);

  if (m.vib.calibrating || m.snd.calibrating) {
    drawCalibrating(m);
  } else {
    switch (s) {
      case Screen::Resumo:
        drawResumo(m);
        break;
      case Screen::Vibracao: {
        static const char* const t[] = {"0", "100", "200", "300", "400"};
        drawSpectrum(m.vib, "VIB", t, 5);
        break;
      }
      case Screen::Som: {
        static const char* const t[] = {"0", "1k", "2k", "3k", "4k"};
        drawSpectrum(m.snd, "SOM", t, 5);
        break;
      }
      case Screen::Corrente:
      default:
        drawCorrente(m);
        break;
    }
  }
  if (holdMs > 300) drawHold(holdMs);
  oled.display();
}
