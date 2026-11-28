# Monitor de Vibração Estilo HUMS — Documento de Requisitos

> **Versão:** 0.1 (rascunho inicial) · **Data:** 2026-11-27
> **Disciplina:** Construção de Software — IoT (CESAR)
> **Status:** requisitos definidos, desenvolvimento a iniciar

---

## 1. Contexto

### 1.1 Problema

Toda máquina rotativa vibra durante a operação normal. Por isso a pergunta útil não é "existe vibração?", e sim **"a vibração mudou em relação ao normal desta máquina?"**. Um aumento de vibração costuma ser o primeiro sinal de defeitos como desbalanceamento, desalinhamento, folga mecânica ou desgaste de rolamento, e aparece bem antes da falha.

### 1.2 Domínio de aplicação: aeronáutico (HUMS)

O projeto se inspira no **HUMS** (*Health and Usage Monitoring System*), obrigatório em helicópteros, e no monitoramento de vibração de motor (*Engine Vibration Monitoring*) de aeronaves comerciais. Esses sistemas:

- aprendem a **assinatura de vibração** de cada motor ou rotor;
- comparam continuamente a vibração atual com essa referência;
- emitem alertas em **níveis padronizados** (*advisory*, *caution*, *warning*);
- registram cada **excedência** para a equipe de manutenção (manutenção baseada em condição).

### 1.3 Analogia física do protótipo

O motor de vibração de um celular é uma **massa desbalanceada girando**, o mesmo fenômeno físico de uma hélice ou turbina desbalanceada. O protótipo usa essa analogia:

| Cenário físico | Equivale a | Estado esperado |
|---|---|---|
| Nenhum celular vibrando | motor desligado | `PARADO` |
| 1 celular vibrando | motor em operação normal (**referência**) | `NORMAL` |
| 1 celular + perturbação leve | desgaste inicial | `ADVISORY` |
| 2 celulares vibrando | desbalanceamento / vibração excessiva | `CAUTION` |
| 2 celulares de forma prolongada ou com pico forte | falha iminente | `WARNING` (corte do motor) |

### 1.4 Princípio de projeto

Todo o processamento acontece **na borda, dentro do ESP32**: aquisição, processamento de sinal, detecção e alarme local. O sistema tem que funcionar de forma autônoma, sem depender de rede.

O firmware **publica** medidas e eventos via **MQTT** e recebe comandos pelo mesmo canal (ver §5.6 e §6). O lado que **consome** esses dados (broker definitivo, armazenamento, histórico, dashboard) está **fora do escopo desta versão**: a arquitetura será definida com o grupo. O contrato MQTT é a fronteira entre as duas partes.

---

## 2. Objetivo

Construir um sistema que:

1. aprenda a vibração de referência de uma máquina em operação normal;
2. detecte, **na própria placa**, desvios em relação a essa referência e classifique a severidade em níveis;
3. sinalize localmente (display, LED, relé), sem depender de conectividade;
4. publique medidas e eventos de alerta via MQTT, seguindo um contrato definido (§6);
5. tenha a lógica testável automaticamente no PC, com sinais sintéticos.

---

## 3. Hardware

### 3.1 Placa: RoboCore ESP32 (placa de desenvolvimento da disciplina)

Barramento I2C: **SDA = D21, SCL = D22**.

| Recurso | Interface / pino | Uso no projeto |
|---|---|---|
| Acelerômetro 3 eixos | I2C `0x1D`, INT1 = D34, INT2 = D35 | **Sensor principal** de vibração |
| Display OLED SSD1306 | I2C `0x3C` | Nível de alerta, espectro (FFT) em barras, valores |
| LED RGB | R = D19, G = D23, B = D18 | Cor do nível de alerta |
| Bar graph (4 LEDs) | D17, D16, D4, D13 | Intensidade de vibração relativa à referência |
| Relé | D33 | Corte da "máquina" no nível `WARNING` |
| Botão | D27 | Calibrar a referência e reconhecer o alarme |
| Sensor de som | A36 (VP) | *Opcional/futuro:* segundo sinal (acústico) |
| Potenciômetro deslizante | A39 (VN) | *Opcional:* ajuste de sensibilidade em tempo real |
| Temp./umidade | I2C `0x40` | *Opcional:* telemetria de contexto |
| APDS-9960, IR, servo | — | Não utilizados |

### 3.2 Pendência de hardware (Fase 0)

O chip do acelerômetro em `0x1D` **ainda não foi identificado**. Ele define a taxa máxima de amostragem e, portanto, a maior frequência observável:

| Candidato | Como identificar | Taxa máx. (ODR) | Frequência máx. observável (Nyquist) |
|---|---|---|---|
| MMA8452Q / MMA8451Q | reg `0x0D` → `0x2A` / `0x1A` | 800 Hz | ~400 Hz |
| ADXL345 (endereço alternativo) | reg `0x00` → `0xE5` | 3200 Hz | ~1600 Hz |

O motor de vibração de celular costuma operar entre **~130 e ~250 Hz**, então **qualquer um dos candidatos atende**.

### 3.3 Montagem física

- A placa deve ser **fixada** à superfície de teste com fita dupla-face ou elástico. Solta, ela "pula" e registra impactos em vez de vibração.
- O(s) celular(es) ficam encostados na placa ou na mesma superfície rígida e fina (por exemplo, um livro), sempre **na mesma posição**, para a medida ser repetível.

---

## 4. Arquitetura

```
┌──────────────────── ESP32 (firmware, PlatformIO) ────────────────────┐
│                                                                       │
│  Acelerômetro ──INT1──► Aquisição ──► Janela ──► Processamento ──►    │
│  (I2C 0x1D)            (taxa fixa)   (buffer)   FFT, RMS, bandas      │
│                                                     │                 │
│                                                     ▼                 │
│  Botão D27 ──► Calibração ──► Referência ──► Detector de anomalia     │
│                               (NVS)          + máquina de estados     │
│                                                     │                 │
│          ┌──────────────┬──────────────┬────────────┼──────────┐      │
│          ▼              ▼              ▼            ▼          ▼      │
│        OLED         LED RGB       Bar graph       Relé   MQTT/Serial ─┼──┐
└───────────────────────────────────────────────────────────────────────┘  │
                                                                           │ Wi-Fi
                                      ┌────────────────────────────────┐   │
                                      │ Broker MQTT ◄──────────────────┼───┘
                                      │ (consumo dos dados: a definir  │
                                      │  com o grupo)                  │
                                      └────────────────────────────────┘
```

### 4.1 Camada de abstração de hardware (HAL)

O firmware separa a **lógica**, que é portável, do **acesso ao hardware**:

- `core/`: processamento de sinal, referência, detector e máquina de estados, em C++ puro, sem `Arduino.h`. Compila no ESP32 **e** no PC.
- `hal/`: interfaces (`IAccelerometer`, `IAlarmOutputs`, `IStorage`, `IClock`) com duas implementações:
  - **real**: drivers I2C/GPIO, rodando no ESP32;
  - **fake**: usada nos testes automáticos no PC, alimentada com sinais sintéticos.

Esse requisito permite testar a lógica automaticamente e, no futuro, acoplar outros destinos de dados sem mexer no núcleo.

---

## 5. Requisitos funcionais (firmware)

### 5.1 Aquisição

| ID | Requisito |
|---|---|
| RF-01 | Identificar o chip do acelerômetro na inicialização (leitura do registrador de ID) e falhar de forma visível no OLED se ele não responder. |
| RF-02 | Configurar o acelerômetro na maior taxa de amostragem suportada que atenda à faixa de interesse (mín. 800 Hz) e na menor escala de fundo (±2 g), para ter mais resolução. |
| RF-03 | Amostrar em **taxa fixa e conhecida**, guiada pela interrupção *data-ready* (INT1/D34) ou pela FIFO do sensor, nunca por `delay()`. |
| RF-04 | Acumular amostras em janelas de N pontos (proposta inicial: **N = 512**; a 800 Hz são ~0,64 s por janela e ~1,56 Hz de resolução espectral). |
| RF-05 | Remover o componente DC (gravidade) de cada eixo antes do processamento. |
| RF-06 | Detectar e contabilizar perda de amostras (*overrun*) e reportá-la na telemetria. |

### 5.2 Processamento de sinal (por janela)

| ID | Requisito |
|---|---|
| RF-10 | Calcular o **RMS** de aceleração por eixo e o RMS do vetor resultante. |
| RF-11 | Aplicar **janela de Hann** e calcular a **FFT** (biblioteca arduinoFFT ou equivalente). |
| RF-12 | Identificar a **frequência dominante** (pico do espectro) e a sua amplitude. |
| RF-13 | Calcular a **energia por banda** de frequência (proposta: 8 bandas, configuráveis). |
| RF-14 | Calcular o **pico**, o **fator de crista** (pico/RMS) e a **curtose**, indicadores de impactos e de degradação. |
| RF-15 | Detectar **componentes espectrais novos**: picos significativos que não existem na referência. Com dois celulares, eles aparecem como um segundo pico próximo ao primeiro ou como batimento. |

### 5.3 Referência (linha de base)

| ID | Requisito |
|---|---|
| RF-20 | Ao pressionar **longamente** o botão D27 (≥ 3 s), iniciar a calibração: coletar ~30 s de janelas com a máquina em operação normal (1 celular). |
| RF-21 | Armazenar a referência: média e desvio padrão de RMS, frequência dominante, energia de cada banda e lista de picos de referência. |
| RF-22 | Persistir a referência na **NVS** (memória não volátil), para que ela sobreviva a um reset. |
| RF-23 | Rejeitar a calibração se o sinal estiver instável (desvio padrão acima de um limite) ou abaixo do ruído de fundo (máquina parada), informando o motivo no OLED. |
| RF-24 | Sem referência salva, operar no estado `SEM_REFERENCIA` e indicar no OLED que é preciso calibrar. |

### 5.4 Detecção e níveis de alerta

A severidade é medida **em dB relativos à referência**: `Δ = 20·log10(RMS_atual / RMS_ref)`.

**Embasamento dos limites iniciais.** Duas fontes de vibração de amplitude parecida e frequências diferentes somam energia, não amplitude. Por isso, **2 celulares iguais elevam o RMS em cerca de +3 dB** (×1,41), não em +6 dB. Os limites partem desse cálculo e **serão ajustados empiricamente** (ver §8).

| Nível | Condição de entrada (valores iniciais) | OLED | LED RGB | Relé | Bar graph |
|---|---|---|---|---|---|
| `PARADO` | RMS abaixo do ruído de fundo | "MOTOR PARADO" | apagado | — | 0 |
| `SEM_REFERENCIA` | sem calibração salva | "CALIBRAR" | branco piscando | — | — |
| `NORMAL` | Δ < +1,5 dB e nenhum componente novo | espectro + Δ | verde | fechado (máquina ligada) | proporcional |
| `ADVISORY` | Δ ≥ +1,5 dB **ou** banda com z-score > 3 | "ADVISORY" + causa | azul | — | proporcional |
| `CAUTION` | Δ ≥ +2,5 dB **ou** componente espectral novo | "CAUTION" + causa | amarelo | — | proporcional |
| `WARNING` | Δ ≥ +6 dB **ou** `CAUTION` contínuo por > T_esc (proposta: 30 s) | "WARNING" | vermelho piscando | **aberto (corta a máquina)** | todos |

| ID | Requisito |
|---|---|
| RF-30 | Classificar cada janela segundo a tabela acima. Todos os limites devem ser **parâmetros configuráveis**, não constantes espalhadas no código. |
| RF-31 | **Persistência:** só subir de nível se a condição se mantiver por N janelas consecutivas (proposta: N = 3), para um esbarrão não virar alarme. |
| RF-32 | **Histerese:** só descer de nível quando o sinal ficar abaixo do limite menos uma margem (proposta: 1 dB) por M janelas. |
| RF-33 | **Travamento (*latched*):** o `WARNING` permanece ativo mesmo se a vibração cair, até ser **reconhecido** com um toque curto no botão D27. |
| RF-34 | Toda mudança de nível gera um **evento** com horário, nível anterior e novo, causa (RMS, banda, componente novo, escalonamento) e medidas no momento. |
| RF-35 | Informar no evento e no OLED a **causa** do alerta (ex.: "+3,2 dB", "novo pico 187 Hz"). |

### 5.5 Saídas locais

| ID | Requisito |
|---|---|
| RF-40 | OLED: nível atual, Δ em dB, frequência dominante e espectro em barras, atualizados a cada janela. |
| RF-41 | LED RGB com a cor do nível (tabela §5.4). |
| RF-42 | Bar graph proporcional a Δ (ex.: 1 LED por faixa de nível). |
| RF-43 | Relé normalmente "máquina ligada", abrindo no `WARNING` (simula o corte do motor). |
| RF-44 | **Toda a detecção e sinalização local funcionam de forma autônoma, sem depender de rede.** |

### 5.6 Comunicação (MQTT e serial)

| ID | Requisito |
|---|---|
| RF-50 | Conectar ao Wi-Fi e ao broker MQTT, com reconexão automática e **sem bloquear a aquisição**. |
| RF-51 | Publicar **telemetria** a cada 1 s (resumo das últimas janelas). |
| RF-52 | Publicar **eventos** de mudança de nível imediatamente, com QoS 1. |
| RF-53 | Publicar o **espectro** sob demanda (comando) ou junto de cada evento. |
| RF-54 | Publicar o **status** do dispositivo (online/offline) usando *Last Will* do MQTT. |
| RF-55 | Aceitar **comandos** remotos: calibrar, reconhecer o alarme, alterar limites, pedir o espectro. |
| RF-56 | Manter uma fila local de eventos enquanto estiver sem conexão e enviá-la ao reconectar (tamanho limitado, descartando os mais antigos). |
| RF-57 | Espelhar telemetria e eventos na **serial**, no mesmo formato JSON (uma linha por registro), e aceitar os mesmos comandos pela serial. Serve para depurar e coletar dados nos experimentos sem depender de rede. |
| RF-58 | Concentrar a saída de dados em **uma única interface** (`IDataSink`), com implementações MQTT e serial. O núcleo não conhece o transporte. |

---

## 6. Contrato MQTT (rascunho)

Prefixo: `hums/<device_id>/` (ex.: `hums/esp32-01/`).

| Tópico | Direção | QoS | Retido | Conteúdo |
|---|---|---|---|---|
| `telemetry` | placa → consumidor | 0 | não | medidas periódicas |
| `event` | placa → consumidor | 1 | não | mudança de nível |
| `spectrum` | placa → consumidor | 0 | não | espectro completo |
| `status` | placa → consumidor | 1 | **sim** | `online` / `offline` (LWT) |
| `config` | placa → consumidor | 1 | **sim** | limites e referência atuais |
| `cmd` | consumidor → placa | 1 | não | comandos |

**`telemetry`**
```json
{
  "ts": 1764288000123,
  "level": "NORMAL",
  "rms_g": 0.084,
  "delta_db": 0.7,
  "dom_freq_hz": 182.8,
  "dom_amp_g": 0.061,
  "crest": 2.9,
  "kurtosis": 3.1,
  "bands": [0.002, 0.003, 0.011, 0.058, 0.007, 0.002, 0.001, 0.001],
  "overruns": 0
}
```

**`event`**
```json
{
  "ts": 1764288042511,
  "from": "NORMAL",
  "to": "CAUTION",
  "cause": "new_peak",
  "detail": "novo pico 196.9 Hz (ref: 182.8 Hz)",
  "delta_db": 2.9,
  "dom_freq_hz": 182.8
}
```

**`cmd`**
```json
{ "cmd": "calibrate" }
{ "cmd": "ack" }
{ "cmd": "get_spectrum" }
{ "cmd": "set_thresholds", "advisory_db": 1.5, "caution_db": 2.5, "warning_db": 6.0 }
```

Este contrato é a **fronteira** com a parte que o grupo vai definir: qualquer consumidor que siga esses tópicos e formatos funciona com a placa. Para os testes desta fase basta um broker local (ex.: Mosquitto no PC) e um cliente de linha de comando (`mosquitto_sub` / `mosquitto_pub`).

---

## 7. Requisitos não funcionais

| ID | Requisito |
|---|---|
| RNF-01 | **Tempo real:** a aquisição nunca pode ser interrompida por rede, display ou log; o processamento de uma janela termina antes de a próxima ficar cheia. |
| RNF-02 | **Latência de detecção:** do início da vibração anormal até o alarme local em ≤ 3 s (já incluída a persistência). |
| RNF-03 | **Robustez:** funciona sem rede (RF-44), se recupera de quedas de Wi-Fi/broker e mantém a referência após reset. |
| RNF-04 | **Portabilidade:** o núcleo (`core/`) compila e roda no PC sem nenhuma dependência do Arduino ou do ESP32. |
| RNF-05 | **Testabilidade:** os testes do núcleo rodam no PC (`pio test -e native`) com sinais sintéticos de frequência e amplitude conhecidas. |
| RNF-06 | **Reprodutibilidade:** versões da plataforma e das bibliotecas fixadas no `platformio.ini`. |
| RNF-07 | **Configurabilidade:** limites, tamanho de janela, número de bandas e tempos de persistência centralizados em um único arquivo de configuração. |
| RNF-08 | **Observabilidade:** log serial com níveis (info/aviso/erro) e contadores de saúde (overruns, reconexões, mensagens descartadas) na telemetria. |
| RNF-09 | **Segurança:** credenciais de Wi-Fi e MQTT fora do código-fonte versionado (arquivo de segredos no `.gitignore`). |
| RNF-10 | **Documentação:** README com como montar, gravar e executar o roteiro de testes; decisões importantes registradas. |

---

## 8. Validação e testes

### 8.1 Testes automáticos (no PC, sem placa)

| Teste | Entrada sintética | Resultado esperado |
|---|---|---|
| FFT — pico único | senoide de 180 Hz | pico dominante em 180 Hz ± resolução |
| FFT — dois picos | 180 Hz + 195 Hz | os dois picos detectados |
| RMS | senoide de amplitude A | RMS = A/√2 (tolerância definida) |
| Referência | 30 s de "1 celular" sintético | média/desvio padrão coerentes |
| Detector — normal | "1 celular" + ruído | permanece `NORMAL` |
| Detector — 2 celulares | duas fontes de mesma amplitude | ≥ `CAUTION` |
| Persistência | pico isolado de 1 janela | **não** sobe de nível |
| Histerese | sinal oscilando no limite | nível não fica alternando |
| Travamento | `WARNING` e depois sinal normal | permanece `WARNING` até `ack` |
| Parado | só ruído de fundo | `PARADO` |

### 8.2 Experimento físico (com placa)

1. **Ruído de fundo:** placa parada sobre a mesa. Medir o RMS e definir o limite de `PARADO`.
2. **Calibração:** 1 celular vibrando, calibrar com o botão D27. Registrar a referência.
3. **Repetibilidade:** desligar e ligar o celular 10 vezes. O sistema deve **sempre** voltar a `NORMAL` (taxa de falso alarme).
4. **Dois celulares:** adicionar o segundo. Medir o Δ dB real, se o componente novo aparece e o tempo até o alerta.
5. **Ajuste dos limites:** com os Δ medidos nos passos 3 e 4, ajustar os limites para maximizar a separação entre os casos. Documentar os valores finais e a justificativa.
6. **Escalonamento:** manter 2 celulares por > T_esc e verificar o `WARNING`, o relé e o reconhecimento pelo botão.
7. **Persistência da referência:** dar reset na placa e verificar que a referência foi mantida, sem precisar recalibrar.
8. **Sem rede:** desligar o Wi-Fi/broker e repetir o passo 4. O alarme local deve funcionar; os eventos em fila devem ser publicados ao reconectar.

Os dados dos experimentos são coletados pelo MQTT (`mosquitto_sub`) ou pela saída JSON da serial (RF-57).

### 8.3 Métricas a reportar

- Taxa de falso alarme (passo 3) e taxa de detecção (passo 4).
- Latência de detecção (início da vibração → alarme).
- Δ dB médio de "2 celulares" versus a previsão teórica de +3 dB.

---

## 9. Estrutura proposta do repositório

```
iot/
├── REQUISITOS.md            ← este documento
├── README.md
├── notes.md                 (ideia original)
├── firmware/                (projeto PlatformIO)
│   ├── platformio.ini       (envs: esp32 + native)
│   ├── include/config.h     (todos os parâmetros — RNF-07)
│   ├── include/secrets.h    (Wi-Fi/MQTT — fora do git)
│   ├── lib/core/            (DSP, referência, detector, estados — portável)
│   ├── src/hal/             (drivers reais: acelerômetro, OLED, RGB, relé…)
│   ├── src/main.cpp
│   └── test/                (testes do núcleo, rodam no PC)
└── docs/
    └── decisoes.md          (registro de decisões de arquitetura)
```

---

## 10. Roteiro de desenvolvimento

| Fase | Entrega | Precisa da placa? |
|---|---|---|
| **0 — Conhecer o sensor** | Identificar o chip em `0x1D`, medir ODR real e ruído de fundo, ver a vibração de 1 e 2 celulares na serial | ✅ |
| **1 — Núcleo + testes** | `core/` (FFT, RMS, bandas, referência, detector, estados) com testes no PC | ❌ |
| **2 — Firmware na placa** | HAL real, aquisição por interrupção, saídas locais, MQTT + serial | ✅ |
| **3 — Validação** | Experimento físico (§8.2), ajuste de limites, métricas | ✅ |
| **4 — Documentação** | README, decisões, resultados, apresentação | ❌ |

**Próximo passo (2026-11-28, com a placa):** começar pela **Fase 0**. Os dados brutos de 1 e 2 celulares já orientam o ajuste dos limites e servem de entrada realista para os testes da Fase 1.

---

## 11. Decisões pendentes

| Decisão | Opções | Recomendação |
|---|---|---|
| Chip do acelerômetro | MMA845x × ADXL345 | resolver na Fase 0 |
| Consumo dos dados (broker definitivo, armazenamento, dashboard) | a definir com o grupo | o contrato MQTT (§6) é a fronteira; nesta fase, broker local para testes |
| Wi-Fi da demonstração | hotspot do celular × rede local | hotspot (a rede institucional pode bloquear MQTT) |

---

## 12. Fora do escopo (evoluções futuras)

- **Backend:** consumo dos dados MQTT, armazenamento do histórico e dashboard (arquitetura a definir com o grupo).
- TLS no MQTT.
- Segundo sinal **acústico** (sensor de som A36) fundido à vibração.
- Medir a **velocidade de vibração** (mm/s), integrando a aceleração, para comparar com faixas da norma ISO 10816/20816.
- **Tendência e prognóstico:** estimar a "vida útil restante" a partir da evolução do Δ ao longo de dias.
- **Classificação do tipo de defeito** (desbalanceamento × folga × impacto) por padrões espectrais ou aprendizado de máquina.
- Atualização de firmware pela rede (OTA).
- Notificações externas (e-mail, mensageria).
- Vários sensores e vários motores por aeronave/frota.

---

## 13. Glossário

| Termo | Significado |
|---|---|
| **HUMS** | *Health and Usage Monitoring System*: sistema de monitoramento de saúde e uso de aeronaves, principalmente helicópteros |
| **Referência / linha de base** | Assinatura de vibração da máquina em operação normal, aprendida na calibração |
| **RMS** | *Root Mean Square*: medida da energia média do sinal de vibração |
| **FFT** | *Fast Fourier Transform*: decompõe o sinal nas frequências que o compõem |
| **dB relativo** | `20·log10(atual/referência)`; +6 dB ≈ o dobro da amplitude, +3 dB ≈ o dobro da energia |
| **Fator de crista** | Pico ÷ RMS; sobe com impactos e defeitos localizados |
| **Curtose** | Indica quão "impulsivo" é o sinal; ~3 para sinal normal/gaussiano |
| **Persistência** | Exigir que a condição dure várias janelas antes de alarmar |
| **Histerese** | Limite de descida menor que o de subida, para evitar oscilação de estado |
| **Latched** | Alarme que permanece ativo até ser reconhecido por um operador |
| **ODR** | *Output Data Rate*: taxa de amostragem do acelerômetro |
| **NVS** | *Non-Volatile Storage*: memória do ESP32 que sobrevive a reset |
| **MQTT** | Protocolo leve de mensagens publicar/assinar, padrão em IoT |
| **LWT** | *Last Will and Testament*: mensagem que o broker publica se o dispositivo cair |
| **HAL** | *Hardware Abstraction Layer*: camada que isola a lógica do hardware |
