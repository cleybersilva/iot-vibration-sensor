#include "analog.h"

float micCapture(int pin, float* out, size_t n, uint32_t fsHz, float fullScaleCounts) {
  const uint32_t period = 1000000UL / fsHz;
  const uint32_t t0 = micros();
  for (size_t i = 0; i < n; i++) {
    const uint32_t due = t0 + i * period;
    while ((int32_t)(micros() - due) < 0) {
    }
    out[i] = analogRead(pin) / fullScaleCounts;
  }
  const uint32_t dt = micros() - t0;
  return dt > 0 ? (float)(n - 1) * 1e6f / dt : (float)fsHz;  // n-1 intervalos entre a 1a e a última
}

int sliderReadMv(int pin) {
  uint32_t s = 0;
  for (int i = 0; i < 16; i++) s += analogReadMilliVolts(pin);
  return (int)(s / 16);
}
