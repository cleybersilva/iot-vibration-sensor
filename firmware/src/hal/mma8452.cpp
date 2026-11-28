#include "mma8452.h"

namespace {
constexpr uint8_t REG_STATUS = 0x00;
constexpr uint8_t REG_WHO_AM_I = 0x0D;
constexpr uint8_t REG_XYZ_DATA_CFG = 0x0E;
constexpr uint8_t REG_CTRL1 = 0x2A;
constexpr uint8_t REG_CTRL2 = 0x2B;
constexpr uint8_t REG_CTRL3 = 0x2C;
constexpr uint8_t REG_CTRL4 = 0x2D;
constexpr uint8_t REG_CTRL5 = 0x2E;

TaskHandle_t waiter = nullptr;

void IRAM_ATTR onDataReady() {
  BaseType_t woke = pdFALSE;
  if (waiter) vTaskNotifyGiveFromISR(waiter, &woke);
  if (woke) portYIELD_FROM_ISR();
}
}  // namespace

bool Mma8452::readReg(uint8_t reg, uint8_t* buf, size_t n) {
  w_->beginTransmission(addr_);
  w_->write(reg);
  if (w_->endTransmission(false) != 0) return false;
  if (w_->requestFrom(addr_, (uint8_t)n) != n) return false;
  for (size_t i = 0; i < n; i++) buf[i] = w_->read();
  return true;
}

bool Mma8452::writeReg(uint8_t reg, uint8_t v) {
  w_->beginTransmission(addr_);
  w_->write(reg);
  w_->write(v);
  return w_->endTransmission() == 0;
}

bool Mma8452::begin(TwoWire& w, uint8_t addr, int intPin) {
  w_ = &w;
  addr_ = addr;
  if (!readReg(REG_WHO_AM_I, &who_, 1) || who_ != 0x2A) return false;

  bool ok = writeReg(REG_CTRL1, 0x00);  // standby para configurar
  ok &= writeReg(REG_XYZ_DATA_CFG, 0x00);  // ±2 g (1024 contagens/g)
  ok &= writeReg(REG_CTRL2, 0x02);         // MODS = alta resolução (menos ruído)
  ok &= writeReg(REG_CTRL3, 0x00);         // INT push-pull, ativo em nível baixo
  ok &= writeReg(REG_CTRL4, 0x01);         // habilita interrupção data-ready
  ok &= writeReg(REG_CTRL5, 0x01);         // data-ready → INT1
  ok &= writeReg(REG_CTRL1, 0x05);         // ODR 800 Hz, LNOISE, ACTIVE
  if (!ok) return false;

  intPin_ = intPin;
  waiter = xTaskGetCurrentTaskHandle();
  pinMode(intPin, INPUT);  // D34 só tem entrada; a saída do MMA é push-pull
  attachInterrupt(digitalPinToInterrupt(intPin), onDataReady, FALLING);
  return true;
}

void Mma8452::sync() {
  // Nesta ordem: zerar as notificações ANTES de ler. Ao contrário, uma amostra que chegasse
  // entre a leitura e o zerar teria a borda apagada, e a INT1 ficaria presa em nível baixo.
  ulTaskNotifyTake(pdTRUE, 0);
  uint8_t b[7];
  readReg(REG_STATUS, b, 7);  // lê os dados → libera a linha INT1
}

bool Mma8452::read(float& x, float& y, float& z) {
  uint8_t b[7];
  if (digitalRead(intPin_) == LOW) {
    // Linha já em nível baixo = dado pronto. Acontece quando a amostra seguinte fica pronta durante a
    // leitura da anterior: a INT1 nem chega a subir, não há borda e a notificação nunca viria.
    ulTaskNotifyTake(pdTRUE, 0);
  } else if (ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(4)) == 0) {
    // Sem interrupção (linha presa ou não ligada): espera ZYXDR por polling.
    polled_++;
    const uint32_t t0 = micros();
    do {
      if (!readReg(REG_STATUS, b, 1)) return false;
    } while (!(b[0] & 0x08) && micros() - t0 < 5000);
  }
  if (!readReg(REG_STATUS, b, 7)) return false;
  if (b[0] & 0x80) overruns_++;  // ZYXOW: amostra nova chegou antes de lermos a anterior
  auto conv = [](uint8_t msb, uint8_t lsb) {
    return (float)((int16_t)((msb << 8) | lsb) >> 4) / 1024.0f;  // 12 bits, alinhado à esquerda
  };
  x = conv(b[1], b[2]);
  y = conv(b[3], b[4]);
  z = conv(b[5], b[6]);
  return true;
}
