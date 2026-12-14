import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  FAMILLES_NAVIGATION,
  TABS,
  libelleOnglet,
  surtitreOnglet,
} from "../components/admin/contrat.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

test("1 : nommage unique — les panneaux du perimetre lisent le contrat, pas des copies", () => {
  // La source unique : le libelle d'onglet et le surtitre de famille du contrat.
  assert.equal(libelleOnglet("billing"), "Factures d'abonnement");
  assert.equal(libelleOnglet("support"), "Messages");
  assert.equal(libelleOnglet("commerce"), "Boutiques");
  assert.equal(surtitreOnglet("billing"), "CONSOLE · ARGENT");
  assert.equal(surtitreOnglet("commerce"), "CONSOLE · CLIENTS");
  assert.equal(surtitreOnglet("support"), "CONSOLE · MESSAGES");

  const derives = [
    ["../components/admin/panneau-facturation.tsx", "billing"],
    ["../components/admin/panneau-demandes.tsx", "support"],
    ["../components/admin/panneau-clients.tsx", "clients"],
    ["../components/admin/panneau-commerce.tsx", "commerce"],
    ["../components/admin/registre-admins.tsx", "admins"],
  ];
  for (const [chemin, id] of derives) {
    const source = lire(chemin);
    assert.match(source, new RegExp(`surtitre=\\{surtitreOnglet\\("${id}"\\)\\}`), `${chemin} : surtitre derive`);
    assert.match(source, new RegExp(`titre=\\{libelleOnglet\\("${id}"\\)\\}`), `${chemin} : titre derive`);
  }

  const accueil = lire("../components/admin/accueil.tsx");
  assert.match(accueil, /<h2>\{libelleOnglet\("home"\)\}<\/h2>/);
});

test("2 : Argent — impayees en tete de l'ecran, une seule pleine or par zone", () => {
  const panneau = lire("../components/admin/panneau-facturation.tsx");
  const impayees = panneau.indexOf("<AdminBillingPanel");
  const espace = panneau.indexOf('titre="Espace à facturer"');
  assert.ok(impayees > 0 && espace > 0 && impayees < espace, "impayees avant le panneau Espace a facturer");

  const billing = lire("../components/admin-billing.tsx");
  // L'export de la page n'est pas une primaire deguisee en fantome.
  assert.match(billing, /<Bouton\s+variante="ghost"\s+type="button"[^>]*>\s*\n?\s*Exporter cette page en CSV/);
  assert.doesNotMatch(billing, /className="ui-bouton-fantome"/);
  // Actions de ligne : secondary, jamais la pleine or en repetition.
  assert.match(billing, /<Bouton\s+variante="secondary"\s+disabled=\{busy\}/);
  assert.match(billing, /Marquer payée/);
  const blocMarquer = billing.slice(billing.indexOf("Marquer payée") - 600, billing.indexOf("Marquer payée"));
  assert.match(blocMarquer, /variante="secondary"/, "Marquer payee en secondary");
  const blocReactiver = billing.slice(billing.indexOf("Réactiver") - 600, billing.indexOf("Réactiver"));
  assert.match(blocReactiver, /variante="secondary"/, "Reactiver en secondary");
  // La pleine or unique des creations reste le reglement du comptoir.
  const preuves = lire("../components/admin-preuves-paiement.tsx");
  assert.match(preuves, /<Bouton type="submit"/);
});

test("5 : Messages — les exports de fichier passent par Bouton, le segment reste un vrai filtre", () => {
  const demandes = lire("../components/admin/panneau-demandes.tsx");
  const exports = demandes.match(/<Bouton\s+variante="ghost"[^>]*>\s*\n?\s*Exporter cette page en CSV/g) ?? [];
  assert.equal(exports.length, 2, "deux exports en Bouton ghost");
  assert.doesNotMatch(demandes, /<button[^>]*className="ui-bouton-fantome"/);
  // Les deux files restent montees (hidden), les compteurs ne dependent pas du segment.
  assert.match(demandes, /hidden=\{vueEffective === "tickets" \|\| vueEffective === "agence"\}/);
  assert.match(demandes, /hidden=\{vueEffective === "demandes" \|\| vueEffective === "agence"\}/);
});

test("6 : Actualiser — aucun synonyme residuel dans le perimetre", () => {
  const edition = lire("../components/admin/edition-sources.tsx");
  assert.doesNotMatch(edition, /^\s*Recharger\s*$/m);
  assert.match(edition, /^\s*Actualiser\s*$/m);
  const accueil = lire("../components/admin/accueil.tsx");
  assert.doesNotMatch(accueil, /rechargez/);
  assert.doesNotMatch(accueil, /Rafraîchir|Recharger/);
  const assistant = lire("../components/admin/panneau-assistant-proprietaire.tsx");
  assert.doesNotMatch(assistant, /Rafraîchir/);
  const base = lire("../components/admin/base-de-donnees-production.tsx");
  assert.doesNotMatch(base, /Actualiser l’état/);
  assert.match(base, /"Actualiser"/);
});

test("9 : Reglages — defaut = premiere section du contrat, ordre des membres aligne sur TABS", () => {
  const reglages = FAMILLES_NAVIGATION.find((famille) => famille.label === "Réglages");
  const ordreContrat = TABS.filter((item) => item.group === "Réglages").map((item) => item.id);
  assert.deepEqual(reglages.membres, ordreContrat, "membres dans l'ordre du contrat");
  assert.equal(reglages.defaut, "vitrine");
  assert.equal(reglages.membres[0], reglages.defaut, "premiere vraie section = defaut");
  for (const famille of FAMILLES_NAVIGATION) {
    assert.equal(famille.membres[0], famille.defaut, `${famille.label} : defaut en tete des membres`);
  }
  // Reste explicite : aucun autre emplacement de navigation pour l'Aide — elle reste dans Reglages.
  assert.ok(reglages.membres.includes("guide"));
  assert.equal(FAMILLES_NAVIGATION.filter((f) => f.membres.includes("guide")).length, 1);
  // « Connexions recentes » dit le H2 reel de son ecran.
  assert.equal(TABS.find((item) => item.id === "client_activity")?.label, "Activité des boutiques");
});

test("11 : libelles bruts — les roles d'attribution disent les libelles partages", () => {
  const demandes = lire("../components/admin/panneau-demandes.tsx");
  assert.doesNotMatch(demandes, /rôles owner, administrator et support/);
  assert.match(demandes, /LIBELLES_ROLES\.owner/);
  assert.match(demandes, /LIBELLES_ROLES\.administrator/);
  assert.match(demandes, /LIBELLES_ROLES\.support/);
});

test("12 : densite — Bouton unique pour les actions texte, Code sans boite dans la boite", () => {
  for (const chemin of [
    "../components/admin/registre-admins.tsx",
    "../components/admin/liste-espaces.tsx",
    "../components/admin/fiche-client.tsx",
    "../components/admin-activite-clients.tsx",
  ]) {
    assert.doesNotMatch(lire(chemin), /className="text-button/, `${chemin} : plus de text-button brut`);
  }
  const registre = lire("../components/admin/registre-admins.tsx");
  assert.match(registre, /variante="text"[\s\S]{0,40}danger/);
  assert.match(registre, /demanderRetrait\(espaceActif, membre\)/);

  const activite = lire("../components/admin-activite-clients.tsx");
  assert.doesNotMatch(activite, /className="ui-bouton-fantome"/);
  assert.match(activite, /<Bouton\s+variante="ghost"/);

  const fiche = lire("../components/admin/fiche-client.tsx");
  assert.doesNotMatch(fiche, /styles\.action/);
  assert.match(fiche, /<Bouton variante="secondary"/);

  const baseCss = lire("../components/admin/base-de-donnees-production.module.css");
  assert.match(baseCss, /\.carte\s*\{[^}]*border:\s*0;/s, "cartes internes sans bordure propre");
});

test("13 : fiche client — ancres avec marge, e-mail et URL en liens sobres", () => {
  const ficheCss = lire("../components/admin/fiche-client.module.css");
  assert.match(ficheCss, /scroll-margin-top/, "sections ancrees degagees");
  const blocEmail = ficheCss.match(/\.emailLien\s*\{[^}]*\}/)?.[0] ?? "";
  assert.doesNotMatch(blocEmail, /accent/, "e-mail sans couleur d'action");
  assert.match(ficheCss, /\.site a\s*\{[^}]*color:/s, "URL sobre explicite");
});
