import { expect, test } from "@playwright/test";

/**
 * Specs E2E : la sonde /api/health.
 *
 * La sonde est publique par choix (aucune donnee sensible) et couteuse :
 * elle teste reellement la base. Elle est donc le bon canari pour la
 * disponibilite HTTP de l'API elle-meme.
 *
 * Ce qui est PROUVE ici, en local comme en CI (run vierge, sans .env.local) :
 *   - la route repond en moins de 15 s (budget `maxDuration = 15`) ;
 *   - sans configuration Supabase, elle repond 503 `hs` au lieu d'affirmer
 *     un etat sain qu'elle n'a pas verifie. C'est le contrat mesure en local.
 *   - avec la configuration CI (placeholders non secrets), elle repond aussi
 *     503 : la base n'est pas jointe, et la sonde le dit.
 *
 * Ce qui N'EST PAS prouve : un 200 « ok ». Il exige une base joignable et a
 * jour des migrations ; la CI ne la fournit pas. La charge sur la sonde en
 * production est hors perimetre ici (voir docs/e2e-smoke.md, section charge) :
 * sonder /api/health a forte frequence provoquerait des sondes HTTP reelles
 * vers les boutiques clientes.
 */

test.describe("/api/health", () => {
  test("repond en moins de 15 s, avec un statut JSON lisible", async ({ request }) => {
    const debut = Date.now();
    const reponse = await request.get("/api/health", { timeout: 15_000 });
    const dureeMs = Date.now() - debut;

    expect(dureeMs).toBeLessThan(15_000);
    // 503 sans Supabase (mesure locale) ; 503 ou 200 selon la configuration
    // du serveur vise. Jamais autre chose : un code quelconque trahirait une
    // exception non geree plutot qu'un constat de panne.
    expect([200, 503]).toContain(reponse.status());

    const corps = await reponse.json();
    expect(["ok", "degrade", "hs"]).toContain(corps.status);
    expect(typeof corps.resume).toBe("string");
    expect(typeof corps.duree_ms).toBe("number");
    // Les mesures sont presentent (ou null), jamais "undefined" serialise.
    expect(corps).toHaveProperty("sites");
    expect(corps).toHaveProperty("activite");
    expect(corps).toHaveProperty("verifications");
    expect(Array.isArray(corps.verifications)).toBe(true);
  });

  test("une reponse 'hs' dit quelle configuration manque ou ce qui est en panne", async ({ request }) => {
    const reponse = await request.get("/api/health", { timeout: 15_000 });
    if (reponse.status() === 200) {
      // Serveur sur une base reellement joignable : rien a signaler ici.
      test.skip(true, "base joignable : la branche hors-configuration ne se manifeste pas");
      return;
    }
    const corps = await reponse.json();
    expect(corps.status).toBe("hs");
    const manquantes = (corps.verifications ?? []).filter(
      (v: { ok?: boolean }) => v.ok === false,
    );
    expect(manquantes.length).toBeGreaterThan(0);
    // Aucun champ vide pretendant un succes : la reponse dit ce qui bloque.
    for (const verification of manquantes) {
      expect(typeof verification.nom).toBe("string");
      expect(verification.nom.length).toBeGreaterThan(0);
    }
  });
});
