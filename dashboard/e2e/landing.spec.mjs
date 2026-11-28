// Landing page (landing/): estrutura, o botão que leva ao painel, a demonstração da regra, responsividade, CSP e acessibilidade.
// O VLibras vem de fora (vlibras.gov.br): nos testes a rede dele é cortada para o resultado ser determinístico.
// O widget real foi verificado à mão (abre, sem violação de CSP).
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const URL_LANDING = "/landing/";
const resumo = v => v.map(x => `${x.id} (${x.impact}): ${x.nodes.map(n => n.target.join(" ")).slice(0, 3).join(", ")}`).join("\n");

async function abrirLanding(page, caminho = URL_LANDING) {
  await page.route(u => ["vlibras.gov.br", "cdn.jsdelivr.net"].includes(u.hostname), r => r.abort());
  await page.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", e => window.__csp.push(`${e.violatedDirective} <- ${e.blockedURI || "inline"}`)); });
  await page.goto(caminho);
  await page.waitForLoadState("load");
}
// imagens com loading="lazy" só carregam quando aparecem: rolar a página inteira antes de medir ou rodar o axe
async function rolarTudo(page) {
  await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { scrollTo(0, y); await new Promise(r => setTimeout(r, 60)); } scrollTo(0, 0); });
  await page.waitForFunction(() => [...document.images].every(i => i.complete));
}

test("estrutura: uma h1, marcos semânticos e idioma", async ({ page }) => {
  await abrirLanding(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
  await expect(page.locator("h1")).toHaveCount(1);
  for (const marco of ["header", "nav[aria-label]", "main#conteudo", "footer"]) await expect(page.locator(marco).first(), marco).toBeVisible();
  const niveis = await page.evaluate(() => [...document.querySelectorAll("h1,h2,h3")].map(h => +h.tagName[1]));
  for (let i = 1; i < niveis.length; i++) expect(niveis[i] - niveis[i - 1], `salto de título na posição ${i}`).toBeLessThanOrEqual(1);
});

test("link de salto leva ao conteúdo principal e aparece com o foco", async ({ page }) => {
  await abrirLanding(page);
  await page.keyboard.press("Tab");
  const pular = page.locator(".pular");
  await expect(pular).toBeFocused();
  expect((await pular.boundingBox()).y, "visível ao receber o foco").toBeGreaterThanOrEqual(0);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#conteudo$/);
});

test("todos os links de âncora apontam para algo que existe", async ({ page }) => {
  await abrirLanding(page);
  const quebrados = await page.evaluate(() => [...document.querySelectorAll('a[href^="#"]')].map(a => a.getAttribute("href")).filter(h => h.length > 1 && !document.getElementById(h.slice(1))));
  expect(quebrados).toEqual([]);
});

test("o botão da demonstração leva ao painel (dashboard)", async ({ page }) => {
  await abrirLanding(page);
  const ctas = page.locator('a[href="../dashboard/index.html"]');
  expect(await ctas.count(), "botão no topo, no herói, na chamada final e no rodapé").toBeGreaterThanOrEqual(4);
  await page.locator("#cta-principal").click();
  await expect(page).toHaveURL(/\/dashboard\/index\.html$/);
  await expect(page.locator("#bannerTxt")).toBeVisible();
  await expect(page).toHaveTitle(/Atuador de flap para escoamento turbulento/);
});

test("o botão da chamada final também leva ao painel", async ({ page }) => {
  await abrirLanding(page);
  await page.locator("#cta-final").scrollIntoViewIfNeeded();
  await page.locator("#cta-final").click();
  await expect(page).toHaveURL(/\/dashboard\/index\.html$/);
});

test("demonstração interativa segue a regra: turbulento = fora do padrão XOR flap", async ({ page }) => {
  await abrirLanding(page);
  const dados = page.locator("#chave-dados"), flap = page.locator("#chave-flap");
  const estado = page.locator("#res-estado"), alarme = page.locator("#res-alarme");
  await expect(estado).toHaveText("ESCOAMENTO LAMINAR");
  await expect(alarme).toHaveText("Alarme desligado");

  await dados.click();                                           // fora do padrão, flap recolhido
  await expect(dados).toHaveAttribute("aria-checked", "true");
  await expect(estado).toHaveText("ESCOAMENTO TURBULENTO");
  await expect(alarme).toHaveText("Alarme soando na placa");
  await expect(page.locator("#res-dica")).toContainText("Acione o flap");
  await expect(page.locator("#asa-titulo")).toContainText("escoamento turbulento");

  await flap.click();                                            // fora do padrão, flap acionado: o flap compensa
  await expect(estado).toHaveText("ESCOAMENTO LAMINAR");
  await expect(alarme).toHaveText("Alarme desligado");
  await expect(page.locator("#asa")).toHaveClass(/flap-on/);

  await dados.click();                                           // dados normais, flap acionado: flap sem necessidade
  await expect(estado).toHaveText("ESCOAMENTO TURBULENTO");
  await expect(page.locator("#res-dica")).toContainText("Recolha o flap");

  await flap.click();                                            // tudo normal de novo
  await expect(estado).toHaveText("ESCOAMENTO LAMINAR");
});

test("as chaves funcionam pelo teclado (Espaço e Enter)", async ({ page }) => {
  await abrirLanding(page);
  await page.locator("#chave-dados").focus();
  await page.keyboard.press("Space");
  await expect(page.locator("#chave-dados")).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Enter");
  await expect(page.locator("#chave-dados")).toHaveAttribute("aria-checked", "false");
});

for (const largura of [320, 390, 768, 1366, 1920]) {
  test(`responsivo: sem rolagem horizontal em ${largura} px`, async ({ page }) => {
    await page.setViewportSize({ width: largura, height: 800 });
    await abrirLanding(page);
    await rolarTudo(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), "rolagem horizontal").toBe(false);
    const estourando = await page.evaluate(() => [...document.querySelectorAll("main *")].filter(e => e.getBoundingClientRect().right > innerWidth + 1 && getComputedStyle(e).position !== "fixed").length);
    expect(estourando, "elementos além da borda direita").toBe(0);
  });
}

test("alvos de toque têm pelo menos 44 px de altura (celular)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await abrirLanding(page);
  const pequenos = await page.evaluate(() => [...document.querySelectorAll("a, button")].filter(e => e.offsetParent && !e.closest("[vw]") && !e.classList.contains("pular")).map(e => [e, e.getBoundingClientRect()]).filter(([, r]) => r.height < 43.5).map(([e, r]) => `${e.textContent.trim().slice(0, 30)} (${Math.round(r.height)}px)`));
  expect(pequenos).toEqual([]);
});

test("imagens: texto alternativo, dimensões declaradas e carregam", async ({ page }) => {
  await abrirLanding(page);
  await rolarTudo(page);
  const r = await page.evaluate(() => [...document.images].map(i => ({ alt: i.alt.length, w: i.getAttribute("width"), h: i.getAttribute("height"), ok: i.naturalWidth > 0 })));
  expect(r.length).toBeGreaterThanOrEqual(2);
  for (const i of r) { expect(i.alt, "alt descritivo").toBeGreaterThan(30); expect(i.w && i.h, "width e height").toBeTruthy(); expect(i.ok, "carregou").toBe(true); }
});

test("VLibras: marcação oficial e script do plugin presentes", async ({ page }) => {
  await abrirLanding(page);
  await expect(page.locator("[vw] [vw-access-button]")).toHaveCount(1);
  await expect(page.locator("[vw] [vw-plugin-wrapper] .vw-plugin-top-wrapper")).toHaveCount(1);
  await expect(page.locator('script[src="https://vlibras.gov.br/app/vlibras-plugin.js"]')).toHaveCount(1);
  expect(await page.locator("[vw]").getAttribute("class")).toContain("enabled");
});

test("sem VLibras (rede cortada) a página funciona igual e não gera erro", async ({ page }) => {
  const erros = [];
  page.on("pageerror", e => erros.push(e.message));
  await abrirLanding(page);
  await page.locator("#chave-dados").click();
  await expect(page.locator("#res-estado")).toHaveText("ESCOAMENTO TURBULENTO");
  expect(erros).toEqual([]);
});

test("CSP: política restritiva e nenhuma violação", async ({ page }) => {
  await abrirLanding(page);
  await page.locator("#chave-dados").click();
  await page.locator("#btnTema").click();
  const csp = await page.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]').content);
  expect(csp).toContain("default-src 'none'");
  expect(csp).toContain("base-uri 'none'");
  expect(csp).not.toMatch(/script-src[^;]*unsafe-(inline|eval)/);
  expect(csp, "a CDN do VLibras só com o caminho do projeto").toContain("https://cdn.jsdelivr.net/gh/spbgovbr-vlibras/");
  expect(csp).not.toMatch(/https:\/\/cdn\.jsdelivr\.net[ ;]/);
  expect(await page.evaluate(() => window.__csp)).toEqual([]);
});

test("tema: segue o sistema, alterna e lembra a escolha", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await abrirLanding(page);
  const botao = page.locator("#btnTema");
  await expect(page.locator("html")).toHaveAttribute("data-tema", "escuro");
  await expect(botao).toHaveText("Tema claro");
  await botao.click();
  await expect(page.locator("html")).toHaveAttribute("data-tema", "claro");
  await expect(botao).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.locator("html"), "lembrou").toHaveAttribute("data-tema", "claro");
});

test("movimento reduzido: as linhas de corrente não animam", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await abrirLanding(page);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector(".asa .linhas.lam path")).animationName)).toBe("none");
});

for (const [nome, tema, viewport] of [["desktop escuro", "dark", { width: 1366, height: 800 }], ["desktop claro", "light", { width: 1366, height: 800 }], ["celular escuro", "dark", { width: 390, height: 844 }], ["celular claro", "light", { width: 390, height: 844 }]]) {
  test(`axe: ${nome}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ colorScheme: tema });
    await abrirLanding(page);
    await rolarTudo(page);
    const r = await new AxeBuilder({ page }).analyze();
    expect(r.violations, resumo(r.violations)).toEqual([]);
  });
}

test("axe: estado turbulento da demonstração, nos dois temas", async ({ page }) => {
  for (const tema of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme: tema });
    await abrirLanding(page);
    await page.locator("#chave-dados").click();
    const r = await new AxeBuilder({ page }).analyze();
    expect(r.violations, `${tema}: ${resumo(r.violations)}`).toEqual([]);
  }
});

test("textos da página não usam travessão", async ({ page }) => {
  await abrirLanding(page);
  const texto = await page.evaluate(() => document.body.innerText + " " + document.title);
  expect(texto).not.toMatch(/[—–]/);
});

for (const [w, h] of [[1366, 657], [1280, 600], [1536, 730]]) {
  test(`notebook ${w}x${h}: o botão da demonstração fica na primeira tela`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await abrirLanding(page);
    const fim = await page.evaluate(() => Math.round(document.getElementById("cta-principal").getBoundingClientRect().bottom));
    expect(fim, "fim do botão da demonstração").toBeLessThanOrEqual(h);
  });
}
