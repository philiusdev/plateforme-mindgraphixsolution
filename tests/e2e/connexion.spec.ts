import { expect, test } from "@playwright/test";

import {
  gotoAndWait,
  noterCompteDeTestAbsent,
  PLAYWRIGHT_LOGIN_EMAIL,
} from "./protecion-config";

/**
 * Specs E2E de la page /connexion.
 *
 * Deux familles ici, et elles ne se melent pas :
 *
 *   - les specs SANS compte : titre du document, formulaire de courrier,
 *     bouton de soumission, et le rendu des erreurs pour une adresse fausse.
 *     Ces specs n'appellent jamais le vrai service de connexion : l'appel
 *     reseau est intercepte et simule, donc elles n'ecrivent rien dans la
 *     base ni dans la boite de qui que ce soit, et passent telles quelles
 *     en CI comme sur un poste sans `.env.local`.
 *   - une spec AVEC compte de test : elle ne s'active que si
 *     PLAYWRIGHT_LOGIN_EMAIL / PLAYWRIGHT_LOGIN_PASSWORD sont fournis.
 *     Sinon elle se marque passe avec « compte de test absent » : la branche
 *     ne casse pas faute de secrets, et docs/e2e-smoke.md dit comment
 *     l'activer.
 *
 * Le point d'attention de toutes ces specs : la reponse a une adresse
 * quelconque ne doit JAMAIS dire si un compte existe. Soit l'ecran « Lien de
 * connexion envoye » s'affiche, soit une erreur generique — jamais
 * « compte inconnu », jamais « aucun administrateur pour cette adresse ».
 */

const FAUX_EMAIL = "faux-identifiants@example.invalid";

test.describe("/connexion (sans compte de test)", () => {
  test("affiche le titre du document et le formulaire de courrier", async ({ page }) => {
    await gotoAndWait(page, "/connexion");

    await expect(page).toHaveTitle("MGS Center | Mind Graphix Solution");
    await expect(page.getByRole("heading", { level: 1, name: "MGS Center" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Adresse e-mail" })).toBeVisible();
  });

  test("affiche le bouton de soumission « Recevoir mon lien de connexion »", async ({ page }) => {
    await gotoAndWait(page, "/connexion");

    const bouton = page.getByRole("button", { name: "Recevoir mon lien de connexion" });
    await expect(bouton).toBeVisible();
    await expect(bouton).toBeEnabled();
  });

  test("identifiants faux : une erreur generique s'affiche, sans alerte sur l'existence du compte", async ({ page }) => {
    // L'appel reseau est simule : aucune ligne de limitation de debit ni aucun
    // courriel ne partent vers le vrai projet, quel que soit l'environnement.
    await page.route("**/api/admin/connexion", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: "La connexion administrateur n’est pas configurée sur ce déploiement.",
        }),
      }),
    );

    await gotoAndWait(page, "/connexion");
    await page.getByRole("textbox", { name: "Adresse e-mail" }).fill(FAUX_EMAIL);
    await page.getByRole("button", { name: "Recevoir mon lien de connexion" }).click();

    const alerte = page.locator('p[role="alert"]');
    await expect(alerte).toBeVisible();
    await expect(alerte).toContainText(/connexion/i);
    // L'echec ne doit pas se muer en enquete : rien ne trahit un compte
    // absent, et rien non plus n'annonce un succes qui n'a pas eu lieu.
    await expect(page.locator("body")).not.toContainText(
      /compte (introuvable|inconnu|inexistant)|aucun compte|n['’]existe pas/i,
    );
  });

  test("identifiants faux : « Vérifiez votre messagerie » ne confirme pas davantage", async ({ page }) => {
    // Reponse « tout va bien » du service (cas anti-enumeration : le service
    // repond ok pour une adresse inconnue, sans dire laquelle).
    await page.route("**/api/admin/connexion", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      }),
    );

    await gotoAndWait(page, "/connexion");
    await page.getByRole("textbox", { name: "Adresse e-mail" }).fill(FAUX_EMAIL);
    await page.getByRole("button", { name: "Recevoir mon lien de connexion" }).click();

    await expect(page.getByText("Vérifiez votre messagerie")).toBeVisible();
    await expect(page.getByRole("status")).toContainText("Si cette adresse est autorisée, un lien vient d’être envoyé");
    await expect(page.locator("body")).not.toContainText(
      /compte (introuvable|inconnu|inexistant)|aucun compte|n['’]existe pas/i,
    );
  });
});

test.describe("/connexion (avec compte de test)", () => {
  test("demande un lien de connexion pour le compte de test", async ({ page }, testInfo) => {
    if (noterCompteDeTestAbsent(testInfo)) return;

    await gotoAndWait(page, "/connexion");
    await page.getByRole("textbox", { name: "Adresse e-mail" }).fill(PLAYWRIGHT_LOGIN_EMAIL!);
    await page.getByRole("button", { name: "Recevoir mon lien de connexion" }).click();

    // Le code personnel arrive par courriel : sans boite de test, la suite du
    // parcours (saisie du code sur /connexion/termine) reste hors de portee.
    await expect(page.getByText("Vérifiez votre messagerie")).toBeVisible();
  });
});
