// Service worker: o app abre sem rede com a última versão vista. Rede primeiro (nunca serve versão velha com internet), cache como reserva.
// Só toca em GET do mesmo site: o Firebase (WebSocket e long-polling) e qualquer outra origem passam direto.
const CACHE = "flap-painel-v1";
const BASE = ["./", "index.html", "style.css", "app.js", "analysis.js", "charts.js", "dados.js", "a11y.js", "theme.js", "tela.js", "validate.js", "vendor/firebase.js", "config.js", "favicon.svg", "icons/icon-192.png"];

self.addEventListener("install", e => e.waitUntil(
  caches.open(CACHE).then(c => Promise.allSettled(BASE.map(u => c.add(u)))).then(() => self.skipWaiting())));   // allSettled: um arquivo ausente (ex.: config.js local) não impede a instalação
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(fetch(r).then(res => {
    if (res.ok) { const copia = res.clone(); caches.open(CACHE).then(c => c.put(r, copia)); }
    return res;
  }).catch(() => caches.match(r).then(c => c || (r.mode === "navigate" ? caches.match("index.html") : Response.error()))));
});
