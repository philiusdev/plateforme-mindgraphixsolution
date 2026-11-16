import baseConfig from "./tests/e2e/playwright.config";

/**
 * Point d'entree Playwright a la racine du depot.
 *
 * La configuration reelle vit dans `tests/e2e/playwright.config.ts` ; ce
 * fichier ne fait que l'exposer a la decouverte par defaut de `npx playwright
 * test` (qui ne descend pas dans les sous-dossiers) et corrige `testDir`,
 * reutilise tel quel car `testDir: "."` se resoudrait a la racine. Sans lui,
 * `npx playwright test --list` depuis la racine trouverait toutes les
 * `*.test.mjs` du depot comme des tests Playwright, sans serveur ni baseURL.
 */
const config = { ...baseConfig, testDir: "./tests/e2e" };

export default config;
