import { expect, test } from "@playwright/test";

/**
 * Specs E2E : ce que voit un visiteur SANS session administrateur.
 *
 * Deux familles, et la frontiere entre les deux est volontaire :
 *
 *   1. Les URLs qui redirigent : la racine de la console (`/`) et ses
 *      raccourcis d'onglets (`/#sites`, `/#journal`...). Le serveur redirige
 *      vers `/connexion` puisque `app/page.tsx` exige une session : aucune
 *      miette de l'administration (onglets, comptes clients, journal) ne
 *      doit apparaitre.
 *   2. Les URLs qui N'EXISTENT PAS sous cette forme (`/sites`, `/journal`,
 *      `/annonces`, `/facturation`, `/vitrine`, `/securite`) : la console
 *      est une page unique a onglets (`role="tablist"`), pas une panoplie de
 *      routes. Ces URLs rendent la page 404 generique du depot
 *      (`app/not-found.tsx`), jamais une page d'administration. La propriete
 *      de securite testee est la meme : AUCUNE page d'admin n'est rendue.
 *
 * Aucune session n'est simulee : les marqueurs d'administration
 * (`role="tablist"` / « Sections du centre de contrôle ») ne doivent exister
 * dans aucune de ces pages.
 */

/** Marqueurs du cockpit : leur presence trahirait un rendu admin. */
const MARQUEURS_ADMIN = [
  '[role="tablist"]',
  'text="Sections du centre de contrôle"',
] as const;

const URLS_INCONNUES = [
  "/sites",
  "/journal",
  "/annonces",
  "/facturation",
  "/vitrine",
  "/securite",
] as const;

/**
 * Fragments d'onglet de la console (`ongletsVisibles`, contrat.ts) : les
 * memes raccourcis que le clavier de l'administration accepte. Un visiteur
 * anonyme y tombe sur la page de connexion, comme sur `/`.
 */
const FRAGMENTS_ONGLETS = [
  "#sites",
  "#journal",
  "#announcements",
  "#billing",
  "#vitrine",
  "#security",
] as const;

async function attendreAucunMarqueurAdmin(page: import("@playwright/test").Page) {
  for (const marqueur of MARQUEURS_ADMIN) {
    await expect(page.locator(marqueur)).toHaveCount(0);
  }
}

test.describe("admin sans session : la racine et ses onglets", () => {
  test("la racine sans session redirige vers /connexion", async ({ page }) => {
    const reponse = await page.goto("/", { waitUntil: "load" });

    expect(reponse, "la racine doit repondre").toBeTruthy();
    expect(reponse!.status()).toBeLessThan(400);
    await expect(page).toHaveURL(/\/connexion$/);
    await attendreAucunMarqueurAdmin(page);
  });

  for (const fragment of FRAGMENTS_ONGLETS) {
    test(`le raccourci d'onglet ${fragment} sans session finit sur /connexion`, async ({ page }) => {
      const reponse = await page.goto(`/${fragment}`, { waitUntil: "load" });

      expect(reponse, `la racine${fragment} doit repondre`).toBeTruthy();
      expect(reponse!.status()).toBeLessThan(400);
      await expect(page).toHaveURL(/\/connexion/);
      await attendreAucunMarqueurAdmin(page);
    });
  }
});

test.describe("admin sans session : URLs admin inexistantes", () => {
  for (const url of URLS_INCONNUES) {
    test(`${url} ne rend aucune page d'administration`, async ({ page }) => {
      const reponse = await page.goto(url, { waitUntil: "load" });

      expect(reponse, `${url} doit repondre`).toBeTruthy();
      // Ces URLs ne correspondent a aucune route : la page 404 generique
      // (app/not-found.tsx) repond 404. Jamais 200, jamais l'admin.
      expect(reponse!.status()).toBe(404);
      await expect(page.locator("body")).toContainText("Cette page n’existe pas");
      await attendreAucunMarqueurAdmin(page);
    });
  }
});
