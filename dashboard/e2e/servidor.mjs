// Servidor estático para os testes e2e. Serve SÓ duas pastas (nunca a raiz do repositório):
//  - /           e /dashboard/  -> a pasta do dashboard, com /vendor/firebase.js trocado pelo SDK falso (e2e/firebase-falso.js)
//                                  e /config.js trocado por uma configuração sintética (a real tem a chave do projeto)
//  - /landing/                  -> a landing page
// Os testes nunca falam com o Firebase real. Escuta só em 127.0.0.1.
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const painel = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const landing = path.resolve(painel, "..", "landing");
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml",
  ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg" };
const PRIVADOS = ["/node_modules", "/e2e", "/tests", "/test-results", "/playwright-report", "/package"];   // só valem para o painel

const CONFIG_FALSA = `export const CONFIG = { firebase: { apiKey: "e2e", databaseURL: "https://e2e-default-rtdb.firebaseio.com" }, deviceId: "esp32-e2e" };\n`;

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const enviar = (code, body, tipo = "text/plain", extra = {}) => { res.writeHead(code, { "Content-Type": tipo, "Cache-Control": "no-store", ...extra }); res.end(body); };
  try {
    let rota = decodeURIComponent(url.pathname);
    if (rota === "/landing" || rota === "/dashboard") return enviar(301, "", "text/plain", { Location: rota + "/" });
    let dir = painel;
    if (rota.startsWith("/landing/")) { dir = landing; rota = rota.slice("/landing".length); }
    else if (rota.startsWith("/dashboard/")) rota = rota.slice("/dashboard".length);     // /dashboard/x = /x (mesma pasta)
    if (rota === "/" || rota.endsWith("/")) rota += "index.html";
    if (dir === painel) {
      if (rota === "/config.js") return enviar(200, CONFIG_FALSA, TIPOS[".js"]);
      if (rota === "/vendor/firebase.js") return enviar(200, await readFile(path.join(painel, "e2e/firebase-falso.js")), TIPOS[".js"]);
      if (PRIVADOS.some(p => rota.startsWith(p))) return enviar(403, "proibido");
    }
    const arquivo = path.resolve(dir, "." + rota);
    if (!arquivo.startsWith(dir + path.sep)) return enviar(403, "proibido");
    return enviar(200, await readFile(arquivo), TIPOS[path.extname(arquivo)] ?? "application/octet-stream");
  } catch { return enviar(404, "nao encontrado"); }
}).listen(8123, "127.0.0.1", () => console.log("e2e: http://127.0.0.1:8123"));
