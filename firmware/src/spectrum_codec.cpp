#include "spectrum_codec.h"

#include <cmath>
#include <cstdint>
#include <cstdio>

void encodeSpectrumHex(const float* mag, size_t bins, char* out) {
  static const char hex[] = "0123456789abcdef";
  for (size_t k = 0; k < bins; k++) {
    const float db = 20 * log10f(mag[k] > 1e-7f ? mag[k] : 1e-7f);
    const float q = (db - kSpecDb0) / kSpecStepDb;
    const uint8_t b = q < 0 ? 0 : q > 255 ? 255 : (uint8_t)(q + 0.5f);
    out[2 * k] = hex[b >> 4];
    out[2 * k + 1] = hex[b & 15];
  }
  out[2 * bins] = 0;
}

size_t spectrumJson(char* out, size_t cap, const float* mag, size_t bins, float df, const hums::Spectrum& s,
                    const char* extra) {
  int n = snprintf(out, cap, "{\"df\":%.5f,\"rms\":%.6f,\"db0\":%.0f,\"q\":%.1f,\"pk\":[", df, s.rms, kSpecDb0,
                   kSpecStepDb);
  for (int i = 0; i < s.nPeaks && n > 0 && (size_t)n < cap; i++)
    n += snprintf(out + n, cap - n, "%s[%.2f,%.6f]", i ? "," : "", s.peakFreq[i], s.peakAmp[i]);
  if (n <= 0 || (size_t)n + 2 * bins + 64 > cap) return 0;
  n += snprintf(out + n, cap - n, "],\"d\":\"");
  encodeSpectrumHex(mag, bins, out + n);
  n += 2 * bins;
  n += snprintf(out + n, cap - n, "\"%s}", extra ? extra : "");
  return (size_t)n < cap ? (size_t)n : 0;
}
