#pragma once
#include <cstdint>

#include "diagnosis.h"
#include "levels.h"

// Retrato do sistema que a interface desenha. Preenchido pelas tarefas sob o mutex de main.cpp.

struct ChannelView {
  hums::Level level = hums::Level::SemRef;
  float deltaDb = 0;
  float rms = 0;
  float domFreq = 0;
  float fs = 0;  // taxa de amostragem real medida
  bool latched = false;
  char cause[24] = "";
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
  uint8_t ctrl = 0;          // act::Ctrl: 0 nenhum, 1 ok, 2 perdido
  float servoGraus = 0;
  int8_t rssi = 0;           // 0 = sem Wi-Fi
  char ip[16] = "";
  uint32_t nuvemIdadeS = 0;  // segundos desde o último envio/consulta bem-sucedido ao Firebase
  uint32_t buzzerRemS = 0;  // cloud::Net: 0 off, 1 sem Wi-Fi, 2 Wi-Fi, 3 Firebase ok, 4 erro
};
