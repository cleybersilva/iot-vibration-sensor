// Testes do núcleo (REQUISITOS §8.1). Rodam no PC: pio test -e native
#include <unity.h>

#include <cmath>
#include <random>
#include <vector>

#include "current.h"
#include "detector.h"
#include "diagnosis.h"
#include "spectrum.h"

using namespace hums;

static constexpr float kFs = 800.0f;
static constexpr size_t kN = 512;
static constexpr double kPi = 3.14159265358979323846;

// Sinal sintético: soma de senoides + DC + ruído gaussiano
static std::vector<float> synth(std::initializer_list<std::pair<float, float>> tones, float noise = 0,
                                float dc = 1.0f, unsigned seed = 1) {
  std::mt19937 rng(seed);
  std::normal_distribution<float> g(0, noise > 0 ? noise : 1);
  std::vector<float> x(kN);
  for (size_t i = 0; i < kN; i++) {
    double v = dc;
    for (auto& t : tones) v += t.second * std::sin(2 * kPi * t.first * i / kFs);
    if (noise > 0) v += g(rng);
    x[i] = (float)v;
  }
  return x;
}

static Spectrum analyze(const std::vector<float>& x) {
  SpectrumAnalyzer a(kN, 8, 5, 395, 0.2f);
  a.begin(kFs);
  a.addChannel(x.data());
  Spectrum s;
  a.finish(s);
  return s;
}

void test_fft_single_peak() {
  Spectrum s = analyze(synth({{180.0f, 0.1f}}));
  TEST_ASSERT_GREATER_OR_EQUAL(1, s.nPeaks);
  TEST_ASSERT_FLOAT_WITHIN(800.0f / 512, 180.0f, s.domFreq);
  TEST_ASSERT_FLOAT_WITHIN(0.015f, 0.1f, s.domAmp);  // erro de "scalloping" da Hann < 15%
}

void test_fft_two_peaks() {
  Spectrum s = analyze(synth({{180.0f, 0.1f}, {195.0f, 0.08f}}));
  TEST_ASSERT_GREATER_OR_EQUAL(2, s.nPeaks);
  float f0 = s.peakFreq[0], f1 = s.peakFreq[1];
  TEST_ASSERT_FLOAT_WITHIN(2.0f, 180.0f, f0);
  TEST_ASSERT_FLOAT_WITHIN(2.0f, 195.0f, f1);
}

void test_rms_removes_dc() {
  Spectrum s = analyze(synth({{100.0f, 0.2f}}, 0, 1.0f));  // 1 g de gravidade
  TEST_ASSERT_FLOAT_WITHIN(0.002f, 0.2f / std::sqrt(2.0f), s.rms);
}

void test_bands_energy() {
  Spectrum s = analyze(synth({{100.0f, 0.2f}}));
  double tot = 0;
  for (int b = 0; b < s.nBands; b++) tot += s.bands[b] * s.bands[b];
  TEST_ASSERT_FLOAT_WITHIN(0.01f, 0.2f / std::sqrt(2.0f), (float)std::sqrt(tot));
}

void test_vector_rms_three_axes() {
  SpectrumAnalyzer a(kN, 8, 5, 395, 0.2f);
  a.begin(kFs);
  auto x = synth({{150, 0.1f}}), y = synth({{150, 0.1f}}), z = synth({{150, 0.1f}});
  a.addChannel(x.data());
  a.addChannel(y.data());
  a.addChannel(z.data());
  Spectrum s;
  a.finish(s);
  TEST_ASSERT_FLOAT_WITHIN(0.003f, 0.1f / std::sqrt(2.0f) * std::sqrt(3.0f), s.rms);
}

// ---------------------------------------------------------------- referência e detector

static Baseline makeBaseline(float amp = 0.1f, float f = 180) {
  BaselineBuilder b;
  b.reset(8);
  for (unsigned i = 0; i < 20; i++) b.add(analyze(synth({{f, amp}}, 0.005f, 1, i + 1)));
  Baseline out;
  TEST_ASSERT_EQUAL(CalibResult::Ok, b.finish(out, 0.005f, 0.25f));
  return out;
}

static DetectorParams vibParams() {
  DetectorParams p;
  p.floorRms = 0.01f;
  p.newPeak = true;
  p.escalateSec = 30;
  return p;
}

void test_baseline() {
  Baseline b = makeBaseline();
  TEST_ASSERT_TRUE(b.valid());
  TEST_ASSERT_FLOAT_WITHIN(0.005f, 0.0707f, b.rmsMean);
  TEST_ASSERT_FLOAT_WITHIN(2.0f, 180.0f, b.domFreq);
}

void test_baseline_rejects_stopped() {
  BaselineBuilder b;
  b.reset();
  for (unsigned i = 0; i < 20; i++) b.add(analyze(synth({}, 0.001f, 1, i + 1)));
  Baseline out;
  TEST_ASSERT_EQUAL(CalibResult::Stopped, b.finish(out, 0.005f, 0.25f));
}

void test_baseline_rejects_unstable() {
  BaselineBuilder b;
  b.reset();
  for (unsigned i = 0; i < 20; i++) b.add(analyze(synth({{180, i % 2 ? 0.02f : 0.2f}}, 0.001f, 1, i + 1)));
  Baseline out;
  TEST_ASSERT_EQUAL(CalibResult::Unstable, b.finish(out, 0.005f, 0.25f));
}

void test_detector_normal_stays_normal() {
  Detector d(vibParams());
  d.setBaseline(makeBaseline());
  for (unsigned i = 0; i < 50; i++) d.update(analyze(synth({{180, 0.1f}}, 0.005f, 1, 100 + i)), 0.64f);
  TEST_ASSERT_EQUAL(Level::Normal, d.level());
}

void test_detector_two_phones_caution() {
  Detector d(vibParams());
  d.setBaseline(makeBaseline());
  for (unsigned i = 0; i < 5; i++) d.update(analyze(synth({{180, 0.1f}, {205, 0.1f}}, 0.005f, 1, i)), 0.64f);
  TEST_ASSERT_GREATER_OR_EQUAL(2, severity(d.level()));
}

void test_detector_persistence() {
  DetectorParams p = vibParams();
  p.newPeak = false;
  Detector d(p);
  d.setBaseline(makeBaseline());
  d.update(analyze(synth({{180, 0.3f}})), 0.64f);  // +9,5 dB numa única janela (esbarrão)
  d.update(analyze(synth({{180, 0.1f}})), 0.64f);
  TEST_ASSERT_EQUAL(Level::Normal, d.level());
}

void test_detector_hysteresis() {
  DetectorParams p = vibParams();
  p.newPeak = false;
  Detector d(p);
  d.setBaseline(makeBaseline());
  // sobe para ADVISORY com +2 dB
  for (int i = 0; i < 4; i++) d.update(analyze(synth({{180, 0.1f * 1.259f}})), 0.64f);
  TEST_ASSERT_EQUAL(Level::Advisory, d.level());
  // oscila em +1,2 dB (abaixo de 1,5 mas acima de 1,5 − 1): não pode descer
  for (int i = 0; i < 10; i++) d.update(analyze(synth({{180, 0.1f * 1.148f}})), 0.64f);
  TEST_ASSERT_EQUAL(Level::Advisory, d.level());
}

void test_detector_latch_and_ack() {
  DetectorParams p = vibParams();
  p.newPeak = false;
  Detector d(p);
  d.setBaseline(makeBaseline());
  for (int i = 0; i < 4; i++) d.update(analyze(synth({{180, 0.25f}})), 0.64f);  // +8 dB
  TEST_ASSERT_EQUAL(Level::Warning, d.level());
  for (int i = 0; i < 10; i++) d.update(analyze(synth({{180, 0.1f}})), 0.64f);
  TEST_ASSERT_EQUAL(Level::Warning, d.level());
  d.ack();
  for (int i = 0; i < 4; i++) d.update(analyze(synth({{180, 0.1f}})), 0.64f);
  TEST_ASSERT_EQUAL(Level::Normal, d.level());
}

void test_detector_escalation() {
  DetectorParams p = vibParams();
  p.newPeak = false;
  p.escalateSec = 5;
  Detector d(p);
  d.setBaseline(makeBaseline());
  for (int i = 0; i < 15; i++) d.update(analyze(synth({{180, 0.1f * 1.4f}})), 0.64f);  // +2,9 dB
  TEST_ASSERT_EQUAL(Level::Warning, d.level());
}

void test_detector_stopped() {
  Detector d(vibParams());
  d.setBaseline(makeBaseline());
  for (int i = 0; i < 5; i++) d.update(analyze(synth({}, 0.001f, 1, i + 1)), 0.64f);
  TEST_ASSERT_EQUAL(Level::Parado, d.level());
}

// ---------------------------------------------------------------- corrente

static Level runCurrent(CurrentMonitor& m, float amps, float seconds, float dt = 0.1f) {
  for (float t = 0; t < seconds; t += dt) m.update(amps, dt);
  return m.level();
}

void test_current_levels() {
  CurrentMonitor m;  // In = 0,5 A
  TEST_ASSERT_EQUAL(Level::Parado, runCurrent(m, 0.0f, 1));
  TEST_ASSERT_EQUAL(Level::Normal, runCurrent(m, 0.45f, 1));
  TEST_ASSERT_EQUAL(Level::Advisory, runCurrent(m, 0.55f, 1));
  TEST_ASSERT_EQUAL(Level::Caution, runCurrent(m, 0.65f, 1));
}

void test_current_thermal_inverse_time() {
  CurrentMonitor a, b;
  float tA = 0, tB = 0;
  while (a.level() != Level::Warning && tA < 120) { a.update(0.75f, 0.1f); tA += 0.1f; }  // 150%
  while (b.level() != Level::Warning && tB < 120) { b.update(0.60f, 0.1f); tB += 0.1f; }  // 120%
  TEST_ASSERT_FLOAT_WITHIN(1.0f, 8.0f, tA);
  TEST_ASSERT_TRUE(tB > 2 * tA);
  TEST_ASSERT_EQUAL_STRING("termico I2t", a.cause());
}

void test_current_instantaneous() {
  CurrentMonitor m;
  runCurrent(m, 0.5f, 1);
  m.update(0.95f, 0.1f);  // 190%
  TEST_ASSERT_EQUAL(Level::Warning, m.level());
  TEST_ASSERT_EQUAL_STRING("instantaneo", m.cause());
}

void test_current_latch() {
  CurrentMonitor m;
  runCurrent(m, 0.95f, 0.5f);
  TEST_ASSERT_EQUAL(Level::Warning, runCurrent(m, 0.5f, 5));
  m.ack();
  TEST_ASSERT_EQUAL(Level::Normal, runCurrent(m, 0.45f, 2));  // 90%: abaixo da banda de histerese
}

// ---------------------------------------------------------------- diagnóstico

void test_diagnosis_matrix() {
  TEST_ASSERT_EQUAL_STRING("TRAVAMENTO/SOBRECARGA", diagnose(Level::Caution, Level::Normal, Level::Caution).text);
  TEST_ASSERT_EQUAL_STRING("SOBRECORRENTE", diagnose(Level::Normal, Level::Normal, Level::Advisory).text);
  TEST_ASSERT_EQUAL_STRING("DESBALANCEAMENTO", diagnose(Level::Caution, Level::Normal, Level::Normal).text);
  TEST_ASSERT_EQUAL_STRING("RUIDO ANORMAL", diagnose(Level::Normal, Level::Advisory, Level::Normal).text);
  TEST_ASSERT_EQUAL(Level::Warning, diagnose(Level::Advisory, Level::Warning, Level::Normal).overall);
  TEST_ASSERT_EQUAL(Level::Normal, diagnose(Level::Normal, Level::Normal, Level::Normal).overall);
  TEST_ASSERT_EQUAL(Level::Parado, diagnose(Level::Parado, Level::Normal, Level::Parado).overall);
  TEST_ASSERT_EQUAL(Level::Advisory, diagnose(Level::Normal, Level::Normal, Level::Parado).overall);
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_fft_single_peak);
  RUN_TEST(test_fft_two_peaks);
  RUN_TEST(test_rms_removes_dc);
  RUN_TEST(test_bands_energy);
  RUN_TEST(test_vector_rms_three_axes);
  RUN_TEST(test_baseline);
  RUN_TEST(test_baseline_rejects_stopped);
  RUN_TEST(test_baseline_rejects_unstable);
  RUN_TEST(test_detector_normal_stays_normal);
  RUN_TEST(test_detector_two_phones_caution);
  RUN_TEST(test_detector_persistence);
  RUN_TEST(test_detector_hysteresis);
  RUN_TEST(test_detector_latch_and_ack);
  RUN_TEST(test_detector_escalation);
  RUN_TEST(test_detector_stopped);
  RUN_TEST(test_current_levels);
  RUN_TEST(test_current_thermal_inverse_time);
  RUN_TEST(test_current_instantaneous);
  RUN_TEST(test_current_latch);
  RUN_TEST(test_diagnosis_matrix);
  return UNITY_END();
}
