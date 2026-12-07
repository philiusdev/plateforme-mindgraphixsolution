import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { instantaneAuditDemande } from "../lib/admin-ticket-policy.ts";
import { roleAutorisePermission } from "../lib/permissions-administration.ts";
import { FILTRES_DEMANDES_DEFAUT } from "../components/admin/contrat.ts";
import { bornerPage, construireParametres } from "../components/admin/donnees.ts";

const routeAdmin = readFileSync(new URL("../app/api/admin/route.ts", import.meta.url), "utf8");
const tableauDeBord = readFileSync(new URL("../components/admin-dashboard.tsx", import.meta.url), "utf8");
const donneesConsole = readFileSync(new URL("../components/admin/donnees.ts", import.meta.url), "utf8");
const panneauDemandes = readFileSync(
  new URL("../components/admin/panneau-demandes.tsx", import.meta.url),
  "utf8",
);
const migrationTransfert = readFileSync(
  new URL("../supabase/migrations/202610170001_suivi_dossiers_et_transfert_leads.sql", import.meta.url),
  "utf8",
);
const routeConversion = readFileSync(
  new URL("../app/api/admin/leads/convert/route.ts", import.meta.url),
  "utf8",
);
const routeAgencyRequests = readFileSync(
  new URL("../app/api/admin/agency/requests/route.ts", import.meta.url),
  "utf8",
);

const ECRAN = {
  sites: { saisie: "", etat: "", page: 1, taille: 20, tri: "name", sens: "asc", archive: "actifs" },
  espaces: { saisie: "", etat: "", page: 1, taille: 20, tri: "name", sens: "asc" },
  leads: { page: 1, taille: 20, archive: "actifs", q: "", statut: "" },
  tickets: { page: 1, taille: 20, archive: "actifs", q: "", statut: "", priorite: "", attribution: "" },
};

test("les filtres des deux files partent dans l'URL, vides quand elle le decide", () => {
  const vides = construireParametres(ECRAN);
  assert.equal(vides.get("leads_q"), null);
  assert.equal(vides.get("leads_statut"), null);
  assert.equal(vides.get("tickets_q"), null);
  assert.equal(vides.get("tickets_statut"), null);
  assert.equal(vides.get("tickets_priorite"), null);
  assert.equal(vides.get("tickets_responsable"), null);

  const filtres = construireParametres({
    ...ECRAN,
    leads: { page: 2, taille: 50, archive: "archives", q: "dupont", statut: "contacte" },
    tickets: {
      page: 3,
      taille: 10,
      archive: "tous",
      q: "caisse",
      statut: "ouvert",
      priorite: "urgent",
      attribution: "support@mgs.local",
    },
  });
  assert.equal(filtres.get("leads_page"), "2");
  assert.equal(filtres.get("leads_taille"), "50");
  assert.equal(filtres.get("leads_archive"), "archives");
  assert.equal(filtres.get("leads_q"), "dupont");
  assert.equal(filtres.get("leads_statut"), "contacte");
  assert.equal(filtres.get("tickets_page"), "3");
  assert.equal(filtres.get("tickets_archive"), "tous");
  assert.equal(filtres.get("tickets_q"), "caisse");
  assert.equal(filtres.get("tickets_statut"), "ouvert");
  assert.equal(filtres.get("tickets_priorite"), "urgent");
  assert.equal(filtres.get("tickets_responsable"), "support@mgs.local");
});

test("les tickets non attribues se filtrent par le marqueur, pas par une adresse vide", () => {
  const filtres = construireParametres({
    ...ECRAN,
    tickets: { ...ECRAN.tickets, attribution: "__non_attribue__" },
  });
  assert.equal(filtres.get("tickets_responsable"), "__non_attribue__");
});

test("les filtres par defaut des deux files ouvrent la file active, page 1", () => {
  assert.deepEqual(FILTRES_DEMANDES_DEFAUT, {
    leads: { page: 1, taille: 20, archive: "actifs", q: "", statut: "" },
    tickets: {
      page: 1,
      taille: 20,
      archive: "actifs",
      q: "",
      statut: "",
      priorite: "",
      attribution: "",
    },
  });
});

test("la page demandee hors bornes est ramenee aux bornes existantes", () => {
  assert.equal(bornerPage(87, 3), 3);
  assert.equal(bornerPage(0, 3), 1);
  assert.equal(bornerPage(-4, 3), 1);
  assert.equal(bornerPage(Number.NaN, 3), 1);
  assert.equal(bornerPage(2.9, 3), 2);
  assert.equal(bornerPage(4, 0), 1);
  assert.equal(bornerPage(1, 1), 1);
});

test("la pagination des files est bornée par le service, jamais par un compte local", () => {
  // Les bornes `page`/`taille`, les statuts et le responsable sont validés par
  // `mgs-vps` avant toute requête. La console relaie la query telle quelle et
  // ne compte plus les lignes pour décider d'une page.
  assert.match(routeAdmin, /chemin: "\/v1\/admin"/);
  assert.match(routeAdmin, /search: new URL\(request\.url\)\.search/);
  assert.doesNotMatch(routeAdmin, /paginationDemandes|TAILLE_PAGE_MAX|PAGE_MAX|count: "exact"/);
});

test("l'ecran ramene a la borne une page de file hors des bornes", () => {
  assert.match(tableauDeBord, /filesARelire/);
  assert.match(tableauDeBord, /bornerPage\(pagination\.page, pagination\.pages\)/);
});

test("les deux files transmettent leurs filtres au service, avant de paginer", () => {
  // La recherche et les filtres sont construits par l'écran, transmis au GET
  // de la console puis relayés intacts à `mgs-vps`, qui les applique en SQL.
  const transmission = routeAdmin.slice(
    routeAdmin.indexOf("export async function GET"),
    routeAdmin.indexOf("export async function PATCH"),
  );
  assert.match(transmission, /search: new URL\(request\.url\)\.search/);
  assert.match(donneesConsole, /construireParametres/);
  assert.match(panneauDemandes, /filtresDevis|filtresTickets/);
  // Aucune lecture Supabase locale : un filtre oublié ne peut plus élargir la file.
  assert.doesNotMatch(routeAdmin, /\.from\("leads"\)|\.from\("tickets"\)|ilike/);
});

test("un element archive est exclu par defaut par le service et se restaure intact", () => {
  // `mgs-vps` applique `archived_at is null` pour `actifs`, l'inverse pour
  // `archives`, et n'écrit que cette colonne en archivant. La console ne peut
  // plus décider elle-même de la portée de la file.
  assert.match(routeAdmin, /chemin: "\/v1\/admin"/);
  assert.doesNotMatch(routeAdmin, /archived_at|demandeArchivage|cleanValues/);
  // L'ecran propose les deux gestes distinctement, dans chaque file.
  assert.match(panneauDemandes, /Archiver la demande/);
  assert.match(panneauDemandes, /Restaurer la demande/);
  assert.match(panneauDemandes, /Archiver le ticket/);
  assert.match(panneauDemandes, /Restaurer le ticket/);
});

test("les mutations des deux files sont autorisées par le service, jamais par la console", () => {
  // `mgs-vps` vérifie `support.manage` et le diagnostic destructeur avant
  // d'écrire ; la console ne fait que relayer le PATCH.
  const patch = routeAdmin.slice(routeAdmin.indexOf("export async function PATCH"));
  assert.match(patch, /requirePlatformPermission\(request, "dashboard\.view"\)/);
  assert.match(patch, /proxyAdmin\(request, \{ chemin: "\/v1\/admin" \}\)/);
  assert.doesNotMatch(patch, /permissionMutation|roleAutorisePermission|exigerReauthentification|exigerCodePersonnel/);
  // Les rôles sans support.manage refusent l'écriture sur les deux files.
  for (const role of ["developer", "accounting", "read_only"]) {
    assert.equal(roleAutorisePermission(role, "support.manage"), false);
  }
  for (const role of ["owner", "administrator", "support"]) {
    assert.equal(roleAutorisePermission(role, "support.manage"), true);
  }
  // La lecture des deux files est `support.view`, donc lisible en lecture seule.
  assert.equal(roleAutorisePermission("read_only", "support.view"), true);
});

test("le journal des deux files est ecrit, mais jamais avec les coordonnees du demandeur", () => {
  assert.deepEqual(
    instantaneAuditDemande({
      name: "Identite confidentielle",
      email: "client@example.test",
      phone: "+22670000000",
      message: "Contenu prive",
      status: "contacte",
      archived_at: "2026-11-16T00:00:00.000Z",
    }),
    { status: "contacte", archived_at: "2026-11-16T00:00:00.000Z" },
  );
  // Le journal est écrit par `mgs-vps`, avec le même instantané minimal. La
  // console ne reçoit plus les coordonnées pour les recopier dans un journal.
  assert.doesNotMatch(routeAdmin, /instantaneAuditDemande|journaliserAction|email: demande\.email/);
});

test("les demandes ne creent pas de lien d'espaces : le transfert exige un espace agence explicite et actif", () => {
  // Le transfert lead -> agence est le seul geste qui rattache une demande a
  // un espace : il passe par l'operateur, jamais par la base toute seule.
  assert.match(routeConversion, /requirePlatformPermission\(request, "agency\.manage"\)/);
  // Le transfert est une transaction de `mgs-vps` : la console ne peut plus
  // appeler la RPC Supabase ni rattacher la demande elle-meme.
  assert.match(routeConversion, /chemin: "\/v1\/admin\/leads\/convert"/);
  assert.doesNotMatch(routeConversion, /rpc\(|23514|supabase/i);
  // L'historique garde la preuve que la base n'acceptait qu'un espace ACTIF.
  assert.match(migrationTransfert, /where id = p_tenant_id and status = 'active'/);
  assert.match(migrationTransfert, /grant execute on function public\.transferer_lead_vers_agence\(uuid, uuid, text\) to service_role/);
  // Le suivi agence reste borne par le service : `mgs-vps` verifie la
  // permission et la portee avant de lire. La console ne peut plus elargir la
  // file avec un filtre qu'elle aurait oublie de transmettre.
  assert.match(routeAgencyRequests, /proxyAdmin\(request, \{/);
  assert.match(routeAgencyRequests, /chemin: "\/v1\/admin\/agency\/requests"/);
  assert.doesNotMatch(routeAgencyRequests, /agent\.portee|\.in\("tenant_id"/);
});

test("les quatre etats sont rendus par les deux files", () => {
  // Chargement (rang de squelette dedie), vide, erreur avec relance, donnees.
  assert.match(panneauDemandes, /Chargement des demandes de devis/);
  assert.match(panneauDemandes, /Chargement des tickets/);
  assert.match(panneauDemandes, /erreurDevis \? \(/);
  assert.match(panneauDemandes, /erreurTickets \? \(/);
  assert.match(panneauDemandes, /Réessayer la lecture/);
  assert.match(panneauDemandes, /Aucune demande de devis\./);
  assert.match(panneauDemandes, /Aucun ticket client\./);
  assert.match(panneauDemandes, /devisAffiches\.map\(\(devis\) =>/);
  assert.match(panneauDemandes, /ticketsAffiches\.map\(\(ticket\) =>/);
});

test("les deux files portent une recherche et des filtres qui interrogent le serveur", () => {
  // Une recherche par file, differee par le champ (300 ms), jamais envoyee
  // avant de se poser.
  assert.match(panneauDemandes, /libelle="Rechercher dans la file des devis"/);
  assert.match(panneauDemandes, /libelle="Rechercher dans la file des tickets"/);
  // Les filtres de statut, priorite et responsable sont bornes aux valeurs
  // du serveur, pas inventes localement.
  assert.match(panneauDemandes, /onChange=\{\(valeur\) => onFiltresDevis\(\{ q: bornerRecherche\(valeur\) \}\)\}/);
  assert.match(panneauDemandes, /onChange=\{\(valeur\) => onFiltresTickets\(\{ q: bornerRecherche\(valeur\) \}\)\}/);
  assert.match(panneauDemandes, /value=\{filtresDevis\.statut\}/);
  assert.match(panneauDemandes, /value=\{filtresTickets\.statut\}/);
  assert.match(panneauDemandes, /value=\{filtresTickets\.priorite\}/);
  assert.match(panneauDemandes, /value=\{filtresTickets\.attribution\}/);
  // La suppression exige de taper l'identifiant ou le nom exact, dans chaque file.
  const saisies = panneauDemandes.split("saisieRequise: {").length - 1;
  assert.equal(saisies, 2);
  assert.match(panneauDemandes, /Saisissez le nom exact du demandeur/);
  assert.match(panneauDemandes, /Saisissez les 6 derniers caractères de l’identifiant du ticket/);
});

test("la recherche globale epingle la fiche exacte sans la laisser filtrer dehors", () => {
  const donnees = readFileSync(new URL("../components/admin/donnees.ts", import.meta.url), "utf8");
  assert.match(donnees, /parametres\.set\("leads_id", selection\.id\)/);
  assert.match(donnees, /parametres\.set\("tickets_id", selection\.id\)/);
  assert.match(donnees, /parametres\.delete\("tickets_responsable"\)/);
  assert.match(donnees, /parametres\.delete\("leads_statut"\)/);
});
