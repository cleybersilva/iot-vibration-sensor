#pragma once
#include "model.h"

constexpr int kSpecH = 40;  // altura do gráfico de espectro em pixels

enum class Screen : uint8_t { Resumo, Vibracao, Som, Corrente, Count };

bool uiBegin();  // OLED + LED RGB + bar graph + relé. Chamar depois de Wire.begin().
void uiFatal(const char* title, const char* l1, const char* l2);
// Desenha a tela e atualiza LEDs e relé. holdMs = tempo que o botão está pressionado (0 = solto).
void uiRender(const Model& m, Screen s, uint32_t holdMs);
