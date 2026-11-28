#include "actuators.h"

#include <Arduino.h>

#include <cstring>

#include "config.h"
#include "hal/buzzer.h"
#include "hal/servo.h"

namespace act {
namespace {

portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;
State st;
char lastTs[24] = "";
uint32_t lastRenewMs = 0;

bool buzzerIsAlarm() {
  char o[12];
  buzzer::origin(o, sizeof o);
  return buzzer::active() && strcmp(o, "alarme") == 0;
}

}  // namespace

void begin() { servo::setTarget(FLAP_RECOLHIDO_DEG); }

bool command(bool alarme, bool flap, const char* tsRaw, const char* origem, const char* fluxo) {
  bool changed = false;
  portENTER_CRITICAL(&mux);
  if (strncmp(tsRaw, lastTs, sizeof lastTs - 1) != 0) {  // dashboard renovou: comando válido
    strncpy(lastTs, tsRaw, sizeof lastTs - 1);
    lastRenewMs = millis();
    changed = alarme != st.alarmeDesejado || flap != st.flap || st.ctrl != Ctrl::Ok;
    if (!alarme) st.silenciado = false;  // o próximo alarme volta a soar
    st.alarmeDesejado = alarme;
    st.flap = flap;
    st.ctrl = Ctrl::Ok;
    strncpy(st.origem, origem, sizeof st.origem - 1);
    strncpy(st.fluxo, fluxo, sizeof st.fluxo - 1);
  }
  portEXIT_CRITICAL(&mux);
  return changed;
}

void tick() {
  portENTER_CRITICAL(&mux);
  if (st.ctrl == Ctrl::Ok && millis() - lastRenewMs > ACT_LEASE_S * 1000UL) {
    st.ctrl = Ctrl::Perdido;  // dashboard sumiu: desliga tudo (demonstração)
    st.alarmeDesejado = false;
    st.flap = false;
    st.silenciado = false;
  }
  const bool soar = st.alarmeDesejado && !st.silenciado;
  const bool flap = st.flap;
  portEXIT_CRITICAL(&mux);

  servo::setTarget(flap ? FLAP_ACIONADO_DEG : FLAP_RECOLHIDO_DEG);
  if (soar) buzzer::play(3, "alarme");  // renovado a cada tick: soa contínuo enquanto pedido
  else if (buzzerIsAlarm()) buzzer::stop("alarme off");

  portENTER_CRITICAL(&mux);
  st.alarmeSoando = soar;
  st.servoGraus = servo::position();
  portEXIT_CRITICAL(&mux);
}

bool buttonSilence() {
  portENTER_CRITICAL(&mux);
  const bool agir = st.alarmeDesejado && !st.silenciado;
  if (agir) st.silenciado = true;
  portEXIT_CRITICAL(&mux);
  if (agir) buzzer::stop("botao");
  return agir;
}

State state() {
  portENTER_CRITICAL(&mux);
  State s = st;
  portEXIT_CRITICAL(&mux);
  return s;
}

const char* ctrlName(Ctrl c) {
  switch (c) {
    case Ctrl::Nenhum: return "nenhum";
    case Ctrl::Ok: return "ok";
    case Ctrl::Perdido: return "perdido";
  }
  return "?";
}

}  // namespace act
