#pragma once
#include <cstddef>

namespace hums {

constexpr int kMaxPeaks = 4;
constexpr int kMaxBands = 8;

// Resultado do processamento de uma janela.
// Amplitudes na unidade do sinal de entrada (g para vibração, fração do fundo de escala para som).
struct Spectrum {
  float rms = 0;       // RMS sem DC; com vários canais, RMS do vetor resultante
  float domFreq = 0;   // frequência do maior pico (Hz)
  float domAmp = 0;    // amplitude desse pico (amplitude de senoide equivalente)
  int nBands = 0;
  float bands[kMaxBands] = {};  // RMS por banda
  int nPeaks = 0;               // picos ordenados por amplitude, maior primeiro
  float peakFreq[kMaxPeaks] = {};
  float peakAmp[kMaxPeaks] = {};
};

// FFT radix-2 in-place. n precisa ser potência de 2.
void fft(float* re, float* im, size_t n);

// Janela de Hann + FFT + extração de métricas.
// Uso: begin(fs) → addChannel(x) para cada eixo → finish(out).
// Com vários canais, os espectros de potência são somados (energia total do vetor).
class SpectrumAnalyzer {
 public:
  // fMin/fMax limitam a busca de picos e as bandas; peakRel = pico mínimo relativo ao maior.
  SpectrumAnalyzer(size_t n, int nBands, float fMin, float fMax, float peakRel);
  ~SpectrumAnalyzer();
  SpectrumAnalyzer(const SpectrumAnalyzer&) = delete;
  SpectrumAnalyzer& operator=(const SpectrumAnalyzer&) = delete;

  void begin(float fs);
  void addChannel(const float* x);
  void finish(Spectrum& out);

  size_t size() const { return n_; }
  size_t bins() const { return n_ / 2; }
  float binHz() const { return fs_ / n_; }
  // Amplitude por bin (válido após finish), bins() valores.
  const float* magnitude() const { return mag_; }

 private:
  size_t n_;
  int nBands_;
  float fMin_, fMax_, peakRel_;
  float fs_ = 1;
  float *re_, *im_, *win_, *pow_, *mag_;
  double sumSq_ = 0;
};

}  // namespace hums
