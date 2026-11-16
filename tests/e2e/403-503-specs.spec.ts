import { expect, test } from "@playwright/test";

/**
 * Specs E2E des refus de l'API d'administration, sans session.
 *
 * Ce que verifie ce fichier, et pourquoi :
 *
 *   - `GET /api/admin/journal` sans cookie ni jeton doit repondre 401
 *     « Connexion requise. ». La garde unique (`requirePlatformAdmin`) refuse
 *     avant toute lecture de base : un 2xx ferait de ce test une alarme rouge,
 *     pas un detail. Le test passe par `request` directement, sans navigateur :
 *     il s'agit du contrat HTTP de la route, pas de son rendu.
 *
 *   - `POST /api/admin/registre` sans en-tete Origin doit repondre 403, refuse
 *     par le controle d'origine du `proxy.ts` AVANT la route. Deterministe,
 *     sans configuration ni base : la regle ne depend d'aucun secret.
 *
 * Pas de test 503 ici, volontairement : la 503 « acces administrateur n'est
 * pas configure » n'apparait que sur un serveur sans NEXT_PUBLIC_SUPABASE_URL
 * / _ANON_KEY (c'est le comportement mesure en local en retirant `.env.local`).
 * Un runner CI standard n'a pas `.env.local` ; le workflow pose donc des
 * placeholders non secrets pour que la garde atteigne la branche 401, ce qui
 * est le contrat sous test. La 503 reste documentee dans docs/e2e-smoke.md.
 */

test.describe("api /api/admin sans authentification", () => {
  test("GET /api/admin/journal sans session renvoie 401", async ({ request }) => {
    const reponse = await request.get("/api/admin/journal");

    if (reponse.status() === 503) {
      // Serveur local sans configuration Supabase : la garde refuse avant de
      // lire la session. Les placeholders du workflow CI rendent ce cas
      // impossible en CI ; localement, `.env.local` le rend impossible aussi.
      test.skip(true, "Supabase non configure : la garde repond 503 avant 401 (voir docs/e2e-smoke.md)");
      return;
    }

    expect(reponse.status()).toBe(401);
    expect(await reponse.json()).toEqual({ error: "Connexion requise." });
  });

  test("POST /api/admin/registre sans en-tete Origin est refuse avec 403", async ({ request }) => {
    const reponse = await request.post("/api/admin/registre", {
      data: { email: "faux-identifiants@example.invalid", role: "administrator" },
    });

    expect(reponse.status()).toBe(403);
    const corps = (await reponse.json()) as { error?: string };
    expect(corps.error).toMatch(/non fiable/i);
  });
});
