#pragma once
#include <cstdint>

#include "detector.h"
#include "model.h"
#include "spectrum.h"
#include "config.h"

// Envio para o Firebase Realtime Database (REST sobre HTTPS), numa tarefa própria.
// Nunca bloqueia a aquisição: o loop só copia dados para cá (publishFrame/pushEvent) e segue.
// Sem rede, tudo continua funcionando localmente; eventos ficam numa fila limitada.
// Árvore de dados e formatos: ../docs/firebase-dashboard.md
namespace cloud {

struct Frame {
  Model m;
  hums::Spectrum vib, snd;
  float vibMag[VIB_N / 2];
  float sndMag[SND_N / 2];
  float vibDf = 0, sndDf = 0;
  float vibFs = 0;
};

struct Event {
  uint32_t upMs;
  char canal[8];  // "vib", "som", "cor", "geral", "calib", "boot"
  char de[10], para[10];
  char causa[24];
  float valor;
};

enum class Net : uint8_t { Off, NoWifi, Wifi, Ok, Error };

struct Status {
  Net net = Net::Off;
  int rssi = 0;
  int lastHttp = 0;
  uint32_t sent = 0, failed = 0, dropped = 0, queued = 0;
  char auth[8] = "-";  // "anon", "aberto" (sem token: só funciona com regras abertas) ou "-"
  uint32_t lastOkAgeS = 0;  // segundos desde o último envio/consulta bem-sucedido
  char ip[16] = "";
};

void begin();  // chamar no setup; sem WIFI_SSID a nuvem fica desligada
void publishFrame(const Frame& f);
void pushEvent(const Event& e);
void publishBaseline(const char* canal, const hums::Baseline& b);
Status status();
const char* deviceId();
const char* netName(Net n);

}  // namespace cloud
