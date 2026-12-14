import { expect, test } from "@playwright/test";

import { gotoAndWait } from "./protecion-config";

/**
 * Parcours d'authentification administrateur complet, contre une instance
 * Supabase locale — jamais contre le projet lié, jamais contre la production.
 *
 * Pourquoi ce test existe : les autres specs couvrent la surface publique ou
 * des parcours simulés. Ici on suit le chemin RÉEL de bout en bout :
 * /connexion → courriel capturé par Mailpit → clic sur le lien → échange PKCE
 * → création du code confidentiel (premier accès) → console.
 *
 * Mise en place (une fois, sur le poste de développement) :
 *
 *   1. Copie isolée : rsync -a --exclude=node_modules --exclude=.next \
 *        --exclude=.git <repo>/ <dst>/
 *   2. Dans <dst>/supabase/config.toml : project_id "mgs-e2e-isole"
 *      + ports api=54421, db=54422, studio=54423, inbucket=54424,
 *        smtp_port=54425.
 *   3. `supabase start` dans <dst> (CLI Supabase v2+) ; ensuite
 *      `supabase status` donne URL, ANON_KEY et SERVICE_ROLE_KEY locaux.
 *   4. Crée le compte administrateur de test :
 *        curl -X POST http://127.0.0.1:54421/auth/v1/admin/users \
 *          -H "apikey: <SERVICE_ROLE_KEY>" -H "Authorization: Bearer <SERVICE_ROLE_KEY>" \
 *          -d '{"email":"proprietaire-e2e@example.local","password":"PhraseTest-E2E!","email_confirm":true}'
 *        docker exec supabase_db_mgs-e2e-isole psql -U postgres -d postgres \
 *          -c "insert into public.platform_admins(email,role) values ('proprietaire-e2e@example.local','owner')"
 *   5. Lance l'app sur ce backend :
 *        PORT=3100 NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54421 \
 *          NEXT_PUBLIC_SUPABASE_ANON_KEY=<ANON_KEY> \
 *          SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY> \
 *          npx next dev --webpack -p 3100
 *   6. Lance le test : E2E_LOCAL=1 npx playwright test connexion-locale.spec.ts
 *
 * Le test est automatiquement ignoré sans E2E_LOCAL et sans instance locale.
 */

const EMAIL_TEST = process.env.E2E_ADMIN_EMAIL ?? "proprietaire-e2e@example.local";
const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? "http://127.0.0.1:54421";
const URL_MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54424";
const CODE_TESTE = "PhraseE2E2026!";

async function instanceLocaleJoignable(): Promise<boolean> {
  try {
    const reponse = await fetch(`${URL_SUPABASE}/auth/v1/settings`, {
      signal: AbortSignal.timeout(4_000),
    });
    return reponse.ok || reponse.status === 200;
  } catch {
    return false;
  }
}

async function dernierLienCourriel(email: string): Promise<string | null> {
  for (let essai = 0; essai < 30; essai += 1) {
    try {
      const liste = await fetch(`${URL_MAILPIT}/api/v1/messages?limit=5`, {
        signal: AbortSignal.timeout(4_000),
      });
      if (!liste.ok) {
        await new Promise((r) => setTimeout(r, 1_000));
        continue;
      }
      const corps = (await liste.json()) as { messages?: Array<{ ID?: string }> };
      for (const message of corps.messages ?? []) {
        if (!message.ID) continue;
        const detail = await fetch(`${URL_MAILPIT}/api/v1/message/${message.ID}`, {
          signal: AbortSignal.timeout(4_000),
        });
        if (!detail.ok) continue;
        let d: { To?: Array<{ Address?: string }>; Text?: string; HTML?: string } | null = null;
        try { d = JSON.parse(await detail.text()); } catch { continue; }
        const destinataire = d?.To?.[0]?.Address ?? "";
        if (destinataire !== email) continue;
        const texte = [d?.Text ?? "", d?.HTML ?? ""].join("\n");
        const correspondance = texte.match(/https?:\/\/[^\s)"']+\/auth\/v1\/verify[^\s)"']*/);
        if (correspondance?.[0]) {
          return correspondance[0].trim();
        }
      }
    } catch {
      // Mailpit momentanément indisponible : on réessaie.
    }
    await new Promise((r) => setTimeout(r, 1_000));
  }
  return null;
}

test.describe("Authentification complète (instance locale uniquement)", () => {
  test("connexion + code confidentiel + accès console", async ({ page }) => {
    test.skip(
      process.env.E2E_LOCAL !== "1",
      "Définir E2E_LOCAL=1 avec une instance Supabase locale (cf. prologue).",
    );
    // Le compte de test est une instance instable par construction.
    // Le spec ne fait pas de REST lui-même : l'isolation n'est pas la porte.
    test.skip(
      !(await instanceLocaleJoignable()),
      `Instance Supabase locale injoignable (${URL_SUPABASE}). Cf. prologue du fichier.`,
    );

    // 1. Demande de lien pour le compte de test.
    await gotoAndWait(page, "/connexion");
    // React hydrate après le chargement RSC : attendre le calme réseau garantit le montage.
    await page.waitForLoadState("networkidle", { timeout: 30_000 });
    // Next.js 16 : hydration après chargement des chunks RSC
    await page.waitForTimeout(3_000);
    // React monte le composant après le premier rendu : laisser le réseau se calmer
    // pour que les gestionnaires soient attachés avant de cliquer.
    await page.waitForLoadState("networkidle", { timeout: 30_000 });
    await page.getByRole("textbox", { name: "Adresse e-mail" }).fill(EMAIL_TEST);
    await page.getByRole("button", { name: "Recevoir mon lien de connexion" }).click();
    await expect(page.getByText("Vérifiez votre messagerie")).toBeVisible();

    // 1bis. Diagnostic : la requête part-elle ?
    const reponseAttente = page.waitForResponse(
      (reponse) => reponse.url().includes("/api/admin/connexion") && reponse.request().method() === "POST",
      { timeout: 5_000 },
    );
    try {
      const reponse = await reponseAttente;
      console.log("[e2e] POST /api/admin/connexion →", reponse.status());
    } catch {
      console.log("[e2e] AUCUNE requête POST /api/admin/connexion envoyée");
    }

    // 2. Récupère le lien depuis le courrier capturé.
    const lien = await dernierLienCourriel(EMAIL_TEST);
    expect(lien, "Aucun courrier de lien trouvé dans Mailpit").not.toBeNull();

    // 3. Ouvre le lien sur l'instance locale (le lien pointe déjà dessus).
    const lienLocal = new URL(lien!);
    lienLocal.searchParams.set("redirect_to", "http://127.0.0.1:3100/connexion/termine");
    await page.goto(lienLocal.toString(), { waitUntil: "domcontentloaded" });

    // 4. L'échange PKCE est automatique : on doit tomber sur la vérification finale.
    await expect(
      page.getByRole("heading", { name: "Vérification finale" }),
    ).toBeVisible({ timeout: 30_000 });

    // 5. Premier passage : le code confidentiel n'existe pas, on le crée.
    const texteBox = page.getByRole("textbox", { name: "Saisissez votre code personnel dans les huit cases du terminal" });
    await expect(texteBox).toBeVisible({ timeout: 30_000 });
    await texteBox.fill(CODE_TESTE);
    await page
      .getByRole("textbox", { name: /Confirmation du code personnel/i })
      .fill(CODE_TESTE);
    await page.getByRole("button", { name: /Enregistrer et continuer/i }).click();

    // 6. La console s'ouvre (role OWNER : accès complet, Vue d'ensemble visible).
    await expect(page).toHaveURL(/\/?$/, { timeout: 30_000 });
    const titre = page.getByRole("heading", { name: /Vue d.?ensemble/i }).first();
    await expect(titre).toBeVisible({ timeout: 30_000 });
  });
});
