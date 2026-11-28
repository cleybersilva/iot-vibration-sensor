#include "buzzer.h"

#include <Arduino.h>

#include <atomic>
#include <cstring>

#include "config.h"

namespace buzzer {
namespace {

std::atomic<uint32_t> untilMs{0};    // 0 = parado
std::atomic<uint32_t> stoppedAt{0};
std::atomic<bool> on{false};
char who[12] = "-";
portMUX_TYPE whoMux = portMUX_INITIALIZER_UNLOCKED;

void setWho(const char* s) {
  portENTER_CRITICAL(&whoMux);
  strncpy(who, s, sizeof who - 1);
  who[sizeof who - 1] = 0;
  portEXIT_CRITICAL(&whoMux);
}

void silence() {
  ledcWriteTone(PIN_BUZZER, 0);
  if (on.exchange(false)) stoppedAt = millis();
}

void task(void*) {
  bool high = false;
  for (;;) {
    const uint32_t until = untilMs;
    if (until && (int32_t)(until - millis()) > 0) {
      ledcWriteTone(PIN_BUZZER, high ? BUZZER_F2_HZ : BUZZER_F1_HZ);
      on = true;
      high = !high;
    } else {
      if (until) {  // acabou o tempo
        untilMs = 0;
        setWho("fim");
      }
      silence();
    }
    vTaskDelay(pdMS_TO_TICKS(BUZZER_STEP_MS));
  }
}

}  // namespace

void begin() {
  if (!BUZZER_ENABLED) return;
  ledcAttachChannel(PIN_BUZZER, BUZZER_F1_HZ, 8, BUZZER_LEDC_CH);
  ledcWriteTone(PIN_BUZZER, 0);
  xTaskCreatePinnedToCore(task, "buzzer", 2048, nullptr, 1, nullptr, 1);
}

void play(uint32_t seconds, const char* origem) {
  if (!BUZZER_ENABLED) return;
  if (seconds == 0) seconds = BUZZER_DEFAULT_S;
  if (seconds > BUZZER_MAX_S) seconds = BUZZER_MAX_S;
  setWho(origem);
  untilMs = millis() + seconds * 1000UL;
}

void stop(const char* motivo) {
  if (!untilMs && !on) return;
  setWho(motivo);
  untilMs = 0;
  silence();
}

bool active() { return untilMs != 0 && (int32_t)(untilMs - millis()) > 0; }

uint32_t remainingS() {
  const uint32_t u = untilMs;
  if (!u) return 0;
  const int32_t r = (int32_t)(u - millis());
  return r > 0 ? (r + 999) / 1000 : 0;
}

void origin(char* out, size_t n) {
  portENTER_CRITICAL(&whoMux);
  strncpy(out, who, n - 1);
  out[n - 1] = 0;
  portEXIT_CRITICAL(&whoMux);
}

bool micMuted() { return on || active() || (millis() - stoppedAt < BUZZER_MUTE_MIC_MS && stoppedAt != 0); }

}  // namespace buzzer
