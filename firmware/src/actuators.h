#pragma once
#include <cstddef>
#include <cstdint>

// Atuadores do cenário da asa: alarme (buzzer) e flap (servo), comandados pelo dashboard.
// A lógica (faixa dos 2 min, laminar/turbulento, XOR com o flap) roda no DASHBOARD; a placa obedece.
// O dashboard grava em cmd/atuadores o estado desejado e renova o "ts" a cada ~5 s. Sem renovação por
// ACT_LEASE_S, a placa considera o controlador perdido: desliga o alarme e recolhe o flap.
namespace act {

enum class Ctrl : uint8_t { Nenhum, Ok, Perdido };

struct State {
  bool alarmeDesejado = false;
  bool alarmeSoando = false;   // o buzzer está tocando por causa do alarme
  bool silenciado = false;     // alguém apertou o botão: fica mudo até o dashboard desligar e religar o alarme
  bool flap = false;           // flap comandado (acionado)
  float servoGraus = 0;        // posição real do servo
  Ctrl ctrl = Ctrl::Nenhum;
  char origem[20] = "";        // quem está no controle (id da aba do dashboard)
  char fluxo[14] = "";         // o que o dashboard está exibindo (LAMINAR/TURBULENTO), só para registro
};

void begin();
// Chamado a cada leitura de cmd/atuadores. tsRaw muda quando o dashboard renova o comando.
// Retorna true se o alarme ou o flap mudaram (para a nuvem confirmar logo).
bool command(bool alarme, bool flap, const char* tsRaw, const char* origem, const char* fluxo);
void tick();               // chamar periodicamente (loop): validade e alarme sonoro
bool buttonSilence();      // botão: silencia o alarme se estiver soando. true se agiu
State state();
const char* ctrlName(Ctrl c);

}  // namespace act
