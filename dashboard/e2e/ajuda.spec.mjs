// Balões de ajuda (ajuda.js): um por seção, acessíveis, posicionados dentro da tela e sem atrapalhar o painel.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { abrir, DEV, escritas } from "./helpers.mjs";

const ESPERADOS = { visao: 7, tend: 2, ev: 1, esp: 2, disp: 3 };   // botões "i" DENTRO de cada painel (a faixa de estado e a ajuda da aba ficam fora)
const aberto = page => page.locator(".aj:popover-open");
const dentroDaTela = async (loc, page) => { const b = await loc.boundingBox(), v = page.viewportSize(); return b && b.x >= 0 && b.y >= 0 && b.x + b.width <= v.width + 0.5 && b.y + b.height <= v.height + 0.5; };

test("cada seção tem um botão de ajuda com nome acessível", async ({ page }) => {
  await abrir(page);
  for (const [aba, n] of Object.entries(ESPERADOS)) {
    await page.click(`#t-${aba}`);
    const botoes = page.locator(`#p-${aba} .aj-btn`);
    await expect(botoes, `aba ${aba}`).toHaveCount(n);
    for (const nome of await botoes.evaluateAll(bs => bs.map(b => b.getAttribute("aria-label")))) expect(nome).toMatch(/^Ajuda: .{3,}/);
  }
  await expect(page.locator("#banner > .aj-btn"), "faixa de estado").toHaveCount(1);
  await expect(page.locator(".aj-abas")).toHaveCount(1);
});

test("abre, mostra os detalhes de uso e fecha com Esc devolvendo o foco ao botão", async ({ page }) => {
  await abrir(page);
  const btn = page.locator("#sensors > .aj-btn");
  await btn.click();
  const b = aberto(page);
  await expect(b).toHaveCount(1);
  await expect(b.locator(".aj-titulo")).toHaveText("Sensores × referência");
  await expect(b.locator(".aj-oque")).not.toBeEmpty();
  expect(await b.locator(".aj-lista li").count(), "lista de como usar").toBeGreaterThanOrEqual(3);
  await expect(b.locator(".aj-atencao")).toBeVisible();
  await expect(b).toHaveClass(/aj-pos/);
  expect(await dentroDaTela(b, page), "balão dentro da janela").toBe(true);
  await expect(btn).toHaveClass(/aberto/);
  await page.keyboard.press("Escape");
  await expect(aberto(page)).toHaveCount(0);
  await expect(btn, "o foco volta ao botão").toBeFocused();
  await expect(btn).not.toHaveClass(/aberto/);
});

test("teclado: Enter abre, o foco vai para Fechar e Enter fecha", async ({ page }) => {
  await abrir(page);
  await page.locator("#p-visao .cmd > .aj-btn").focus();
  await page.keyboard.press("Enter");
  await expect(aberto(page)).toHaveCount(1);
  await expect(aberto(page).locator(".aj-fechar")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(aberto(page)).toHaveCount(0);
  await expect(page.locator("#p-visao .cmd > .aj-btn")).toBeFocused();
});

test("só um balão por vez; clicar fora fecha", async ({ page }) => {
  await abrir(page);
  await page.locator("#sensors > .aj-btn").click();
  await page.locator("#p-visao .plate > .aj-btn").click();
  await expect(aberto(page)).toHaveCount(1);
  await expect(aberto(page).locator(".aj-titulo")).toHaveText("Placa (via Firebase)");
  await page.mouse.click(5, 300);
  await expect(aberto(page)).toHaveCount(0);
});

test("todos os balões abrem dentro da janela (notebook)", async ({ page }) => {
  await abrir(page);
  for (const aba of Object.keys(ESPERADOS)) {
    await page.click(`#t-${aba}`);
    if (aba === "esp") await page.waitForTimeout(300);
    const n = await page.locator(`#p-${aba} .aj-btn`).count();
    for (let i = 0; i < n; i++) {
      const btn = page.locator(`#p-${aba} .aj-btn`).nth(i);
      await btn.scrollIntoViewIfNeeded();
      await btn.click();
      const b = aberto(page);
      await expect(b).toHaveClass(/aj-pos/);
      expect(await dentroDaTela(b, page), `${aba} #${i}: ${await b.locator(".aj-titulo").innerText()}`).toBe(true);
      await page.keyboard.press("Escape");
    }
  }
});

test("celular: o balão vira um painel inferior que cabe na tela", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await abrir(page);
  await page.locator("#banner > .aj-btn").click();
  const b = aberto(page);
  await expect(b).toHaveClass(/aj-folha/);
  const box = await b.boundingBox();
  expect(box.x).toBeLessThanOrEqual(1);
  expect(Math.round(box.width)).toBeGreaterThanOrEqual(388);
  expect(Math.round(box.y + box.height), "encostado na base").toBeGreaterThanOrEqual(843);
  await expect(b.locator(".aj-fechar")).toBeVisible();
  await b.locator(".aj-fechar").click();
  await expect(aberto(page)).toHaveCount(0);
});

test("\"Sobre esta aba\" explica a aba que está aberta e fecha ao trocar de aba", async ({ page }) => {
  await abrir(page);
  const sobre = page.locator(".aj-abas");
  await expect(sobre).toHaveAttribute("aria-label", "Sobre esta aba: Visão geral");
  await sobre.click();
  await expect(aberto(page).locator(".aj-titulo")).toHaveText("Visão geral");
  await page.evaluate(() => { location.hash = "#ev"; });            // troca de aba com o balão aberto
  await expect(aberto(page)).toHaveCount(0);
  await expect(sobre).toHaveAttribute("aria-label", "Sobre esta aba: Eventos");
  await sobre.click();
  await expect(aberto(page).locator(".aj-titulo")).toHaveText("Eventos");
});

test("o balão fecha ao rolar (não fica solto longe do botão)", async ({ page }) => {
  await abrir(page);
  await page.locator("#sensors > .aj-btn").click();
  await expect(aberto(page)).toHaveCount(1);
  await page.evaluate(() => { document.querySelector(".grid > div:first-child").scrollTop = 120; });
  await expect(aberto(page)).toHaveCount(0);
});

test("abrir um balão não aciona o flap nem escreve no banco", async ({ page }) => {
  await abrir(page);
  const antes = (await escritas(page)).length;
  await page.locator("#p-visao .cmd > .aj-btn").click();
  await page.keyboard.press("Escape");
  expect((await escritas(page)).length).toBe(antes);
  await expect(page.locator("#btnFlap")).toHaveText("Acionar flap");
});

test("CSP: abrir todos os balões não gera nenhuma violação", async ({ page }) => {
  await abrir(page);
  for (const aba of Object.keys(ESPERADOS)) {
    await page.click(`#t-${aba}`);
    const n = await page.locator(`#p-${aba} .aj-btn`).count();
    for (let i = 0; i < n; i++) { const b = page.locator(`#p-${aba} .aj-btn`).nth(i); await b.scrollIntoViewIfNeeded(); await b.click(); await page.keyboard.press("Escape"); }
  }
  await page.locator(".aj-abas").click();
  expect(await page.evaluate(() => window.__csp)).toEqual([]);
});

for (const tema of ["dark", "light"]) {
  test(`axe com o balão aberto, tema ${tema}`, async ({ page }) => {
    await abrir(page);
    await page.evaluate(t => { document.documentElement.dataset.theme = t; }, tema);
    await page.locator("#p-visao .cmd > .aj-btn").click();
    await expect(aberto(page)).toHaveClass(/aj-pos/);
    const r = await new AxeBuilder({ page }).analyze();
    expect(r.violations, r.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(" ")).slice(0, 3).join(", ")}`).join("\n")).toEqual([]);
  });
}

test("textos de ajuda não usam travessão e nenhum está vazio", async ({ page }) => {
  await abrir(page);
  const textos = [];
  await page.locator("#banner > .aj-btn").click(); textos.push(await aberto(page).innerText()); await page.keyboard.press("Escape");
  for (const aba of Object.keys(ESPERADOS)) {
    await page.click(`#t-${aba}`);
    const n = await page.locator(`#p-${aba} .aj-btn`).count();
    for (let i = 0; i < n; i++) { const b = page.locator(`#p-${aba} .aj-btn`).nth(i); await b.scrollIntoViewIfNeeded(); await b.click(); textos.push(await aberto(page).innerText()); await page.keyboard.press("Escape"); }
  }
  expect(textos.length).toBe(16);
  for (const t of textos) { expect(t.length).toBeGreaterThan(80); expect(t).not.toMatch(/[—–]/); }
});

// Regressão: o app.js reescreve banner.className a cada ciclo; o botão da faixa de estado ficava solto na borda da tela.
for (const [w, h] of [[1366, 657], [1920, 950], [390, 844]]) {
  test(`todo botão de ajuda fica dentro do cartão dele (${w}x${h}), mesmo depois de o painel redesenhar`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await abrir(page);
    await page.waitForTimeout(1200);                        // deixa o render() do app.js rodar e reescrever o banner
    for (const aba of Object.keys(ESPERADOS)) {
      await page.click(`#t-${aba}`);
      const fora = await page.evaluate(() => [...document.querySelectorAll(".aj-btn")].filter(b => b.offsetParent && !b.classList.contains("aj-abas")).map(b => {
        const r = b.getBoundingClientRect(), p = b.parentElement.getBoundingClientRect();
        return (r.right > p.right + 1 || r.left < p.left - 1 || r.top < p.top - 1 || r.bottom > p.bottom + 1) ? b.getAttribute("aria-label") : null;
      }).filter(Boolean));
      expect(fora, `aba ${aba}: botões fora do próprio cartão`).toEqual([]);
    }
  });
}
