import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  construireUrlRelanceFacture,
  messageRefusRelance,
  messageRelanceEnvoyee,
} from "../components/admin/relance-facture.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const panneau = lire("../components/admin-billing.tsx");
const relais = lire("../app/api/admin/agency/facturation/factures/[id]/relance/route.ts");

// Le bloc du panneau « Factures impayées » : du titre a sa fermeture.
const debutPanneau = panneau.indexOf('titre="Factures d’abonnement impayées"');
const finPanneau = panneau.indexOf("</PanneauConsole>", debutPanneau);
assert.ok(debutPanneau >= 0 && finPanneau > debutPanneau, "panneau Factures impayées introuvable");
const blocPanneau = panneau.slice(debutPanneau, finPanneau);

test("l'URL du relais encode l'identifiant de la facture", () => {
  assert.equal(
    construireUrlRelanceFacture("facture 1/2"),
    "/api/admin/agency/facturation/factures/facture%201%2F2/relance",
  );
});

test("le succes annonce les destinataires renvoyes par le backend", () => {
  assert.equal(
    messageRelanceEnvoyee({ ok: true, destinataires: ["a@exemple.fr", "b@exemple.fr"] }),
    "Relance envoyée à a@exemple.fr, b@exemple.fr.",
  );
  assert.equal(messageRelanceEnvoyee({ ok: true, destinataires: [] }), "Relance envoyée.");
  assert.equal(messageRelanceEnvoyee({ ok: true }), "Relance envoyée.");
});

test("aucun succes sans ok:true", () => {
  assert.equal(messageRelanceEnvoyee({ ok: false, destinataires: ["a@exemple.fr"] }), null);
  assert.equal(messageRelanceEnvoyee(null), null);
  assert.equal(messageRelanceEnvoyee({}), null);
});

test("les refus 409 et 503 s'affichent tels quels, dans les deux formes", () => {
  // Forme du service : { error: { code, message } }.
  assert.equal(
    messageRefusRelance(
      { error: { code: "RELANCE_DEJA_ENVOYEE", message: "Relance déjà envoyée il y a moins de 24 heures." } },
      409,
    ),
    "Relance déjà envoyée il y a moins de 24 heures.",
  );
  // Forme apres le relais proxyAdmin : { error: "message", code }.
  assert.equal(
    messageRefusRelance(
      { error: "Le fournisseur d’e-mail n’est pas configuré.", code: "FOURNISSEUR_EMAIL_ABSENT" },
      503,
    ),
    "Le fournisseur d’e-mail n’est pas configuré.",
  );
  // Sans motif lisible : un refus nomme, jamais un envoi promis.
  const repli = messageRefusRelance(null, 503);
  assert.match(repli, /n’a pas été envoyée \(code 503\)/);
  assert.doesNotMatch(repli, /Relance envoyée à/);
});

test("le relais garde billing.manage et le code personnel avant proxyAdmin", () => {
  assert.match(relais, /export async function POST\(/);
  assert.doesNotMatch(relais, /export async function (GET|PATCH|PUT|DELETE)\(/);
  assert.match(relais, /requirePlatformPermission\(request, "billing\.manage"\)/);
  assert.match(relais, /await exigerReauthentification\(request, authorization\.email\)/);
  assert.match(
    relais,
    /proxyAdmin\(request, \{\s+chemin: `\/v1\/admin\/agency\/facturation\/factures\/\$\{encodeURIComponent\(id\)\}\/relance`,\s+\}\)/,
  );
  // Ni lecture base, ni journal local : mgs-vps decide et journalise.
  assert.doesNotMatch(relais, /getAdminClient|supabase|journaliserAction/);
});

test("le bouton Relancer est dans les actions de la facture, gate billing.manage", () => {
  assert.match(blocPanneau, /Relancer/);
  assert.match(blocPanneau, /disabled=\{!peutGerer \|\| busy \|\| relanceEnCoursId !== null \|\| f\.status !== "open"\}/);
  assert.match(blocPanneau, /title=\{\s+f\.status !== "open"\s+\? "Relance réservée aux factures ouvertes \(impayées\)\."\s+:\s+peutGerer\s+\? undefined\s+:\s+"Lecture seule : la relance exige le droit de facturation\."/);
  // Le groupe d'actions garde « Marquer payée » tel quel pour qui peut gerer,
  // et le tiret d'absence d'action pour la lecture seule.
  assert.match(blocPanneau, /Marquer payée/);
  assert.match(blocPanneau, /aria-label="Aucune action disponible">—<\/span>/);
  assert.ok(
    blocPanneau.indexOf("Relancer") < blocPanneau.indexOf("Marquer payée"),
    "Relancer precede Marquer payée dans le groupe d'actions",
  );
});

test("le clic passe par le rejeu step-up et un seul envoi a la fois", () => {
  assert.match(panneau, /import \{ estAnnulationStepUp, fetchAvecReauthentification, lienSiSessionExpiree, MESSAGE_SESSION_EXPIREE \} from "\.\/admin\/reauthentification";/);
  const debut = panneau.indexOf("async function relancerFacture(facture: Facture)");
  assert.ok(debut >= 0, "handler relancerFacture introuvable");
  const handler = panneau.slice(debut, panneau.indexOf("function choisirEspace", debut));
  assert.match(handler, /if \(!peutGerer \|\| relanceEnCoursId !== null\) return;/);
  assert.match(handler, /fetchAvecReauthentification\(construireUrlRelanceFacture\(facture\.id\), \{\s+method: "POST",\s+\}\)/);
  assert.match(handler, /if \(estAnnulationStepUp\(reponse\)\) return;/);
  // Etat en cours pose avant l'appel, relache en finally.
  assert.match(handler, /setRelanceEnCoursId\(facture\.id\);/);
  assert.match(handler, /finally \{\s+setRelanceEnCoursId\(null\);\s+\}/);
  // Le bouton porte cet etat : libelle et chargement pendant l'appel.
  assert.match(blocPanneau, /chargement=\{relanceEnCoursId === f\.id\}/);
  assert.match(blocPanneau, /"Relance en cours…"/);
});

test("un refus ne produit jamais le message de succes, un succes relit le panneau", () => {
  const debut = panneau.indexOf("async function relancerFacture(facture: Facture)");
  const handler = panneau.slice(debut, panneau.indexOf("function choisirEspace", debut));
  assert.match(handler, /if \(!reponse\.ok\) \{\s+const motif = messageRefusRelance\(corps, reponse\.status\);\s+avertir\(motif, "rouge", lienSiSessionExpiree\(motif\)\);\s+return;/);
  const indiceRefus = handler.indexOf("avertir(motif,");
  const indiceSucces = handler.indexOf("avertir(message, \"vert\")");
  assert.ok(indiceRefus >= 0 && indiceSucces > indiceRefus, "le refus precede le succes");
  assert.match(handler, /const message = messageRelanceEnvoyee\(corps\);/);
  assert.match(handler, /avertir\(message, "vert"\);\s+revaliderFactures\(\);/);
  assert.match(handler, /Connexion impossible\. La relance n’a pas été envoyée\./);
});

test("aucun appel nouveau hors le relais console", () => {
  // Le panneau ne connait que l'origine console, via le helper.
  assert.doesNotMatch(panneau, /\/v1\/admin\/agency\/facturation\/factures/);
  assert.doesNotMatch(panneau, /\/api\/admin\/agency\/facturation\/factures\/\$\{/);
  assert.equal((panneau.match(/construireUrlRelanceFacture\(facture\.id\)/g) ?? []).length, 1);
  // Le seul chemin /v1/... de relance vit dans le relais.
  assert.match(relais, /\/v1\/admin\/agency\/facturation\/factures\/\$\{encodeURIComponent\(id\)\}\/relance/);
});
