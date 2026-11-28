// PWA do painel (/) e da landing (/landing/): manifest instalável, ícones, service worker e uso offline.
import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "allow" });
const APPS = [["painel", "/index.html", "/"], ["landing", "/landing/", "/landing/"]];

for (const [nome, pagina, escopo] of APPS) {
  test.describe(nome, () => {
    test("manifest válido, com ícones 192, 512 e maskable que existem", async ({ page, request }) => {
      await page.route(u => ["vlibras.gov.br", "cdn.jsdelivr.net"].includes(u.hostname), r => r.abort());
      await page.goto(pagina);
      const href = await page.locator('link[rel="manifest"]').getAttribute("href");
      const url = new URL(href, page.url()).href;
      const resp = await request.get(url);
      expect(resp.headers()["content-type"]).toContain("manifest+json");
      const m = await resp.json();
      expect(m).toMatchObject({ display: "standalone", lang: "pt-BR", scope: "./" });
      for (const k of ["name", "short_name", "start_url", "background_color", "theme_color"]) expect(m[k], k).toBeTruthy();
      const tam = i => i.sizes + (i.purpose ? ":" + i.purpose : "");
      const png = m.icons.filter(i => i.type === "image/png").map(tam);
      expect(png).toEqual(expect.arrayContaining(["192x192", "512x512", "512x512:maskable"]));
      for (const i of m.icons) expect((await request.get(new URL(i.src, url).href)).ok(), i.src).toBe(true);
      expect(await page.locator('meta[name="theme-color"]').getAttribute("content")).toBe(m.theme_color);
      expect(await page.locator('link[rel="apple-touch-icon"]').count()).toBe(1);
    });

    test("service worker registra no escopo certo e a CSP não reclama", async ({ page, context }) => {
      await page.route(u => ["vlibras.gov.br", "cdn.jsdelivr.net"].includes(u.hostname), r => r.abort());
      await page.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", e => window.__csp.push(e.violatedDirective + " <- " + e.blockedURI)); });
      await page.goto(pagina);
      const reg = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return { escopo: new URL(r.scope).pathname, }; });
      expect(reg.escopo).toBe(escopo);
      await page.waitForFunction(async () => (await navigator.serviceWorker.ready).active?.state === "activated");
      expect(await page.evaluate(() => window.__csp)).toEqual([]);
    });

    test("abre sem rede depois da primeira visita", async ({ page, context }) => {
      await page.route(u => ["vlibras.gov.br", "cdn.jsdelivr.net"].includes(u.hostname), r => r.abort());
      await page.goto(pagina);
      await page.evaluate(() => navigator.serviceWorker.ready);
      await page.reload();                                   // a 2ª carga já passa pelo service worker e enche o cache
      await page.waitForLoadState("load");
      await context.setOffline(true);
      await page.reload();
      await expect(page.locator("h1")).toBeVisible();
      if (nome === "landing") { await page.locator("#chave-dados").click(); await expect(page.locator("#res-estado")).toHaveText("ESCOAMENTO TURBULENTO"); }
      await context.setOffline(false);
    });
  });
}

test("o service worker não intercepta outras origens nem escritas", async ({ request }) => {
  for (const sw of ["/sw.js", "/landing/sw.js"]) {
    const t = await (await request.get(sw)).text();
    expect(t).toContain('r.method !== "GET"');
    expect(t).toContain("u.origin !== location.origin");
  }
});
