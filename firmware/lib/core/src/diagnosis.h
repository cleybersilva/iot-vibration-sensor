#pragma once
#include "levels.h"

namespace hums {

struct Diagnosis {
  Level overall;     // nível geral mostrado no topo do display
  const char* text;  // diagnóstico provável, até 21 caracteres (largura do OLED)
};

// Cruza os três sinais (matriz de diagnóstico):
//   corrente + vibração     → travamento / sobrecarga mecânica
//   corrente + ruído        → esforço / atrito
//   só corrente             → falha elétrica ou excesso de carga
//   vibração (+ ruído)      → desbalanceamento
//   só ruído                → ruído anormal (rolamento, atrito, externo)
// Sem alertas, ainda checa a coerência: vibração sem corrente (ou o contrário) indica
// falha de sensor ou de acoplamento e vira ADVISORY.
Diagnosis diagnose(Level vib, Level snd, Level cur);

}  // namespace hums
