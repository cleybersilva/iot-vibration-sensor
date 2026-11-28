#pragma once
#include "model.h"

bool uiBegin();  // OLED + LED RGB + bar graph + relé. Chamar depois de Wire.begin().
void uiFatal(const char* title, const char* l1, const char* l2);
// Tela única de estado da placa (os dados dos sensores ficam no dashboard) + LEDs.
// holdMs = tempo que o botão está pressionado (0 = solto).
void uiRender(const Model& m, uint32_t holdMs);
