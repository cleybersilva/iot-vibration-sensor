// Testes e2e do dashboard contra uma "placa simulada" (SDK do Firebase falso, sem rede). Rodar: npm run e2e
// Localmente, se o Chromium do Playwright não estiver instalado: PW_CHROMIUM=<caminho do chrome.exe> npm run e2e
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  testMatch: "*.spec.mjs",
  timeout: 45000,
  expect: { timeout: 8000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://127.0.0.1:8123",
    viewport: { width: 1366, height: 657 },
    deviceScaleFactor: 1,
    serviceWorkers: "block",                 // o service worker (PWA) só é exercitado em pwa.spec.mjs; nos demais, rede direta
    reducedMotion: "reduce",                 // sem transições: mede cores e posições finais
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
    trace: "retain-on-failure",
  },
  webServer: { command: "node e2e/servidor.mjs", url: "http://127.0.0.1:8123/index.html", reuseExistingServer: !process.env.CI },
});
