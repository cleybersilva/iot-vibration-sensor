#pragma once
#include <Arduino.h>
#include <Wire.h>

// Driver mínimo do MMA8452Q: ±2 g, 800 Hz, alta resolução, data-ready em INT1.
class Mma8452 {
 public:
  // Retorna false se o chip não responder ou o WHO_AM_I não for 0x2A.
  bool begin(TwoWire& w, uint8_t addr, int intPin);
  uint8_t whoAmI() const { return who_; }

  // Espera a próxima amostra (interrupção, com fallback por polling) e lê em g.
  bool read(float& x, float& y, float& z);
  // Descarta a amostra pendente e zera notificações acumuladas (início de janela).
  void sync();

  uint32_t overruns() const { return overruns_; }  // amostras sobrescritas antes da leitura
  uint32_t polled() const { return polled_; }      // leituras que não vieram por interrupção

 private:
  bool readReg(uint8_t reg, uint8_t* buf, size_t n);
  bool writeReg(uint8_t reg, uint8_t v);
  TwoWire* w_ = nullptr;
  uint8_t addr_ = 0, who_ = 0;
  int intPin_ = -1;
  uint32_t overruns_ = 0, polled_ = 0;
};
