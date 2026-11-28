// Gráficos em canvas, sem biblioteca (a CSP não permite CDN e o SDK já é o único código de terceiros).
// As cores vêm das variáveis CSS (--adv, --cau, --warn, --mut, --line, --txt): acompanham o tema claro/escuro e o alto contraste.
const cssv = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || "#888";

function preparar(cv) {
  const r = cv.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(240, Math.round(r.width)), h = Math.max(140, Math.round(r.height));
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  g.font = "12px system-ui, Segoe UI, sans-serif";
  return { g, w, h };
}

export function ticks(min, max, n = 5) {
  const bruto = (max - min) / n || 1, p = 10 ** Math.floor(Math.log10(bruto)), f = bruto / p;
  const passo = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p, t = [];
  for (let v = Math.ceil(min / passo) * passo; v <= max + 1e-9; v += passo) t.push(+v.toFixed(10));
  return t;
}

function moldura(g, w, h, m, o, xTicks, fmtX, fmtY) {
  g.strokeStyle = cssv("--line"); g.fillStyle = cssv("--mut"); g.lineWidth = 1;
  g.textAlign = "right"; g.textBaseline = "middle";
  for (const v of ticks(o.yMin, o.yMax, 5)) {
    const y = m.t + (1 - (v - o.yMin) / (o.yMax - o.yMin)) * (h - m.t - m.b);
    g.beginPath(); g.moveTo(m.l, y); g.lineTo(w - m.r, y); g.stroke();
    g.fillText(fmtY(v), m.l - 6, y);
  }
  g.textAlign = "center"; g.textBaseline = "top";
  for (const v of xTicks) {
    const x = m.l + ((v - o.x0) / (o.x1 - o.x0)) * (w - m.l - m.r);
    g.beginPath(); g.moveTo(x, h - m.b); g.lineTo(x, h - m.b + 4); g.stroke();
    g.fillText(fmtX(v), x, h - m.b + 6);
  }
  g.strokeRect(m.l, m.t, w - m.l - m.r, h - m.t - m.b);
}

// Série no tempo: linhas (com quebra nas lacunas), linhas de limite, faixa colorida pelo nível e marcas de eventos.
export function graficoLinhas(cv, o) {
  const { g, w, h } = preparar(cv);
  const m = { l: 50, r: 14, t: 10, b: o.niveis ? 36 : 26 };
  const X = t => m.l + ((t - o.x0) / (o.x1 - o.x0)) * (w - m.l - m.r);
  const Y = v => m.t + (1 - (v - o.yMin) / (o.yMax - o.yMin)) * (h - m.t - m.b);
  const xt = Array.from({ length: 5 }, (_, i) => o.x0 + ((o.x1 - o.x0) * i) / 4);
  moldura(g, w, h, m, o, xt, o.fmtX, v => String(Math.round(v * 10) / 10));
  g.save(); g.beginPath(); g.rect(m.l, m.t, w - m.l - m.r, h - m.t - m.b); g.clip();
  for (const l of o.linhas ?? []) {
    g.strokeStyle = cssv(l.cor); g.lineWidth = 1.5; g.setLineDash([6, 4]);
    g.beginPath(); g.moveTo(m.l, Y(l.valor)); g.lineTo(w - m.r, Y(l.valor)); g.stroke();
  }
  g.setLineDash([]);
  for (const s of o.series) {
    g.strokeStyle = cssv(s.cor); g.lineWidth = 2; g.setLineDash(s.tracejado ?? []); g.lineJoin = "round";
    g.beginPath();
    let ant = null;
    for (const [t, v] of s.pontos) {
      if (!Number.isFinite(v)) { ant = null; continue; }
      if (ant === null || t - ant > (o.lacunaMs ?? 60000)) g.moveTo(X(t), Y(v)); else g.lineTo(X(t), Y(v));
      ant = t;
    }
    g.stroke();
  }
  g.setLineDash([]);
  if (o.cursor != null) { g.strokeStyle = cssv("--txt"); g.lineWidth = 1; g.beginPath(); g.moveTo(X(o.cursor), m.t); g.lineTo(X(o.cursor), h - m.b); g.stroke(); }
  g.restore();
  g.textAlign = "right"; g.textBaseline = "bottom";
  for (const l of o.linhas ?? []) {
    const tw = g.measureText(l.rotulo).width, y = Y(l.valor) - 2;
    g.fillStyle = cssv("--card"); g.globalAlpha = 0.85; g.fillRect(w - m.r - tw - 8, y - 13, tw + 6, 14); g.globalAlpha = 1;
    g.fillStyle = cssv(l.cor); g.fillText(l.rotulo, w - m.r - 4, y);
  }
  if (o.niveis) {   // faixa fina colorida pelo nível: ADVISORY azul, CAUTION âmbar, WARNING vermelho, normal neutro
    const y0 = h - m.b + 22;
    for (const n of o.niveis) {
      const cor = { ADVISORY: "--adv", CAUTION: "--cau", WARNING: "--warn" }[n.nivel];
      g.fillStyle = cssv(cor ?? "--line"); g.globalAlpha = cor ? 1 : 0.5;
      const x0 = Math.max(m.l, X(n.t0)), x1 = Math.min(w - m.r, X(n.t1));
      if (x1 > x0) g.fillRect(x0, y0, x1 - x0, 6);
    }
    g.globalAlpha = 1;
  }
  g.fillStyle = cssv("--txt");
  for (const mk of o.marcas ?? []) {   // ▲ = evento (mudança de nível)
    const x = X(mk.t); if (x < m.l || x > w - m.r) continue;
    g.fillStyle = cssv(mk.cor);
    g.beginPath(); g.moveTo(x, m.t + 1); g.lineTo(x - 4, m.t + 9); g.lineTo(x + 4, m.t + 9); g.closePath(); g.fill();
  }
  cv._geo = { l: m.l, r: w - m.r, x0: o.x0, x1: o.x1 };
}

// Espectro (FFT): atual, pico máximo, picos ▼, picos da referência e interferência.
export function graficoEspectro(cv, o) {
  const { g, w, h } = preparar(cv);
  const m = { l: 50, r: 14, t: 14, b: 26 };
  const X = f => m.l + (f / o.xMax) * (w - m.l - m.r), Y = v => m.t + (1 - (Math.min(o.yMax, Math.max(o.yMin, v)) - o.yMin) / (o.yMax - o.yMin)) * (h - m.t - m.b);
  moldura(g, w, h, m, { yMin: o.yMin, yMax: o.yMax, x0: 0, x1: o.xMax }, ticks(0, o.xMax, 5), v => (v >= 1000 ? v / 1000 + "k" : String(v)), v => String(Math.round(v)));
  g.save(); g.beginPath(); g.rect(m.l, m.t, w - m.l - m.r, h - m.t - m.b); g.clip();
  let ultimoRotuloX = -1e9;
  const vertical = (hz, cor, tracejado, rotulo) => {
    g.strokeStyle = cssv(cor); g.lineWidth = 1; g.setLineDash(tracejado);
    g.beginPath(); g.moveTo(X(hz), m.t); g.lineTo(X(hz), h - m.b); g.stroke();
    if (rotulo && X(hz) - ultimoRotuloX > g.measureText(rotulo).width + 10) {   // sem colisão com o rótulo anterior
      g.setLineDash([]); g.fillStyle = cssv(cor); g.textAlign = "left"; g.textBaseline = "top"; g.fillText(rotulo, X(hz) + 3, m.t + 14);
      ultimoRotuloX = X(hz);
    }
  };
  for (const hz of o.base ?? []) if (hz <= o.xMax) vertical(hz, "--adv", [2, 3], "");
  for (const i of [...(o.interf ?? [])].sort((a, b) => a.hz - b.hz)) if (i.hz <= o.xMax) vertical(i.hz, "--mut", [1, 4], `ODR×${i.n}`);
  g.setLineDash([]);
  const linha = (db, cor, tracejado, largura) => {
    g.strokeStyle = cssv(cor); g.lineWidth = largura; g.setLineDash(tracejado); g.beginPath();
    for (let i = 0; i < db.length; i++) { const x = X(o.freq[i]); if (i === 0) g.moveTo(x, Y(db[i])); else g.lineTo(x, Y(db[i])); }
    g.stroke(); g.setLineDash([]);
  };
  if (o.hold) linha(o.hold, "--mut", [5, 4], 1.5);
  linha(o.db, o.corAtual ?? "--adv", [], 2);
  let ultimoPicoX = -1e9, nivelPico = 0;
  for (const [hz, db] of [...(o.picos ?? [])].sort((a, b) => a[0] - b[0])) {   // ▼ com a frequência escrita
    if (hz > o.xMax) continue;
    const x = X(hz), y = Y(db), subir = x - ultimoPicoX < 70 ? (nivelPico = Math.min(2, nivelPico + 1)) * 12 : (nivelPico = 0);
    ultimoPicoX = x;
    g.fillStyle = cssv("--warn"); g.beginPath(); g.moveTo(x, y - 2); g.lineTo(x - 4, y - 10); g.lineTo(x + 4, y - 10); g.closePath(); g.fill();
    g.fillStyle = cssv("--txt"); g.textAlign = x > w - 70 ? "right" : "left"; g.textBaseline = "bottom"; g.fillText(hz.toFixed(1) + " Hz", x + (x > w - 70 ? -6 : 6), y - 8 - subir);
  }
  g.restore();
  cv._geo = { l: m.l, r: w - m.r, xMax: o.xMax };
}

// Paleta escura para clara (parecida com a "inferno"), para o espectrograma.
const PALETA = [[0, [0, 0, 4]], [0.25, [87, 16, 110]], [0.5, [188, 55, 84]], [0.75, [249, 142, 9]], [1, [252, 255, 164]]];
export function corDaPaleta(v) {
  v = Math.min(1, Math.max(0, v));
  for (let i = 1; i < PALETA.length; i++) {
    if (v <= PALETA[i][0]) {
      const [a, ca] = PALETA[i - 1], [b, cb] = PALETA[i], t = (v - a) / (b - a);
      return ca.map((x, k) => Math.round(x + (cb[k] - x) * t));
    }
  }
  return PALETA.at(-1)[1];
}

// Espectrograma: colunas = espectros recebidos (esquerda antiga, direita agora); linhas = frequência.
export function mapaDeCalor(cv, o) {
  const { g, w, h } = preparar(cv);
  const m = { l: 50, r: 14, t: 8, b: 24 };
  const nBins = Math.min(o.colunas[0]?.length ?? 0, Math.floor(o.fMax / o.df) + 1);
  const pw = w - m.l - m.r, ph = h - m.t - m.b;
  g.fillStyle = cssv("--cv") || "#000"; g.fillRect(m.l, m.t, pw, ph);
  if (o.colunas.length && nBins > 1) {
    const off = document.createElement("canvas"); off.width = o.colunas.length; off.height = nBins;
    const og = off.getContext("2d"), img = og.createImageData(off.width, off.height);
    o.colunas.forEach((col, x) => {
      for (let b = 0; b < nBins; b++) {
        const [r, gg, bl] = corDaPaleta((col[b] - o.zmin) / (o.zmax - o.zmin)), i = ((nBins - 1 - b) * off.width + x) * 4;
        img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = bl; img.data[i + 3] = 255;
      }
    });
    og.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = false;
    const larg = (o.colunas.length / o.maxColunas) * pw;           // enche da direita para a esquerda
    g.drawImage(off, m.l + pw - larg, m.t, larg, ph);
  }
  g.strokeStyle = cssv("--line"); g.fillStyle = cssv("--mut"); g.strokeRect(m.l, m.t, pw, ph);
  g.textAlign = "right"; g.textBaseline = "middle";
  for (const v of ticks(0, o.fMax, 4)) { const y = m.t + (1 - v / o.fMax) * ph; g.fillText(v >= 1000 ? v / 1000 + "k" : String(v), m.l - 6, y); }
  g.textBaseline = "top"; g.textAlign = "left"; g.fillText(`−${Math.round(o.maxColunas * o.passoS / 60)} min`, m.l, h - m.b + 6);
  g.textAlign = "right"; g.fillText("agora", w - m.r, h - m.b + 6);
}
