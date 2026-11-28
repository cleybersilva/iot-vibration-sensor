// axe-core em cada aba, nos dois temas, com alto contraste e no celular. O estado "normal" de cada aba tem dados simulados.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { abrir, semente } from "./helpers.mjs";

const ABAS = ["visao", "tend", "ev", "esp", "disp"];
const resumo = v => v.map(x => `${x.id} (${x.impact}): ${x.nodes.map(n => n.target.join(" ")).slice(0, 3).join(", ")}`).join("\n");

for (const tema of ["dark", "light"]) {
  for (const aba of ABAS) {
    test(`axe: aba ${aba}, tema ${tema}, com o mouse sobre uma aba`, async ({ page }) => {
      await abrir(page);
      await page.evaluate(t => { document.documentElement.dataset.theme = t; }, tema);
      await page.click("#t-" + aba);
      await page.hover("#t-ev");                      // estado que já falhou em contraste
      await page.waitForTimeout(400);
      const r = await new AxeBuilder({ page }).analyze();
      expect(r.violations, resumo(r.violations)).toEqual([]);
    });
  }
}

test("axe: alto contraste manual", async ({ page }) => {
  await abrir(page);
  await page.click("#acc summary"); await page.check("#chkContrast");
  const r = await new AxeBuilder({ page }).analyze();
  expect(r.violations, resumo(r.violations)).toEqual([]);
});

test("axe: celular", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await abrir(page);
  for (const aba of ["visao", "tend", "ev"]) {
    await page.click("#t-" + aba); await page.waitForTimeout(300);
    const r = await new AxeBuilder({ page }).analyze();
    expect(r.violations, `${aba}: ${resumo(r.violations)}`).toEqual([]);
  }
});

test("colunas que rolam são alcançáveis pelo teclado (WCAG 2.1.1)", async ({ page }) => {
  await abrir(page);
  const r = await page.evaluate(() => [".grid > div:first-child", ".grid > div:last-child"].map(s => {
    const c = document.querySelector(s), rola = c.scrollHeight > c.clientHeight + 1;
    return { s, rola, focavel: c.tabIndex === 0, nome: c.getAttribute("aria-label") };
  }));
  for (const c of r) if (c.rola) { expect(c.focavel, `${c.s} rola, então precisa ser focável`).toBe(true); expect(c.nome).toBeTruthy(); }
});

// Regressão: o estado "placa offline / dado antigo" esmaecia o cartão com opacity .45 (contraste ~2,7:1, ilegível).
for (const tema of ["dark", "light"]) {
  test(`placa offline (dado antigo) continua legível, tema ${tema}`, async ({ page }) => {
    const dados = semente();
    const placa = dados.hums["esp32-e2e"], velho = Date.now() - 120000;
    placa.live.ts = velho; placa.status.ts = velho;               // nada novo há 2 min: o painel marca como dado antigo
    await abrir(page, dados);
    await page.evaluate(t => { document.documentElement.dataset.theme = t; }, tema);
    await expect(page.locator("#sensors")).toHaveClass(/stale/);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector("#sensors h2"), "::after").content), "a etiqueta explica o estado").toContain("dados antigos");
    expect(await page.evaluate(() => getComputedStyle(document.getElementById("sensors")).opacity), "sem esmaecer o texto").toBe("1");
    const r = await new AxeBuilder({ page }).analyze();
    expect(r.violations, resumo(r.violations)).toEqual([]);
  });
}
