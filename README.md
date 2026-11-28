<div align="center">

# 📳 IoT Vibration Sensor: Monitor HUMS

### Monitoramento de condição de máquinas rotativas com FFT na borda

*Vibração · Ruído · Corrente: análise espectral no ESP32, alarmes locais e telemetria no Firebase*

![Placa](https://img.shields.io/badge/Placa-RoboCore_ESP32-e11d48?style=for-the-badge)
![Firmware](https://img.shields.io/badge/Firmware-PlatformIO_%2B_Arduino-f97316?style=for-the-badge)
![Nuvem](https://img.shields.io/badge/Nuvem-Firebase_RTDB-f59e0b?style=for-the-badge)
![Testes](https://img.shields.io/badge/Testes-20_passando-16a34a?style=for-the-badge)

</div>

---

## 📄 Resumo

Toda máquina rotativa vibra; a pergunta útil é **"a vibração mudou em relação ao normal desta máquina?"**. Inspirado no **HUMS** (*Health and Usage Monitoring System*), sistema obrigatório em helicópteros, este projeto transforma uma placa **RoboCore ESP32** num monitor de condição que:

1. **aprende** a assinatura normal da máquina (calibração pelo botão);
2. **compara** continuamente vibração e ruído com essa referência, via **FFT**, em dB relativos;
3. **protege** contra sobrecorrente com um modelo térmico **I²t** (corrente simulada pelo slider);
4. **diagnostica** cruzando os três sinais (desbalanceamento, sobrecorrente, travamento…);
5. **alerta localmente** (OLED, LED RGB, bar graph, relé), mesmo **sem rede**;
6. **publica** estado, espectros, tendências e eventos no **Firebase Realtime Database**.

> **Analogia física do protótipo:** o motor de vibração de um celular é uma massa desbalanceada girando, o mesmo fenômeno de uma hélice ou turbina desbalanceada. **1 celular = operação normal**; **2 celulares = vibração excessiva**.

---

## 📑 Sumário

1. [Arquitetura](#1--arquitetura)
2. [Sinais e processamento](#2--sinais-e-processamento)
3. [Níveis de alerta e diagnóstico](#3--níveis-de-alerta-e-diagnóstico)
4. [Hardware](#4--hardware)
5. [Início rápido](#5--início-rápido)
6. [Ferramentas de análise](#6--ferramentas-de-análise)
7. [Firebase e dashboard](#7--firebase-e-dashboard)
8. [Estrutura do repositório](#8--estrutura-do-repositório)
9. [Segurança](#9--segurança)
10. [Situação e roadmap](#10--situação-e-roadmap)
11. [Equipe](#11--equipe)

---

## 1. 🏗️ Arquitetura

```mermaid
flowchart LR
    subgraph ESP32["ESP32 (firmware)"]
        direction LR
        ACC[MMA8452Q<br/>810 Hz · INT1] --> FV[FFT 512<br/>vibração]
        MIC[Microfone<br/>8 kHz · ADC] --> FS[FFT 1024<br/>som]
        SLD[Slider<br/>corrente simulada] --> I2T[Proteção<br/>I²t]
        FV --> DET[Detectores<br/>dB vs. referência]
        FS --> DET
        BTN[Botão D27] -->|calibrar / reconhecer| DET
        DET --> DIAG[Diagnóstico]
        I2T --> DIAG
        DIAG --> UI[OLED · LED RGB<br/>bar graph · relé]
        DIAG --> CLOUD[Tarefa da nuvem<br/>fila offline]
    end
    CLOUD -->|HTTPS REST| FB[(Firebase<br/>Realtime DB)]
    FB --> DASH[Dashboard / IHM]
    DIAG -->|JSON serial| PY[fft_plot.py]
```

**Princípios de projeto**

- **Processamento na borda:** a placa decide sozinha; a nuvem só recebe resultados.
- **Tempo real:** a aquisição do acelerômetro (uma amostra a cada 1,23 ms) tem a maior prioridade; display, serial e rede nunca a bloqueiam.
- **Núcleo portável e testável:** `lib/core` (FFT, detector, corrente, diagnóstico) é C++ puro, sem Arduino, e roda **no PC** com testes automáticos.
- **Configuração centralizada:** todos os limites estão em `firmware/include/config.h`.

---

## 2. 📈 Sinais e processamento

| Sinal | Sensor | Amostragem | Janela | Resolução | Faixa |
|---|---|---|---|---|---|
| **Vibração** | MMA8452Q, 3 eixos, ±2 g, 12 bits | ~810 Hz (medida a cada janela) | 512 pts (0,63 s) | 1,58 Hz | 0–405 Hz |
| **Som** | microfone analógico (áudio bruto) | 8 kHz | 1024 pts (0,128 s) | 7,8 Hz | 0–4 kHz |
| **Corrente** | slider (simula 0–1 A, nominal 0,5 A) | ~8 Hz | — | — | 0–200% |

Para cada janela: remoção de DC → **janela de Hann** → **FFT radix-2** → RMS, picos com interpolação parabólica, energia por banda. Na vibração, os espectros de potência dos 3 eixos são somados.

<div align="center">

![FFT ao vivo: vibração e som (espectros e espectrogramas)](docs/img/fft_plot_referencia.png)

*`tools/fft_plot.py`: espectro (com pico máximo e picos detectados) e espectrograma de cada sinal. No som, as linhas `ODR×n` marcam a interferência elétrica do acelerômetro.*

</div>

---

## 3. 🚦 Níveis de alerta e diagnóstico

O desvio é medido em dB relativos à referência calibrada: `Δ = 20·log10(RMS_atual / RMS_ref)`.

| Nível | Vibração | Som | Corrente | Sinalização local |
|---|---|---|---|---|
| `NORMAL` | Δ < 1,5 dB | Δ < 6 dB | ≤ 100% | LED verde |
| `ADVISORY` | Δ ≥ 1,5 dB | Δ ≥ 6 dB | > 100% | LED azul |
| `CAUTION` | Δ ≥ 2,5 dB **ou pico de frequência novo** | Δ ≥ 10 dB | > 120% | LED âmbar |
| `WARNING` | Δ ≥ 6 dB ou CAUTION por 30 s | Δ ≥ 16 dB ou CAUTION por 30 s | ≥ 180% ou I²t esgotado | LED vermelho piscando, **relé abre** |

- **Persistência** (um esbarrão não vira alarme), **histerese** (o nível não fica oscilando) e **travamento** (o WARNING só sai com reconhecimento no botão).
- **2 celulares ≈ +3 dB**: duas fontes de mesma amplitude e frequências diferentes somam energia, não amplitude.

| Diagnóstico | Corrente | Vibração | Som |
|---|:---:|:---:|:---:|
| `TRAVAMENTO/SOBRECARGA` | ⚠ | ⚠ | |
| `ESFORCO/ATRITO` | ⚠ | | ⚠ |
| `SOBRECORRENTE` | ⚠ | | |
| `DESBALANCEAMENTO` | | ⚠ | |
| `DESBALANC.+RUIDO` | | ⚠ | ⚠ |
| `RUIDO ANORMAL` | | | ⚠ |
| `VIB SEM CORRENTE?` / `CORRENTE SEM VIB?` | sinais incoerentes → possível falha de sensor | | |

---

## 4. 🔌 Hardware

Placa **RoboCore ESP32** (placa didática com sensores integrados).

| Recurso | Pino / endereço | Uso |
|---|---|---|
| I2C | SDA D21 · SCL D22 (400 kHz) | OLED + acelerômetro |
| Acelerômetro MMA8452Q | `0x1D` · INT1 D34 | sensor principal (data-ready por interrupção) |
| Display OLED SSD1306 | `0x3C` | estado da placa: Wi-Fi, IP, nuvem, flap, alarme (os dados ficam no dashboard) |
| Microfone | A36 (VP) | áudio bruto, offset de ~1,5 V |
| Slider | A39 (VN) | corrente simulada (**invertido** nesta placa) |
| Botão | D27 | toque curto: reconhecer / trocar tela · 3 s: calibrar |
| LED RGB | R D19 · G D23 · B D18 | cor do nível |
| Bar graph | D17 · D16 · D4 · D13 | severidade |
| Buzzer passivo | D33 (conector RELAY) | alarme do cenário da asa + sirene manual (o relé foi desativado: `RELAY_ENABLED`) |
| Servo do flap | D25 (conector SERVO) | 0° recolhido · 40° acionado |

---

## 5. 🚀 Início rápido

**Requisitos:** [PlatformIO](https://platformio.org/) (CLI ou extensão do VS Code) e Python 3 (para as ferramentas).

```bash
git clone https://github.com/cleybersilva/iot-vibration-sensor.git
cd iot-vibration-sensor/firmware

# 1. credenciais locais (o secrets.h NÃO é versionado)
cp include/secrets.example.h include/secrets.h
#    edite: WIFI_SSID, WIFI_PASSWORD (rede 2,4 GHz), FIREBASE_API_KEY, FIREBASE_DATABASE_URL
#    com WIFI_SSID vazio a placa funciona normalmente, só sem nuvem

# 2. testes do núcleo no PC (sem placa)
pio test -e native

# 3. gravar e acompanhar
pio run -t upload
pio device monitor
```

**Operação**

1. Fixe a placa na superfície de teste (solta, ela "pula" e mede impacto em vez de vibração).
2. Com **1 celular vibrando** e o ambiente em silêncio, **segure o botão 3 s e solte**: calibra vibração e som por 15 s. A referência fica salva na memória (NVS).
3. Provoque as falhas: **2º celular** (vibração), **ruído contínuo** (som), **slider acima do meio** (corrente).
4. **Toque curto** reconhece um WARNING travado; sem alarme ativo, troca a tela.

---

## 6. 🔬 Ferramentas de análise

```bash
cd firmware
python3 -m venv tools/.venv
tools/.venv/bin/pip install -r tools/requirements.txt

tools/.venv/bin/python tools/fft_plot.py                     # espectros + espectrogramas ao vivo
tools/.venv/bin/python tools/fft_plot.py --log ensaio.jsonl  # ao vivo + grava os dados brutos
tools/.venv/bin/python tools/fft_plot.py --replay ensaio.jsonl
tools/.venv/bin/python tools/som.py                          # validação do microfone (CSV com marcações)
```

Teclas do `fft_plot.py`: `espaço` pausa · `h` zera o pico máximo · `s` salva PNG + CSV · `o` liga/desliga as linhas de interferência.
Feche o `pio device monitor` antes: a porta serial aceita um leitor por vez.

---

## 7. ☁️ Firebase e dashboard

A placa grava em `hums/<deviceId>/` via REST/HTTPS, numa tarefa própria com fila de eventos para quando estiver sem rede:

| Nó | Frequência | Conteúdo |
|---|---|---|
| `live` | 2 s | estado atual dos 3 sinais + diagnóstico |
| `status` | 10 s | batimento (online/offline), Wi-Fi, contadores |
| `spectrum/vib`, `spectrum/som` | 5 s | espectro completo da FFT (codificado em hex, 0,5 dB/passo) |
| `history` | 10 s | pontos de tendência |
| `events` | na hora | mudanças de nível, calibrações, boots |
| `baseline/*`, `config` | ao calibrar / conectar | referência e limites |

🛩️ **Dashboard da asa** ([`dashboard/`](dashboard/)): aprende a faixa padrão com os últimos 2 min de dados normais e exibe o escoamento: `turbulento = (dados fora da faixa) XOR (flap acionado)`. Quando turbulento, liga o alarme na placa; o operador corrige acionando o flap (servo). Tudo pelo Firebase (`cmd/atuadores`), com renovação a cada 5 s: se o painel sumir, a placa desliga o alarme e recolhe o flap em 20 s.

```bash
cd dashboard && cp config.example.js config.js   # preencher apiKey e databaseURL
python3 -m http.server 8080                       # abrir http://localhost:8080
```

> Código do painel: `dashboard/app.js` (lógica) e `style.css`; o `index.html` só monta a página e define a CSP. O SDK do Firebase está versionado em `dashboard/vendor/` (sem CDN); para atualizá-lo: `cd dashboard && npm ci && npm run vendor`.

📘 **Contrato completo dos dados:** [`docs/firebase-dashboard.md`](docs/firebase-dashboard.md)
🖥️ **Ideia do dashboard (wireframes, telas, tecnologia):** [`docs/dashboard-ideia.md`](docs/dashboard-ideia.md)

---

## 8. 🗂️ Estrutura do repositório

```text
.
├── README.md
├── REQUISITOS.md                 requisitos e roteiro de validação (v0.1)
├── notes.md                      ideia original
├── docs/
│   ├── firebase-dashboard.md     contrato de dados + requisitos da IHM
│   ├── dashboard-ideia.md        ideia visual do dashboard
│   └── img/
└── firmware/                     projeto PlatformIO
    ├── platformio.ini            envs: esp32dev (placa) · native (testes no PC)
    ├── include/
    │   ├── config.h              todos os parâmetros e limites
    │   └── secrets.example.h     modelo das credenciais
    ├── lib/core/                 núcleo portável: FFT, detector, corrente, diagnóstico
    ├── src/
    │   ├── hal/                  drivers: MMA8452Q, ADC, NVS
    │   ├── ui/                   OLED, LED RGB, bar graph, relé
    │   ├── net/                  Firebase (tarefa + fila offline)
    │   └── main.cpp              tarefas FreeRTOS e integração
    ├── test/test_core/           20 testes com sinais sintéticos
    └── tools/                    fft_plot.py, som.py, requirements.txt
```

---

## 9. 🔒 Segurança

- **Credenciais nunca vão para o git:** ficam em `firmware/include/secrets.h`, ignorado pelo `.gitignore`. O repositório só traz o modelo `secrets.example.h`. Sem o arquivo, o build usa o modelo e avisa.
- A URL do banco **não** aparece nos documentos: com regras abertas, quem a tiver poderia ler e gravar.
- A *API key* do Firebase não é um segredo forte (vai no código do dashboard); quem protege os dados são as **regras do banco**. Configuração recomendada (login anônimo + regras com `auth != null`) em [`docs/firebase-dashboard.md`](docs/firebase-dashboard.md) §2.
- **Pendente:** a conexão TLS é cifrada, mas ainda não valida o certificado do servidor (`setInsecure`).

---

## 10. 🧭 Situação e roadmap

- [x] Identificação do hardware (MMA8452Q, microfone com áudio bruto, slider invertido)
- [x] Núcleo DSP + 20 testes no PC
- [x] Firmware na placa: aquisição por interrupção, FFT, detectores, display e alarmes
- [x] Ferramentas de análise em Python (FFT ao vivo, validação do microfone)
- [x] Integração com o Firebase Realtime Database
- [ ] Ajuste empírico dos limites (experimentos com 1 e 2 celulares; o ADVISORY do som dispara com o ruído ambiente)
- [ ] Filtro *notch* para a interferência do acelerômetro no microfone (harmônicos de ~810 Hz)
- [ ] Validação do certificado TLS
- [ ] Dashboard / IHM
- [ ] Comandos remotos com confirmação física no botão
- [ ] REQUISITOS v0.2 (som, corrente e Firebase)

---

## 11. 👥 Equipe

**Grupo 2 · MPES CESAR 2026.2**: Mestrado Profissional em Engenharia de Software, CESAR School

| # | Integrante |
|:-:|------------|
| 1 | Cleyber Gomes da Silva · [@cleybersilva](https://github.com/cleybersilva) |
| 2 | Daniel Cavalcante Macedo |
| 3 | Eduardo Cavalcanti de Andrade Filho |
| 4 | Estela de Lacerda Oliveira |
| 5 | Lucas Rodrigues Albino · [@LucasRAlbino](https://github.com/LucasRAlbino) |
| 6 | Policarpo de Freitas |

<div align="center">

**CESAR School · Mestrado Profissional em Engenharia de Software · Turma 2026.2**

</div>
