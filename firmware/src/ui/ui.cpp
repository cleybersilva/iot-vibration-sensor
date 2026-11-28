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


// Linha "rótulo .... valor" (valor alinhado à direita; invertido quando `alerta`).
static void linhaEstado(int y, const char* rotulo, const char* valor, bool alerta = false) {
  oled.setCursor(0, y);
  oled.print(rotulo);
  const int w = 6 * strlen(valor), x = 127 - w;
  if (alerta) oled.fillRect(x - 2, y - 1, w + 3, 9, SSD1306_WHITE);
  oled.setTextColor(alerta ? SSD1306_BLACK : SSD1306_WHITE);
  oled.setCursor(x, y);
  oled.print(valor);
  oled.setTextColor(SSD1306_WHITE);
}

// Tela única: estado da PLACA (os dados dos sensores ficam no dashboard).
static void drawStatus(const Model& m) {
  static const char* const netTxt[] = {"desligada", "SEM WI-FI", "conectando", "ok", "SEM RESPOSTA"};
  header("PLACA HUMS", m.alarmeAsa ? Level::Warning : Level::Normal, false);
  char v[24];

  if (m.net == 0) snprintf(v, sizeof v, "desligado");
  else if (m.rssi == 0) snprintf(v, sizeof v, "SEM SINAL");
  else snprintf(v, sizeof v, "ok %ddBm", m.rssi);
  linhaEstado(13, "Wi-Fi", v, m.net == 1);
  linhaEstado(22, "IP", m.ip[0] ? m.ip : "-");
  if (m.net == 3 || (m.net == 4 && m.nuvemIdadeS < 15)) snprintf(v, sizeof v, "ok (%lus)", (unsigned long)m.nuvemIdadeS);
  else snprintf(v, sizeof v, "%s %lus", netTxt[m.net < 5 ? m.net : 0], (unsigned long)m.nuvemIdadeS);
  linhaEstado(31, "Nuvem", v, m.net == 4 && m.nuvemIdadeS >= 15);

  snprintf(v, sizeof v, "%s %.0f%c", m.flap ? "ACIONADO" : "recolhido", m.servoGraus, (char)247);
  linhaEstado(40, "Flap", v, m.flap);
  linhaEstado(49, "Alarme", m.alarmeAsa ? "SOANDO" : m.buzzerOn ? "buzzer" : "mudo", m.alarmeAsa);

  // rodapé: o que o operador precisa fazer, se algo
  const char* msg = m.alarmeAsa       ? "botao = silenciar"
                    : m.ctrlPerdido   ? "dashboard ausente"
                    : m.ctrl == 0     ? "aguardando dashboard"
                    : m.buzzerOn      ? "botao = parar buzzer"
                                      : "controle: dashboard";
  oled.setCursor((128 - 6 * (int)strlen(msg)) / 2, 57);
  oled.print(msg);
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

void uiRender(const Model& m, uint32_t holdMs) {
  frame++;
  outputs(m.diag.overall);
  if (!oledOk) return;
  oled.clearDisplay();
  oled.setTextSize(1);

  if (m.vib.calibrating || m.snd.calibrating) drawCalibrating(m);
  else drawStatus(m);
  if (holdMs > 300) drawHold(holdMs);
  oled.display();
}
