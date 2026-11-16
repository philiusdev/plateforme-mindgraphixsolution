import { defineConfig } from "@playwright/test";

/**
 * Structure E2E du centre de controle.
 *
 * Perimetre : la surface qui ne demande AUCUN compte — la page /connexion, la
 * forme de ses messages d'erreur (l'adresse e-mail ne dit jamais si un compte
 * existe), et les refus de l'API /api/admin sans session. Aucune connexion
 * reelle n'est tentee ici : voir docs/e2e-smoke.md.
 *
 * Le serveur est lance par Playwright lui-meme (`webServer`) : `npm run dev`
 * sur le port 3000, avec `baseURL` en face. Sur une machine ou le port 3000
 * est occupe, `PLAYWRIGHT_PORT=3100 npm run test:e2e` demarre le serveur
 * d'apercu sur 3100 et aligne `baseURL` (l'URL attend le meme port). En CI,
 * le runner est vierge : le defaut suffit.
 */

const PORT = Number(process.env.PLAYWRIGHT_PORT ?? 3000);
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: ".",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: 1,
  use: {
    headless: true,
    viewport: { width: 1440, height: 900 },
    baseURL: BASE_URL,
  },
  webServer: {
    command: "npm run dev",
    url: BASE_URL,
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
    env: { PORT: String(PORT) },
  },
});
