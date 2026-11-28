#include "spectrum.h"

#include <cmath>
#include <utility>

namespace hums {

static constexpr double kPi = 3.14159265358979323846;

void fft(float* re, float* im, size_t n) {
  // permutação bit-reversa
  for (size_t i = 1, j = 0; i < n; i++) {
    size_t bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      std::swap(re[i], re[j]);
      std::swap(im[i], im[j]);
    }
  }
  // borboletas
  for (size_t len = 2; len <= n; len <<= 1) {
    const double ang = -2.0 * kPi / len;
    const double wr = std::cos(ang), wi = std::sin(ang);
    for (size_t i = 0; i < n; i += len) {
      double cr = 1, ci = 0;
      for (size_t k = 0; k < len / 2; k++) {
        const size_t a = i + k, b = a + len / 2;
        const float tr = re[b] * (float)cr - im[b] * (float)ci;
        const float ti = re[b] * (float)ci + im[b] * (float)cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const double ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

SpectrumAnalyzer::SpectrumAnalyzer(size_t n, int nBands, float fMin, float fMax, float peakRel)
    : n_(n), nBands_(nBands > kMaxBands ? kMaxBands : nBands), fMin_(fMin), fMax_(fMax), peakRel_(peakRel) {
  re_ = new float[n];
  im_ = new float[n];
  win_ = new float[n];
  pow_ = new float[n / 2];
  mag_ = new float[n / 2];
  for (size_t i = 0; i < n; i++) win_[i] = (float)(0.5 - 0.5 * std::cos(2.0 * kPi * i / n));
  begin(1);
}

SpectrumAnalyzer::~SpectrumAnalyzer() {
  delete[] re_;
  delete[] im_;
  delete[] win_;
  delete[] pow_;
  delete[] mag_;
}

void SpectrumAnalyzer::begin(float fs) {
  fs_ = fs;
  sumSq_ = 0;
  for (size_t k = 0; k < n_ / 2; k++) pow_[k] = 0;
}

void SpectrumAnalyzer::addChannel(const float* x) {
  double mean = 0;
  for (size_t i = 0; i < n_; i++) mean += x[i];
  mean /= n_;
  for (size_t i = 0; i < n_; i++) {
    const float v = (float)(x[i] - mean);  // remove DC (gravidade / offset do microfone)
    sumSq_ += (double)v * v;
    re_[i] = v * win_[i];
    im_[i] = 0;
  }
  fft(re_, im_, n_);
  for (size_t k = 0; k < n_ / 2; k++) pow_[k] += re_[k] * re_[k] + im_[k] * im_[k];
}

void SpectrumAnalyzer::finish(Spectrum& out) {
  out = Spectrum{};
  out.rms = (float)std::sqrt(sumSq_ / n_);

  // Senoide de amplitude A com Hann: |X[k]| = A·N/4 no bin do pico → A = 4|X|/N.
  const float scale = 4.0f / n_;
  mag_[0] = 0;
  for (size_t k = 1; k < n_ / 2; k++) mag_[k] = scale * std::sqrt(pow_[k]);

  const float hz = binHz();
  size_t kMin = (size_t)std::ceil(fMin_ / hz);
  size_t kMax = (size_t)std::floor(fMax_ / hz);
  if (kMin < 2) kMin = 2;  // bins 0-1 têm resíduo do DC
  if (kMax > n_ / 2 - 2) kMax = n_ / 2 - 2;
  if (kMax <= kMin) return;

  // Bandas: RMS por faixa. Com Hann, uma senoide espalha energia 1,5·A² (em amplitude²) pelos bins.
  out.nBands = nBands_;
  const float bw = (float)(kMax - kMin + 1) / nBands_;
  for (size_t k = kMin; k <= kMax; k++) {
    int b = (int)((k - kMin) / bw);
    if (b >= nBands_) b = nBands_ - 1;
    out.bands[b] += mag_[k] * mag_[k];
  }
  for (int b = 0; b < nBands_; b++) out.bands[b] = std::sqrt(out.bands[b] / 2.0f / 1.5f);

  // Picos: máximos locais acima de peakRel·maior, com interpolação parabólica da frequência.
  float maxMag = 0;
  for (size_t k = kMin; k <= kMax; k++)
    if (mag_[k] > maxMag) maxMag = mag_[k];
  if (maxMag <= 0) return;
  const float thr = peakRel_ * maxMag;

  for (size_t k = kMin; k <= kMax; k++) {
    const float a = mag_[k - 1], b = mag_[k], c = mag_[k + 1];
    if (!(b > a && b >= c && b >= thr)) continue;
    const float den = a - 2 * b + c;
    const float d = den != 0 ? 0.5f * (a - c) / den : 0;
    const float f = (k + d) * hz;
    const float amp = b - 0.25f * (a - c) * d;

    // inserção ordenada (maior amplitude primeiro), mantém os kMaxPeaks maiores
    int pos = out.nPeaks;
    while (pos > 0 && out.peakAmp[pos - 1] < amp) pos--;
    if (pos >= kMaxPeaks) continue;
    const int last = out.nPeaks < kMaxPeaks ? out.nPeaks : kMaxPeaks - 1;
    for (int i = last; i > pos; i--) {
      out.peakFreq[i] = out.peakFreq[i - 1];
      out.peakAmp[i] = out.peakAmp[i - 1];
    }
    out.peakFreq[pos] = f;
    out.peakAmp[pos] = amp;
    if (out.nPeaks < kMaxPeaks) out.nPeaks++;
  }
  if (out.nPeaks > 0) {
    out.domFreq = out.peakFreq[0];
    out.domAmp = out.peakAmp[0];
  }
}

}  // namespace hums
