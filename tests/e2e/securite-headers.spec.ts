import { expect, test } from "@playwright/test";

/**
 * Specs E2E : en-tetes de securite de la reponse HTTP sur /connexion.
 *
 * Ce que ces specs figent, et pourquoi :
 *
 *   - `Content-Security-Policy` posee par `proxy.ts` : `default-src 'self'`,
 *     des scripts nonces (`'nonce-<32 hex>'`), `strict-dynamic`,
 *     `object-src 'none'`, `frame-ancestors 'self'`, `script-src-attr 'none'`.
 *     Le nonce doit CHANGER d'une reponse a l'autre : un nonce rejoue
 *     reviendrait a `'unsafe-inline'` pour un attaquant capable de le relire.
 *   - Les en-tetes fixes poses par `next.config.ts` : `X-Content-Type-Options`,
 *     `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`,
 *     `X-Robots-Tag` et `Strict-Transport-Security`. Ce dernier est pose
 *     quels que soient les environnements dans ce depot (max-age de deux ans) ;
 *     un navigateur l'ignore sur une origine en clair, et il produit son
 *     effet sur l'origine HTTPS de production. La mesure est documentee dans
 *     docs/e2e-smoke.md.
 *   - `Cache-Control: no-store` sur la page de connexion : son etat du
 *     parcours (adresse saisie, code en attente) ne doit jamais revenir du
 *     cache du navigateur apres une deconnexion.
 *
 * Aucune de ces specs n'a besoin de session.
 */

const CSP_NONCE = /script-src 'self' 'nonce-[0-9a-f]{32}' 'strict-dynamic'/;

function enTetes(reponse: { headers(): Record<string, string> }) {
  return reponse.headers();
}

test.describe("en-tetes de securite sur /connexion", () => {
  test("la CSP a nonce est posee par le proxy", async ({ request }) => {
    const reponse = await request.get("/connexion");
    const csp = enTetes(reponse)["content-security-policy"];

    expect(csp, "Content-Security-Policy doit etre posé par proxy.ts").toBeTruthy();
    expect(csp).toContain("default-src 'self'");
    expect(csp).toMatch(CSP_NONCE);
    expect(csp).toContain("script-src-attr 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("frame-ancestors 'self'");
  });

  test("le nonce de la CSP change d'une reponse a l'autre", async ({ request }) => {
    const premiere = enTetes(await request.get("/connexion"))["content-security-policy"];
    const seconde = enTetes(await request.get("/connexion"))["content-security-policy"];

    const nonceDe = (csp: string | undefined) => csp?.match(/'nonce-([0-9a-f]{32})'/)?.[1];
    expect(nonceDe(premiere)).toBeTruthy();
    expect(nonceDe(seconde)).toBeTruthy();
    expect(nonceDe(premiere)).not.toBe(nonceDe(seconde));
  });

  test("les en-tetes fixes de la plateforme sont transmis", async ({ request }) => {
    const reponse = await request.get("/connexion");
    const h = enTetes(reponse);

    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["x-frame-options"]).toBe("SAMEORIGIN");
    expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["permissions-policy"]).toContain("camera=()");
    expect(h["permissions-policy"]).toContain("microphone=()");
    expect(h["permissions-policy"]).toContain("geolocation=()");
    expect(h["permissions-policy"]).toContain("gyroscope=()");
    expect(h["permissions-policy"]).toContain("accelerometer=()");
    expect(h["permissions-policy"]).toContain("magnetometer=()");
    expect(h["permissions-policy"]).toContain("payment=()");
    expect(h["permissions-policy"]).toContain("usb=()");
    expect(h["x-robots-tag"]).toContain("noindex");
    expect(h["x-robots-tag"]).toContain("nofollow");
  });

  test("HSTS est transmis tel que la configuration le pose (max-age deux ans)", async ({ request }) => {
    // Pose par `next.config.ts` sur TOUTES les reponses, y compris en local :
    // un navigateur ignore l'en-tete sur une origine http://, il produit son
    // effet sur l'origine HTTPS de production. Voir docs/e2e-smoke.md.
    const reponse = await request.get("/connexion");
    expect(enTetes(reponse)["strict-transport-security"]).toBe(
      "max-age=63072000; includeSubDomains",
    );
  });

  test("la page de connexion n'est jamais mise en cache", async ({ request }) => {
    const reponse = await request.get("/connexion");
    const cache = enTetes(reponse)["cache-control"];

    // La page resetelle son propre Cache-Control : "no-store" strict, sans
    // "private" — ce que le reseau exige pour le parcours (rien n'est
    // stocke, ni par un cache partage ni par le navigateur). Le "private"
    // du bloc du next.config sur /connexion est ecrase par le serveur.
    expect(cache).toContain("no-store");
  });

  test("aucune empreinte de pile dans les en-tetes", async ({ request }) => {
    // `poweredByHeader: false` : la plateforme ne s'annonce pas en X-Powered-By.
    const reponse = await request.get("/connexion");
    expect(enTetes(reponse)["x-powered-by"]).toBeUndefined();
  });
});
