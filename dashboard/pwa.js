// PWA: registra o service worker (precisa de https ou localhost; sem suporte, o app segue funcionando normalmente).
if ("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}), { once: true });
