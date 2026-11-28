// Botão "Tela cheia" (Fullscreen API). Esconde o botão se o navegador não oferecer o recurso.
const btn = document.getElementById("btnFull");
if (!document.documentElement.requestFullscreen) {
  btn.hidden = true;
} else {
  const atualizar = () => {
    const cheia = !!document.fullscreenElement;
    btn.textContent = cheia ? "Sair da tela cheia" : "Tela cheia";
    btn.setAttribute("aria-pressed", String(cheia));
  };
  btn.addEventListener("click", () => {
    // O pedido precisa vir de um clique do usuário; se o navegador recusar, a página segue normal.
    (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  });
  document.addEventListener("fullscreenchange", atualizar);
  atualizar();
}
