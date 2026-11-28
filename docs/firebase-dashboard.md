# Monitor HUMS: integração com Firebase e requisitos do dashboard (IHM)

> **Para:** quem está desenvolvendo o dashboard no Firebase
> **Versão do firmware:** 0.2 · **Data:** 2026-11-28
> **Status:** a placa já está gravando no Realtime Database (`hums/esp32-3397e0`). Todos os exemplos JSON abaixo foram copiados do banco real.
> 🔒 **URL do banco e API key não estão neste repositório (público).** Peça ao responsável pelo projeto Firebase ou veja na console: *Configurações do projeto → Geral*. Onde aparecer `<FIREBASE_DATABASE_URL>`, use a URL real.

---

## 1. O que é o sistema

Uma placa ESP32 monitora a "saúde" de uma máquina rotativa, no estilo dos sistemas **HUMS** (*Health and Usage Monitoring System*) de aeronaves. São três sinais:

| Sinal | Sensor | O que mede | No protótipo |
|---|---|---|---|
| **Vibração** | acelerômetro MMA8452Q (3 eixos, 810 Hz) | saúde mecânica: desbalanceamento, folga | celular vibrando sobre a placa |
| **Som** | microfone (8 kHz) | rolamento, atrito, ruído anormal | ruído perto do microfone |
| **Corrente** | potenciômetro deslizante | carga elétrica do motor | **simulada**: o slider faz o papel da corrente de uma ventoinha |

Toda a análise acontece **na placa**: FFT, comparação com uma referência calibrada, níveis de alerta e diagnóstico. O Firebase só **recebe resultados**. O dashboard não precisa calcular nada além de decodificar o espectro (§5) e desenhar.

```
┌──────────── ESP32 ────────────┐        HTTPS (REST)        ┌──── Firebase RTDB ────┐       ┌── Dashboard ──┐
│ sensores → FFT → detector →   │ ─────────────────────────► │ hums/<device>/...     │ ◄──── │ (Web, onValue) │
│ diagnóstico → OLED/LEDs/relé  │  PUT live/spectrum/status  │ live, spectrum,       │       │  IHM          │
│                               │  POST history/events       │ history, events, ...  │       │               │
└───────────────────────────────┘                            └───────────────────────┘       └───────────────┘
```

A placa funciona sozinha mesmo sem rede: o display, os LEDs e o relé não dependem do Firebase. Sem conexão, os eventos ficam numa fila (até 32) e são enviados quando a rede volta.

---

## 2. Configuração do Firebase (ação necessária)

### 2.1 Situação atual

- O banco está em **modo de teste**, com leitura e escrita abertas para qualquer pessoa. ⚠️ **O modo de teste expira 30 dias após a criação do banco**, e aí a placa para de gravar. Vale conferir a data em *Realtime Database → Regras*.
- O **login anônimo está desabilitado**, por isso a placa grava sem token (`"auth":"aberto"` em `/status`).

### 2.2 O que recomendo configurar

1. **Habilitar o login anônimo:** *Authentication → Sign-in method → Anônimo → Ativar*.
   A placa já está programada para isso: no próximo boot ela faz login sozinha e passa a mostrar `"auth":"anon"` em `/status`. Nada muda no firmware.
2. **Trocar as regras** para exigir autenticação. O dashboard também precisa logar (anônimo, ou e-mail/senha se quiserem controlar quem vê):

```json
{
  "rules": {
    "hums": {
      ".read": "auth != null",
      "$device": {
        ".write": "auth != null",
        "history": { ".indexOn": ["ts"] },
        "events":  { ".indexOn": ["ts"] }
      }
    }
  }
}
```

> A *API key* do Firebase **não é secreta**: ela fica no código do site, e isso é normal. Quem protege os dados são as **regras** acima. Por isso não vale a pena ficar no modo aberto.

---

## 3. Árvore de dados

Tudo fica sob `hums/<deviceId>/`. O `deviceId` vem do MAC da placa; a nossa é **`esp32-3397e0`**. Se entrarem mais placas, cada uma aparece como um irmão em `hums/`.

| Caminho | Operação | Frequência | Conteúdo |
|---|---|---|---|
| `live` | PUT (sobrescreve) | a cada **2 s** | estado atual completo dos 3 sinais + diagnóstico |
| `status` | PUT (sobrescreve) | a cada **10 s** | batimento: online, Wi-Fi, contadores de comunicação |
| `spectrum/vib` | PUT (sobrescreve) | a cada **5 s** | espectro completo da vibração (256 pontos, 0–405 Hz) |
| `spectrum/som` | PUT (sobrescreve) | a cada **5 s** | espectro completo do som (512 pontos, 0–4 kHz) |
| `history/<pushId>` | POST (acrescenta) | a cada **10 s** | ponto de tendência (versão resumida do `live`) |
| `events/<pushId>` | POST (acrescenta) | **na hora**, quando um nível muda | log de alarmes, calibrações e boots |
| `baseline/vib`, `baseline/som` | PUT | ao calibrar e no boot | referência (assinatura "normal") de cada canal |
| `config` | PUT | ao conectar | limites de alarme e parâmetros (para desenhar linhas de limite) |
| `cmd/atuadores` | **o dashboard grava** | a cada 5 s (renovação) | estado desejado do alarme e do flap (§4.8) |
| `cmd/buzzer` | **o dashboard grava** | quando o operador aciona | sirene manual por N segundos (§4.8) |

**Timestamps:** todo `ts` é o **horário do servidor do Firebase** em milissegundos desde 1970 (`ServerValue.TIMESTAMP`), ou seja, o mesmo de `Date.now()`. `up_ms` / `up_s` é o tempo desde o boot da placa.

---

## 4. Formato de cada nó

### 4.1 `live`: estado atual

```json
{
  "ts": 1795874242551, "up_ms": 46981,
  "nivel": "WARNING",
  "diag": "ESFORCO/ATRITO",
  "vib": { "lvl": "SEM_REF", "rms_g": 0.00541, "delta_db": 0.0, "f_hz": 10.6, "fs_hz": 810.5,
           "travado": false, "causa": "calibrar", "calibrando": false },
  "som": { "lvl": "ADVISORY", "dbfs": -16.5, "delta_db": 9.06, "f_hz": 570,
           "travado": false, "causa": "+9.5dB", "calibrando": false },
  "cor": { "lvl": "WARNING", "a": 0.0, "pct": 0, "i2t_pct": 0,
           "travado": true, "causa": "instantaneo" }
}
```

| Campo | Significado | Unidade |
|---|---|---|
| `nivel` | nível **geral** (o pior dos três, ver §6) | — |
| `diag` | diagnóstico provável cruzando os 3 sinais (ver §6.3) | texto, até 21 caracteres |
| `*.lvl` | nível de cada canal | ver §6 |
| `*.delta_db` | **desvio em relação à referência calibrada**: é *o* número do alarme | dB (0 = igual ao normal) |
| `*.travado` | alarme WARNING travado: só sai quando alguém reconhece no botão da placa | bool |
| `*.causa` | o que disparou o nível atual (ex.: `+3.2dB`, `pico novo 196Hz`, `termico I2t`) | texto |
| `*.calibrando` | calibração em andamento (dura 15 s) | bool |
| `vib.rms_g` | intensidade da vibração | g (aceleração da gravidade) |
| `vib.f_hz` | frequência dominante da vibração | Hz |
| `vib.fs_hz` | taxa de amostragem real do acelerômetro | Hz |
| `som.dbfs` | nível sonoro absoluto (0 = saturação do microfone) | dBFS |
| `som.f_hz` | frequência dominante do som | Hz |
| `cor.a` | corrente simulada | A |
| `cor.pct` | corrente em % da nominal (0,5 A) | % |
| `cor.i2t_pct` | "aquecimento" do motor: 100% = desarme térmico | % |

### 4.2 `status`: saúde da placa e da comunicação

```json
{ "online": true, "ts": 1795874239817, "up_s": 44, "fw": "0.2", "ip": "172.26.71.219", "rssi_dbm": -57,
  "auth": "aberto", "enviados": 22, "falhas": 0, "eventos_na_fila": 1, "eventos_descartados": 0, "overruns": 3 }
```

> **Como detectar a placa offline:** o Realtime Database não avisa quando um cliente REST cai, então `online` nunca vira `false` sozinho. O dashboard deve considerar a placa **OFFLINE se `Date.now() - status.ts > 30000`** (3 batimentos perdidos). Use também `live.ts` para marcar dados velhos (*stale*) se tiver mais de ~6 s.

### 4.3 `spectrum/vib` e `spectrum/som`: resultado da FFT

```json
{ "ts": 1795874245266, "df": 7.81006, "rms": 0.094651, "db0": -120, "q": 0.5,
  "pk": [[68.55, 0.024326], [87.42, 0.022015], [108.35, 0.018191], [277.95, 0.017017]],
  "d": "5a5c61...(1024 caracteres hex)" }
```

| Campo | Significado |
|---|---|
| `df` | resolução: Hz por ponto (bin). vib ≈ 1,58 Hz; som ≈ 7,81 Hz |
| `d` | o espectro: cada 2 caracteres hex = 1 ponto. **Decodificação no §5** |
| `db0`, `q` | escala da codificação: `dB = byte * q + db0` |
| `pk` | até 4 picos que a placa encontrou: `[frequência Hz, amplitude]`, maior primeiro. A frequência é interpolada, mais precisa que `df` |
| `rms` | RMS do sinal nessa janela (g ou fração do fundo de escala) |

Unidade do dB: **vib = dB relativo a 1 g**; **som = dBFS**.

### 4.4 `history/<pushId>`: tendência

Igual ao `live`, sem os campos de texto e flags (mais leve):

```json
{ "ts": 1795874271004, "up_ms": 75378, "nivel": "WARNING", "diag": "SOBRECORRENTE",
  "vib": { "lvl": "SEM_REF", "rms_g": 0.00423, "delta_db": 0.0, "f_hz": 9.6 },
  "som": { "lvl": "NORMAL", "dbfs": -22.8, "delta_db": 2.83, "f_hz": 60 },
  "cor": { "lvl": "WARNING", "a": 0.0, "pct": 0, "i2t_pct": 0 } }
```

### 4.5 `events/<pushId>`: log de alarmes

```json
{ "ts": 1795874240518, "up_ms": 43792, "canal": "som", "de": "NORMAL", "para": "ADVISORY",
  "causa": "+9.5dB", "valor": 3.54 }
```

| `canal` | quando | `de` / `para` |
|---|---|---|
| `vib`, `som`, `cor` | o nível do canal mudou | níveis (§6) |
| `geral` | o nível geral mudou | níveis; `causa` traz o diagnóstico |
| `calib` | terminou uma calibração | `de` = canal (`vib`/`som`), `para` = `OK`/`FALHOU`, `causa` = motivo |
| `boot` | a placa reiniciou | `causa` = versão do firmware |

`valor`: desvio em dB (vib/som) ou % da nominal (cor) no momento do envio.

### 4.6 `baseline/vib` e `baseline/som`: referência calibrada

```json
{ "ts": 1795874226241, "unidade": "fs", "rms_media": 0.052396, "rms_desvio": 0.017917,
  "f_dom_hz": 3240.41, "amp_dom": 0.016321, "picos_hz": [3240.41, 2429.93, 209.8] }
```

Mostra **como é o "normal"** de cada canal. `ts` = quando foi calibrado. `unidade`: `g` (vib) ou `fs` (som).

### 4.7 `config`: limites e parâmetros

```json
{ "fw": "0.2",
  "vib": { "n": 512, "odr_hz": 800, "piso_g": 0.006, "advisory_db": 1.5, "caution_db": 2.5, "warning_db": 6.0,
           "histerese_db": 1.0, "escalonamento_s": 30 },
  "som": { "n": 1024, "fs_hz": 8000, "advisory_db": 6.0, "caution_db": 10.0, "warning_db": 16.0,
           "histerese_db": 2.0, "escalonamento_s": 30 },
  "cor": { "nominal_a": 0.5, "fundo_escala_a": 1.0, "advisory_pct": 100, "caution_pct": 120,
           "instantaneo_pct": 180, "i2t_limite": 10.0 },
  "periodos_ms": { "live": 2000, "spectrum": 5000, "history": 10000, "status": 10000 } }
```

Use esses valores para **desenhar as linhas de limite** nos gráficos, em vez de fixar números no código do dashboard: os limites ainda vão ser ajustados nos experimentos.

### 4.8 `cmd`: comandos do dashboard para a placa

A placa lê `cmd/` a cada 1 s e **confirma** em `live` (não basta gravar: o dashboard deve esperar a confirmação).

**`cmd/atuadores`**: estado desejado, renovado a cada 5 s pelo painel que está no controle:

```json
{ "alarme": true, "flap": false, "ts": {".sv":"timestamp"}, "origem": "dash-ab12", "fluxo": "TURBULENTO" }
```

- **Validade:** se o `ts` não mudar por **20 s** (painel fechado, sem rede), a placa considera o controlador perdido, **desliga o alarme e recolhe o flap**.
- **Alarme:** o buzzer soa contínuo enquanto `alarme = true`. O botão da placa silencia localmente até o dashboard desligar e religar o alarme.
- **Flap:** o servo (D25) vai a 40° (acionado) ou 0° (recolhido), a 60°/s.
- Confirmação em `live.atuadores`: `{"alarme": soando, "alarme_pedido", "silenciado", "flap", "servo_graus", "controlador": "ok|perdido|nenhum", "origem"}`.

**`cmd/buzzer`**: sirene manual: `{"acao":"tocar"|"parar","duracao_s":10,"id":"<único>","ts":{".sv":"timestamp"},"origem":"..."}`. Cada `id` é executado uma vez; comando com mais de 15 s é ignorado; máximo de 30 s. A placa responde com `executado_em` e `resultado` no próprio nó, e o estado em `live.buzzer`.

**`live.som.mudo`**: `true` enquanto o buzzer toca (e por 0,5 s depois). Nesse período o microfone está ouvindo o próprio buzzer: **ignore o som** para não realimentar o alarme.

---

## 5. Decodificar o espectro (JavaScript)

```js
// j = conteúdo de spectrum/vib ou spectrum/som
function decodeSpectrum(j) {
  const n = j.d.length / 2;
  const freq = new Float32Array(n), db = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const byte = parseInt(j.d.substr(2 * k, 2), 16);
    freq[k] = k * j.df;
    db[k] = byte * j.q + j.db0;          // vib: dB re 1 g   |   som: dBFS
  }
  return { freq, db, peaks: j.pk };      // peaks: [[Hz, amplitude], ...]
}
// amplitude do pico em dB (para marcar no gráfico): 20 * Math.log10(amplitude)
```

---

## 6. Níveis, cores e diagnóstico

### 6.1 Níveis

| Nível | Significado | Cor sugerida | Destaque |
|---|---|---|---|
| `SEM_REF` | canal ainda não calibrado | cinza claro | texto "calibrar" |
| `PARADO` | máquina desligada (vibração abaixo do piso / corrente ~0) | cinza | — |
| `NORMAL` | dentro da referência | **sem cor** (cinza neutro) | — |
| `ADVISORY` | desvio leve: acompanhar | azul / ciano | baixo |
| `CAUTION` | anormal: atenção | âmbar / amarelo | médio |
| `WARNING` | crítico (na placa, o relé corta a máquina) | vermelho | alto; piscar só enquanto não reconhecido |

Ordem de severidade para comparar e ordenar: `SEM_REF = PARADO = NORMAL < ADVISORY < CAUTION < WARNING`.

### 6.2 Como a placa decide (para explicar na interface)

- **Vibração e som:** `delta_db = 20·log10(RMS atual / RMS de referência)`. ADVISORY/CAUTION/WARNING quando o desvio passa dos limites de `config`. A vibração também vai a CAUTION quando aparece um **pico de frequência novo** que não existe na referência (ex.: o segundo celular).
- **Persistência:** o nível só sobe se a condição durar algumas janelas seguidas (um esbarrão não vira alarme). **Histerese:** para descer, precisa ficar um pouco abaixo do limite.
- **Escalonamento:** CAUTION mantido por 30 s vira WARNING.
- **Corrente:** acima de 100% da nominal = ADVISORY, 120% = CAUTION, 180% = WARNING imediato. Também há um **desarme térmico I²t**: sobrecarga mantida aquece um "modelo térmico" (`i2t_pct`), e a 100% vira WARNING. A 150% isso leva ~8 s; a 120%, ~23 s.
- **WARNING travado:** o WARNING fica travado (`travado: true`) até alguém apertar o botão da placa.

### 6.3 Diagnóstico (`diag`)

| `diag` | Lógica |
|---|---|
| `TRAVAMENTO/SOBRECARGA` | corrente **e** vibração em alerta |
| `ESFORCO/ATRITO` | corrente **e** som em alerta |
| `SOBRECORRENTE` | só a corrente |
| `DESBALANC.+RUIDO` | vibração e som |
| `DESBALANCEAMENTO` | só a vibração |
| `RUIDO ANORMAL` | só o som |
| `VIB SEM CORRENTE?` / `CORRENTE SEM VIB?` | sinais incoerentes (sensor com defeito?): vira ADVISORY |
| `MAQUINA PARADA` · `OPERACAO NORMAL` · `CALIBRAR: botao 3s` | estados sem alerta |

---

## 7. O que o dashboard (IHM) precisa ter

### 7.1 Princípios de projeto

Seguir a linha das **IHMs de alto desempenho** (norma ISA-101, usada em salas de controle e cockpits):

- **Fundo neutro (cinza), cor só para anormalidade.** Se tudo estiver colorido o tempo todo, o alarme não se destaca.
- **As mesmas cores de nível em todo lugar** (§6.1), com texto ou ícone além da cor, porque nem todo mundo distingue cores.
- **Mostrar sempre a "idade" dos dados e o estado da comunicação.** Um valor velho exibido como atual é pior que nenhum valor.
- **O número que importa em destaque** (`delta_db` e o nível); os detalhes ficam um clique abaixo.
- **Comandos só pelo Firebase** (`cmd/`, §4.8), sempre com confirmação da placa em `live`.

### 7.2 Telas

#### Tela 1: Visão geral (página inicial)

- **Barra de status (topo):** device ID, **ONLINE/OFFLINE** pela regra do §4.2, "último dado há X s", RSSI do Wi-Fi, versão do firmware. OFFLINE em destaque e todos os valores esmaecidos (*stale*).
- **Faixa de nível geral:** `nivel` + `diag` em texto grande, com a cor do nível. Se algum canal estiver `travado`, mostrar **"Alarme travado: reconhecer no botão da placa"**.
- **Três cartões** (Vibração, Som, Corrente), cada um com:
  - selo do nível (`lvl`), valor principal grande (`delta_db` em dB; para corrente, `a` em A e `pct` em %);
  - valores secundários: vib `rms_g` e `f_hz`; som `dbfs` e `f_hz`;
  - `causa` do nível atual;
  - **mini gráfico (sparkline)** dos últimos ~10 min, vindo de `history`;
  - corrente: **medidor (gauge) de 0 a 200%** com marca em 100%, faixas de 120% e 180%, e uma barra de **I²t** (0–100%).
  - Indicação "calibrando…" quando `calibrando: true`, e "não calibrado" quando `lvl = SEM_REF`.

#### Tela 2: Espectros (FFT)

É a versão web do nosso script de análise `tools/fft_plot.py`. A referência visual é esta:

![Referência: plot da FFT feito em Python](img/fft_plot_referencia.png)

Para cada canal (vib e som, lado a lado ou em abas):

- **Espectro** (gráfico de linha): x = frequência (Hz), y = dB (§5). Escala sugerida: vib −100 a −10 dB, som −90 a 0 dBFS.
  - linha "atual" + linha tracejada de **pico máximo (peak hold)**, que guarda o maior valor de cada frequência desde que se abriu a página, com um botão para zerar;
  - **marcadores nos picos** de `pk`, com a frequência escrita (ex.: "197,7 Hz");
  - linha horizontal ou faixa com a **amplitude da referência** (`baseline.*.amp_dom`) e marcadores verticais em `baseline.*.picos_hz`: assim se vê o que é **novo** em relação ao normal;
  - **som:** linhas verticais pontilhadas nos **harmônicos da taxa do acelerômetro** (`n × vib.fs_hz`, rebatidos para 0–4 kHz: `f = (n·odr) mod 8000; se f > 4000 → 8000 − f`). São uma interferência elétrica conhecida (em ~1620, 2430 e 3240 Hz) e não devem ser confundidas com ruído da máquina;
  - mostrar a frequência e o dB sob o cursor (hover).
- **Espectrograma** (mapa de calor tempo × frequência): o dashboard **acumula** cada espectro recebido (um a cada 5 s) numa matriz e desenha. 60 colunas ≈ 5 minutos. Escala de cor fixa (as mesmas do espectro). Um tom fixo aparece como uma linha horizontal; uma mudança de rotação aparece como uma linha inclinada.
- Botões: **pausar**, **zerar pico máximo**, **exportar PNG/CSV**.

#### Tela 3: Tendências

Gráficos de linha a partir de `history`, com seletor de período (**15 min · 1 h · 24 h · 7 dias**):

- `vib.delta_db` e `som.delta_db`, com **faixas horizontais** nos limites de `config` (advisory/caution/warning);
- `cor.pct` com linhas em 100%, 120% e 180%, mais `cor.i2t_pct`;
- `vib.f_hz` e `som.f_hz` (deriva de frequência = mudança de rotação ou de fonte);
- fundo do gráfico pintado pelo `nivel` de cada ponto (uma faixa fina) e marcadores verticais nos `events`.

#### Tela 4: Eventos / alarmes

- Tabela de `events`, mais recentes primeiro: **data/hora**, canal, de → para (com as cores), causa, valor.
- Filtros por canal e por severidade; contador de alarmes por nível nas últimas 24 h.
- Destaque para `calib` (com OK/FALHOU) e `boot` (reinício inesperado = possível problema de energia).

#### Tela 5: Dispositivo e calibração

- Tudo de `status`: IP, RSSI, tempo ligado (`up_s`), versão, `auth`, envios, falhas, eventos na fila ou descartados, `overruns` (amostras perdidas pelo acelerômetro; deveria ficar ~0).
- `baseline` de cada canal: **data da calibração**, RMS médio ± desvio, frequência dominante, picos.
- `config`: os limites atuais (somente leitura).

### 7.3 Requisitos não funcionais

| Requisito | Detalhe |
|---|---|
| Tempo real | usar `onValue` em `live`, `status` e `spectrum/*`; nada de recarregar a página |
| Leitura eficiente | `history` e `events` sempre com `orderByChild('ts')` + `limitToLast(N)` ou `startAt(agora − período)`; nunca baixar o nó inteiro |
| Offline | regra de 30 s do §4.2; quando estiver offline, esmaecer os valores e mostrar "último dado: hh:mm:ss" |
| Responsivo | a Visão geral deve funcionar no celular |
| Hospedagem | Firebase Hosting (mesmo projeto) |
| Multi-dispositivo | ler a lista de `hums/` e permitir escolher a placa (hoje só existe `esp32-3397e0`) |

### 7.4 Exemplo mínimo (Firebase JS SDK modular)

```js
import { initializeApp } from "firebase/app";
import { getAuth, signInAnonymously } from "firebase/auth";
import { getDatabase, ref, onValue, query, orderByChild, limitToLast } from "firebase/database";

const app = initializeApp({ apiKey: "...", databaseURL: "<FIREBASE_DATABASE_URL>" });
await signInAnonymously(getAuth(app));          // necessário quando as regras do §2.2 estiverem ativas
const db = getDatabase(app);
const dev = "hums/esp32-3397e0";

onValue(ref(db, `${dev}/live`), s => renderOverview(s.val()));
onValue(ref(db, `${dev}/status`), s => renderStatus(s.val()));
onValue(ref(db, `${dev}/spectrum/vib`), s => pushSpectrum("vib", decodeSpectrum(s.val())));
onValue(ref(db, `${dev}/spectrum/som`), s => pushSpectrum("som", decodeSpectrum(s.val())));
onValue(query(ref(db, `${dev}/history`), orderByChild("ts"), limitToLast(360)),   // ~1 h
        s => renderTrends(Object.values(s.val() ?? {})));
onValue(query(ref(db, `${dev}/events`), orderByChild("ts"), limitToLast(100)),
        s => renderEvents(Object.values(s.val() ?? {}).reverse()));
```

Para os gráficos, sugiro **Plotly.js**: tem linha, *heatmap* (espectrograma) e *gauge* prontos, com hover e exportação PNG. Chart.js também serve para as linhas, mas não tem heatmap nativo.

---

## 8. Volume de dados (plano gratuito Spark)

| Item | Estimativa |
|---|---|
| `history` | 1 ponto / 10 s ≈ 8.640 pontos/dia × ~350 B ≈ **3 MB/dia** |
| `events` | depende dos alarmes; tipicamente < 100 kB/dia |
| `live`, `spectrum`, `status` | são sobrescritos: ocupam só alguns kB |
| Download por dashboard aberto | ~1,5 kB/2 s (live) + ~2,6 kB/5 s (espectros) ≈ **100 MB/dia** por aba aberta 24 h |

O plano gratuito permite 1 GB armazenado e 10 GB/mês de download. Sugestões: **apagar `history` com mais de 7 dias** (manualmente ou com uma Cloud Function agendada) e **pausar os espectros quando a aba não estiver visível** (`document.visibilityState`).

---

## 9. Próximos passos (fora desta versão)

- **Comandos pelo dashboard** (nó `cmd`). Por segurança, a ideia é dividir em classes:
  - **operacionais** (pedir espectro, reconhecer alarme): sempre permitidos, sem mexer na detecção;
  - **manutenção** (recalibrar, modo manutenção): só valem se alguém **confirmar no botão da placa** em até 10 s;
  - **configuração** (alterar limites): versionada e registrada nos eventos.

  Assim ninguém desliga a proteção remotamente. Por enquanto, a IHM é só de leitura.
- Fixar o certificado TLS do Google na placa (hoje a conexão é cifrada, mas a placa não valida o certificado do servidor).
- Os limites de alarme (`config`) ainda vão ser **ajustados com os experimentos**; por isso o dashboard deve lê-los do banco.

---

## 10. Checklist para começar

- [ ] Conferir a data de expiração do modo de teste do banco
- [ ] Habilitar o login anônimo (§2.2) e depois publicar as regras
- [ ] Ver os dados chegando em *Realtime Database → Dados* → `hums/esp32-3397e0`
- [ ] Tela 1 (Visão geral) com `live` + `status` + regra de offline
- [ ] Tela 2 (Espectros) com a decodificação do §5
- [ ] Telas 3–5
- [ ] Hospedar no Firebase Hosting
