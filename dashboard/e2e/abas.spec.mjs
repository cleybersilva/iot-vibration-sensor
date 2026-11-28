// Abas de análise (Fase 8) com dados simulados: tendências, eventos, espectros, dispositivo, teclado e segurança operacional.
import { test, expect } from "@playwright/test";
import { abrir, anormal, enviarLeituras, semente } from "./helpers.mjs";

const aba = page => page.locator('[role="tab"][aria-selected="true"]');
const pixels = (page, id) => page.evaluate(id => { const c = document.getElementById(id), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; }, id);

test("navegação por teclado: setas, Home, End e link direto (#hash)", async ({ page }) => {
  await abrir(page);
  await page.focus("#t-visao");
  await page.keyboard.press("ArrowRight"); await expect(aba(page)).toHaveAttribute("id", "t-tend");
  await page.keyboard.press("End"); await expect(aba(page)).toHaveAttribute("id", "t-disp");
  await page.keyboard.press("ArrowRight"); await expect(aba(page), "volta ao começo").toHaveAttribute("id", "t-visao");
  await page.keyboard.press("ArrowLeft"); await expect(aba(page)).toHaveAttribute("id", "t-disp");
  await page.keyboard.press("Home"); await expect(aba(page)).toHaveAttribute("id", "t-visao");
  await page.evaluate(() => { location.hash = "#ev"; });
  await expect(aba(page), "link direto troca a aba").toHaveAttribute("id", "t-ev");
  await page.evaluate(() => { location.hash = ""; });
  await expect(aba(page)).toHaveAttribute("id", "t-visao");
});

test("tendências: período, gráficos desenhados e resumo em texto", async ({ page }) => {
  await abrir(page);
  await page.click("#t-tend");
  await expect(page.locator("#tendInfo")).toContainText("pontos");
  await expect(page.locator("#tendRes1")).toContainText("Vibração");
  expect(await pixels(page, "cvT1"), "gráfico 1 desenhado").toBeGreaterThan(2000);
  await page.click('[data-periodo="900000"]');
  await expect(page.locator('[data-periodo="900000"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#tendInfo")).toContainText("pontos");
});

test("eventos: lista, filtro por grupo e selos com texto", async ({ page }) => {
  await abrir(page);
  await page.click("#t-ev");
  await expect.poll(() => page.locator("#evCorpo tr").count()).toBeGreaterThan(5);
  await expect(page.locator("#evResumo")).toContainText("Nos últimos");
  await page.selectOption("#evGrupo", "atuadores");
  const canais = await page.locator("#evCorpo tr td:nth-child(2)").allTextContents();
  expect(canais.every(c => ["flap", "alarme", "buzzer"].includes(c)), `só atuadores: ${canais}`).toBe(true);
  await page.selectOption("#evGrupo", "todos");
  expect(await page.locator("#evCorpo .nv").first().innerText()).toMatch(/\S/);   // o selo sempre traz texto
});

test("espectros: picos, espectrograma, pausar, zerar e downloads PNG/CSV", async ({ page }) => {
  await abrir(page);
  await page.click("#t-esp");
  await expect(page.locator("#cvEspVibRes")).toContainText("Hz");
  await expect(page.locator("#cvEspSomRes")).toContainText("Hz");
  expect(await pixels(page, "cvEspVib")).toBeGreaterThan(2000);
  expect(await pixels(page, "cvHeatVib"), "espectrograma desenhado").toBeGreaterThan(500);
  await page.click("#espPausa"); await expect(page.locator("#espPausa")).toHaveAttribute("aria-pressed", "true");
  await page.click("#espPausa"); await page.click("#espZerar");
  const [png] = await Promise.all([page.waitForEvent("download"), page.click("#espPng-vib")]);
  expect(png.suggestedFilename()).toBe("espectro-vib.png");
  const [csv] = await Promise.all([page.waitForEvent("download"), page.click("#espCsv-som")]);
  expect(csv.suggestedFilename()).toBe("espectro-som.csv");
});

test("dispositivo: conexão, calibração e limites somente leitura", async ({ page }) => {
  await abrir(page);
  await page.click("#t-disp");
  await expect(page.locator("#dispStatus")).toContainText("10.0.0.2");
  await expect(page.locator("#dispBase")).toContainText("Não calibrado");     // só o som tem referência na semente
  await expect(page.locator("#dispBase")).toContainText("3.240,4 Hz");
  await expect(page.locator("#dispLim")).toContainText("1,5 / 2,5 / 6,0 dB");
});

test("turbulência com este painel no controle volta para o comando do flap", async ({ page }) => {
  await abrir(page);
  await page.click("#t-esp");
  await expect(aba(page)).toHaveAttribute("id", "t-esp");
  await enviarLeituras(page, anormal, 4);
  await expect(aba(page), "volta para a Visão geral").toHaveAttribute("id", "t-visao");
});

test("quem não está no controle não é tirado da análise", async ({ page }) => {
  const dados = semente();                                         // outro painel está no controle: este só observa
  dados.hums["esp32-e2e"].cmd = { atuadores: { alarme: false, flap: false, ts: Date.now(), origem: "dash-outro", fluxo: "LAMINAR" } };
  await abrir(page, dados);
  await page.click("#t-esp");
  await enviarLeituras(page, anormal, 4);
  await expect(page.locator("#bannerTxt")).toHaveText("ESCOAMENTO TURBULENTO");
  await expect(aba(page)).toHaveAttribute("id", "t-esp");
});

test("sem dados: as abas explicam em vez de mostrar vazio enganoso", async ({ page }) => {
  await abrir(page, semente({ pontos: 0, comEspectros: false, comEventos: false }));
  await page.click("#t-ev");
  await expect(page.locator("#evCorpo")).toContainText("Nenhum evento");
  await page.click("#t-esp");
  await expect(page.locator("#cvEspVibRes")).toContainText("Aguardando");
});
