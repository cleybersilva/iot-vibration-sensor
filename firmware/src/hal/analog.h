#pragma once
#include <Arduino.h>

// Microfone e slider ficam no ADC1 e são lidos pela mesma tarefa (o ADC não é compartilhado entre tarefas).

// Amostra n pontos do microfone a fsHz (temporização por micros, sem delay).
// Saída em fração do fundo de escala (offset DC ainda presente; o analisador remove).
// Retorna a taxa real obtida.
float micCapture(int pin, float* out, size_t n, uint32_t fsHz, float fullScaleCounts);

// Lê o slider com média de várias leituras, em mV calibrados.
int sliderReadMv(int pin);
