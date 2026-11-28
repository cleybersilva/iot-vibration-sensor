#pragma once
#include "levels.h"

namespace hums {

// Proteção de sobrecorrente no estilo de um relé térmico de motor.
//   I/In > advRatio            → ADVISORY
//   I/In > cauRatio            → CAUTION
//   I/In >= instRatio          → WARNING imediato (rotor travado / curto)
//   aquecimento I²t >= limite  → WARNING térmico (sobrecarga mantida)
// O aquecimento acumula ((I/In)² − 1)·dt acima da nominal e esfria a coolRate por segundo abaixo dela,
// por isso 110% leva muito mais tempo para desarmar que 150% (curva de tempo inverso).
struct CurrentParams {
  float nominalA = 0.5f;
  float stopRatio = 0.05f;  // abaixo disso o motor está desligado
  float advRatio = 1.00f;
  float cauRatio = 1.20f;
  float instRatio = 1.80f;
  float hystRatio = 0.03f;
  float persistSec = 0.5f;
  float heatLimit = 10.0f;  // em (pu² − 1)·s; a 150% desarma em ~8 s, a 120% em ~23 s
  float coolRate = 0.5f;
  bool latchWarning = true;
};

class CurrentMonitor {
 public:
  explicit CurrentMonitor(const CurrentParams& p = CurrentParams{}) : p_(p) {}

  Level update(float amps, float dtSec);
  void ack() { latched_ = false; }

  Level level() const { return level_; }
  float amps() const { return amps_; }
  float ratio() const { return ratio_; }
  float heatPct() const { return 100.0f * heat_ / p_.heatLimit; }
  bool latched() const { return latched_; }
  const char* cause() const { return cause_; }
  const CurrentParams& params() const { return p_; }

 private:
  Level classify(float r, bool tripped) const;

  CurrentParams p_;
  Level level_ = Level::Parado;
  float amps_ = 0, ratio_ = 0, heat_ = 0;
  float upSec_ = 0, downSec_ = 0;
  bool latched_ = false;
  char cause_[24] = "";
};

}  // namespace hums
