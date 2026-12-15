import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  activiteUnifiee,
  aucunAchatConnu,
  badgesClient,
  dateDernierAchatValeur,
  espacesEligiblesPourLien,
  fusionnerEspacesVus,
  roleNominationPourLien,
} from "../components/admin/clients-logique.ts";
import { SEGMENTS_CLIENTS } from "../components/admin/contrat.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const panneau = lire("../components/admin/panneau-clients.tsx");
const fiche = lire("../components/admin/fiche-client.tsx");
const routeClients = lire("../app/api/admin/clients/route.ts");
const tableauDeBord = lire("../components/admin-dashboard.tsx");

const MAINTENANT = new Date("2026-12-11T12:00:00Z").getTime();
const ilYAJours = (jours) => new Date(MAINTENANT - jours * 86_400_000).toISOString();

test("les segments sont ceux du contrat backend, dans l'ordre affiche", () => {
  assert.deepEqual(
    SEGMENTS_CLIENTS.map((segment) => segment.valeur),
    ["tous", "avec_achats", "sans_achat", "a_relancer", "sans_totp"],
  );
  assert.deepEqual(
    SEGMENTS_CLIENTS.map((segment) => segment.libelle),
    ["Tous", "Avec achats", "Sans achat", "À relancer", "Sans code de vérification"],
  );
});

test("segment et espace sont transmis en query au relais existant, page 1 a chaque changement", () => {
  assert.match(panneau, /if \(segment !== SEGMENT_CLIENT_DEFAUT\) parametres\.set\("segment", segment\);/);
  assert.match(panneau, /if \(espace\) parametres\.set\("espace", espace\);/);
  assert.match(panneau, /const cleRequete = `\$\{page\}:\$\{taille\}:\$\{actualisation\}:\$\{relecture\}:\$\{rechercheServeur\}:\$\{segment\}:\$\{espace\}`;/);
  assert.match(panneau, /function changerSegment\(valeur: SegmentClient\) \{\s*setSegment\(valeur\);\s*setPage\(1\);\s*\}/);
  assert.match(panneau, /function changerEspace\(valeur: string\) \{\s*setEspace\(valeur\);\s*setPage\(1\);\s*\}/);
  assert.match(panneau, /aria-pressed=\{segment === segmentChoisi\.valeur\}/);
  assert.match(panneau, /SEGMENTS_CLIENTS\.map\(/);
  assert.match(panneau, /<option value="">Tous les espaces<\/option>/);
  // La route relaie deja toute la query string : les nouveaux filtres y
  // passent sans nouvelle route ni lecture en base.
  assert.match(routeClients, /search: new URL\(request\.url\)\.search,/);
  assert.match(routeClients, /`segment=`/);
  assert.match(routeClients, /`espace=`/);
});

test("le selecteur d'espace vient des clients charges, avec sa limite dite", () => {
  assert.match(panneau, /setEspacesVus\(\(actuels\) => fusionnerEspacesVus\(actuels, lue\.clients\)\)/);
  assert.match(panneau, /L’espace se choisit parmi les espaces\s+des clients déjà affichés\./);
});

test("badges calcules depuis les champs du contrat : a relancer, aucun achat, sans code de verification", () => {
  // Compte ancien, jamais d'achat, TOTP non enrole : les trois badges.
  assert.deepEqual(
    badgesClient(
      { totp_active: false, cree_le: ilYAJours(40), achats_total: 0, dernier_achat: null },
      MAINTENANT,
    ).map((badge) => badge.libelle),
    ["À relancer", "Aucun achat", "Sans code de vérification"],
  );
  // Achat recent et TOTP actif : aucun badge.
  assert.deepEqual(
    badgesClient(
      { totp_active: true, cree_le: ilYAJours(90), achats_total: 2, dernier_achat: ilYAJours(5) },
      MAINTENANT,
    ),
    [],
  );
  // Dernier achat il y a plus de 30 jours : a relancer seul, pas « aucun achat ».
  const ancienClient = {
    totp_active: true,
    cree_le: ilYAJours(90),
    achats_total: 1,
    dernier_achat: ilYAJours(45),
  };
  assert.deepEqual(
    badgesClient(ancienClient, MAINTENANT).map((badge) => badge.cle),
    ["a_relancer"],
  );
  assert.equal(aucunAchatConnu(ancienClient), false);
  // Compte recent sans achat : « Aucun achat » sans « À relancer ».
  assert.deepEqual(
    badgesClient(
      { totp_active: true, cree_le: ilYAJours(5), achats_total: 0, dernier_achat: null },
      MAINTENANT,
    ).map((badge) => badge.cle),
    ["sans_achat"],
  );
  // Forme objet du dernier achat et du total : meme lecture.
  assert.deepEqual(
    badgesClient(
      {
        totp_active: true,
        cree_le: ilYAJours(90),
        achats_total: { nombre: 1 },
        dernier_achat: { date: ilYAJours(45) },
      },
      MAINTENANT,
    ).map((badge) => badge.cle),
    ["a_relancer"],
  );
});

test("degradation sans champs : aucun badge invente", () => {
  assert.deepEqual(badgesClient({}, MAINTENANT), []);
  assert.deepEqual(badgesClient({ cree_le: ilYAJours(90) }, MAINTENANT), []);
  assert.deepEqual(
    badgesClient({ totp_active: null, cree_le: ilYAJours(90), achats_total: 3 }, MAINTENANT),
    [],
  );
  assert.equal(aucunAchatConnu({}), false);
  assert.equal(aucunAchatConnu({ achats_total: null, dernier_achat: null }), true);
  assert.equal(aucunAchatConnu({ achats_total: undefined, dernier_achat: undefined }), false);
  assert.equal(dateDernierAchatValeur(null), null);
  assert.equal(dateDernierAchatValeur({}), null);
  assert.equal(dateDernierAchatValeur({ created_at: ilYAJours(3) }), ilYAJours(3));
  assert.equal(dateDernierAchatValeur(ilYAJours(3)), ilYAJours(3));
});

test("la ligne annuaire dit le dernier achat en relatif, sinon Jamais, sinon Non renseigne", () => {
  assert.match(panneau, /className=\{styles\.activite\}/);
  assert.match(panneau, /const dernier = dateDernierAchatValeur\(client\.dernier_achat\);/);
  assert.match(panneau, /dernier \? <Horodatage valeur=\{dernier\} \/>\s*:\s*aucunAchatConnu\(client\) \? "Jamais" : NON_RENSEIGNE/);
  assert.match(panneau, /const badges = badgesClient\(client\);/);
});

test("timeline fusionnee des trois listes de l'overview, triee par date desc et bornee a 10", () => {
  const achats = [
    { boutique: "Boutique A", reference: "A-1", statut: "paye", date: ilYAJours(20) },
    { boutique: "Boutique B", reference: "B-1", statut: "paye", date: ilYAJours(2) },
  ];
  const demandes = [
    { id: "d1", objet: "Démarche devis", status: "nouveau", date: ilYAJours(10) },
    { id: "d2", objet: "Démarche sans date", status: "termine", date: null },
  ];
  const tickets = Array.from({ length: 9 }, (_, rang) => ({
    id: `t${rang}`,
    objet: `Ticket ${rang}`,
    status: "ouvert",
    date: ilYAJours(30 - rang),
  }));

  const activite = activiteUnifiee({ achats, demandes, tickets });
  assert.equal(activite.length, 10);
  assert.equal(activite[0].type, "achat");
  assert.equal(activite[0].libelle, "Boutique B");
  assert.equal(activite[0].statut, "paye");
  // Dates decroissantes sur les entrees datees.
  const instants = activite
    .filter((entree) => entree.date)
    .map((entree) => new Date(entree.date).getTime());
  assert.deepEqual(instants, [...instants].sort((a, b) => b - a));
  // Les libelles d'origine sont conserves par type.
  assert.ok(activite.some((entree) => entree.type === "demande" && entree.libelle === "Démarche devis"));
  assert.ok(activite.some((entree) => entree.type === "ticket" && entree.libelle.startsWith("Ticket")));
  // L'entree sans date n'est jamais datee arbitrairement : elle ferme la marche.
  const toutes = activiteUnifiee({ achats, demandes, tickets }, 50);
  assert.equal(toutes.at(-1).date, null);
  assert.equal(toutes.at(-1).libelle, "Démarche sans date");
});

test("timeline : une liste absente ou null est ignoree, jamais remplacee", () => {
  assert.deepEqual(activiteUnifiee({}), []);
  assert.deepEqual(activiteUnifiee({ achats: null, demandes: null, tickets: null }), []);
  assert.deepEqual(
    activiteUnifiee({ tickets: [{ id: "t1", objet: "Question", status: "ouvert", date: ilYAJours(1) }] })
      .map((entree) => entree.type),
    ["ticket"],
  );
  // La fiche passe les listes brutes de l'overview, null compris.
  assert.match(fiche, /activiteUnifiee\(\s*\{\s*achats: donnees\?\.achats,\s*demandes: donnees\?\.demandes,\s*tickets: donnees\?\.tickets,/);
  assert.match(fiche, /<h3 id="fiche-client-activite">Activité récente<\/h3>/);
});

test("garde du lien : role absent ou non traduisible = pas de bouton", () => {
  assert.equal(roleNominationPourLien("admin"), "admin");
  assert.equal(roleNominationPourLien("membre"), "customer");
  assert.equal(roleNominationPourLien("customer"), "customer");
  assert.equal(roleNominationPourLien("proprietaire"), null);
  assert.equal(roleNominationPourLien("owner"), null);
  assert.equal(roleNominationPourLien("inconnu"), null);
  assert.equal(roleNominationPourLien(null), null);
  assert.equal(roleNominationPourLien(undefined), null);
  assert.equal(roleNominationPourLien(""), null);

  const espaces = [
    { tenant: { id: "e-admin", nom: "Espace A", slug: "a" }, role: "admin" },
    { tenant: { id: "e-membre", nom: "Espace B", slug: "b" }, role: "membre" },
    { tenant: { id: "e-sans-role", nom: "Espace C", slug: "c" }, role: null },
    { tenant: { id: "e-proprio", nom: "Espace D", slug: "d" }, role: "proprietaire" },
    { tenant: { id: null, nom: "Sans id", slug: "e" }, role: "admin" },
  ];
  assert.deepEqual(espacesEligiblesPourLien(espaces, "client@exemple.fr"), [
    { tenantId: "e-admin", nom: "Espace A", roleNomination: "admin" },
    { tenantId: "e-membre", nom: "Espace B", roleNomination: "customer" },
  ]);
  // Sans adresse connue, aucun espace n'est eligible.
  assert.deepEqual(espacesEligiblesPourLien(espaces, null), []);
  assert.deepEqual(espacesEligiblesPourLien(espaces, "  "), []);
  assert.deepEqual(espacesEligiblesPourLien(null, "client@exemple.fr"), []);
});

test("l'action lien reutilise le chemin de nomination du dashboard : meme route, meme kind, meme step-up", () => {
  // Le chemin du dashboard, tel quel.
  assert.match(tableauDeBord, /\{ kind: "site_admin", tenant_id: tenantId, email, role \}/);
  assert.match(tableauDeBord, /Le lien de connexion a été envoyé par e-mail\./);
  // La fiche passe par la meme porte, avec step-up, sans route inventee.
  assert.match(fiche, /fetchAvecReauthentification\("\/api\/admin", \{/);
  assert.match(fiche, /method: "POST",/);
  assert.match(fiche, /kind: "site_admin",\s*tenant_id: espaceChoisi\.tenantId,\s*email,\s*role: espaceChoisi\.roleNomination,/);
  assert.match(fiche, /estAnnulationStepUp\(reponse\)/);
  assert.match(fiche, /Envoyer un lien de connexion/);
  // La section eligible ne rend que si un espace eligible existe ; sinon la
  // section desactivee avec motif (roleNominationPourLien) prend la releve.
  assert.match(fiche, /\{espaceLienChoisi \? \(\s*<section className=\{styles\.panneau\} aria-labelledby="fiche-client-lien">/);
  assert.match(fiche, /motifLienIndisponible/);
  assert.match(fiche, /roleNominationPourLien\(espace\.role\)/);
  // Choix de l'espace si plusieurs membres eligibles.
  assert.match(fiche, /espacesLien\.length > 1 \? \(\s*<ListeDeroulante/);
  // Un seul envoi parallèle : un seul POST dans la fiche.
  assert.equal((fiche.match(/method: "POST"/g) ?? []).length, 1);
  assert.doesNotMatch(fiche, /\/api\/admin\/membres\/(inviter|retirer)/);
});

test("les espaces vus se fusionnent sans doublon, dans l'ordre de rencontre", () => {
  const page1 = [
    { espaces: [{ tenant: { id: "e1", nom: "Un", slug: "un" }, role: "admin" }] },
    { espaces: [{ tenant: { id: "e2", nom: "Deux", slug: "deux" }, role: "membre" }] },
  ];
  const page2 = [
    {
      espaces: [
        { tenant: { id: "e2", nom: "Deux", slug: "deux" }, role: "membre" },
        { tenant: { id: "e3", nom: null, slug: "trois" }, role: "admin" },
        { tenant: { id: null, nom: "Sans id" }, role: "admin" },
      ],
    },
  ];
  assert.deepEqual(fusionnerEspacesVus(fusionnerEspacesVus([], page1), page2), [
    { id: "e1", nom: "Un" },
    { id: "e2", nom: "Deux" },
    { id: "e3", nom: "trois" },
  ]);
});
