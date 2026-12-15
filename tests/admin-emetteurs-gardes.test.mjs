import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const dashboard = lire("../components/admin-dashboard.tsx");
const billing = lire("../components/admin-billing.tsx");
const ficheClient = lire("../components/admin/fiche-client.tsx");
const paiements = lire("../components/admin/panneau-site-paiements.tsx");
const diagnostic = lire("../lib/admin-mutation-destructive.ts");

// Matrice geste garde cote mgs -> emetteur console -> client step-up.
// Les deux gestes sans emetteur (DELETE dashboard kind site_admin,
// PATCH billing_invoice void/uncollectible) sont prouves absents par les
// assertions negatives ci-dessous : aucun ecran n'est cree pour eux.

test("emission de facture : methodeDe envoie le corps sans id en POST, avec id en PATCH", () => {
  // Le schema de creation mgs (tenant_id + plan_id) ne vit qu'en POST ;
  // le corps d'emission n'a pas d'id. Sans ce branchement, l'envoi partait
  // en PATCH, le schema de modification (id + status + paid_at) le refusait
  // et la garde inconditionnelle du POST n'etait jamais atteinte.
  assert.match(
    dashboard,
    /\(kind === "billing_invoice" && !corps\.id\)/,
  );
  // L'encaissement (id + status paid) reste un PATCH.
  assert.match(
    billing,
    /operation\.genre === "encaisser"\) \{[\s\S]{0,200}kind: "billing_invoice",\s+id: operation\.id,\s+status: "paid",/,
  );
  // Le dispatch generique reste borne a POST/PATCH : jamais de DELETE.
  assert.match(
    dashboard,
    /function methodeDe\(corps: Record<string, unknown>\): "POST" \| "PATCH" \{/,
  );
});

test("aucun emetteur DELETE kind site_admin : la nomination est le seul geste site_admin du dashboard", () => {
  assert.doesNotMatch(dashboard, /"DELETE",\s*\{\s*kind: "site_admin"/);
  assert.doesNotMatch(dashboard, /method: "DELETE"[^}]{0,120}site_admin/);
  assert.doesNotMatch(ficheClient, /method: "DELETE"[^}]{0,120}site_admin/);
  // Les deux nominations existantes sont des POST gardes par le rejeu.
  assert.match(
    dashboard,
    /ecrire\(\s*"POST",\s*\{ kind: "site_admin", tenant_id: tenantId, email, role \},/,
  );
  assert.match(
    ficheClient,
    /fetchAvecReauthentification\("\/api\/admin", \{\s+method: "POST",[\s\S]{0,200}kind: "site_admin",/,
  );
});

test("aucun emetteur void/uncollectible : libelles et diagnostic seuls, aucun statut emis", () => {
  assert.doesNotMatch(billing, /status:\s*"(void|uncollectible)"/);
  assert.doesNotMatch(dashboard, /status:\s*"(void|uncollectible)"/);
  // Les libelles existent bien cote affichage (statuts recus, jamais emis).
  assert.match(billing, /void: "Annulée",/);
  assert.match(billing, /uncollectible: "Irrécouvrable",/);
  // La classification destructrice connait ces statuts sans les emettre.
  assert.match(diagnostic, /STATUTS_FACTURE_EFFACEMENT = \["void", "uncollectible"\]/);
  // confirmerOperation ne connait que resilier, encaisser, relancer, couper_acces.
  const debut = billing.indexOf("async function confirmerOperation()");
  assert.ok(debut >= 0, "confirmerOperation introuvable");
  const handler = billing.slice(debut, billing.indexOf("return (", debut));
  assert.doesNotMatch(handler, /void|uncollectible/);
});

test("invitation et retrait de membre passent par ecrire() vers leurs relais membres", () => {
  assert.match(
    dashboard,
    /onInvite=\{async \(tenantId, email, role\) => \{[\s\S]{0,400}"\/api\/admin\/membres\/inviter",/,
  );
  assert.match(
    dashboard,
    /onRetire=\{\(membre\) =>\s+ecrire\(\s+"POST",[\s\S]{0,200}"\/api\/admin\/membres\/retirer",/,
  );
  // ecrire() rejoue apres le code personnel : un seul point d'envoi.
  assert.match(dashboard, /const response = await fetchAvecReauthentification\(chemin, \{/);
});

test("l'encaissement passe par onAction, donc par ecrireSimple(methodeDe(corps))", () => {
  assert.match(dashboard, /onAction=\{\(corps\) => ecrireSimple\(methodeDe\(corps\), corps, sectionsDe\(corps\)\)\}/);
  assert.match(dashboard, /onActionCorps=\{\(corps\) => ecrire\(methodeDe\(corps\), corps, sectionsDe\(corps\)\)\}/);
});

test("les wallets de paiement sont enregistres par le rejeu, jamais par un fetch direct", () => {
  assert.equal(
    (paiements.match(/fetchAvecReauthentification\(`\/api\/admin\/sites\/\$\{siteId\}\/paiements`, \{\s+method: "PATCH"/g) ?? []).length,
    2,
  );
  assert.doesNotMatch(paiements, /\bfetch\(/);
});
