#pragma once
#include <cstddef>

#include "spectrum.h"

// Codificação compacta do espectro, igual na serial e no Firebase:
//   cada bin vira 1 byte = (dB + 120) * 2  → passo de 0,5 dB, faixa -120..+7,5 dB, em hexadecimal.
//   dB relativo a 1 g (vibração) ou ao fundo de escala do ADC (som).
// Decodificar: dB = byte / 2 - 120;  frequência do bin k = k * df.
constexpr float kSpecDb0 = -120.0f;
constexpr float kSpecStepDb = 0.5f;

// Escreve 2*bins caracteres hex + '\0' em out (precisa de 2*bins+1 bytes).
void encodeSpectrumHex(const float* mag, size_t bins, char* out);

// JSON completo de um espectro: {"df":..,"rms":..,"db0":..,"q":..,"pk":[[f,a],..],"d":"hex"<extra>}
// extra é inserido antes do '}' final (ex.: ",\"spec\":\"vib\""). Retorna o tamanho, ou 0 se não couber.
size_t spectrumJson(char* out, size_t cap, const float* mag, size_t bins, float df, const hums::Spectrum& s,
                    const char* extra);
