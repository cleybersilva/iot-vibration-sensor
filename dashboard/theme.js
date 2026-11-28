// Tema claro/escuro: segue o sistema e lembra a escolha manual neste navegador.
// localStorage pode falhar (modo privado, bloqueio): nesse caso só não lembra, a página segue normal.
const root = document.documentElement, btn = document.getElementById("btnTheme");
const ler = () => { try { return localStorage.getItem("tema"); } catch { return null; } };
const gravar = v => { try { localStorage.setItem("tema", v); } catch { /* sem persistência */ } };
const claroNoSistema = () => matchMedia("(prefers-color-scheme: light)").matches;

function aplicar() {
  const t = ler() || (claroNoSistema() ? "light" : "dark");
  root.dataset.theme = t;
  btn.textContent = t === "light" ? "Tema escuro" : "Tema claro";
  btn.setAttribute("aria-pressed", String(t === "light"));
}
btn.addEventListener("click", () => { gravar(root.dataset.theme === "light" ? "dark" : "light"); aplicar(); });
matchMedia("(prefers-color-scheme: light)").addEventListener("change", aplicar);
aplicar();
