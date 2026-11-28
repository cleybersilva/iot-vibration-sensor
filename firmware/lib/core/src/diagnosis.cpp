#include "diagnosis.h"

namespace hums {

static Level maxLevel(Level a, Level b) { return severity(b) > severity(a) ? b : a; }

Diagnosis diagnose(Level vib, Level snd, Level cur) {
  const Level worst = maxLevel(maxLevel(vib, snd), cur);
  const bool i = severity(cur) > 0, v = severity(vib) > 0, s = severity(snd) > 0;

  if (i && v) return {worst, "TRAVAMENTO/SOBRECARGA"};
  if (i && s) return {worst, "ESFORCO/ATRITO"};
  if (i) return {worst, "SOBRECORRENTE"};
  if (v && s) return {worst, "DESBALANC.+RUIDO"};
  if (v) return {worst, "DESBALANCEAMENTO"};
  if (s) return {worst, "RUIDO ANORMAL"};

  // sem alertas
  if (vib == Level::SemRef || snd == Level::SemRef) return {Level::SemRef, "CALIBRAR: botao 3s"};
  const bool motorOn = cur != Level::Parado;
  const bool vibOn = vib != Level::Parado;
  if (!motorOn && !vibOn) return {Level::Parado, "MAQUINA PARADA"};
  if (!motorOn && vibOn) return {Level::Advisory, "VIB SEM CORRENTE?"};
  if (motorOn && !vibOn) return {Level::Advisory, "CORRENTE SEM VIB?"};
  return {Level::Normal, "OPERACAO NORMAL"};
}

}  // namespace hums
