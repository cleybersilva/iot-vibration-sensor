# Ideia de dashboard: Monitor HUMS (vibração · som · corrente)

> **Para:** quem vai desenvolver o dashboard
> **Objetivo:** uma página web que recebe os dados da placa ESP32 pelo Firebase e mostra o estado da máquina e a análise de frequências (FFT), no estilo do nosso script de análise em Python (`tools/fft_plot.py`).
> **Contrato completo dos dados:** [`firebase-dashboard.md`](firebase-dashboard.md). Este documento é a **ideia visual e de uso**; o outro detalha cada campo.
> 🔒 **URL do banco e API key não estão neste repositório (público).** Peça ao responsável pelo projeto Firebase ou veja na console: *Configurações do projeto → Geral*. Onde aparecer `<FIREBASE_DATABASE_URL>`, use a URL real.

---

## 1. Em uma frase

> **"Olhou, entendeu":** em 2 segundos a pessoa sabe se a máquina está bem; em mais 10 segundos ela vê **por que** não está, olhando os espectros.

A placa já faz toda a análise: FFT, comparação com a referência, níveis de alerta e diagnóstico. O dashboard **só lê o Firebase e desenha**. Não há backend para escrever.

---

## 2. De onde vêm os dados

Banco: **Firebase Realtime Database**, `<FIREBASE_DATABASE_URL>`
Placa: **`hums/esp32-3397e0/`** (já está enviando dados agora; dá para desenvolver com dados reais).

| Nó | Atualiza | Usado em |
|---|---|---|
| `live` | a cada 2 s | cabeçalho, cartões, gauge |
| `status` | a cada 10 s | barra de conexão (online/offline) |
| `spectrum/vib`, `spectrum/som` | a cada 5 s | gráficos de FFT e espectrogramas |
| `history` | +1 ponto a cada 10 s | tendências |
| `events` | quando um nível muda | linha do tempo de alarmes |
| `baseline/vib`, `baseline/som` | ao calibrar | linha de "normal" nos gráficos |
| `config` | ao conectar | linhas de limite nos gráficos |

Basta assinar cada nó com `onValue`: o Firebase empurra as atualizações, sem polling.

---

## 3. Layout geral

Uma página só, em **duas zonas**:
- **em cima, "a máquina está bem?"**: sempre visível;
- **embaixo, "por quê?"**: abas com a análise.

```
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ ● ONLINE  esp32-3397e0   último dado: há 1 s   Wi-Fi -57 dBm   fw 0.2        [placa ▾]  │  ← barra de status
├──────────────────────────────────────────────────────────────────────────────────────────┤
│ ▌ CAUTION   DESBALANCEAMENTO                                       desde 14:32:05      ▐ │  ← faixa de nível geral
│ ▌ ⚠ alarme travado: reconhecer no botão da placa                                       ▐ │
├────────────────────────────┬────────────────────────────┬────────────────────────────────┤
│ VIBRAÇÃO        [CAUTION]  │ SOM             [NORMAL]   │ CORRENTE          [NORMAL]     │
│                            │                            │                                │
│      +3,2 dB               │      +1,1 dB               │      ╭───────────╮  0,48 A      │
│   vs. referência           │   vs. referência           │     ╱  ▲100%     ╲  96 %        │  ← cartões
│                            │                            │    ▕─────●────────▏             │
│ 0,084 g · 182,8 Hz         │ −22,8 dBFS · 570 Hz        │ I²t ▓▓░░░░░░░░ 18 %            │
│ causa: pico novo 196 Hz    │ causa: —                   │ causa: —                       │
│ ⌁⌁⌁⌁⌁⌁⌁⌁╱╲⌁⌁ 10 min        │ ⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁ 10 min        │ ⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁ 10 min            │
├────────────────────────────┴────────────────────────────┴────────────────────────────────┤
│  [ Espectros (FFT) ]   [ Tendências ]   [ Eventos ]   [ Dispositivo ]                    │  ← abas
├──────────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                          │
│                              (conteúdo da aba, seções 5 a 8)                              │
│                                                                                          │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 4. Zona de cima: "a máquina está bem?"

### 4.1 Barra de status

| Elemento | Fonte | Regra |
|---|---|---|
| ● ONLINE / ● OFFLINE | `status.ts` | **OFFLINE se `Date.now() − status.ts > 30 s`** (a placa manda um batimento a cada 10 s) |
| "último dado: há X s" | `live.ts` | atualizar o texto a cada segundo; acima de 6 s fica âmbar (*dado velho*) |
| Wi-Fi | `status.rssi_dbm` | −50 ótimo · −70 ok · < −80 ruim |
| seletor de placa | chaves de `hums/` | hoje só existe uma, mas já deixar pronto |

**Placa offline:** tudo abaixo fica **esmaecido** (opacidade 40%) e aparece "dados de hh:mm:ss". Nunca mostrar um valor velho como se fosse atual.

### 4.2 Faixa de nível geral

- Texto grande: `live.nivel` + `live.diag`, com a cor do nível (§9).
- "desde hh:mm:ss": horário do último evento de `canal = "geral"`.
- Se algum `live.*.travado = true`: segunda linha **"alarme travado: reconhecer no botão da placa"**.
- NORMAL: faixa discreta (cinza), sem chamar atenção.

### 4.3 Cartões (vibração, som, corrente)

O **número grande** é o desvio em relação ao normal (`delta_db`), que é o que decide o alarme. Valores absolutos ficam menores, embaixo.

| | Vibração | Som | Corrente |
|---|---|---|---|
| selo | `live.vib.lvl` | `live.som.lvl` | `live.cor.lvl` |
| número grande | `vib.delta_db` dB | `som.delta_db` dB | gauge com `cor.pct` |
| linha 2 | `rms_g` g · `f_hz` Hz | `dbfs` dBFS · `f_hz` Hz | `cor.a` A · barra `i2t_pct` |
| linha 3 | `causa` | `causa` | `causa` |
| sparkline | `history.vib.delta_db` | `history.som.delta_db` | `history.cor.pct` |

- **Gauge da corrente:** de 0 a 200%, com marca em 100% (nominal) e faixas em 120% (âmbar) e 180% (vermelho), lidas de `config.cor`.
- **Estados especiais:**
  - `SEM_REF` → o número grande vira "não calibrado", com uma dica: *segure o botão da placa 3 s*;
  - `calibrando: true` → "calibrando…" com um spinner (dura 15 s);
  - `PARADO` → "máquina parada", tudo cinza.

---

## 5. Aba "Espectros (FFT)": a principal

É a versão web do `fft_plot.py`. A referência visual é esta (feita pelo script em Python com dados reais da placa):

![Referência: plot da FFT em Python](img/fft_plot_referencia.png)

Mesma organização: **2 colunas** (vibração | som) × **2 linhas** (espectro em cima, espectrograma embaixo).

```
┌──────────────── VIBRAÇÃO ─────────────────┬───────────────── SOM ─────────────────────┐
│ CAUTION +3,2 dB · rms 0,084 g · 810 Hz    │ NORMAL +1,1 dB · −22,8 dBFS · 7997 Hz     │
│  dB                    ▼182.8 Hz          │ dBFS   ▼570 Hz         :      :  ▼3240 Hz │
│ -10┤                   │▼196.9 Hz         │   0┤                   :      :   │       │
│    │       ---- pico máximo (tracejado)   │    │   ╷               :      :   │       │
│ -50┤      ╱╲      ┃╻   ────── atual       │ -40┤  ╱╲╱╲     ╷       :╷     :╷  │       │
│    │ ╱╲╱╲╱  ╲╱╲╱╲╱┃┃╲╱╲╱╲╱╲╱╲╱╲╱╲         │    │╱    ╲╱╲╱╲╱╲╱╲╱╲╱╲┃╲╱╲╱╲┃╲╱┃╲╱╲    │
│-100┼──────────────────────────────── Hz   │ -90┼──────────────────────────────── Hz  │
│    0     100     200     300     400      │    0     1k     2k     3k     4k         │
│           ┆ = picos da referência         │      : = interferência (ODR×n)           │
├───────────────────────────────────────────┼───────────────────────────────────────────┤
│ Hz ▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒   │ Hz ▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒   │
│ 200 ░░░░░░░░░░░░░░░░░░░░████████████████   │ 3k ███████████████████████████████████  │
│     ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░   │    ░░░░░░░░░░░░░░▓▓▓▓▓▓▓▓░░░░░░░░░░░░   │
│   0 ──────────────────────────────── t    │  0 ──────────────────────────────── t    │
│    −5 min                          agora  │    −5 min                          agora  │
└───────────────────────────────────────────┴───────────────────────────────────────────┘
 [⏸ pausar]  [↺ zerar pico máximo]  [☐ referência]  [☐ interferência]  [⤓ PNG]  [⤓ CSV]
```

### 5.1 Espectro (gráfico de linha)

| Camada | Como fazer |
|---|---|
| **Atual** (linha contínua) | decodificar `spectrum/*.d` (função no §10). x = `k × df` Hz, y = dB |
| **Pico máximo** (tracejada) | no navegador: `hold[k] = max(hold[k], atual[k])` a cada espectro recebido. Botão para zerar |
| **Picos ▼** com o rótulo "182,8 Hz" | `spectrum/*.pk` → `[Hz, amplitude]`; y = `20·log10(amplitude)` |
| **Referência** (linhas verticais finas ┆) | `baseline/*.picos_hz`: mostra o que é **normal**. Um pico **fora** dessas linhas é **novo**, e é isso que dispara o alarme de "pico novo" |
| **Interferência** (som, pontilhado `:`) | harmônicos da taxa do acelerômetro, um ruído elétrico conhecido. Para n = 1…10: `f = (n · live.vib.fs_hz) mod 8000`; se `f > 4000`, `f = 8000 − f`. Rótulo "ODR×n" |
| Hover | mostrar "frequência Hz · valor dB" sob o cursor |

Escalas fixas, para dar para comparar ao longo do tempo: **vibração −100 a −10 dB** (re 1 g), 0–405 Hz; **som −90 a 0 dBFS**, 0–4000 Hz.

### 5.2 Espectrograma (mapa de calor)

- O dashboard **guarda os últimos 60 espectros** de cada canal (1 a cada 5 s ≈ **5 minutos**) numa matriz `[frequência × tempo]` e desenha um heatmap.
- Escala de cor fixa (mesmos limites do espectro), paleta escura→clara (ex.: *magma* / *inferno*).
- **Como ler:**
  - linha horizontal = tom constante (motor, interferência);
  - linha que aparece de repente = fonte nova (2º celular);
  - linha inclinada = rotação mudando.
- Ao abrir a página, o espectrograma começa vazio e vai enchendo (não há histórico de espectros no banco).

### 5.3 Botões

**Pausar** (congela os gráficos; os dados continuam chegando em segundo plano), **zerar pico máximo**, **mostrar/ocultar referência e interferência**, **exportar PNG** (do gráfico) e **CSV** (frequência, dB atual, dB pico máximo).

---

## 6. Aba "Tendências"

```
 período: [15 min] [1 h] [24 h] [7 d]
┌──────────────────────────────────────────────────────────────────────────┐
│ Desvio (dB)        ─── vibração   ─── som                                │
│ +6 ┤- - - - - - - - - - - - - - - - - - - - - - - - - - - WARNING (vib)  │
│+2.5┤- - - - - - - - - - - - - - - - - ╱╲- - - - - - - - - CAUTION (vib)  │
│ 0  ┤⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁╱  ╲⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁⌁  │
│    ▕▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔██████▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▏ │ ← faixa colorida pelo nível
│                                   ▲ evento                               │
├──────────────────────────────────────────────────────────────────────────┤
│ Corrente (%)  ─── pct   ─── I²t                linhas: 100 / 120 / 180 % │
├──────────────────────────────────────────────────────────────────────────┤
│ Frequência dominante (Hz)  ─── vibração   ─── som                        │
└──────────────────────────────────────────────────────────────────────────┘
```

- Fonte: `history`, sempre com `orderByChild("ts")` + `startAt(agora − período)`. **Nunca baixar o nó inteiro.**
- **Linhas de limite** lidas de `config` (advisory/caution/warning de cada canal), e não fixas no código, porque ainda vamos ajustá-las.
- Uma **faixa fina no rodapé** de cada gráfico pintada pelo `nivel` de cada ponto, e um **▲ marcador** em cada evento (`events`).
- Gráficos com o eixo do tempo **sincronizado**: dar zoom em um aplica o zoom em todos.

---

## 7. Aba "Eventos"

```
 filtros: canal [todos ▾]  severidade [≥ ADVISORY ▾]          últimas 24 h:  3 WARNING · 7 CAUTION · 12 ADVISORY
┌──────────┬────────┬───────────────────────────┬───────────────────────────┬────────┐
│ hora     │ canal  │ mudança                   │ causa                     │ valor  │
├──────────┼────────┼───────────────────────────┼───────────────────────────┼────────┤
│ 14:32:05 │ vib    │ NORMAL → [CAUTION]        │ pico novo 196Hz           │ +2,9 dB│
│ 14:31:40 │ som    │ ADVISORY → NORMAL         │ +0,8dB                    │ +0,8 dB│
│ 14:20:11 │ calib  │ vib → OK                  │ OK                        │        │
│ 14:19:50 │ boot   │                           │ fw 0.2                    │        │
└──────────┴────────┴───────────────────────────┴───────────────────────────┴────────┘
```

- Fonte: `events`, `orderByChild("ts")` + `limitToLast(200)`, com o mais recente em cima.
- Um evento novo entra no topo com um destaque breve (*flash* de 1 s).
- Clicar num evento abre a aba **Tendências** centrada naquele horário.

---

## 8. Aba "Dispositivo"

- **Conexão** (`status`): IP, RSSI, tempo ligado (`up_s` → "2 h 14 min"), firmware, autenticação, envios/falhas, eventos na fila/descartados, `overruns` (deveria ficar ~0).
- **Referência / calibração** (`baseline/vib` e `baseline/som`): data da calibração, RMS médio ± desvio, frequência dominante, picos. Aviso se a calibração tiver mais de 7 dias.
- **Limites** (`config`): tabela somente leitura.

---

## 9. Visual

Estilo **"IHM de alto desempenho"** (o mesmo princípio de painéis industriais e cockpits): **cinza quando está tudo bem, cor só quando algo está anormal.**

| Nível | Cor | Uso |
|---|---|---|
| `NORMAL`, `PARADO`, `SEM_REF` | cinza (`#9aa0a6`) | estado sem destaque |
| `ADVISORY` | azul (`#4dabf7`) | selo e faixa |
| `CAUTION` | âmbar (`#fab005`) | selo, faixa e borda do cartão |
| `WARNING` | vermelho (`#fa5252`) | selo, faixa e cartão; **pisca só enquanto `travado`** |

- **Tema escuro** (fundo `#1e1f22`, cartões `#2a2c30`): combina com o espectrograma e cansa menos numa tela ligada o dia inteiro.
- Sempre **texto + cor** no selo ("CAUTION"), nunca só cor.
- Números com **unidade** e casas decimais fixas (para não "dançarem" a cada atualização): `+3,2 dB`, `0,084 g`, `182,8 Hz`.
- A zona de cima deve caber num **celular**; as abas de análise podem exigir tela maior.

---

## 10. Sugestão de tecnologia

| Parte | Sugestão | Por quê |
|---|---|---|
| App | HTML + JavaScript (ou React/Vite, se preferir) | página única, sem servidor |
| Dados | **Firebase JS SDK** (`firebase/database`, `firebase/auth`) | `onValue` entrega em tempo real |
| Gráficos | **Plotly.js** | linha, **heatmap** (espectrograma) e **gauge** prontos, com hover, zoom e exportação PNG |
| Hospedagem | **Firebase Hosting** | mesmo projeto, `firebase deploy` |

Esqueleto da ligação com os dados:

```js
import { initializeApp } from "firebase/app";
import { getAuth, signInAnonymously } from "firebase/auth";
import { getDatabase, ref, onValue, query, orderByChild, limitToLast, startAt } from "firebase/database";

const app = initializeApp({ apiKey: "<da console do Firebase>",
                            databaseURL: "<FIREBASE_DATABASE_URL>" });
await signInAnonymously(getAuth(app));      // quando as regras exigirem login (ver firebase-dashboard.md §2)
const db = getDatabase(app);
const dev = "hums/esp32-3397e0";

onValue(ref(db, `${dev}/live`),   s => atualizarTopo(s.val()));
onValue(ref(db, `${dev}/status`), s => atualizarConexao(s.val()));
onValue(ref(db, `${dev}/config`), s => limites = s.val());
onValue(ref(db, `${dev}/baseline`), s => referencia = s.val());
onValue(ref(db, `${dev}/spectrum/vib`), s => novoEspectro("vib", decodificar(s.val())));
onValue(ref(db, `${dev}/spectrum/som`), s => novoEspectro("som", decodificar(s.val())));
onValue(query(ref(db, `${dev}/events`), orderByChild("ts"), limitToLast(200)),
        s => atualizarEventos(Object.values(s.val() ?? {}).reverse()));

function carregarTendencias(periodoMs) {
  return onValue(query(ref(db, `${dev}/history`), orderByChild("ts"), startAt(Date.now() - periodoMs)),
                 s => desenharTendencias(Object.values(s.val() ?? {})));
}

// espectro: cada 2 caracteres hex de "d" = 1 ponto;  dB = byte * q + db0
function decodificar(j) {
  const n = j.d.length / 2, freq = new Array(n), db = new Array(n);
  for (let k = 0; k < n; k++) { freq[k] = k * j.df; db[k] = parseInt(j.d.substr(2 * k, 2), 16) * j.q + j.db0; }
  return { freq, db, picos: j.pk, ts: j.ts };
}

// espectrograma: últimas 60 colunas por canal
const hist = { vib: [], som: [] };
function novoEspectro(canal, e) {
  hist[canal].push(e.db);
  if (hist[canal].length > 60) hist[canal].shift();
  // Plotly.react(divEspectro, [...atual, pico máximo, marcadores...]);
  // Plotly.react(divEspectrograma, [{ type: "heatmap", z: transpor(hist[canal]), zmin, zmax, colorscale: "Inferno" }]);
}
```

---

## 11. Ordem sugerida de desenvolvimento

| Etapa | Entrega | Pronto quando… |
|---|---|---|
| 1 | Barra de status + regra de offline | desligar a placa → vira OFFLINE em ~30 s |
| 2 | Faixa de nível + 3 cartões | mexer no slider da placa → o cartão da corrente muda em ~2 s |
| 3 | **Espectros**: linha atual + picos + pico máximo | tocar um tom de 1000 Hz perto da placa → pico em ~1000 Hz no gráfico do som |
| 4 | Espectrogramas | o tom aparece como uma linha horizontal; ao trocar a frequência, a linha muda de altura |
| 5 | Referência, interferência, exportar | — |
| 6 | Tendências | — |
| 7 | Eventos | colocar o 2º celular → aparece um evento `vib → CAUTION` |
| 8 | Dispositivo + publicar no Hosting | link funcionando no celular |

**Para testar sem a placa:** os dados reais já estão no banco. Com a placa desligada, os nós ficam com o último valor recebido, o que serve para desenvolver o layout (e para testar o estado OFFLINE).

---

## 12. Fora do escopo por enquanto

- **Enviar comandos para a placa** (reconhecer alarme, recalibrar): por segurança isso exigirá confirmação física no botão da placa. Fica para uma próxima versão; **o dashboard é só de leitura**.
- Login com usuários e permissões diferentes.
- Comparar várias placas lado a lado.
