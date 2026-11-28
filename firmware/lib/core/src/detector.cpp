#include "detector.h"

#include <cmath>
#include <cstdio>

namespace hums {

const char* calibResultText(CalibResult r) {
  switch (r) {
    case CalibResult::Ok:       return "OK";
    case CalibResult::TooFew:   return "poucas janelas";
    case CalibResult::Stopped:  return "sinal abaixo do piso";
    case CalibResult::Unstable: return "sinal instavel";
  }
  return "?";
}

// ---------------------------------------------------------------- BaselineBuilder

void BaselineBuilder::reset(float peakTolHz) {
  tolHz_ = peakTolHz;
  n_ = 0;
  sum_ = sumSq_ = 0;
  ncl_ = 0;
  for (auto& c : cl_) c = Cluster{};
}

void BaselineBuilder::addPeak(float f, float a, float tolHz) {
  for (int i = 0; i < ncl_; i++) {
    if (std::fabs(cl_[i].f() - f) <= tolHz) {
      cl_[i].sumF += f;
      cl_[i].sumA += a;
      cl_[i].count++;
      return;
    }
  }
  if (ncl_ < kMaxClusters) {
    cl_[ncl_].sumF = f;
    cl_[ncl_].sumA = a;
    cl_[ncl_].count = 1;
    ncl_++;
  }
}

void BaselineBuilder::add(const Spectrum& s) {
  n_++;
  sum_ += s.rms;
  sumSq_ += (double)s.rms * s.rms;
  for (int i = 0; i < s.nPeaks; i++) addPeak(s.peakFreq[i], s.peakAmp[i], tolHz_);
}

CalibResult BaselineBuilder::finish(Baseline& out, float floorRms, float maxCv) const {
  if (n_ < 5) return CalibResult::TooFew;
  const double mean = sum_ / n_;
  const double var = sumSq_ / n_ - mean * mean;
  const double sd = var > 0 ? std::sqrt(var) : 0;
  if (mean < floorRms) return CalibResult::Stopped;
  if (sd / mean > maxCv) return CalibResult::Unstable;

  Baseline b;
  b.magic = kBaselineMagic;
  b.rmsMean = (float)mean;
  b.rmsStd = (float)sd;

  // Picos da referência: grupos presentes em >= 30% das janelas, mais frequentes primeiro.
  int idx[kMaxClusters], m = 0;
  for (int i = 0; i < ncl_; i++)
    if (cl_[i].count * 10 >= n_ * 3) idx[m++] = i;
  for (int i = 1; i < m; i++)
    for (int j = i; j > 0 && cl_[idx[j]].count > cl_[idx[j - 1]].count; j--) {
      int t = idx[j]; idx[j] = idx[j - 1]; idx[j - 1] = t;
    }
  b.nPeaks = m < kMaxPeaks ? m : kMaxPeaks;
  for (int i = 0; i < b.nPeaks; i++) b.peakFreq[i] = cl_[idx[i]].f();
  if (m > 0) {
    const Cluster& d = cl_[idx[0]];
    b.domFreq = d.f();
    b.domAmp = (float)(d.sumA / d.count);
  }
  out = b;
  return CalibResult::Ok;
}

// ---------------------------------------------------------------- Detector

void Detector::setBaseline(const Baseline& b) {
  base_ = b;
  level_ = b.valid() ? Level::Normal : Level::SemRef;
  upCnt_ = downCnt_ = 0;
  cautionSec_ = 0;
  latched_ = false;
  delta_ = 0;
  std::snprintf(cause_, sizeof cause_, "%s", b.valid() ? "referencia nova" : "calibrar");
}

void Detector::ack() { latched_ = false; }

Level Detector::classify(float delta, bool newPeak, float shiftDb) const {
  const float d = delta + shiftDb;  // shift > 0 equivale a baixar os limites (histerese de descida)
  if (d >= p_.warnDb) return Level::Warning;
  if (d >= p_.cauDb || newPeak) return Level::Caution;
  if (d >= p_.advDb) return Level::Advisory;
  return Level::Normal;
}

bool Detector::findNewPeak(const Spectrum& s, float* f) const {
  const float minAmp = p_.newPeakMinRel * base_.domAmp;
  for (int i = 0; i < s.nPeaks; i++) {
    if (s.peakAmp[i] < minAmp) continue;
    bool known = false;
    for (int j = 0; j < base_.nPeaks && !known; j++)
      known = std::fabs(s.peakFreq[i] - base_.peakFreq[j]) <= p_.newPeakTolHz;
    if (!known) {
      *f = s.peakFreq[i];
      return true;
    }
  }
  return false;
}

Level Detector::update(const Spectrum& s, float dtSec) {
  if (!base_.valid()) {
    level_ = Level::SemRef;
    delta_ = 0;
    return level_;
  }

  const Level prev = level_;
  const float rms = s.rms > 1e-9f ? s.rms : 1e-9f;
  delta_ = 20.0f * std::log10(rms / base_.rmsMean);
  const bool stopped = p_.useStopped && s.rms < p_.floorRms;
  float npF = 0;
  const bool np = p_.newPeak && !stopped && findNewPeak(s, &npF);

  const Level up = stopped ? Level::Parado : classify(delta_, np, 0);
  const Level down = stopped ? Level::Parado : classify(delta_, np, p_.hystDb);
  const int cur = severity(level_);

  auto setCause = [&](Level to) {
    if (to == Level::Parado) std::snprintf(cause_, sizeof cause_, "abaixo do piso");
    else if (np && to == Level::Caution) std::snprintf(cause_, sizeof cause_, "pico novo %.0fHz", npF);
    else std::snprintf(cause_, sizeof cause_, "%+.1fdB", delta_);
  };

  if (severity(up) > cur) {
    downCnt_ = 0;
    if (++upCnt_ >= p_.persistUp) {
      level_ = up;
      upCnt_ = 0;
      setCause(up);
    }
  } else if (severity(down) < cur || (cur == 0 && down != level_)) {
    upCnt_ = 0;
    if (!latched_ && ++downCnt_ >= p_.persistDown) {
      level_ = down;
      downCnt_ = 0;
      setCause(down);
    }
  } else {
    upCnt_ = downCnt_ = 0;
  }

  // escalonamento: CAUTION mantido vira WARNING
  if (level_ == Level::Caution && p_.escalateSec > 0) {
    cautionSec_ += dtSec;
    if (cautionSec_ >= p_.escalateSec) {
      level_ = Level::Warning;
      std::snprintf(cause_, sizeof cause_, "CAUTION > %.0fs", p_.escalateSec);
    }
  } else {
    cautionSec_ = 0;
  }

  // trava só ao ENTRAR em WARNING: depois do ack o alarme pode descer sozinho
  if (level_ == Level::Warning && prev != Level::Warning && p_.latchWarning) latched_ = true;
  return level_;
}

}  // namespace hums
