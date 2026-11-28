// Landing page: demonstração da regra do escoamento, tema claro/escuro e VLibras. Sem dependências, sem script inline (CSP).
const $ = id => document.getElementById(id);

// ---------------------------------------------------------------- tema (segue o sistema; escolha lembrada neste navegador)
const raiz = document.documentElement, botaoTema = $("btnTema");
const lerTema = () => { try { return localStorage.getItem("landing-tema"); } catch { return null; } };
const gravarTema = v => { try { localStorage.setItem("landing-tema", v); } catch { /* sem persistência: segue o sistema */ } };
const claroNoSistema = () => matchMedia("(prefers-color-scheme: light)").matches;
function aplicarTema() {
  const t = lerTema() || (claroNoSistema() ? "claro" : "escuro");
  raiz.dataset.tema = t;
  botaoTema.textContent = t === "claro" ? "Tema escuro" : "Tema claro";
  botaoTema.setAttribute("aria-pressed", String(t === "claro"));
}
botaoTema.addEventListener("click", () => { gravarTema(raiz.dataset.tema === "claro" ? "escuro" : "claro"); aplicarTema(); });
matchMedia("(prefers-color-scheme: light)").addEventListener("change", aplicarTema);
aplicarTema();

// ---------------------------------------------------------------- demonstração: a mesma regra do painel
// turbulento = (dados fora do padrão) XOR (flap acionado); o alarme soa quando turbulento.
const chaveDados = $("chave-dados"), chaveFlap = $("chave-flap"), asa = $("asa");
const marcada = c => c.getAttribute("aria-checked") === "true";
function atualizarDemo() {
  const fora = marcada(chaveDados), flap = marcada(chaveFlap), turbulento = fora !== flap;
  asa.classList.toggle("e-turbulento", turbulento);
  asa.classList.toggle("flap-on", flap);
  $("dados-estado").textContent = fora ? "Vibração e ruído acima do limite" : "Vibração e ruído normais";
  $("flap-estado").textContent = flap ? "Flap acionado" : "Flap recolhido";
  const res = document.querySelector(".demo-resultado");
  res.classList.toggle("e-turbulento", turbulento);
  $("res-estado").textContent = turbulento ? "ESCOAMENTO TURBULENTO" : "ESCOAMENTO LAMINAR";
  $("res-alarme").textContent = turbulento ? "Alarme soando na placa" : "Alarme desligado";
  $("res-dica").textContent = !fora && !flap ? "Tudo dentro do padrão. Nada a fazer."
    : fora && !flap ? "Os dados saíram do padrão e o alarme soa. Acione o flap."
    : fora && flap ? "O flap compensa a perturbação: o escoamento volta a ser laminar."
    : "Os dados já estão normais, mas o flap continua acionado e perturba o escoamento. Recolha o flap.";
  $("asa-titulo").textContent = `Asa com linhas de corrente ${turbulento ? "onduladas: escoamento turbulento" : "retas: escoamento laminar"}, flap ${flap ? "acionado" : "recolhido"}.`;
}
for (const c of [chaveDados, chaveFlap]) {
  c.addEventListener("click", () => { c.setAttribute("aria-checked", String(!marcada(c))); atualizarDemo(); });
}
atualizarDemo();

// ---------------------------------------------------------------- VLibras (tradutor de Libras do governo federal)
// O script do plugin é carregado com defer no HTML; se estiver sem rede ou bloqueado, a página funciona igual.
function iniciarVLibras() {
  try { if (window.VLibras?.Widget) new window.VLibras.Widget("https://vlibras.gov.br/app"); } catch { /* sem VLibras: o resto da página não depende dele */ }
}
if (document.readyState === "complete") iniciarVLibras(); else addEventListener("load", iniciarVLibras, { once: true });
