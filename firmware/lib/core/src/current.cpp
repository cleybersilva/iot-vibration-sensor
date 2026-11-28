#include "current.h"

#include <cstdio>

namespace hums {

Level CurrentMonitor::classify(float r, bool tripped) const {
  if (r < p_.stopRatio) return Level::Parado;
  if (r >= p_.instRatio || tripped) return Level::Warning;
  if (r > p_.cauRatio) return Level::Caution;
  if (r > p_.advRatio) return Level::Advisory;
  return Level::Normal;
}

Level CurrentMonitor::update(float amps, float dtSec) {
  const Level prev = level_;
  amps_ = amps;
  ratio_ = p_.nominalA > 0 ? amps / p_.nominalA : 0;

  if (ratio_ > 1.0f) heat_ += (ratio_ * ratio_ - 1.0f) * dtSec;
  else heat_ -= p_.coolRate * dtSec;
  if (heat_ < 0) heat_ = 0;
  if (heat_ > 1.2f * p_.heatLimit) heat_ = 1.2f * p_.heatLimit;
  const bool tripped = heat_ >= p_.heatLimit;

  const Level up = classify(ratio_, tripped);
  // histerese: para descer, a corrente tem que ficar hystRatio abaixo do limite
  const Level down = classify(ratio_ + p_.hystRatio, tripped);
  const int cur = severity(level_);

  auto setCause = [&](Level to) {
    if (to == Level::Warning)
      std::snprintf(cause_, sizeof cause_, "%s", ratio_ >= p_.instRatio ? "instantaneo" : "termico I2t");
    else if (to == Level::Parado) std::snprintf(cause_, sizeof cause_, "desligado");
    else std::snprintf(cause_, sizeof cause_, "%.0f%% In", ratio_ * 100);
  };

  if (severity(up) > cur) {
    downSec_ = 0;
    upSec_ += dtSec;
    // o desarme instantâneo não espera a persistência inteira
    const float need = (up == Level::Warning && ratio_ >= p_.instRatio) ? 0 : p_.persistSec;
    if (upSec_ >= need) {
      level_ = up;
      upSec_ = 0;
      setCause(up);
    }
  } else if (severity(down) < cur || (cur == 0 && down != level_)) {
    upSec_ = 0;
    downSec_ += dtSec;
    if (!latched_ && downSec_ >= p_.persistSec) {
      level_ = down;
      downSec_ = 0;
      setCause(down);
    }
  } else {
    upSec_ = downSec_ = 0;
  }

  // trava só ao ENTRAR em WARNING: depois do ack o alarme pode descer sozinho
  if (level_ == Level::Warning && prev != Level::Warning && p_.latchWarning) latched_ = true;
  return level_;
}

}  // namespace hums
