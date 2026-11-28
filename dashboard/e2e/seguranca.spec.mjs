// Segurança do navegador: a CSP não pode bloquear o que o painel precisa e deve bloquear o que ele não deve executar.
import { test, expect } from "@playwright/test";
import { abrir } from "./helpers.mjs";

test("carrega e opera sem nenhuma violação de CSP", async ({ page }) => {
  await abrir(page);
  for (const id of ["tend", "ev", "esp", "disp", "visao"]) { await page.click("#t-" + id); await page.waitForTimeout(250); }
  await page.click("#btnTheme"); await page.click("#acc summary");
  expect(await page.evaluate(() => window.__csp)).toEqual([]);
});

test("CSP bloqueia script inline, script de outra origem, iframe externo e conexão externa", async ({ page }) => {
  await abrir(page);
  const r = await page.evaluate(async () => {
    window.__pwn = false;
    const a = document.createElement("script"); a.textContent = "window.__pwn = true"; document.body.append(a);
    const b = document.createElement("script"); b.src = "https://cdn.jsdelivr.net/npm/lodash@4.17.21/lodash.min.js"; document.body.append(b);
    const c = document.createElement("iframe"); c.src = "https://example.com/"; document.body.append(c);
    let fetchBloqueado = false; try { await fetch("https://example.com/"); } catch { fetchBloqueado = true; }
    await new Promise(r => setTimeout(r, 500));
    return { inline: window.__pwn, fetchBloqueado, violacoes: window.__csp };
  });
  expect(r.inline, "script inline não executa").toBe(false);
  expect(r.fetchBloqueado).toBe(true);
  expect(r.violacoes.join("\n")).toMatch(/script-src-elem/);
  expect(r.violacoes.join("\n")).toMatch(/frame-src/);
  expect(r.violacoes.join("\n")).toMatch(/connect-src/);
});

test("a política tem as diretivas esperadas e nada de unsafe-inline/unsafe-eval", async ({ page }) => {
  await abrir(page);
  const csp = await page.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]').content);
  expect(csp).toContain("default-src 'none'");
  expect(csp).toContain("script-src 'self' https://*.firebaseio.com");
  expect(csp).toContain("base-uri 'none'");
  expect(csp).toContain("form-action 'none'");
  expect(csp).not.toMatch(/unsafe-(inline|eval)/);
});

test("dado do banco nunca vira HTML (tabela de eventos usa texto)", async ({ page }) => {
  const dados = (await import("./helpers.mjs")).semente();
  const ev = Object.values(dados.hums["esp32-e2e"].events)[0];
  ev.causa = '<img src=x onerror="window.__xss=1">'; ev.canal = "geral";
  await abrir(page, dados);
  await page.click("#t-ev");
  await expect.poll(() => page.locator("#evCorpo tr").count()).toBeGreaterThan(3);
  expect(await page.evaluate(() => window.__xss), "nenhum HTML injetado executou").toBeUndefined();
  expect(await page.locator("#evCorpo img").count()).toBe(0);
});
