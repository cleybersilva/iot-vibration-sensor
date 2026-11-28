import { initializeApp, getAuth, signInAnonymously, getDatabase, ref, onValue, set, push, get, query,
         orderByKey, startAt, serverTimestamp } from "./vendor/firebase.js";   // SDK 10.14.1 local (npm run vendor)
import { CONFIG } from "./config.js";
import { amostraValida } from "./validate.js";

// ------------------------------------------------------------ parâmetros da lógica
const JANELA_MS     = 120000;  // faixa padrão = últimos 2 min de dados NORMAIS
const MIN_AMOSTRAS  = 10;      // e pelo menos isso de amostras...
const MIN_SPAN_MS   = 100000;  // ...cobrindo ~2 min, antes de decidir ("aprendendo padrão")
// Faixa robusta: mediana + K·desvio absoluto mediano (MAD). Picos isolados (servo, esbarrão) não alargam a
// faixa como faziam com média ± 3σ: com dados reais, o limite do ruído chegou a +0,7 dBFS (inalcançável).
const K_DESVIO      = 3;
const MARGEM        = { vib: [2, 6], som: [4, 10] };   // dB: margem acima da mediana fica entre [mín, máx]
const HISTERESE_DB  = 1;       // para voltar à faixa: abaixo do limite − histerese
const CONFIRMA      = 2;       // leituras seguidas fora (live a cada ~1-2 s) para mudar de estado
const GRAFICO_MS    = 300000;  // gráficos no tempo: últimos 5 min
const RENOVA_MS     = 5000;    // o comando é renovado: a placa desliga tudo se ficar 20 s sem renovação
const CTRL_VIVO_MS  = 12000;   // outro painel renovou há menos que isso = ele está no controle
const PLACA_VIVA_MS = 15000;   // sem live nem /status por mais que isso = placa sem resposta

const $ = id => document.getElementById(id);
const fmt = (v, d = 1) => v == null || !isFinite(v) ? "—" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
const hhmmss = t => new Date(t).toLocaleTimeString("pt-BR");
const TAB = "dash-" + Math.random().toString(36).slice(2, 6);   // identifica este painel

function log(msg) {
  const li = document.createElement("li");
  li.textContent = `${hhmmss(Date.now())}  ${msg}`;
  $("log").prepend(li);
  while ($("log").children.length > 10) $("log").lastChild.remove();
}

// ------------------------------------------------------------ Firebase
const dev = `hums/${CONFIG.deviceId}`;
const app = initializeApp(CONFIG.firebase);
const auth = getAuth(app);
signInAnonymously(auth).catch(() => {});   // exigido quando as regras do banco forem fechadas
const db = getDatabase(app);

let offset = 0;                                     // relógio do servidor = Date.now() + offset
onValue(ref(db, ".info/serverTimeOffset"), s => offset = s.val() || 0);
const agora = () => Date.now() + offset;

let live = null, liveAt = 0, status = null, remoto = null;
onValue(ref(db, `${dev}/status`), s => status = s.val());
onValue(ref(db, `${dev}/cmd/atuadores`), s => remoto = s.val());
onValue(ref(db, `${dev}/live`), s => {
  live = s.val(); liveAt = Date.now();
  if (live) amostra(live, false);
}, e => log("Firebase: " + e.message));

// ------------------------------------------------------------ faixa padrão (últimos 2 min de dados normais)
// Medidas absolutas (independem da calibração da placa): vibração em dB re 1 g, ruído em dBFS.
const vibDb = v => 20 * Math.log10(Math.max(v?.rms_g ?? 0, 1e-6));
let janela = [];            // [{t, vib, som}]
let ultimoTs = 0;
let ultimoSom = null;       // som "limpo" mais recente (ignora quando o buzzer está tocando)
let ultimaVib = null;       // vibração "limpa" mais recente (ignora enquanto o servo do flap se move)
let serie = [];             // [{t, vib, som, fora, lv, ls, mv, ms}] para os gráficos no tempo

let avisoInvalidoEm = 0;
function amostra(d, historico) {
  if (!amostraValida(d)) {     // NaN, texto ou valor fora da faixa física não entra na janela de aprendizado
    if (d && Date.now() - avisoInvalidoEm > 60000) { avisoInvalidoEm = Date.now(); log("Amostra inválida descartada"); }
    return;
  }
  if (!historico) {            // o histórico pode chegar depois do primeiro live: não filtra por ordem
    if (d.ts <= ultimoTs) return;
    ultimoTs = d.ts;
  }
  const som = d.som?.mudo ? ultimoSom : d.som?.dbfs;   // som contaminado pelo buzzer: mantém o último limpo
  if (!d.som?.mudo && d.som?.dbfs != null) ultimoSom = d.som.dbfs;
  const vibAgora = vibDb(d.vib);
  const vib = d.vib?.mudo ? (ultimaVib ?? vibAgora) : vibAgora;   // o servo faz a placa vibrar (live.vib.mudo)
  if (!d.vib?.mudo) ultimaVib = vibAgora;
  const a = { t: d.ts, vib, som };
  if (historico) { aprender(a); return; }
  avaliar(a);
}

// Só aprende com dados normais: durante "fora da faixa" a janela CONGELA (não vira o novo normal).
function aprender(a) {
  if (a.som == null) return;
  janela.push(a);
  janela.sort((x, y) => x.t - y.t);
  const ultimo = janela.at(-1).t;
  janela = janela.filter(x => x.t >= ultimo - JANELA_MS);
}

const mediana = v => { const s = [...v].sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
function stats(campo) {
  const v = janela.map(x => x[campo]).filter(x => x != null);
  const m = mediana(v);
  const mad = 1.4826 * mediana(v.map(x => Math.abs(x - m)));   // equivale a σ para dados normais
  const [lo, hi] = MARGEM[campo];
  return { media: m, desvio: mad, limite: m + Math.min(hi, Math.max(lo, K_DESVIO * mad)) };
}
function guardarSerie(a, comBanda) {
  serie.push(comBanda && banda ? { t: a.t, vib: a.vib, som: a.som, fora, lv: banda.vib.limite, ls: banda.som.limite, mv: banda.vib.media, ms: banda.som.media }
                               : { t: a.t, vib: a.vib, som: a.som, fora: false });
  serie = serie.filter(x => x.t >= a.t - GRAFICO_MS);
}

function pronta() {
  return janela.length >= MIN_AMOSTRAS && janela.at(-1).t - janela[0].t >= MIN_SPAN_MS;
}

// ------------------------------------------------------------ estado
let fora = false, contaFora = 0, contaDentro = 0;
let indice = 0, banda = null, atual = null;
let flap = false;                 // comando do operador
let enviadoEm = 0, confirmadoMs = null, esperando = false;

function avaliar(a) {
  atual = a;
  if (!pronta()) { aprender(a); banda = janela.length ? { vib: stats("vib"), som: stats("som") } : null; guardarSerie(a, false); decidir(); return; }
  banda = { vib: stats("vib"), som: stats("som") };
  const iv = (a.vib - banda.vib.media) / (banda.vib.limite - banda.vib.media);
  const is = a.som == null ? 0 : (a.som - banda.som.media) / (banda.som.limite - banda.som.media);
  indice = Math.max(iv, is);
  const acima = a.vib > banda.vib.limite || (a.som != null && a.som > banda.som.limite);
  const abaixo = a.vib < banda.vib.limite - HISTERESE_DB && (a.som == null || a.som < banda.som.limite - HISTERESE_DB);
  if (!fora) {
    contaFora = acima ? contaFora + 1 : 0;
    if (contaFora >= CONFIRMA) { fora = true; contaFora = 0; log("Dados FORA da faixa padrão"); }
  } else {
    contaDentro = abaixo ? contaDentro + 1 : 0;
    if (contaDentro >= CONFIRMA) { fora = false; contaDentro = 0; log("Dados de volta à faixa padrão"); }
  }
  // Só aprende amostras normais: congelada enquanto fora, e leituras acima do limite (mesmo antes de
  // confirmar a mudança) nunca entram, para a perturbação não contaminar a faixa.
  if (!fora && !acima) aprender(a);
  a.acimaVib = a.vib > banda.vib.limite; a.acimaSom = a.som != null && a.som > banda.som.limite;
  guardarSerie(a, true);
  decidir();
}

// A regra: turbulento = (dados fora da faixa) XOR (flap acionado); o alarme soa quando turbulento.
const foraEfetivo = () => fora || $("chkForce").checked;
const turbulento = () => pronta() && (foraEfetivo() !== flap);

let alarmeAnt = null;
function decidir() {
  const al = turbulento();
  if (al !== alarmeAnt) {
    if (alarmeAnt !== null) log(al ? "TURBULÊNCIA: alarme ligado" : "Laminar: alarme desligado");
    alarmeAnt = al;
    enviar();
  }
}

// ------------------------------------------------------------ auditoria (quem fez o quê)
// Só cria registros (as regras do banco impedem alterar ou apagar). Nunca bloqueia nem atrasa o comando.
async function auditar(acao) {
  try {
    await auth.authStateReady();
    const r = { ts: serverTimestamp(), acao, origem: TAB };
    if (auth.currentUser) r.uid = auth.currentUser.uid;
    await push(ref(db, `${dev}/audit`), r);
  } catch (e) { /* falha de auditoria não pode afetar o controle */ }
}

// ------------------------------------------------------------ controle (um painel por vez) e envio
function souControlador() {
  if (!remoto || remoto.origem === TAB) return true;
  return agora() - (remoto.ts || 0) > CTRL_VIVO_MS;    // o outro painel parou de renovar
}

async function enviar(forcar = false) {
  if ($("chkView").checked || (!souControlador() && !forcar)) return;
  const cmd = { alarme: turbulento(), flap, ts: serverTimestamp(), origem: TAB,
                fluxo: !pronta() ? "APRENDENDO" : turbulento() ? "TURBULENTO" : "LAMINAR" };
  const mudou = !remoto || remoto.origem !== TAB || remoto.alarme !== cmd.alarme || remoto.flap !== cmd.flap;
  if (mudou) { enviadoEm = Date.now(); esperando = true; }
  try { await set(ref(db, `${dev}/cmd/atuadores`), cmd); }
  catch (e) { log("Falha ao enviar comando: " + e.message); }
}
setInterval(() => enviar(), RENOVA_MS);     // renovação: prova para a placa que o painel está vivo

$("btnFlap").onclick = () => {
  flap = !flap;
  log(flap ? "Operador: acionar flap" : "Operador: recolher flap");
  auditar(flap ? "flap_on" : "flap_off");
  decidir(); enviar();
};
$("btnTake").onclick = () => { log("Este painel assumiu o controle"); auditar("assumir"); enviar(true); };
$("chkForce").onchange = () => { log($("chkForce").checked ? "Teste: dados forçados fora da faixa" : "Teste encerrado"); auditar($("chkForce").checked ? "teste_on" : "teste_off"); decidir(); };

// Ao abrir: carrega os últimos 2 min do histórico para a faixa já começar preenchida.
// As chaves que o Firebase gera (push id) começam com o horário em base 64: filtrar pela chave dispensa
// índice no banco e baixa só os 2 min (orderByChild sem índice baixaria o histórico inteiro).
const PUSH = "-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz";
function chaveDoHorario(ms) {
  let s = "";
  for (let i = 0; i < 8; i++) { s = PUSH[ms % 64] + s; ms = Math.floor(ms / 64); }
  return s;
}
get(query(ref(db, `${dev}/history`), orderByKey(), startAt(chaveDoHorario(agora() - JANELA_MS)))).then(s => {
  const h = Object.values(s.val() ?? {}).sort((a, b) => a.ts - b.ts);
  h.forEach(d => amostra(d, true));
  log(`Histórico: ${h.length} pontos dos últimos 2 min carregados`);
}).catch(e => log("Histórico: " + e.message));

// ------------------------------------------------------------ tela
function pill(el, cls, text) { el.className = "pill " + cls; el.lastElementChild.textContent = text; }

function render() {
  const fresh = !!live && Date.now() - liveAt < 10000;
  const age = liveAt ? Math.round((Date.now() - liveAt) / 1000) : null;
  pill($("pFb"), fresh ? "on" : liveAt ? "warnp" : "off", fresh ? `Firebase · dados há ${age} s` : liveAt ? `Firebase · dados velhos (${age} s)` : "Firebase · sem dados");
  // o sinal mais recente entre live (~1-2 s) e status (~10 s)
  const ultimoSinal = Math.max(status?.ts || 0, live?.ts || 0);
  const placaViva = ultimoSinal && agora() - ultimoSinal < PLACA_VIVA_MS;
  pill($("pBoard"), placaViva ? "on" : "off", placaViva ? `Placa ${CONFIG.deviceId} online` :
       ultimoSinal ? `Placa sem resposta há ${Math.round((agora() - ultimoSinal) / 1000)} s` : "Placa offline");
  const ctrl = souControlador();
  pill($("pCtrl"), $("chkView").checked ? "warnp" : ctrl ? "on" : "warnp",
       $("chkView").checked ? "Só visualização" : ctrl ? "Este painel no controle" : `Controle: ${remoto?.origem}`);
  $("btnTake").hidden = ctrl || $("chkView").checked;

  // confirmação: a placa repete em live.atuadores o que recebeu
  const at = live?.atuadores;
  const confirmado = at && at.controlador === "ok" && at.alarme_pedido === turbulento() && at.flap === flap;
  if (esperando && confirmado) { esperando = false; confirmadoMs = Date.now() - enviadoEm; log(`Placa confirmou (${(confirmadoMs / 1000).toFixed(1)} s)`); }

  const b = $("banner");
  const tur = turbulento(), f = foraEfetivo();
  if (!fresh && !$("chkForce").checked) { b.className = "banner"; $("bannerTxt").textContent = liveAt ? "SEM DADOS ATUAIS" : "AGUARDANDO DADOS"; $("bannerSub").textContent = "sem renovação, a placa desliga o alarme e recolhe o flap em 20 s"; }
  else if (!pronta()) { b.className = "banner"; $("bannerTxt").textContent = "APRENDENDO PADRÃO"; $("bannerSub").textContent = `coletando 2 min de dados normais (${janela.length} amostras)`; }
  else if (!tur) { b.className = "banner lam"; $("bannerTxt").textContent = "FLUXO LAMINAR"; $("bannerSub").textContent = f ? "flap acionado compensando a perturbação (sensores fora da faixa)" : "dentro da faixa padrão"; }
  else { b.className = "banner tur"; $("bannerTxt").textContent = "FLUXO TURBULENTO"; $("bannerSub").textContent = f ? "dados fora da faixa: alarme acionado, acione o flap" : "flap acionado sem necessidade: alarme acionado, recolha o flap"; }

  // alerta imediato: o 1º valor acima do padrão já aparece, antes de confirmar
  if (pronta() && !fora && contaFora > 0) $("bannerSub").textContent = `⚠ valor acima do padrão: confirmando (${contaFora}/${CONFIRMA})`;
  $("vNow").classList.toggle("alto", !!atual?.acimaVib); $("sNow").classList.toggle("alto", !!atual?.acimaSom);

  ["tt00", "tt10", "tt11", "tt01"].forEach(id => $(id).classList.remove("cur"));
  if (pronta()) $(`tt${+f}${+flap}`).classList.add("cur");

  $("sensors").classList.toggle("stale", !fresh);
  $("vNow").textContent = atual ? `${fmt(atual.vib)} dB re 1 g · ${fmt(live?.vib?.rms_g, 4)} g` : "—";
  $("sNow").textContent = atual?.som != null ? `${fmt(atual.som)} dBFS${live?.som?.mudo ? " (buzzer tocando: valor anterior)" : ""}` : "—";
  $("vBand").textContent = banda ? `${fmt(banda.vib.media)} ± ${fmt(banda.vib.desvio)} · limite ${fmt(banda.vib.limite)}` : "—";
  $("sBand").textContent = banda ? `${fmt(banda.som.media)} ± ${fmt(banda.som.desvio)} · limite ${fmt(banda.som.limite)}` : "—";
  const span = janela.length > 1 ? (janela.at(-1).t - janela[0].t) / 1000 : 0;
  $("win").textContent = `${janela.length} amostras · ${fmt(span, 0)} s${fora ? " · CONGELADA (dados fora)" : ""}`;
  const bar = $("idxBar");
  bar.style.width = Math.min(100, Math.max(0, indice) * 50) + "%";
  bar.style.background = indice >= 1 ? "var(--warn)" : indice >= 0.7 ? "var(--cau)" : "var(--adv)";
  $("idxTxt").textContent = `Índice: ${fmt(indice, 2)}× a distância mediana→limite (≥ 1,00 = fora da faixa, após ${CONFIRMA} leituras seguidas)`;

  const btn = $("btnFlap");
  btn.textContent = flap ? "Recolher flap" : "Acionar flap";
  // Não bloqueia com a placa sem resposta: o comando é um estado guardado no Firebase, aplicado quando ela voltar.
  btn.disabled = !ctrl || $("chkView").checked;
  btn.classList.toggle("act", flap);
  btn.classList.toggle("urgent", tur && ctrl);
  $("flapHint").textContent = !ctrl ? "Outro painel está no controle." :
    !placaViva ? "Placa sem resposta: o comando fica no Firebase e é aplicado quando ela voltar." :
    esperando ? "Aguardando confirmação da placa…" : at?.flap === flap ? (flap ? "Flap acionado (confirmado pela placa)." : "Flap recolhido (confirmado pela placa).") : "—";

  $("bigConn").textContent = placaViva ? "ONLINE" : "OFFLINE";
  $("bigConn").style.color = placaViva ? "var(--ok)" : "var(--warn)";
  $("bLast").textContent = ultimoSinal ? `${hhmmss(ultimoSinal - offset)} (há ${Math.round((agora() - ultimoSinal) / 1000)} s)` : "nunca";
  $("bRssi").textContent = status?.rssi_dbm != null ? `${status.rssi_dbm} dBm` : "—";
  $("bLat").textContent = esperando ? "aguardando…" : confirmadoMs != null ? `${fmt(confirmadoMs / 1000)} s` : "—";
  $("bAlarm").textContent = !at ? "—" : at.alarme ? "SOANDO" : at.silenciado ? "silenciado no botão" : "desligado";
  $("bFlap").textContent = !at ? "—" : `${at.flap ? "ACIONADO" : "recolhido"} (servo ${at.servo_graus}°)`;
  $("bCtrl").textContent = !at ? "—" : at.controlador === "ok" ? `ok (${at.origem === TAB ? "este painel" : at.origem})` : at.controlador;
  $("wingHint").textContent = `Ângulo do flap: ${fmt(flapAng * 180 / Math.PI, 0)}° · linhas de corrente ilustrativas (não é CFD)`;
  desenharGraficos();
}

// ------------------------------------------------------------ gráficos (canvas, sem bibliotecas; cores do tema atual)
const cor = () => { const s = getComputedStyle(document.documentElement), v = n => s.getPropertyValue(n).trim();
  return { grade: v("--line"), txt: v("--mut"), forte: v("--txt"), med: v("--adv"), ok: v("--ok"), lim: v("--warn"), fora: v("--cau"), faixa: v("--hi") }; };

function nitido(cv) {   // resolução interna conforme o DPR (desenho continua em pixels CSS do atributo)
  if (!cv.dataset.w) { cv.dataset.w = cv.width; cv.dataset.h = cv.height; const d = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = cv.dataset.w * d; cv.height = cv.dataset.h * d; cv.getContext("2d").scale(d, d); }
  return { W: +cv.dataset.w, H: +cv.dataset.h };
}

function eixos(cv, x0, x1, y0, y1, titulo, fx, fy, nx, C) {
  const g = cv.getContext("2d"), { W, H } = nitido(cv), L = 48, R = 10, T = 18, B = 22;
  g.clearRect(0, 0, W, H);
  const X = v => L + (v - x0) / (x1 - x0) * (W - L - R), Y = v => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  g.font = "11px system-ui"; g.fillStyle = C.txt; g.strokeStyle = C.grade; g.lineWidth = 1;
  for (let i = 0; i <= 4; i++) { const v = y0 + (y1 - y0) * i / 4; g.beginPath(); g.moveTo(L, Y(v)); g.lineTo(W - R, Y(v)); g.stroke(); g.fillText(fy(v), 2, Y(v) + 4); }
  for (let i = 0; i <= nx; i++) { const v = x0 + (x1 - x0) * i / nx, s = fx(v), w = g.measureText(s).width; g.fillText(s, Math.min(W - R - w, Math.max(L, X(v) - w / 2)), H - 6); }
  g.fillStyle = C.forte; g.fillText(titulo, L, 12);
  return { g, X, Y, W, R };
}

function linha(g, pts, c, larg = 1.6, tracejado = []) {
  g.strokeStyle = c; g.lineWidth = larg; g.setLineDash(tracejado); g.beginPath();
  let aberto = false;
  for (const [x, y] of pts) { if (y == null || !isFinite(y)) { aberto = false; continue; } aberto ? g.lineTo(x, y) : g.moveTo(x, y); aberto = true; }
  g.stroke(); g.setLineDash([]);
}

function grafTempo(cv, campo, titulo, unid, C) {
  const pts = serie.filter(p => p[campo] != null);
  const fim = serie.at(-1)?.t ?? agora(), ini = fim - GRAFICO_MS;
  const lim = campo === "vib" ? "lv" : "ls", med = campo === "vib" ? "mv" : "ms";
  const ys = pts.map(p => p[campo]).concat(pts.filter(p => p[lim] != null).map(p => p[lim] + 1));
  let y0 = Math.floor(Math.min(...ys) - 2), y1 = Math.ceil(Math.max(...ys) + 1);
  if (!isFinite(y0) || !isFinite(y1)) { y0 = -60; y1 = 0; }
  const { g, X, Y, W, R } = eixos(cv, ini, fim, y0, y1, titulo, v => { const s = Math.round((v - fim) / 1000); return s ? `${s} s` : "agora"; }, v => v.toFixed(0), 5, C);
  const cf = pts.filter(p => p[lim] != null);
  if (cf.length > 1) {   // faixa padrão (mediana → limite)
    g.fillStyle = C.faixa; g.beginPath();
    cf.forEach((p, i) => i ? g.lineTo(X(p.t), Y(p[lim])) : g.moveTo(X(p.t), Y(p[lim])));
    [...cf].reverse().forEach(p => g.lineTo(X(p.t), Y(p[med])));
    g.closePath(); g.fill();
    linha(g, cf.map(p => [X(p.t), Y(p[med])]), C.ok, 1.2, [4, 3]);
    linha(g, cf.map(p => [X(p.t), Y(p[lim])]), C.lim, 1.4, [6, 3]);
  }
  linha(g, pts.map(p => [X(p.t), Y(p[campo])]), C.med, 1.8);
  g.fillStyle = C.fora;
  for (const p of pts) if (p[lim] != null && p[campo] > p[lim]) { g.beginPath(); g.arc(X(p.t), Y(p[campo]), 3, 0, 6.28); g.fill(); }
  g.fillStyle = C.txt; g.fillText(unid, W - R - g.measureText(unid).width, 12);
}

// espectro (FFT) de spectrum/vib e spectrum/som: cada 2 hex = 1 ponto, dB = byte·q + db0
const espectro = { vib: null, som: null }, pico = { vib: null, som: null };
function decodificar(j) {
  if (typeof j?.d !== "string" || !/^[0-9a-f]*$/.test(j.d) || !(j.df > 0)) return null;   // valida antes de usar
  const n = j.d.length / 2, f = new Float32Array(n), db = new Float32Array(n);
  for (let k = 0; k < n; k++) { f[k] = k * j.df; db[k] = parseInt(j.d.substr(2 * k, 2), 16) * (j.q ?? 0.5) + (j.db0 ?? -120); }
  const pk = Array.isArray(j.pk) ? j.pk.filter(p => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1])) : [];
  return { f, db, pk, ts: j.ts };
}
for (const canal of ["vib", "som"]) onValue(ref(db, `${dev}/spectrum/${canal}`), s => {
  const e = decodificar(s.val()); if (!e) return;
  espectro[canal] = e;
  pico[canal] = pico[canal]?.length === e.db.length ? pico[canal].map((v, k) => Math.max(v, e.db[k])) : Float32Array.from(e.db);
});
$("btnHold").onclick = () => { pico.vib = null; pico.som = null; log("Pico máximo zerado"); };

function grafEspectro(cv, canal, titulo, y0, y1, unid, C) {
  const e = espectro[canal], fmax = e ? e.f.at(-1) : (canal === "vib" ? 405 : 4000);
  const dom = e?.pk?.[0];
  const t = `${titulo}${dom ? ` · dominante ${dom[0].toFixed(1)} Hz` : ""}${e?.ts ? ` · ${hhmmss(e.ts - offset)}` : ""}`;
  const fx = v => (fmax > 1000 ? `${(v / 1000).toFixed(1)}k` : v.toFixed(0)) + (v === fmax ? " Hz" : "");
  const { g, X, Y, W, R } = eixos(cv, 0, fmax, y0, y1, t, fx, v => v.toFixed(0), 8, C);
  if (!e) return;
  const cl = v => Math.max(y0, Math.min(y1, v));
  if (pico[canal]) linha(g, Array.from(pico[canal], (v, k) => [X(e.f[k]), Y(cl(v))]), C.fora, 1, [3, 3]);
  linha(g, Array.from(e.db, (v, k) => [X(e.f[k]), Y(cl(v))]), C.med, 1.5);
  for (const [fp, amp] of e.pk.slice(0, 4)) {
    const y = Y(cl(20 * Math.log10(Math.max(amp, 1e-7)))), s = `${fp.toFixed(fp < 1000 ? 1 : 0)} Hz`;
    g.fillStyle = C.lim; g.beginPath(); g.arc(X(fp), y, 3.5, 0, 6.28); g.fill();
    g.fillStyle = C.forte; g.fillText(s, Math.min(W - R - g.measureText(s).width, X(fp) + 5), Math.max(28, y - 5));
  }
  g.fillStyle = C.txt; g.fillText(unid, W - R - g.measureText(unid).width, 12);
}

function desenharGraficos() {
  const C = cor();
  grafTempo($("chVib"), "vib", "Vibração (RMS)", "dB re 1 g", C);
  grafTempo($("chSom"), "som", "Ruído (nível)", "dBFS", C);
  grafEspectro($("spVib"), "vib", "Espectro da vibração", -100, -10, "dB re 1 g", C);
  grafEspectro($("spSom"), "som", "Espectro do ruído", -90, 0, "dBFS", C);
}

// ------------------------------------------------------------ simulação visual (canvas)
const cv = $("cv"), g = cv.getContext("2d");
const W = cv.width, H = cv.height, CY = H / 2, X0 = 190, L = 520, HINGE = 0.72, FLAP_MAX = 28 * Math.PI / 180;
// Nitidez em telas HiDPI: o desenho continua em coordenadas 900x420, só a resolução interna aumenta.
const DPR = Math.min(window.devicePixelRatio || 1, 2);
cv.width = W * DPR; cv.height = H * DPR; g.scale(DPR, DPR);
const slow = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0.25 : 1;
let flapAng = 0, Tcur = 0;

// perfil simétrico NACA 0015 + curvatura leve; x em fração da corda
const half = x => 5 * 0.15 * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1015 * x ** 4);
const camber = x => 0.03 * 4 * x * (1 - x);
const up = x => (half(x) + camber(x)) * L;   // dorso: altura acima da linha da corda
const lo = x => (half(x) - camber(x)) * L;   // ventre: profundidade abaixo dela

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function newPart(init) {
  return { x: init ? Math.random() * W : -10, px: 0, py: 0, first: true, side: Math.random() < 0.6 ? 1 : -1,
    d0: 6 + Math.random() ** 1.8 * 130, p1: Math.random() * 6.28, p2: Math.random() * 6.28, v: 0.85 + Math.random() * 0.3 };
}
const parts = Array.from({ length: 150 }, () => newPart(true));

function laneY(p, t) {
  const xr = (p.x - X0) / L;
  const xc = Math.min(1, Math.max(0, xr));
  const fall = xr < 0 ? Math.exp(xr * 6) : xr > 1 ? Math.exp(-(xr - 1) * 4) : 1;
  const h = (p.side > 0 ? up(xc) : lo(xc)) * fall;
  let off = p.d0 + h * Math.exp(-p.d0 / 70);          // contorna a superfície, menos quanto mais longe
  // turbulência: cresce para trás, mais forte no dorso, some longe da superfície
  const ramp = smooth(0.25, 0.75, xr);
  const A = Tcur * 30 * ramp * Math.exp(-p.d0 / 120) * (p.side > 0 ? 1 : 0.4);
  off += A * (0.6 * Math.sin(xr * 23 + p.p1 + t * 9) + 0.4 * Math.sin(xr * 47 + p.p2 - t * 14))
       + (Math.random() - 0.5) * Tcur * ramp * 7;
  // flap defletido: o escoamento acompanha para baixo
  const down = Math.min(Math.max(xr - HINGE, 0), 0.6) * L * Math.tan(flapAng) * Math.exp(-p.d0 / 90);
  return CY - p.side * off + down;
}

function drawWing() {
  const N = 40, hx = X0 + HINGE * L, hy = CY - camber(HINGE) * L;   // dobradiça na linha média
  const edge = (a, b, f, sgn) => Array.from({ length: N + 1 }, (_, i) => { const x = a + (b - a) * i / N; return [X0 + x * L, CY - sgn * f(x)]; });
  const poly = (u, l, fill, stroke) => {
    g.beginPath(); u.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); l.reverse().forEach(p => g.lineTo(...p)); g.closePath();
    g.fillStyle = fill; g.fill(); g.strokeStyle = stroke; g.lineWidth = 2; g.stroke();
  };
  poly(edge(0, HINGE, up, 1), edge(0, HINGE, lo, -1), "#3a3d42", "#9aa0a6");
  const on = flapAng > 0.02;
  g.save(); g.translate(hx, hy); g.rotate(flapAng); g.translate(-hx, -hy);
  poly(edge(HINGE, 1, up, 1), edge(HINGE, 1, lo, -1), on ? "#35506b" : "#464a50", on ? "#4dabf7" : "#9aa0a6");
  g.restore();
  g.fillStyle = "#9aa0a6"; g.beginPath(); g.arc(hx, hy, 3, 0, 6.28); g.fill();
}

let last = performance.now();
function frame(now) {
  if (document.documentElement.dataset.motion === "pausado") {   // pausa (a11y.js): sem partículas; asa e flap seguem atualizados
    const dtp = Math.min(0.05, (now - last) / 1000); last = now;
    flapAng += ((flap ? FLAP_MAX : 0) - flapAng) * Math.min(1, dtp * 3);
    g.clearRect(0, 0, W, H); drawWing();
    requestAnimationFrame(frame); return;
  }
  const dt = Math.min(0.05, (now - last) / 1000) * slow, t = now / 1000 * slow; last = now;
  // a exibição segue a regra (fora XOR flap): o flap baixado sem necessidade também perturba o fluxo
  const target = turbulento() ? Math.min(1, 0.6 + Math.max(0, indice - 1) * 0.25) : 0;
  Tcur += (target - Tcur) * Math.min(1, dt * 1.5);
  flapAng += ((flap ? FLAP_MAX : 0) - flapAng) * Math.min(1, dt * 3);

  g.fillStyle = "rgba(30,31,34,0.09)"; g.fillRect(0, 0, W, H);   // rastro das partículas
  g.strokeStyle = `hsla(${205 - Tcur * 195},85%,62%,.85)`; g.lineWidth = 1.6;  // azul → laranja
  for (const p of parts) {
    const xr = (p.x - X0) / L;
    p.x += 190 * p.v * dt * (1 - 0.35 * Tcur * smooth(0.3, 0.8, xr) * (p.side > 0 ? 1 : 0.3));
    const y = laneY(p, t);
    if (!p.first) { g.beginPath(); g.moveTo(p.px, p.py); g.lineTo(p.x, y); g.stroke(); }
    p.px = p.x; p.py = y; p.first = false;
    if (p.x > W + 10) Object.assign(p, newPart(false));
  }
  drawWing();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

setInterval(render, 500);
render();
