import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { dureeAffichage } from "../components/ui/bandeau-delai.ts";

const route = readFileSync(
  new URL("../app/api/admin/notifications/route.ts", import.meta.url),
  "utf8",
);

const panneau = readFileSync(
  new URL("../components/admin/centre-notifications.tsx", import.meta.url),
  "utf8",
);

test("notifications : un message informatif part seul, une alerte rouge reste", () => {
  assert.equal(dureeAffichage({ ton: "rouge", texte: "Une erreur" }), 0);
  assert.equal(dureeAffichage({ ton: "neutre", texte: "Lien copié" }), 4000);
  assert.equal(dureeAffichage({ ton: "orange", texte: "Attention" }), 6000);
});

test("notifications : un texte long gagne du temps de lecture, sans depasser 12 s", () => {
  const court = "a".repeat(60);
  const long = "a".repeat(90);
  assert.equal(dureeAffichage({ ton: "vert", texte: court }), 4000);
  assert.equal(dureeAffichage({ ton: "vert", texte: long }), 4000 + 30 * 45);
  assert.equal(dureeAffichage({ ton: "vert", texte: "a".repeat(600) }), 12_000);
});

test("notifications : chaque source pose une severite, pas une deduction d'ecran", () => {
  // Un ticket urgent demande une action immediate, un ticket prioritaire peut
  // attendre la journee.
  assert.match(route, /severite: ticket\.priority === "urgent" \? "critique" : "attention"/);
  // Un deploiement casse est toujours critique ; une facture echue est une
  // relance, pas une panne.
  assert.match(route, /severite: "critique",\s*\n\s*title: "Déploiement en échec"/);
  assert.match(route, /severite: "attention",\s*\n\s*title: "Facture échue"/);
  // Un domaine expire bloque le site ; un renouvellement a prevoir informe.
  assert.match(route, /severite: expire \? "critique" : "info"/);
  // Une mesure ancienne ne prouve plus la panne : elle devient une verification.
  assert.match(route, /severite: sondePerimee \? "attention" : "critique"/);
  // Un verrouillage de compte administrateur est une attaque en cours.
  assert.match(route, /severite: "critique",\s*\n\s*title: "Compte administrateur verrouillé"/);
});

test("notifications : l'ecran ne devine pas la severite a partir du titre", () => {
  assert.match(panneau, /function lireSeverite/);
  assert.match(panneau, /data-severite=\{notification\.severite\}/);
  assert.doesNotMatch(panneau, /title\.includes|titre\.includes/);
});

test("notifications : les actions de lecture ne declenchent pas l'ouverture de la ligne", () => {
  assert.match(panneau, /stopPropagation\(\)[\s\S]*marquerLu\(\[notification\.key\]\)/);
  assert.match(panneau, /stopPropagation\(\)[\s\S]*marquerLu\(aTraiter\.map\(\(item\) => item\.key\)\)/);
});

test("notifications : une seule source en panne n'efface pas la cloche", () => {
  // Le 503 est reserve a une cloche vide dont toutes les sources interrogees
  // ont echoue : une alerte lisible doit continuer a s'afficher.
  assert.match(route, /if \(sources > 0 && alertes\.length === 0 && indisponibles\.length === sources\) \{[\s\S]{0,180}status: 503/);
  // Les sources muettes sont nommees pour que l'ecran dise ce qui manque.
  assert.match(route, /sources_indisponibles: indisponibles/);
  assert.match(panneau, /sources_indisponibles/);
});

test("notifications : une source en panne n'est nommee qu'une fois", () => {
  // Plusieurs comptes GitHub peuvent manquer de jeton dans la meme lecture :
  // la cloche ne doit pas repeter « pull requests GitHub » plusieurs fois.
  assert.match(route, /new Set\(indisponibles\.map\(\(entree\) => entree\.source\)\)/);
  assert.match(route, /indisponibles: sourcesIndisponibles/);
  assert.match(route, /sources: requetes\.length/);
});

test("notifications : une cle absente pour cause de panne n'est pas traitee comme disparue", () => {
  assert.match(
    route,
    /return indisponibles\.length\s*\? NextResponse\.json\(\{ error: "Une source d’alertes ne répond pas[\s\S]{0,120}status: 503 \}\)\s*: NextResponse\.json\(\{ error: "Une ou plusieurs notifications ne sont plus disponibles\." \}, \{ status: 409 \}\)/,
  );
});

test("notifications : la cloche signale le nouveau client et la nouvelle commande", () => {
  // Les deux sources lisent le journal customer_activity, limitees aux
  // lignes prefixees par le schema : le relais site journalise le meme
  // evenement sous une ressource nue, l'inclure doublerait chaque vente.
  assert.match(route, /\.in\("resource", \["faso_mode\.profiles", "royal_shop\.profiles"\]\)/);
  assert.match(route, /\.in\("resource", \["faso_mode\.orders", "royal_shop\.orders"\]\)/);
  assert.match(route, /\.eq\("action", "creation"\)/);
  // Relation client, pas plomberie : categorie support, severite info,
  // onglet support — aucune deduction d'ecran.
  assert.match(route, /key: `customer:creation:\$\{activite\.id\}`,\s*\n\s*category: "support",\s*\n\s*severite: "info",\s*\n\s*title: "Nouveau client"/);
  assert.match(route, /key: `order:creation:\$\{activite\.id\}`,\s*\n\s*category: "support",\s*\n\s*severite: "info",\s*\n\s*title: "Nouvelle commande"/);
});

test("notifications : les evenements boutique gardent la permission de la section commerce", () => {
  // La source boutique est protegee par clients.view, comme la page
  // Activite clients — pas par une permission support qui en exclurait
  // les roles developer et accounting.
  assert.match(route, /roleAutorisePermission\(role, "clients\.view"\)/);
  const blocBoutique = route.match(/roleAutorisePermission\(role, "clients\.view"\)[\s\S]*?tab: "support"/);
  assert.ok(blocBoutique, "les alertes boutique menent a l'onglet support");
});

test("notifications : les sites archives ne produisent aucune alerte", () => {
  const requetesSites = route.match(/\.from\("sites"\)[\s\S]*?\.limit\([^)]*\)/g) ?? [];
  assert.ok(requetesSites.length >= 4);
  for (const requete of requetesSites) {
    assert.match(requete, /\.is\("archived_at", null\)/);
  }
});

test("notifications : un administrateur sans compte de connexion est signale", () => {
  // Le registre peut contenir une adresse sans compte Auth : le lien de
  // connexion ne part alors jamais. La cloche doit le dire aux gestionnaires.
  assert.match(route, /admin-no-auth:/);
  assert.match(route, /Administrateur sans accès de connexion/);
  assert.match(route, /category: "security",\s*\n\s*severite: "attention"/);
  assert.match(route, /tab: "registre"/);
  // Une seule lecture paginee des comptes Auth, pas un RPC par administrateur.
  assert.match(route, /listUsers\(\{ page, perPage: PAR_PAGE \}\)/);
});

test("notifications : la cloche signale les demandes de prestation de l'agence", () => {
  // Une demande de prestation arrivait par /api/v1/agency/requests sans
  // aucun signal : personne ne le voyait avant d'ouvrir l'onglet.
  assert.match(route, /roleAutorisePermission\(role, "agency\.view"\)/);
  assert.match(route, /\.from\("agency_requests"\)/);
  assert.match(route, /\.eq\("status", "nouvelle"\)/);
  assert.match(route, /category: "support",\s*\n\s*severite: "attention",\s*\n\s*title: "Demande de prestation reçue"/);
  const bloc = route.match(/roleAutorisePermission\(role, "agency\.view"\)[\s\S]*?tab: "agency"/);
  assert.ok(bloc, "les alertes de prestation menent a l'onglet agency");
});
