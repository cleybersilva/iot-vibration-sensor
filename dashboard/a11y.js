// Acessibilidade e inclusão. Só OBSERVA o DOM que o app.js já atualiza: não altera a lógica de decisão nem o envio de comandos.
// Cobre: anúncios para leitor de tela (só quando o estado muda), rótulo dinâmico do canvas, aria-current na tabela,
// pausa da animação, alto contraste manual, alerta sonoro opcional e atalhos de teclado.
// Decisão de segurança: NÃO existe atalho de teclado para acionar o flap (atuador físico; tecla acidental = acionamento).
const $ = id => document.getElementById(id);
const root = document.documentElement;
const ler = k => { try { return localStorage.getItem(k); } catch { return null; } };
const gravar = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem persistência */ } };

// ---------------------------------------------------------------- anúncios (leitor de tela)
function falar(msg, urgente = false) {
  const el = $(urgente ? "alerta" : "anuncio");
  el.textContent = "";                         // limpa para o leitor repetir mesmo um texto igual ao anterior
  setTimeout(() => { el.textContent = msg; }, 60);
}

// Chama aoMudar só quando a "chave" muda (a primeira leitura é silenciosa). Junta rajadas num único aviso.
function observar(el, chave, aoMudar) {
  let ultima = chave(el), timer = null;
  new MutationObserver(() => {
    const k = chave(el);
    if (k === ultima) return;
    ultima = k;
    clearTimeout(timer);
    timer = setTimeout(() => aoMudar(k), 700);
  }).observe(el, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["class"] });
}

const titulo = () => $("bannerTxt").textContent.trim();
let anteriorTitulo = titulo();
observar($("bannerTxt"), titulo, t => {
  const sub = $("bannerSub").textContent.trim();
  const tur = t === "ESCOAMENTO TURBULENTO";
  falar(`${t}. ${sub}`, tur);
  if (tur && anteriorTitulo !== t) beep();
  anteriorTitulo = t;
  atualizarRotuloCanvas();
});
observar($("pBoard"), el => el.textContent.trim(), t => falar(t));
observar($("pCtrl"), el => el.textContent.trim(), t => falar(t));
// A placa confirma o flap: só a 1ª palavra ("acionado"/"recolhido"), para não falar a cada grau do servo.
observar($("bFlap"), el => el.textContent.trim().split(" ")[0].toLowerCase(), k => { if (k !== "—") falar(`Flap ${k} na placa`); atualizarRotuloCanvas(); });

// ---------------------------------------------------------------- canvas e tabela
const cv = $("cv");
cv.setAttribute("role", "img");
function atualizarRotuloCanvas() {
  const flap = $("bFlap").textContent.trim().split(" ")[0].toLowerCase();
  cv.setAttribute("aria-label", `Simulação do escoamento sobre a asa: ${titulo().toLowerCase()}. Flap ${flap === "—" ? "sem confirmação da placa" : flap}.`);
}
atualizarRotuloCanvas();

// A linha destacada da tabela da lógica deixa de ser só "negrito e fundo": passa a ser exposta como atual.
for (const id of ["tt00", "tt10", "tt11", "tt01"]) {
  const tr = $(id);
  const marca = () => tr.toggleAttribute("aria-current", tr.classList.contains("cur"));
  new MutationObserver(marca).observe(tr, { attributes: true, attributeFilter: ["class"] });
  marca();
}

// ---------------------------------------------------------------- preferências (lembradas neste navegador)
function ligar(id, chave, aplicar) {
  const el = $(id);
  el.checked = ler(chave) === "1";
  el.addEventListener("change", () => { gravar(chave, el.checked ? "1" : "0"); aplicar(el.checked); });
  aplicar(el.checked);
  return el;
}
const pausa = ligar("chkPause", "a11y-pausa", on => { root.dataset.motion = on ? "pausado" : ""; });
ligar("chkContrast", "a11y-contraste", on => { if (on) root.dataset.contrast = "more"; else delete root.dataset.contrast; });
// Quem pede menos movimento no sistema começa com a animação pausada (após 1,5 s, para já haver uma imagem desenhada).
if (ler("a11y-pausa") === null && matchMedia("(prefers-reduced-motion: reduce)").matches) {
  // Padrão do sistema, não escolha da pessoa: aplica sem gravar (se ela desligar o pedido no sistema, a animação volta).
  setTimeout(() => { if (ler("a11y-pausa") === null) { pausa.checked = true; root.dataset.motion = "pausado"; } }, 1500);
}

// ---------------------------------------------------------------- alerta sonoro opcional (além do buzzer da placa)
let audio = null;
const som = ligar("chkSound", "a11y-som", () => {});
som.addEventListener("change", () => {
  if (!som.checked) return;
  if (!audio) { try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch { audio = null; } }  // exige gesto do usuário: é o clique
  if (audio?.state === "suspended") audio.resume();
  beep();                                       // confirma que o som funciona
});
function beep() {
  if (!som.checked || !audio) return;
  for (const [atraso, freq] of [[0, 880], [0.22, 660]]) {
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = freq; o.connect(g); g.connect(audio.destination);
    const t = audio.currentTime + atraso;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.15, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.start(t); o.stop(t + 0.2);
  }
}

// ---------------------------------------------------------------- colunas com rolagem alcançáveis pelo teclado
for (const [sel, rotulo] of [[".grid > div:first-child", "Asa, sensores e gráficos"], [".grid > div:last-child", "Comandos, placa e registro"]]) {
  const col = document.querySelector(sel);
  if (!col) continue;
  const ajustar = () => {
    const rola = col.scrollHeight > col.clientHeight + 1 && getComputedStyle(col).overflowY !== "visible";
    if (rola) { col.tabIndex = 0; col.setAttribute("role", "region"); col.setAttribute("aria-label", rotulo); }
    else { col.removeAttribute("tabindex"); col.removeAttribute("role"); col.removeAttribute("aria-label"); }
  };
  new ResizeObserver(ajustar).observe(col);
  ajustar();
}

// ---------------------------------------------------------------- atalhos (nunca no flap)
addEventListener("keydown", e => {
  if (e.key === "Escape" && $("acc").open) { $("acc").open = false; $("acc").querySelector("summary").focus(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
  const k = e.key.toLowerCase();
  if (k === "t") $("btnTheme").click();
  else if (k === "p") { pausa.checked = !pausa.checked; pausa.dispatchEvent(new Event("change")); }
  else if (k === "a") { const d = $("acc"); d.open = !d.open; if (d.open) d.querySelector("summary").focus(); }
  else return;
  e.preventDefault();
});
