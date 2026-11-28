// Funções PURAS da Fase 8 (sem DOM nem Firebase): testáveis com `node --test`.
// Contrato dos dados: docs/firebase-dashboard.md.

// Chaves do Firebase (push id) começam com o horário em milissegundos, em base 64.
// Filtrar pela chave dispensa índice no banco e baixa só o período pedido.
const PUSH = "-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz";
export function chaveDoHorario(ms) {
  let s = "";
  for (let i = 0; i < 8; i++) { s = PUSH[ms % 64] + s; ms = Math.floor(ms / 64); }
  return s;
}
export function horarioDaChave(chave) {
  let t = 0;
  for (const c of String(chave).slice(0, 8)) { const v = PUSH.indexOf(c); if (v < 0) return NaN; t = t * 64 + v; }
  return t;
}

export const dbDeRms = rms => 20 * Math.log10(Math.max(rms, 1e-6));   // vibração em dB re 1 g

const num = (v, min, max) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;

// Ponto de /history pronto para o gráfico; null se tiver qualquer valor fora da faixa física.
export function pontoDeHistorico(h) {
  if (!h || !num(h.ts, 1e12, 4e12) || !num(h.vib?.rms_g, 0, 100)) return null;
  if (h.som?.dbfs != null && !num(h.som.dbfs, -300, 10)) return null;
  const dv = h.vib?.delta_db ?? 0, ds = h.som?.delta_db ?? 0;
  if (!num(dv, -300, 300) || !num(ds, -300, 300)) return null;
  return { t: h.ts, vib: dbDeRms(h.vib.rms_g), som: h.som?.dbfs ?? null, dv, ds, nivel: typeof h.nivel === "string" ? h.nivel.slice(0, 12) : "" };
}

// Evento de /events para a tabela; textos limitados (são sempre exibidos com textContent).
export function eventoValido(e) {
  if (!e || !num(e.ts, 1e12, 4e12) || typeof e.canal !== "string") return null;
  const t = v => (typeof v === "string" ? v.slice(0, 40) : "");
  return { ts: e.ts, canal: e.canal.slice(0, 12), de: t(e.de), para: t(e.para), causa: t(e.causa), valor: Number.isFinite(e.valor) ? e.valor : null };
}

// Decodifica /spectrum/*: cada 2 caracteres hex = 1 ponto; dB = byte * q + db0.
export function decodificarEspectro(j) {
  if (!j || typeof j.d !== "string" || !/^([0-9a-fA-F]{2})+$/.test(j.d) || !num(j.df, 1e-6, 1e4) || !num(j.q, 1e-6, 100) || !num(j.db0, -1000, 1000)) return null;
  const n = j.d.length / 2, freq = new Float32Array(n), db = new Float32Array(n);
  for (let k = 0; k < n; k++) { freq[k] = k * j.df; db[k] = parseInt(j.d.substr(2 * k, 2), 16) * j.q + j.db0; }
  const picos = Array.isArray(j.pk) ? j.pk.filter(p => Array.isArray(p) && num(p[0], 0, 1e5) && num(p[1], 1e-12, 1e6)).map(p => [p[0], 20 * Math.log10(p[1])]) : [];
  return { freq, db, picos, ts: j.ts, df: j.df };
}

// Reduz uma série [[t, v], ...] a no máximo `max` pontos mantendo o mínimo e o máximo de cada faixa (picos não somem).
export function reduzir(pts, max) {
  if (pts.length <= max || max < 4) return pts;
  const faixas = Math.floor((max - 2) / 2), tam = (pts.length - 2) / faixas, out = [pts[0]];
  for (let f = 0; f < faixas; f++) {
    const ini = 1 + Math.floor(f * tam), fim = Math.min(pts.length - 1, 1 + Math.floor((f + 1) * tam));
    let mn = ini, mx = ini;
    for (let i = ini; i < fim; i++) { if (pts[i][1] < pts[mn][1]) mn = i; if (pts[i][1] > pts[mx][1]) mx = i; }
    if (fim > ini) (mn < mx ? [mn, mx] : mn === mx ? [mn] : [mx, mn]).forEach(i => out.push(pts[i]));
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// Harmônicos da taxa do acelerômetro vistos no microfone (interferência elétrica conhecida):
// f = (n·odr) mod 8000; se f > 4000, f = 8000 − f. Só os que caem dentro de 0 a 4000 Hz.
export function harmonicosOdr(odr, n = 10) {
  if (!num(odr, 1, 4000)) return [];
  const r = [];
  for (let i = 1; i <= n; i++) { let f = (i * odr) % 8000; if (f > 4000) f = 8000 - f; if (f > 50) r.push({ n: i, hz: f }); }
  return r;
}

export function formatarDuracao(s) {
  if (!Number.isFinite(s) || s < 0) return "—";
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : m ? `${m} min` : `${Math.floor(s)} s`;
}

export function resumoSerie(pts) {
  const v = pts.map(p => p[1]).filter(Number.isFinite);
  return v.length ? { n: v.length, min: Math.min(...v), max: Math.max(...v), ultimo: v.at(-1) } : null;
}

// Mantém o máximo por frequência (pico máximo, "peak hold").
export function atualizarPicoMaximo(hold, db) {
  if (!hold || hold.length !== db.length) return Float32Array.from(db);
  for (let i = 0; i < db.length; i++) if (db[i] > hold[i]) hold[i] = db[i];
  return hold;
}

export function csvEspectro(freq, db, hold) {
  const l = ["frequencia_hz;db_atual;db_pico_maximo"];
  for (let i = 0; i < freq.length; i++) l.push(`${freq[i].toFixed(3)};${db[i].toFixed(1)};${hold ? hold[i].toFixed(1) : ""}`);
  return l.join("\n");
}
