// Fase 8: abas de análise (tendências, eventos, espectros, dispositivo). SOMENTE LEITURA: não escreve no banco
// e não toca a lógica de decisão do app.js. Cada aba só assina o Firebase enquanto está aberta (poupa o plano gratuito).
import { initializeApp, getDatabase, ref, onValue, get, query, orderByKey, startAt, limitToLast } from "./vendor/firebase.js";
import { CONFIG } from "./config.js";
import { chaveDoHorario, pontoDeHistorico, eventoValido, decodificarEspectro, reduzir, harmonicosOdr, formatarDuracao,
         resumoSerie, atualizarPicoMaximo, csvEspectro } from "./dados.js";
import { graficoLinhas, graficoEspectro, mapaDeCalor } from "./charts.js";

const $ = id => document.getElementById(id);
const db = getDatabase(initializeApp(CONFIG.firebase));   // mesma instância do app.js (mesmas opções)
const dev = `hums/${CONFIG.deviceId}`;
const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d }) : "—");
const hhmm = t => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const dataHora = t => new Date(t).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const pref = { ler: k => { try { return localStorage.getItem(k); } catch { return null; } }, gravar: (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem persistência */ } } };
const NIVEIS = new Set(["NORMAL", "ADVISORY", "CAUTION", "WARNING", "PARADO", "SEM_REF"]);
const COR_NIVEL = { ADVISORY: "--adv", CAUTION: "--cau", WARNING: "--warn" };

function limpar(el) { while (el.firstChild) el.firstChild.remove(); }
function pares(dl, linhas) {                       // <dl> montado só com textContent (dado da placa nunca vira HTML)
  limpar(dl);
  for (const [k, v] of linhas) { const dt = document.createElement("dt"), dd = document.createElement("dd"); dt.textContent = k; dd.textContent = v; dl.append(dt, dd); }
}
function selo(texto) {                             // selo de nível: texto + forma (nunca só cor)
  const s = document.createElement("span");
  s.textContent = texto;
  s.className = "nv" + (NIVEIS.has(texto) ? " nv-" + texto : "");
  return s;
}
function baixar(blob, nome) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = nome; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ============================================================================ tendências
function iniciarTendencias() {
  let periodo = Number(pref.ler("tend-periodo")) || 3600000;
  const pontos = new Map(), eventos = new Map();   // chave do Firebase -> dado (dedupe nas atualizações incrementais)
  let cfg = null, ultimaChave = "", cursor = null, timer = null, vivo = true;
  $("tendInfo").textContent = "Carregando…";
  const botoes = [...document.querySelectorAll("#p-tend [data-periodo]")];
  const marcar = () => botoes.forEach(b => b.setAttribute("aria-pressed", String(Number(b.dataset.periodo) === periodo)));
  botoes.forEach(b => { b.onclick = () => { periodo = Number(b.dataset.periodo); pref.gravar("tend-periodo", String(periodo)); pontos.clear(); eventos.clear(); ultimaChave = ""; marcar(); carregar(); }; });
  marcar();

  async function carregar() {
    const ini = ultimaChave || chaveDoHorario(Date.now() - periodo);   // 1ª vez: o período inteiro; depois, só o que é novo
    try {
      const [h, e] = await Promise.all([
        get(query(ref(db, `${dev}/history`), orderByKey(), startAt(ini))),
        get(query(ref(db, `${dev}/events`), orderByKey(), startAt(chaveDoHorario(Date.now() - periodo)))),
      ]);
      if (!vivo) return;
      for (const [k, v] of Object.entries(h.val() ?? {})) { const p = pontoDeHistorico(v); if (p) pontos.set(k, p); if (k > ultimaChave) ultimaChave = k; }
      eventos.clear();
      for (const [k, v] of Object.entries(e.val() ?? {})) { const ev = eventoValido(v); if (ev) eventos.set(k, ev); }
      const corte = Date.now() - periodo;
      for (const [k, p] of pontos) if (p.t < corte) pontos.delete(k);
      $("tendInfo").textContent = "";
      desenhar();
    } catch (err) { if (vivo) $("tendInfo").textContent = "Não consegui ler o histórico: " + err.message; }
  }

  function desenhar() {
    const agora = Date.now(), x0 = agora - periodo, pts = [...pontos.values()].sort((a, b) => a.t - b.t);
    const fmtX = periodo <= 3600000 ? t => hhmm(t) : t => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const lacunaMs = Math.max(90000, (periodo / 600) * 4);
    $("tendInfo").textContent = pts.length ? `${pts.length} pontos · de ${hhmm(pts[0].t)} até ${hhmm(pts.at(-1).t)}` : "Sem dados neste período (a placa pode ter ficado offline).";

    const vib = reduzir(pts.map(p => [p.t, p.vib]), 600), som = reduzir(pts.filter(p => p.som != null).map(p => [p.t, p.som]), 600);
    const todos = [...vib, ...som].map(p => p[1]);
    const lo = todos.length ? Math.floor(Math.min(...todos) - 3) : -100, hi = todos.length ? Math.ceil(Math.max(...todos) + 3) : 0;
    const niveis = pts.map((p, i) => ({ t0: p.t, t1: pts[i + 1] ? Math.min(pts[i + 1].t, p.t + lacunaMs) : p.t + 10000, nivel: p.nivel }));
    const marcas = [...eventos.values()].filter(e => ["vib", "som", "cor", "geral"].includes(e.canal) && COR_NIVEL[e.para]).map(e => ({ t: e.ts, cor: COR_NIVEL[e.para] }));
    graficoLinhas($("cvT1"), { x0, x1: agora, yMin: lo, yMax: hi, fmtX, lacunaMs, cursor, niveis, marcas,
      series: [{ cor: "--adv", pontos: vib }, { cor: "--cau", tracejado: [7, 4], pontos: som }] });
    const rv = resumoSerie(vib), rs = resumoSerie(som);
    const t1 = rv ? `Vibração (linha cheia): último ${fmt(rv.ultimo)} dB re 1 g, de ${fmt(rv.min)} a ${fmt(rv.max)}.` : "Vibração: sem dados.";
    const t2 = rs ? `Ruído (tracejada): último ${fmt(rs.ultimo)} dBFS, de ${fmt(rs.min)} a ${fmt(rs.max)}.` : "Ruído: sem dados.";
    $("tendRes1").textContent = `${t1} ${t2}`; $("cvT1").setAttribute("aria-label", `Nível medido no período. ${t1} ${t2}`);

    const dv = reduzir(pts.map(p => [p.t, p.dv]), 600), ds = reduzir(pts.map(p => [p.t, p.ds]), 600);
    const lim = [];
    for (const [c, nome] of [["vib", "vib"], ["som", "ruído"]]) for (const [campo, cor, rot] of [["caution_db", "--cau", "atenção"], ["warning_db", "--warn", "crítico"]]) {
      const v = cfg?.[c]?.[campo]; if (Number.isFinite(v)) lim.push({ valor: v, cor, rotulo: `${nome} ${rot} ${fmt(v)}` });
    }
    const alto = Math.max(...lim.map(l => l.valor), ...dv.map(p => p[1]), ...ds.map(p => p[1]), 5);
    graficoLinhas($("cvT2"), { x0, x1: agora, yMin: Math.floor(Math.min(-2, ...dv.map(p => p[1]), ...ds.map(p => p[1])) - 1), yMax: Math.ceil(alto + 2), fmtX, lacunaMs, cursor, linhas: lim,
      series: [{ cor: "--adv", pontos: dv }, { cor: "--cau", tracejado: [7, 4], pontos: ds }] });
    const mv = resumoSerie(dv), ms = resumoSerie(ds);
    const d1 = mv ? `Desvio da vibração: último ${fmt(mv.ultimo)} dB, máximo ${fmt(mv.max)}.` : "Desvio da vibração: sem dados.";
    const d2 = ms ? `Desvio do ruído: último ${fmt(ms.ultimo)} dB, máximo ${fmt(ms.max)}.` : "Desvio do ruído: sem dados.";
    $("tendRes2").textContent = `${d1} ${d2} Zero = igual à referência calibrada na placa; sem calibração o desvio fica em zero.`;
    $("cvT2").setAttribute("aria-label", `Desvio da referência. ${d1} ${d2}`);
  }

  function leitura(ev) {
    const g = ev.currentTarget._geo; if (!g) return;
    const r = ev.currentTarget.getBoundingClientRect(), f = (ev.clientX - r.left - g.l) / (g.r - g.l);
    if (f < 0 || f > 1) { cursor = null; $("tendLeit").textContent = ""; desenhar(); return; }
    cursor = g.x0 + f * (g.x1 - g.x0);
    const p = [...pontos.values()].reduce((a, b) => (a && Math.abs(a.t - cursor) < Math.abs(b.t - cursor) ? a : b), null);
    $("tendLeit").textContent = p && Math.abs(p.t - cursor) < Math.max(60000, periodo / 100)
      ? `${dataHora(p.t)} · vibração ${fmt(p.vib)} dB · ruído ${fmt(p.som)} dBFS · desvios ${fmt(p.dv)} / ${fmt(p.ds)} dB · nível ${p.nivel || "—"}` : `${dataHora(cursor)} · sem dado`;
    desenhar();
  }
  for (const id of ["cvT1", "cvT2"]) { $(id).onpointermove = leitura; $(id).onpointerleave = () => { cursor = null; $("tendLeit").textContent = ""; desenhar(); }; }

  get(ref(db, `${dev}/config`)).then(s => { cfg = s.val(); desenhar(); }).catch(() => {});
  carregar();
  timer = setInterval(carregar, 15000);            // só traz o que chegou depois da última chave
  return { parar() { vivo = false; clearInterval(timer); }, redesenhar: desenhar };
}

// ============================================================================ eventos
function iniciarEventos() {
  let lista = [];
  const grupos = { todos: null, alertas: ["vib", "som", "cor", "geral"], atuadores: ["flap", "alarme", "buzzer"], sistema: ["boot", "calib"] };
  const sel = $("evGrupo");
  $("evResumo").textContent = "Carregando eventos…"; limpar($("evCorpo"));
  sel.value = pref.ler("ev-grupo") in grupos ? pref.ler("ev-grupo") : "todos";
  function desenhar() {
    const g = grupos[sel.value], vis = lista.filter(e => !g || g.includes(e.canal));
    const cont = { WARNING: 0, CAUTION: 0, ADVISORY: 0 };
    for (const e of lista) if (grupos.alertas.includes(e.canal) && e.para in cont) cont[e.para]++;
    $("evResumo").textContent = `Nos últimos ${lista.length} eventos: ${cont.WARNING} crítico (WARNING) · ${cont.CAUTION} atenção (CAUTION) · ${cont.ADVISORY} aviso (ADVISORY). Mostrando ${vis.length}.`;
    const corpo = $("evCorpo"); limpar(corpo);
    for (const e of vis) {
      const tr = corpo.insertRow(); tr.insertCell().textContent = dataHora(e.ts); tr.insertCell().textContent = e.canal;
      const c = tr.insertCell();
      if (e.de) c.append(selo(e.de), " → ");
      c.append(selo(e.para || "—"));
      tr.insertCell().textContent = e.causa || "—"; tr.insertCell().textContent = e.valor == null ? "—" : fmt(e.valor, 2);
    }
    if (!vis.length) { const c = corpo.insertRow().insertCell(); c.colSpan = 5; c.textContent = "Nenhum evento neste filtro."; }
  }
  sel.onchange = () => { pref.gravar("ev-grupo", sel.value); desenhar(); };
  const parar = onValue(query(ref(db, `${dev}/events`), orderByKey(), limitToLast(200)), s => {
    lista = Object.values(s.val() ?? {}).map(eventoValido).filter(Boolean).sort((a, b) => b.ts - a.ts); desenhar();
  }, e => { $("evResumo").textContent = "Não consegui ler os eventos: " + e.message; });
  return { parar, redesenhar: desenhar };
}

// ============================================================================ espectros
function iniciarEspectros() {
  const CAN = {
    vib: { cv: "cvEspVib", cvH: "cvHeatVib", yMin: -100, yMax: -10, xMax: 405, nome: "vibração", un: "dB re 1 g" },
    som: { cv: "cvEspSom", cvH: "cvHeatSom", yMin: -90, yMax: 0, xMax: 4000, nome: "som", un: "dBFS" },
  };
  const st = { vib: { ult: null, hold: null, cols: [], ts: 0 }, som: { ult: null, hold: null, cols: [], ts: 0 } };
  let base = {}, fsHz = 810.5, pausado = false;
  const parar = [];
  for (const k of ["cvEspVibRes", "cvEspSomRes"]) $(k).textContent = "Aguardando o próximo espectro (a placa envia a cada 5 s)…";
  const aviso = setTimeout(() => { for (const c of ["vib", "som"]) if (!st[c].ult) $(CAN[c].cv + "Res").textContent = "Nenhum espectro recebido: a placa pode estar offline."; }, 15000);

  function desenhar(c) {
    const k = CAN[c], s = st[c]; if (!s.ult) return;
    const interf = c === "som" && $("espInt").checked ? harmonicosOdr(fsHz) : [];
    graficoEspectro($(k.cv), { freq: s.ult.freq, db: s.ult.db, hold: s.hold, picos: s.ult.picos, base: $("espRef").checked ? (base[c]?.picos_hz ?? []) : [], interf, xMax: k.xMax, yMin: k.yMin, yMax: k.yMax });
    mapaDeCalor($(k.cvH), { colunas: s.cols, df: s.ult.df, fMax: k.xMax, zmin: k.yMin, zmax: k.yMax, maxColunas: 60, passoS: 5 });
    const pico = s.ult.picos[0];
    $(k.cv).setAttribute("aria-label", `Espectro de ${k.nome}. ${pico ? `Maior pico em ${pico[0].toFixed(1)} Hz.` : "Sem pico detectado."}`);
    $(k.cv + "Res").textContent = `${k.nome}: ${s.ult.picos.map(p => p[0].toFixed(1) + " Hz").join(", ") || "sem picos"} · atualizado ${hhmm(s.ult.ts)}${pausado ? " · PAUSADO" : ""}`;
  }
  function receber(c, j) {
    if (pausado) return;
    const e = decodificarEspectro(j), s = st[c];
    if (!e || e.ts === s.ts) return;
    s.ts = e.ts; s.ult = e; s.hold = atualizarPicoMaximo(s.hold, e.db);
    s.cols.push(e.db); if (s.cols.length > 60) s.cols.shift();      // 60 colunas x 5 s = 5 min (o banco não guarda espectros)
    desenhar(c);
  }
  parar.push(onValue(ref(db, `${dev}/spectrum/vib`), s => receber("vib", s.val())));
  parar.push(onValue(ref(db, `${dev}/spectrum/som`), s => receber("som", s.val())));
  parar.push(onValue(ref(db, `${dev}/baseline`), s => { base = s.val() ?? {}; desenhar("vib"); desenhar("som"); }));
  parar.push(onValue(ref(db, `${dev}/live/vib/fs_hz`), s => { if (Number.isFinite(s.val())) fsHz = s.val(); }));

  $("espPausa").onclick = () => { pausado = !pausado; $("espPausa").setAttribute("aria-pressed", String(pausado)); $("espPausa").textContent = pausado ? "Retomar" : "Pausar"; desenhar("vib"); desenhar("som"); };
  $("espZerar").onclick = () => { for (const c of ["vib", "som"]) st[c].hold = null; for (const c of ["vib", "som"]) if (st[c].ult) { st[c].hold = Float32Array.from(st[c].ult.db); desenhar(c); } };
  $("espRef").onchange = $("espInt").onchange = () => { desenhar("vib"); desenhar("som"); };
  for (const c of ["vib", "som"]) {
    $(`espPng-${c}`).onclick = () => $(CAN[c].cv).toBlob(b => b && baixar(b, `espectro-${c}.png`));
    $(`espCsv-${c}`).onclick = () => { const s = st[c]; if (s.ult) baixar(new Blob([csvEspectro(s.ult.freq, s.ult.db, s.hold)], { type: "text/csv" }), `espectro-${c}.csv`); };
  }
  return { parar() { clearTimeout(aviso); parar.forEach(f => f()); }, redesenhar() { desenhar("vib"); desenhar("som"); } };
}

// ============================================================================ dispositivo e limiares (somente leitura)
function iniciarDispositivo() {
  const parar = [];
  parar.push(onValue(ref(db, `${dev}/status`), s => {
    const v = s.val() ?? {}, idade = v.ts ? Math.round((Date.now() - v.ts) / 1000) : null;
    pares($("dispStatus"), [["Último batimento", idade == null ? "—" : `há ${formatarDuracao(idade)}`], ["Endereço", v.ip ?? "—"], ["Wi-Fi (RSSI)", Number.isFinite(v.rssi_dbm) ? `${v.rssi_dbm} dBm` : "—"],
      ["Ligada há", formatarDuracao(v.up_s)], ["Firmware", v.fw ?? "—"], ["Autenticação", v.auth ?? "—"], ["Envios / falhas", `${v.enviados ?? "—"} / ${v.falhas ?? "—"}`],
      ["Eventos na fila / descartados", `${v.eventos_na_fila ?? "—"} / ${v.eventos_descartados ?? "—"}`], ["Amostras perdidas (overruns)", String(v.overruns ?? "—")]]);
  }));
  parar.push(onValue(ref(db, `${dev}/baseline`), s => {
    const b = s.val() ?? {}, caixa = $("dispBase"); limpar(caixa);
    for (const [c, nome] of [["vib", "Vibração"], ["som", "Som"]]) {
      const d = b[c], h = document.createElement("h3"), dl = document.createElement("dl"); h.textContent = nome; caixa.append(h);
      if (!d) { const p = document.createElement("p"); p.className = "hint"; p.textContent = "Não calibrado. Segure o botão da placa por 3 s."; caixa.append(p); continue; }
      const dias = (Date.now() - d.ts) / 86400000;
      pares(dl, [["Calibrada em", Number.isFinite(d.ts) ? dataHora(d.ts) + (dias > 7 ? ` (há ${Math.floor(dias)} dias: considere recalibrar)` : "") : "—"],
        ["RMS médio ± desvio", `${fmt(d.rms_media, 4)} ± ${fmt(d.rms_desvio, 4)} ${d.unidade ?? ""}`], ["Frequência dominante", `${fmt(d.f_dom_hz)} Hz`],
        ["Picos da referência", Array.isArray(d.picos_hz) ? d.picos_hz.map(x => fmt(x) + " Hz").join(", ") : "—"]]);
      caixa.append(dl);
    }
  }));
  parar.push(onValue(ref(db, `${dev}/config`), s => {
    const c = s.val() ?? {};
    pares($("dispLim"), [["Vibração: aviso / atenção / crítico", ["advisory_db", "caution_db", "warning_db"].map(k => fmt(c.vib?.[k])).join(" / ") + " dB"],
      ["Ruído: aviso / atenção / crítico", ["advisory_db", "caution_db", "warning_db"].map(k => fmt(c.som?.[k])).join(" / ") + " dB"],
      ["Corrente nominal", `${fmt(c.cor?.nominal_a, 2)} A`], ["Corrente: aviso / atenção / instantâneo", ["advisory_pct", "caution_pct", "instantaneo_pct"].map(k => fmt(c.cor?.[k], 0)).join(" / ") + " %"],
      ["Persistência para subir de nível", "3 janelas (vib) · 6 janelas (som)"], ["Escalonamento atenção → crítico", `${c.vib?.escalonamento_s ?? "—"} s`],
      ["Firmware", c.fw ?? "—"]]);
  }));
  return { parar() { parar.forEach(f => f()); }, redesenhar() {} };
}

// ============================================================================ abas
const ABAS = ["visao", "tend", "ev", "esp", "disp"], INICIAR = { tend: iniciarTendencias, ev: iniciarEventos, esp: iniciarEspectros, disp: iniciarDispositivo };
let atual = "visao", ativa = null;

function mostrar(id, foco = false) {
  if (!ABAS.includes(id) || id === atual) return;
  ativa?.parar(); ativa = null; atual = id;
  for (const a of ABAS) {
    const t = $("t-" + a), sel = a === id;
    t.setAttribute("aria-selected", String(sel)); t.tabIndex = sel ? 0 : -1; $("p-" + a).hidden = !sel;
  }
  if (foco) $("t-" + id).focus();
  try { history.replaceState(null, "", id === "visao" ? location.pathname : "#" + id); } catch { /* sem histórico */ }
  if (INICIAR[id]) requestAnimationFrame(() => { ativa = INICIAR[id](); });   // depois de mostrar, para o canvas ter tamanho
}
ABAS.forEach((a, i) => {
  $("t-" + a).addEventListener("click", () => mostrar(a));
  $("t-" + a).addEventListener("keydown", e => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (d) { e.preventDefault(); mostrar(ABAS[(i + d + ABAS.length) % ABAS.length], true); }
    else if (e.key === "Home") { e.preventDefault(); mostrar(ABAS[0], true); }
    else if (e.key === "End") { e.preventDefault(); mostrar(ABAS.at(-1), true); }
  });
});

// Segurança operacional: se o escoamento virar TURBULENTO enquanto a pessoa olha outra aba, volta para o comando do flap.
// Só quando ESTE painel é quem controla (pílula "Este painel no controle"): quem só observa não tem o botão e não deve ser tirado da análise.
let tituloAnterior = $("bannerTxt").textContent.trim();
new MutationObserver(() => {
  const t = $("bannerTxt").textContent.trim();
  if (t === "ESCOAMENTO TURBULENTO" && tituloAnterior !== t && atual !== "visao" && $("pCtrl").textContent.includes("Este painel")) mostrar("visao");
  tituloAnterior = t;
}).observe($("bannerTxt"), { childList: true, characterData: true, subtree: true });

let rdTimer = null;
const redesenhar = () => { clearTimeout(rdTimer); rdTimer = setTimeout(() => ativa?.redesenhar(), 150); };
addEventListener("resize", redesenhar);
new MutationObserver(redesenhar).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-contrast"] });

// Link direto (#tend, #ev, #esp, #disp) ao abrir e quando o endereço muda (editar o link, clicar num âncora).
const porHash = () => mostrar(ABAS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "visao");
addEventListener("hashchange", porHash);
if (ABAS.includes(location.hash.slice(1))) porHash();
