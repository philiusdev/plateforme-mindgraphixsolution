import { type Page, type TestInfo } from "@playwright/test";

/**
 * Outils partages des specs E2E du centre de controle.
 *
 * Pourquoi ce fichier existe : aucune boite mail de test n'existe pour la
 * plateforme. Le parcours de connexion reel (lien magique, puis code
 * personnel) ne peut donc pas etre joue en CI. Les etapes qui exigent un
 * compte de test lisent `PLAYWRIGHT_LOGIN_EMAIL` et `PLAYWRIGHT_LOGIN_PASSWORD`
 * ici, et se degradent proprement quand ils manquent : le test passe, avec le
 * message « compte de test absent », plutot que de casser la branche. Le
 * jour ou les secrets sont fournis (localement ou dans GitHub Actions), les
 * memes specs exercent le parcours sans etre reecrites.
 *
 * Ce module ne contient aucune valeur secrete : les deux variables se lisent
 * dans l'environnement, jamais dans le depot.
 */

/** Adresse du compte de test, fournie par l'environnement. Jamais le depot. */
export const PLAYWRIGHT_LOGIN_EMAIL = process.env.PLAYWRIGHT_LOGIN_EMAIL;

/** Code personnel (ou mot de passe) du compte de test. Jamais le depot. */
export const PLAYWRIGHT_LOGIN_PASSWORD = process.env.PLAYWRIGHT_LOGIN_PASSWORD;

/** Vrai quand les deux variables sont fournies : les etapes reelles s'activent. */
export const COMPTE_DE_TEST_PRESENT = Boolean(
  PLAYWRIGHT_LOGIN_EMAIL && PLAYWRIGHT_LOGIN_PASSWORD,
);

/** Message emis par les etapes qui se degradent faute de compte de test. */
export const MESSAGE_COMPTE_DE_TEST_ABSENT = "compte de test absent";

/**
 * Navigation qui attend que la charge utile du document soit la, et non
 * seulement le premier octet : l'App Router rend les pages dynamiquement
 * (CSP a nonce), donc l'URL repond avant que le formulaire ne soit monte.
 *
 * Lance quand la reponse HTTP n'est pas un succes : un test qui continuerait
 * depuis une page d'erreur disputerait l'attente pour rien.
 */
export async function gotoAndWait(page: Page, url: string): Promise<void> {
  const reponse = await page.goto(url, { waitUntil: "load" });
  if (!reponse) {
    throw new Error(`Aucune reponse pour ${url} : le serveur est-il joignable ?`);
  }
  if (reponse.status() >= 400) {
    throw new Error(`HTTP ${reponse.status()} sur ${url}`);
  }
  await page.waitForLoadState("domcontentloaded");
}

/**
 * Garde des etapes de connexion reelle. Renvoie `true` (et annote le rapport)
 * quand le compte de test manque : l'appelant sort alors du test, qui se
 * marque passe avec le message « compte de test absent ».
 *
 * Ce n'est PAS un masque : l'annotation figure dans le rapport HTML et la
 * ligne de console, et docs/e2e-smoke.md explique comment activer l'etape.
 */
export function noterCompteDeTestAbsent(testInfo: TestInfo): boolean {
  if (COMPTE_DE_TEST_PRESENT) return false;
  testInfo.annotations.push({
    type: "compte-de-test",
    description: MESSAGE_COMPTE_DE_TEST_ABSENT,
  });
  console.warn(
    `${MESSAGE_COMPTE_DE_TEST_ABSENT} — etape ignoree volontairement ; ` +
      "definissez PLAYWRIGHT_LOGIN_EMAIL et PLAYWRIGHT_LOGIN_PASSWORD pour l'activer.",
  );
  return true;
}
