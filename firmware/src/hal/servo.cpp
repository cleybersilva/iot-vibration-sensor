#include "servo.h"

#include <Arduino.h>

#include <atomic>

#include "config.h"

namespace servo {
namespace {

constexpr uint32_t kFreq = 50;
constexpr uint8_t kBits = 14;
std::atomic<float> tgt{FLAP_RECOLHIDO_DEG};
std::atomic<float> pos{FLAP_RECOLHIDO_DEG};
std::atomic<uint32_t> lastMoveMs{0};

void write(float deg) {
  const float us = SERVO_MIN_US + (SERVO_MAX_US - SERVO_MIN_US) * deg / 180.0f;
  const uint32_t duty = (uint32_t)(us * kFreq * (1 << kBits) / 1e6f);
  ledcWrite(PIN_SERVO, duty);
}

void task(void*) {
  const float step = FLAP_VEL_DEG_S * 0.02f;  // por ciclo de 20 ms
  for (;;) {
    float p = pos, t = tgt;
    if (p != t) {
      p = (t > p) ? (p + step > t ? t : p + step) : (p - step < t ? t : p - step);
      pos = p;
      write(p);
      lastMoveMs = millis();
    }
    vTaskDelay(pdMS_TO_TICKS(20));
  }
}

}  // namespace

void begin() {
  ledcAttachChannel(PIN_SERVO, kFreq, kBits, SERVO_LEDC_CH);
  write(pos);
  xTaskCreatePinnedToCore(task, "servo", 2048, nullptr, 1, nullptr, 1);
}

void setTarget(float deg) { tgt = deg < 0 ? 0 : deg > 180 ? 180 : deg; }
float target() { return tgt; }
float position() { return pos; }
bool moving() { return pos != tgt; }
bool busy() { return moving() || (lastMoveMs != 0 && millis() - lastMoveMs < 1000); }

}  // namespace servo
