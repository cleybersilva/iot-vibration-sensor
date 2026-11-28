// Lógica do painel contra a placa simulada: faixa padrão, turbulência, alarme, flap, auditoria, controle e validação.
import { test, expect } from "@playwright/test";
import { DEV, abrir, anormal, banner, emitir, enviarLeituras, escritas, leitura, semente, ultimaEscrita } from "./helpers.mjs";

const CMD = `${DEV}/cmd/atuadores`;

test("ciclo completo: laminar, turbulência liga o alarme, flap compensa, flap sem necessidade, recolher", async ({ page }) => {
  await abrir(page);
  await expect(banner(page), "a faixa padrão nasce pronta pelo histórico de 2 min").toHaveText("FLUXO LAMINAR");

  await enviarLeituras(page, anormal, 4);
  await expect(banner(page)).toHaveText("FLUXO TURBULENTO");
  expect((await ultimaEscrita(page, CMD)).alarme, "alarme enviado à placa").toBe(true);

  await expect(page.locator("#btnFlap")).toBeEnabled();
  await page.click("#btnFlap");                                   // operador aciona o flap
  await expect(banner(page), "dados fora da faixa + flap = laminar").toHaveText("FLUXO LAMINAR");
  const cmd = await ultimaEscrita(page, CMD);
  expect(cmd).toMatchObject({ flap: true, alarme: false, fluxo: "LAMINAR" });

  await enviarLeituras(page, ts => leitura(ts, 3), 5);              // dados voltam ao normal com o flap ainda acionado
  await expect(banner(page), "flap acionado sem necessidade também perturba").toHaveText("FLUXO TURBULENTO");
  await page.click("#btnFlap");                                   // recolhe
  await expect(banner(page)).toHaveText("FLUXO LAMINAR");
  expect(await ultimaEscrita(page, CMD)).toMatchObject({ flap: false, alarme: false });
});

test("cada ação do operador gera um registro de auditoria com o uid", async ({ page }) => {
  await abrir(page);
  await enviarLeituras(page, anormal, 4);
  await expect(page.locator("#btnFlap")).toBeEnabled();
  await page.click("#btnFlap"); await page.click("#btnFlap");
  const audit = (await escritas(page)).filter(e => e.path.startsWith(`${DEV}/audit/`)).map(e => e.valor);
  expect(audit.map(a => a.acao)).toEqual(["flap_on", "flap_off"]);
  expect(audit.every(a => a.uid === "uid-e2e" && a.origem.startsWith("dash-") && typeof a.ts === "number")).toBe(true);
});

test("amostras inválidas não ensinam um normal errado nem disparam alarme", async ({ page }) => {
  await abrir(page);
  await expect(banner(page)).toHaveText("FLUXO LAMINAR");
  const antes = (await escritas(page)).filter(e => e.path === CMD).length;
  const invalida = ts => ({ ...leitura(ts), vib: { rms_g: 1e9, delta_db: 0 } });   // absurdo: o validador descarta
  await enviarLeituras(page, invalida, 5);
  await expect(banner(page)).toHaveText("FLUXO LAMINAR");
  const depois = await ultimaEscrita(page, CMD);
  expect(depois?.alarme ?? false).toBe(false);
  expect((await escritas(page)).filter(e => e.path === CMD).length - antes, "nada de novo foi enviado com alarme").toBeLessThan(3);
});

test("'Só visualizar' não envia comandos", async ({ page }) => {
  await abrir(page);
  await expect(banner(page)).toHaveText("FLUXO LAMINAR");
  await page.check("#chkView");
  const antes = (await escritas(page)).filter(e => e.path === CMD).length;
  await enviarLeituras(page, anormal, 4);
  await expect(banner(page), "continua mostrando o estado").toHaveText("FLUXO TURBULENTO");
  expect((await escritas(page)).filter(e => e.path === CMD).length, "mas nenhuma escrita nova").toBe(antes);
  await expect(page.locator("#pCtrl")).toContainText("Só visualização");
});

test("painel que não é o controlador não escreve e oferece assumir o controle", async ({ page }) => {
  const dados = semente();
  dados.hums["esp32-e2e"].cmd = { atuadores: { alarme: false, flap: false, ts: Date.now(), origem: "dash-outro", fluxo: "LAMINAR" } };
  await abrir(page, dados);
  await expect(page.locator("#pCtrl")).toContainText("dash-outro");
  const antes = (await escritas(page)).length;
  await enviarLeituras(page, anormal, 4);
  expect((await escritas(page)).filter(e => e.path === CMD).length, "não escreve no comando de outro painel").toBe(0);
  expect((await escritas(page)).length).toBe(antes);
  await expect(page.locator("#btnTake")).toBeVisible();
  await page.click("#btnTake");
  await expect.poll(async () => (await ultimaEscrita(page, CMD))?.origem ?? "").toMatch(/^dash-/);
});
