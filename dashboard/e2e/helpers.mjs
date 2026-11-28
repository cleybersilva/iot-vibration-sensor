// Dados sintéticos e utilitários dos testes e2e. Os horários são sempre relativos ao "agora" do teste,
// para os dados não envelhecerem (o painel trata como "dado antigo" o que deixa de se renovar).
import { readFileSync } from "node:fs";
import { chaveDoHorario } from "../dados.js";

export const DEV = "hums/esp32-e2e";
export const fixture = n => JSON.parse(readFileSync(new URL(`../tests/fixtures/${n}.json`, import.meta.url), "utf8"));

// Uma leitura "normal" da placa (formato real de /live e /history).
export const leitura = (ts, i = 0, extra = {}) => ({
  ts, nivel: "NORMAL", diag: "OPERACAO NORMAL",
  vib: { lvl: "NORMAL", rms_g: 0.005 * (1 + 0.03 * Math.sin(i)), delta_db: 0, f_hz: 12, fs_hz: 810.5 },
  som: { lvl: "NORMAL", dbfs: -25 + Math.sin(i * 1.7), delta_db: 0, f_hz: 300 },
  cor: { lvl: "NORMAL", a: 0.1, pct: 20, i2t_pct: 0 },
  ...extra,
});
// Leitura fora da faixa de referência: a vibração (-6 dB re 1 g) passa do limite de -38,8 dB. (O ruído de -5 dBFS fica dentro: o limite é -2,2.)
export const anormal = ts => ({ ...leitura(ts), vib: { lvl: "WARNING", rms_g: 0.5, delta_db: 30, f_hz: 12, fs_hz: 810.5 }, som: { lvl: "WARNING", dbfs: -5, delta_db: 20, f_hz: 300 } });

const CONFIG_PLACA = {
  fw: "0.2",
  vib: { advisory_db: 1.5, caution_db: 2.5, warning_db: 6, escalonamento_s: 30 },
  som: { advisory_db: 6, caution_db: 10, warning_db: 16 },
  cor: { nominal_a: 0.5, advisory_pct: 100, caution_pct: 120, instantaneo_pct: 180 },
};

// Estado inicial do banco simulado: histórico de 2+ min (alimenta os gráficos), leitura atual, placa viva.
export function semente({ pontos = 14, passoS = 10, comEspectros = true, comEventos = true } = {}) {
  const agora = Date.now(), history = {};
  for (let i = pontos; i >= 1; i--) { const ts = agora - i * passoS * 1000; history[chaveDoHorario(ts) + "e2e"] = leitura(ts, i); }
  const placa = {
    history, live: leitura(agora, 0), config: CONFIG_PLACA,
    status: { ts: agora, online: true, rssi_dbm: -50, ip: "10.0.0.2", fw: "0.2", up_s: 4000, auth: "anon", enviados: 100, falhas: 0, overruns: 2 },
    baseline: { som: { ts: agora - 3600000, unidade: "fs", rms_media: 0.05, rms_desvio: 0.01, f_dom_hz: 3240.4, picos_hz: [3240.4, 2429.9] } },
  };
  if (comEspectros) placa.spectrum = { vib: fixture("spectrum-vib"), som: fixture("spectrum-som") };
  if (comEventos) placa.events = fixture("events");
  return { hums: { "esp32-e2e": placa } };
}

// Abre o painel com o banco simulado; registra violações de CSP desde o primeiro instante.
export async function abrir(page, dados = semente(), caminho = "/index.html") {
  await page.addInitScript(d => {
    window.__semente = d; window.__csp = [];
    document.addEventListener("securitypolicyviolation", e => window.__csp.push(`${e.violatedDirective} <- ${e.blockedURI || "inline"}`));
  }, dados);
  await page.goto(caminho);
  await page.waitForFunction(() => !!window.__fb && document.getElementById("bannerTxt")?.textContent.trim());
}

export const emitir = (page, path, valor) => page.evaluate(([p, v]) => window.__fb.emitir(p, v), [path, valor]);
export const ultimaEscrita = (page, path) => page.evaluate(p => window.__fb.ultimaEscrita(p), path);
export const escritas = page => page.evaluate(() => window.__fb.escritas.map(e => ({ path: e.path, valor: e.valor })));
export const banner = page => page.locator("#bannerTxt");

// Faz a placa "falar": envia leituras ao vivo (com horário crescente) e mantém o batimento de status em dia.
export async function enviarLeituras(page, fabrica, n = 4) {
  for (let i = 0; i < n; i++) {
    await emitir(page, `${DEV}/status`, { ts: Date.now(), online: true, rssi_dbm: -50, ip: "10.0.0.2", fw: "0.2", up_s: 4000 });
    await emitir(page, `${DEV}/live`, fabrica(Date.now() + i + 1));
    await page.waitForTimeout(60);
  }
}
