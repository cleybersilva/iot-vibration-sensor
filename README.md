<div align="center">

# ✈️ Atuador de flap para escoamento turbulento

### O sistema avisa o operador quando o escoamento sobre a asa fica turbulento, e o operador aciona o flap para regularizá-lo

*Sinais de vibração e ruído captados pelo ESP32 · análise no Firebase · alarme sonoro · flap acionado pelo operador*

![Placa](https://img.shields.io/badge/Placa-RoboCore_ESP32-e11d48?style=for-the-badge)
![Firmware](https://img.shields.io/badge/Firmware-PlatformIO_%2B_Arduino-f97316?style=for-the-badge)
![Nuvem](https://img.shields.io/badge/Nuvem-Firebase_RTDB-f59e0b?style=for-the-badge)
![Testes](https://img.shields.io/badge/Testes-179_passando-16a34a?style=for-the-badge)

</div>

---

## 🌐 Demonstração online

- **Landing page:** https://cleybersilva.github.io/iot-vibration-sensor/ (apresentação, demonstração interativa da regra do escoamento, VLibras e botão para o painel).
- **Painel:** https://cleybersilva.github.io/iot-vibration-sensor/dashboard/
- Os dois são **PWA**: podem ser instalados como app e abrem sem rede com a última versão vista.
- O painel publicado só mostra dados da placa se o repositório tiver o secret `FIREBASE_API_KEY` e a variável `FIREBASE_DATABASE_URL` (a chave nunca é versionada). Sem eles, abre sem dados.
- Publicação automática a cada merge na `main` (`.github/workflows/pages.yml`).

## 📄 Resumo

Este projeto é um **atuador de flap que sinaliza o surgimento de escoamento turbulento** para o operador. O ciclo é este:

1. **Captação:** uma placa **RoboCore ESP32** mede **vibração** (acelerômetro) e **ruído** (microfone) e publica os sinais no **Firebase**.
2. **Detecção:** o painel (dashboard) lê os sinais do Firebase, compara com a **faixa padrão** do escoamento normal e percebe quando os dados saem dela.
3. **Alarme:** ao detectar o **escoamento turbulento**, o painel liga o **alarme** (buzzer na placa).
4. **Ação do operador:** a pessoa operadora **aciona o flap** (servo na placa) pelo painel.
5. **Regularização:** com o flap acionado, o escoamento volta a ser exibido como **laminar** e o alarme se desliga.

> **Protótipo didático, não é aviônica.** O servo faz o papel do flap, o buzzer faz o papel do alarme, e a vibração e o ruído captados fazem o papel da assinatura do escoamento sobre a asa. A animação do painel é ilustrativa (não é CFD). Nada aqui é certificado para uso em aeronave.

A camada de sensoriamento da placa é inspirada no **HUMS** (*Health and Usage Monitoring System*) de helicópteros: FFT na borda, comparação com uma referência calibrada e alertas locais, que continuam funcionando mesmo **sem rede**.

---

## 📑 Sumário

1. [Como funciona](#1--como-funciona)
2. [Arquitetura](#2--arquitetura)
3. [Sinais e processamento na placa](#3--sinais-e-processamento-na-placa)
4. [Níveis de alerta da placa](#4--níveis-de-alerta-da-placa)
5. [Hardware](#5--hardware)
6. [Início rápido](#6--início-rápido)
7. [Ferramentas de análise](#7--ferramentas-de-análise)
8. [Firebase e dashboard](#8--firebase-e-dashboard)
9. [Estrutura do repositório](#9--estrutura-do-repositório)
10. [Segurança e qualidade](#10--segurança-e-qualidade)
11. [Situação e roadmap](#11--situação-e-roadmap)
12. [Equipe](#12--equipe)

---

## 1. 🛩️ Como funciona

### A regra do escoamento

O painel exibe **ESCOAMENTO LAMINAR** ou **ESCOAMENTO TURBULENTO** com uma regra simples:

> **turbulento = (dados fora do padrão) XOR (flap acionado)**

| Dados | Flap | Exibição | Alarme |
|---|---|---|---|
| dentro do padrão | recolhido | laminar | desligado |
| **fora do padrão** | recolhido | **turbulento** | **soa** |
| fora do padrão | **acionado** | laminar (o flap compensa) | desligado |
| dentro do padrão | acionado | turbulento (flap sem necessidade) | soa |

A última linha existe de propósito: com o escoamento normal, o flap acionado é que perturba. O alarme volta a soar para lembrar o operador de **recolher o flap**.

### A faixa padrão

- A faixa padrão é uma **referência medida com dados normais da placa** e guardada no código do painel (constante `REFERENCIA` em `dashboard/app.js`): vibração normal de −44,8 dB re 1 g com limite em −38,8 dB; ruído normal de −18,2 dBFS com limite em −2,2 dBFS. Para ajustar, edite esses números.
- Se a vibração **ou** o ruído passar do limite, os dados estão **fora do padrão**.
- Uma mudança só é confirmada após **2 leituras seguidas** fora (ou dentro) da faixa, e para voltar ao normal o sinal precisa cair 1 dB abaixo do limite (histerese). Assim um esbarrão não vira alarme nem o estado fica oscilando.
- As medidas são absolutas (vibração em dB re 1 g, ruído em dBFS): não dependem da calibração da placa.

### Passo a passo da operação

1. Abra o painel com o escoamento **normal**: ele mostra **ESCOAMENTO LAMINAR**.
2. Surge a perturbação (no protótipo: um segundo celular vibrando, ou ruído contínuo perto do microfone). Os dados saem do padrão, o painel mostra **ESCOAMENTO TURBULENTO** e o **alarme soa** na placa.
3. Clique em **Acionar flap**. A placa move o servo e o painel passa a mostrar **ESCOAMENTO LAMINAR**; o alarme se desliga.
4. Cessada a perturbação, o painel avisa de novo (flap sem necessidade). Clique em **Recolher flap**.

### Segurança operacional

- **Renovação do comando:** o painel renova o estado desejado a cada 5 s. Se ele **sumir** (aba fechada, sem rede), a placa **desliga o alarme e recolhe o flap em 20 s**.
- **Um painel por vez** comanda a placa; outro painel vê quem está no controle e pode **assumir o controle**.
- O botão da placa **silencia** o alarme localmente.
- Se o escoamento virar turbulento enquanto a pessoa olha outra aba do painel e **este painel é o controlador**, a tela volta sozinha para o comando do flap.
- Cada acionamento do operador gera um **registro de auditoria** no Firebase.

---

## 2. 🏗️ Arquitetura

```mermaid
flowchart LR
    subgraph ESP32["ESP32 (firmware)"]
        direction LR
        ACC[MMA8452Q<br/>810 Hz · INT1] --> FV[FFT 512<br/>vibração]
        MIC[Microfone<br/>8 kHz · ADC] --> FS[FFT 1024<br/>som]
        FV --> DET[Detectores<br/>dB vs. referência]
        FS --> DET
        DET --> CLOUD[Tarefa da nuvem<br/>fila offline]
        CLOUD --> ACT[Atuadores]
        ACT --> BUZ[Buzzer<br/>alarme]
        ACT --> SRV[Servo<br/>flap]
    end
    CLOUD -->|telemetria: live, history, spectrum, events| FB[(Firebase<br/>Realtime DB)]
    FB -->|lê cmd a cada 1 s| CLOUD
    FB --> DASH[Dashboard<br/>compara com a faixa padrão<br/>decide o escoamento]
    DASH -->|cmd/atuadores: alarme e flap| FB
    OP([Operador]) -->|aciona o flap| DASH
```

**Princípios de projeto**

- **Toda a comunicação passa pelo Firebase:** o painel não conversa com a placa por IP, então funciona de qualquer rede.
- **A placa obedece, o painel decide:** a lógica do escoamento (faixa, XOR do flap) roda no painel; a placa confirma o que recebeu em `live.atuadores`.
- **Processamento na borda:** a FFT e os alertas locais da placa não dependem da nuvem.
- **Tempo real:** a aquisição do acelerômetro (uma amostra a cada 1,23 ms) tem a maior prioridade; display, serial e rede nunca a bloqueiam.
- **Núcleo portável e testável:** `lib/core` (FFT, detector, corrente, diagnóstico) é C++ puro, sem Arduino, e roda **no PC** com testes automáticos.
- **Configuração centralizada:** os limites da placa estão em `firmware/include/config.h`.

---

## 3. 📈 Sinais e processamento na placa

| Sinal | Sensor | Amostragem | Janela | Resolução | Faixa |
|---|---|---|---|---|---|
| **Vibração** | MMA8452Q, 3 eixos, ±2 g, 12 bits | ~810 Hz (medida a cada janela) | 512 pts (0,63 s) | 1,58 Hz | 0 a 405 Hz |
| **Som** | microfone analógico (áudio bruto) | 8 kHz | 1024 pts (0,128 s) | 7,8 Hz | 0 a 4 kHz |
| **Corrente** | slider (simula 0 a 1 A, nominal 0,5 A) | ~8 Hz | n/a | n/a | 0 a 200% |

Para cada janela: remoção de DC, **janela de Hann**, **FFT radix-2**, RMS, picos com interpolação parabólica e energia por banda. Na vibração, os espectros de potência dos 3 eixos são somados. A corrente (slider) pertence à camada HUMS da placa e **não participa** da decisão de escoamento do painel.

Para ver os espectros ao vivo no computador, use `firmware/tools/fft_plot.py` (seção 7): ele mostra o espectro de cada sinal (com pico máximo e picos detectados) e o espectrograma. No som, as linhas `ODR×n` marcam a interferência elétrica do acelerômetro. No painel, a aba **Espectros** mostra o mesmo, lido do Firebase.

---

## 4. 🚦 Níveis de alerta da placa

Estes são os níveis **da própria placa** (OLED, LED, bar graph), independentes da decisão de escoamento do painel. O desvio é medido em dB relativos à referência calibrada pelo botão: `Δ = 20·log10(RMS_atual / RMS_ref)`.

| Nível | Vibração | Som | Corrente | Sinalização local |
|---|---|---|---|---|
| `NORMAL` | Δ < 1,5 dB | Δ < 6 dB | ≤ 100% | LED verde |
| `ADVISORY` | Δ ≥ 1,5 dB | Δ ≥ 6 dB | > 100% | LED azul |
| `CAUTION` | Δ ≥ 2,5 dB **ou pico de frequência novo** | Δ ≥ 10 dB | > 120% | LED âmbar |
| `WARNING` | Δ ≥ 6 dB ou CAUTION por 30 s | Δ ≥ 16 dB ou CAUTION por 30 s | ≥ 180% ou I²t esgotado | LED vermelho piscando |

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
| `VIB SEM CORRENTE?` / `CORRENTE SEM VIB?` | sinais incoerentes, possível falha de sensor | | |

---

## 5. 🔌 Hardware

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
| **Buzzer passivo (alarme)** | D33 (conector RELAY) | alarme do escoamento turbulento + sirene manual (o relé foi desativado: `RELAY_ENABLED`) |
| **Servo (flap)** | D25 (conector SERVO) | 0° recolhido · 40° acionado, a 60°/s |

---

## 6. 🚀 Início rápido

### Firmware (a placa)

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

Fixe a placa na superfície de teste (solta, ela "pula" e mede impacto em vez de vibração). **Toque curto** no botão reconhece um WARNING travado ou, com o alarme do painel soando, **silencia o buzzer** localmente; sem alarme ativo, troca a tela. **Segurar 3 s** calibra a referência da placa (opcional: o painel usa a própria referência e não depende dessa calibração).

### Dashboard (o operador)

```bash
cd dashboard
cp config.example.js config.js     # preencher apiKey e databaseURL do Firebase
python3 -m http.server 8080        # abrir http://localhost:8080
```

Siga o passo a passo da [seção 1](#1--como-funciona). Para mexer no painel e testá-lo:

```bash
cd dashboard
npm ci
npm run check        # 40 testes unitários + 95 testes e2e (placa simulada, sem rede e sem tocar o banco real)
```

---

## 7. 🔬 Ferramentas de análise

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

## 8. ☁️ Firebase e dashboard

A placa grava a telemetria em `hums/<deviceId>/` via REST/HTTPS, numa tarefa própria com fila de eventos para quando estiver sem rede:

| Nó | Quem grava | Frequência | Conteúdo |
|---|---|---|---|
| `live` | placa | 2 s | estado atual dos sinais + confirmação dos atuadores (`live.atuadores`) |
| `status` | placa | 10 s | batimento (online/offline), Wi-Fi, contadores |
| `spectrum/vib`, `spectrum/som` | placa | 5 s | espectro completo da FFT (hex, 0,5 dB/passo) |
| `history` | placa | 10 s | pontos de tendência |
| `events` | placa | na hora | mudanças de nível, calibrações, boots, **flap, alarme e buzzer** |
| `baseline/*`, `config` | placa | ao calibrar / conectar | referência e limites |
| **`cmd/atuadores`** | **painel** | a cada 5 s (renovação) | estado desejado do **alarme** e do **flap** |
| `audit/*` | painel | a cada ação do operador | quem acionou o quê (só criação) |

**O painel** ([`dashboard/`](dashboard/)) tem cinco seções:

| Seção | O que mostra |
|---|---|
| **Visão geral** | a asa e o escoamento animados, o estado (**laminar** ou **turbulento**), sensores contra a faixa padrão, gráficos no tempo, o **comando do flap** e a conexão com a placa |
| **Tendências** | 15 min, 1 h, 6 h e 24 h, com os limites e os eventos marcados |
| **Eventos** | os últimos 200, com filtros |
| **Espectros** | FFT atual, pico máximo, espectrograma de 5 min, exportação em PNG e CSV |
| **Dispositivo** | conexão, calibração e limites de alarme (somente leitura) |

**Cada seção tem um balão de ajuda** (ícone **i** no canto do cartão): ele explica o que a seção mostra e como usá-la, com avisos importantes em destaque. O botão **Sobre esta aba** explica a aba aberta. Abre com clique ou teclado, fecha com `Esc` e, no celular, vira um painel inferior. Exige um navegador com a Popover API (Chrome 114, Safari 17 e Firefox 125 ou mais novos); nos demais, o painel funciona igual, só sem os balões.

Tem tema claro e escuro, modo de alto contraste, pausa da animação, modo tela cheia e navegação por teclado (veja a seção de segurança e qualidade).

> Código do painel: `dashboard/app.js` (lógica) e `style.css`; o `index.html` só monta a página e define a CSP. O SDK do Firebase está versionado em `dashboard/vendor/` (sem CDN); para atualizá-lo: `cd dashboard && npm ci && npm run vendor`.

📘 **Contrato completo dos dados:** [`docs/firebase-dashboard.md`](docs/firebase-dashboard.md)
🖥️ **Ideia do dashboard (wireframes, telas, tecnologia):** [`docs/dashboard-ideia.md`](docs/dashboard-ideia.md)

---

## 9. 🗂️ Estrutura do repositório

```text
.
├── README.md
├── REQUISITOS.md                 requisitos e roteiro de validação (v0.1)
├── notes.md                      ideia original
├── firebase.json                 configuração do emulador para os testes das regras
├── .github/                      CI, CodeQL, Dependabot e CODEOWNERS
├── docs/
│   ├── firebase-dashboard.md     contrato de dados + requisitos da IHM
│   ├── dashboard-ideia.md        ideia visual do dashboard
│   ├── seguranca.md              ameaças e defesas
│   ├── runbook-seguranca.md      operação: incidente, chave, SDK, dependências
│   ├── plano-melhorias-dashboard.md  plano com tarefas e estimativas
│   └── img/
├── landing/                      landing page (apresentação, demonstração, VLibras, PWA)
├── dashboard/                    painel do operador (HTML, JS e CSS, sem build)
│   ├── app.js                    lógica do escoamento, alarme e flap
│   ├── analysis.js, charts.js    abas de tendências, eventos, espectros
│   ├── vendor/                   SDK do Firebase empacotado (sem CDN)
│   ├── tests/                    testes unitários (dados reais da placa)
│   └── e2e/                      testes Playwright com a placa simulada
├── firebase/                     regras do banco e seus testes (emulador)
└── firmware/                     projeto PlatformIO
    ├── platformio.ini            envs: esp32dev (placa) · native (testes no PC)
    ├── include/
    │   ├── config.h              todos os parâmetros e limites
    │   └── secrets.example.h     modelo das credenciais
    ├── lib/core/                 núcleo portável: FFT, detector, corrente, diagnóstico
    ├── src/
    │   ├── hal/                  drivers: MMA8452Q, ADC, NVS, buzzer, servo
    │   ├── ui/                   OLED, LED RGB, bar graph
    │   ├── net/                  Firebase (tarefa, fila offline, leitura de comandos)
    │   ├── actuators.*           alarme e flap comandados pelo painel
    │   └── main.cpp              tarefas FreeRTOS e integração
    ├── test/test_core/           20 testes com sinais sintéticos
    └── tools/                    fft_plot.py, som.py, requirements.txt
```

---

## 10. 🔒 Segurança e qualidade

**Segurança**

- **Credenciais nunca vão para o git:** ficam em `firmware/include/secrets.h` e `dashboard/config.js`, ambos ignorados. O repositório só traz os modelos `*.example.*`. O `gitleaks` roda no CI e no pre-commit.
- A *API key* do Firebase não é um segredo forte (vai no código do dashboard); quem protege os dados são as **regras do banco** (`firebase/database.rules.json`): escrita da telemetria só pela placa registrada, validação de tipos e tamanhos, e `cmd/` validado.
- O painel roda com **CSP restritiva** (sem script inline, sem CDN) e valida os dados antes de usá-los; o que vem do banco nunca vira HTML.
- **Pendentes:** o login é **anônimo** (qualquer pessoa com a URL do banco e a chave consegue gravar em `cmd/`), e a conexão TLS da placa ainda não valida o certificado do servidor (`setInsecure`). Ver [`docs/seguranca.md`](docs/seguranca.md) e o [`runbook`](docs/runbook-seguranca.md).

**Qualidade**

- **Firmware:** 20 testes do núcleo no PC (`pio test -e native`).
- **Painel:** 40 testes unitários e 95 testes e2e (layout em notebooks e celular, landing e PWA, ciclo laminar/turbulento/alarme/flap, CSP, acessibilidade com axe-core), todos contra uma placa simulada.
- **Regras do Firebase:** 24 testes no emulador, mais conferência com dados reais da placa.
- **CI:** segredos, testes, e2e, auditoria de dependências e CodeQL.
- **Acessibilidade:** leitor de tela (anúncios só quando o estado muda), teclado, tema claro e escuro, alto contraste, pausa da animação e estado que não depende só de cor.

---

## 11. 🧭 Situação e roadmap

- [x] Identificação do hardware (MMA8452Q, microfone com áudio bruto, slider invertido)
- [x] Núcleo DSP + 20 testes no PC
- [x] Firmware na placa: aquisição por interrupção, FFT, detectores, display e alarmes locais
- [x] Ferramentas de análise em Python (FFT ao vivo, validação do microfone)
- [x] Integração com o Firebase Realtime Database
- [x] Dashboard do operador: escoamento laminar/turbulento, alarme e acionamento do flap
- [x] Comandos pelo Firebase com renovação (a placa recolhe o flap e desliga o alarme em 20 s sem o painel)
- [x] Buzzer (alarme) e servo (flap) na placa, com confirmação em `live.atuadores`
- [x] Regras do Firebase com validação, auditoria das ações e testes
- [x] CI, testes e2e, análise de segurança e acessibilidade
- [ ] **Login de operador** (hoje anônimo) e verificação de aplicativo (App Check)
- [ ] Ajuste empírico dos limites e do padrão (experimentos com 1 e 2 celulares)
- [ ] Filtro *notch* para a interferência do acelerômetro no microfone (harmônicos de ~810 Hz)
- [ ] Validação do certificado TLS na placa
- [ ] Confirmação física no botão da placa antes de acionar o flap (decisão do grupo)
- [ ] Separar a regra de turbulência do `app.js` em módulo, para testá-la sem navegador
- [ ] REQUISITOS v0.2 (som, corrente e Firebase)

> Os testes do painel usam uma placa **simulada**: provam a lógica do painel, não a integração com o hardware nem com o Firebase real. Essa integração é verificada à mão.

---

## 12. 👥 Equipe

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
