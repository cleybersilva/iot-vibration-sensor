// Servidor estático para os testes e2e. Serve a pasta do dashboard, mas:
//  - /vendor/firebase.js  -> SDK falso (e2e/firebase-falso.js): os testes nunca falam com o Firebase real
//  - /config.js           -> configuração sintética (a real é ignorada pelo git e tem a chave do projeto)
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json" };
const PRIVADOS = ["/node_modules", "/e2e", "/tests", "/test-results", "/playwright-report", "/package"];

const CONFIG_FALSA = `export const CONFIG = { firebase: { apiKey: "e2e", databaseURL: "https://e2e-default-rtdb.firebaseio.com" }, deviceId: "esp32-e2e" };\n`;

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const rota = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
  const enviar = (code, body, tipo = "text/plain") => { res.writeHead(code, { "Content-Type": tipo, "Cache-Control": "no-store" }); res.end(body); };
  try {
    if (rota === "/config.js") return enviar(200, CONFIG_FALSA, TIPOS[".js"]);
    if (rota === "/vendor/firebase.js") return enviar(200, await readFile(path.join(raiz, "e2e/firebase-falso.js")), TIPOS[".js"]);
    const arquivo = path.resolve(raiz, "." + rota);
    if (!arquivo.startsWith(raiz + path.sep) || PRIVADOS.some(p => rota.startsWith(p))) return enviar(403, "proibido");
    return enviar(200, await readFile(arquivo), TIPOS[path.extname(arquivo)] ?? "application/octet-stream");
  } catch { return enviar(404, "nao encontrado"); }
}).listen(8123, "127.0.0.1", () => console.log("e2e: http://127.0.0.1:8123"));
