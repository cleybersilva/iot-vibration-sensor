// Regressão do defeito "a tela está cortando": a asa chegava a 0 px e o conteúdo extra era cortado sem rolagem.
import { test, expect } from "@playwright/test";
import { abrir } from "./helpers.mjs";

const NOTEBOOKS = [[1920, 950], [1536, 730], [1366, 657], [1229, 650], [1024, 640]];

for (const [w, h] of NOTEBOOKS) {
  test(`notebook ${w}x${h}: asa visível, flap e sensores na tela, nada cortado`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await abrir(page);
    const m = await page.evaluate(() => {
      const r = s => document.querySelector(s).getBoundingClientRect();
      const colunas = [...document.querySelectorAll(".grid > div")];
      return {
        asa: Math.round(r("#cv").height), cartaoAsa: Math.round(r(".wing").height),
        flapNaTela: r("#btnFlap").bottom <= innerHeight && r("#btnFlap").top >= 0, sensoresNaTela: r("#sensors").bottom <= innerHeight + 1,
        rolagemHorizontal: document.documentElement.scrollWidth > innerWidth, paginaRola: getComputedStyle(document.documentElement).overflowY !== "hidden",
        // cada coluna que estoura precisa rolar por dentro (senão o conteúdo some)
        colunasCortadas: colunas.filter(c => c.scrollHeight > c.clientHeight + 1 && !["auto", "scroll"].includes(getComputedStyle(c).overflowY)).length,
        menorCartao: Math.min(...[...document.querySelectorAll(".grid .card")].filter(c => c.offsetParent).map(c => Math.round(c.getBoundingClientRect().height))),
      };
    });
    expect(m.asa, "a asa não pode encolher (antes chegava a 0 px)").toBeGreaterThanOrEqual(200);
    expect(m.cartaoAsa).toBeGreaterThanOrEqual(250);
    expect(m.flapNaTela, "botão do flap visível sem rolar").toBe(true);
    // Em janelas muito baixas o cabeçalho quebra em duas linhas e os sensores ficam logo abaixo da dobra: a coluna rola
    // (o teste seguinte garante que são alcançáveis). Exigimos "sem rolar" a partir de 650 px de altura.
    if (h >= 650) expect(m.sensoresNaTela, "cartão de sensores visível sem rolar").toBe(true);
    expect(m.rolagemHorizontal).toBe(false);
    expect(m.paginaRola, "nesta faixa de tamanho a página cabe na janela").toBe(false);
    expect(m.colunasCortadas, "coluna com conteúdo a mais precisa rolar por dentro").toBe(0);
    expect(m.menorCartao, "nenhum cartão espremido").toBeGreaterThanOrEqual(40);
  });

  test(`notebook ${w}x${h}: tudo alcançável rolando as colunas (último cartão chega à janela)`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await abrir(page);
    for (const lado of ["first-child", "last-child"]) {
      const ok = await page.evaluate(lado => {
        const col = document.querySelector(`.grid > div:${lado}`);
        col.scrollTop = col.scrollHeight;
        const ultimo = [...col.children].filter(c => c.offsetParent).at(-1).getBoundingClientRect();
        return ultimo.bottom <= innerHeight + 1;
      }, lado);
      expect(ok, `último cartão da coluna ${lado} alcançável`).toBe(true);
    }
  });
}

test("janela baixa (1280x600): a página inteira rola e o último cartão é alcançável", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await abrir(page);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY)).not.toBe("hidden");
  const ok = await page.evaluate(() => { scrollTo(0, 99999); return document.querySelector(".logc").getBoundingClientRect().bottom <= innerHeight + 1; });
  expect(ok).toBe(true);
});

test("celular (390x844): sem rolagem horizontal, estado fixo no topo, flap alcançável", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await abrir(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), "rolagem horizontal").toBe(false);
  await page.evaluate(() => scrollTo(0, 600));
  const topo = await page.evaluate(() => Math.round(document.getElementById("banner").getBoundingClientRect().top));
  expect(topo, "o banner de estado fica fixo no topo ao rolar").toBeLessThanOrEqual(1);
  await page.locator("#btnFlap").scrollIntoViewIfNeeded();
  expect(await page.locator("#btnFlap").isVisible()).toBe(true);
});

test("asa continua desenhada depois de pausar e recarregar (bug da fase 7)", async ({ page }) => {
  await abrir(page);
  await page.evaluate(() => localStorage.setItem("a11y-pausa", "1"));
  await abrir(page);
  const pixels = await page.evaluate(() => { const c = document.getElementById("cv"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; });
  expect(pixels, "asa desenhada mesmo pausada desde o início").toBeGreaterThan(5000);
});
