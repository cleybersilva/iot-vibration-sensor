#pragma once
#include <cstddef>
#include <cstdint>

// Buzzer passivo (piezo) com padrão de sirene de dois tons, numa tarefa própria.
// Acionado pelo operador (dashboard via Firebase) e silenciado pelo botão da placa, que tem prioridade.
namespace buzzer {

void begin();
// Toca por `seconds` (limitado a BUZZER_MAX_S). origem: "dashboard", "teste"...
void play(uint32_t seconds, const char* origem);
// Para imediatamente. motivo: "dashboard", "botao", "fim".
void stop(const char* motivo);

bool active();
uint32_t remainingS();
void origin(char* out, size_t n);  // quem acionou (ou quem parou, depois de parar)
// true enquanto toca e por BUZZER_MUTE_MIC_MS depois: o microfone não deve julgar o próprio buzzer
bool micMuted();

}  // namespace buzzer
