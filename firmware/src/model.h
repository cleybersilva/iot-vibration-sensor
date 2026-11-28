#pragma once
#include <cstdint>

#include "diagnosis.h"
#include "levels.h"

// Retrato do sistema que a interface desenha. Preenchido pelas tarefas sob o mutex de main.cpp.
constexpr int kSpecPx = 128;  // uma coluna do OLED por ponto do espectro

struct ChannelView {
  hums::Level level = hums::Level::SemRef;
  float deltaDb = 0;
  float rms = 0;
  float domFreq = 0;
  float fs = 0;  // taxa de amostragem real medida
  bool latched = false;
  char cause[24] = "";
  uint8_t spec[kSpecPx] = {};  // altura de cada coluna (0..kSpecH)
  // calibração
  bool calibrating = false;
  float calibProgress = 0;  // 0..1
  char calibMsg[22] = "";   // resultado da última calibração
};

struct CurrentView {
  hums::Level level = hums::Level::Parado;
  float amps = 0, ratio = 0, heatPct = 0;
  bool latched = false;
  char cause[24] = "";
};

struct Model {
  ChannelView vib, snd;
  CurrentView cur;
  hums::Diagnosis diag{hums::Level::SemRef, ""};
  uint32_t overruns = 0;
  uint8_t net = 0;
  bool sndMuted = false;     // detecção de som congelada (buzzer tocando)
  bool buzzerOn = false;
  bool alarmeAsa = false;    // alarme do cenário da asa soando (comandado pelo dashboard)
  bool flap = false;
  bool ctrlPerdido = false;  // dashboard parou de renovar o comando
  uint32_t buzzerRemS = 0;  // cloud::Net: 0 off, 1 sem Wi-Fi, 2 Wi-Fi, 3 Firebase ok, 4 erro
};
