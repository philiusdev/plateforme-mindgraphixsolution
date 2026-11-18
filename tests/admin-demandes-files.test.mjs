import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { instantaneAuditDemande } from "../lib/admin-ticket-policy.ts";
import { roleAutorisePermission } from "../lib/permissions-administration.ts";
import { FILTRES_DEMANDES_DEFAUT } from "../components/admin/contrat.ts";
import { bornerPage, construireParametres } from "../components/admin/donnees.ts";

const routeAdmin = readFileSync(new URL("../app/api/admin/route.ts", import.meta.url), "utf8");
const tableauDeBord = readFileSync(new URL("../components/admin-dashboard.tsx", import.meta.url), "utf8");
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

test("la pagination des files est bornee cote serveur avant tout compte", () => {
  const bornes = routeAdmin.slice(
    routeAdmin.indexOf("const paginationDemandes"),
    routeAdmin.indexOf("type FiltresSites"),
  );
  assert.match(bornes, /leads_page: z\.coerce\.number\(\)\.int\(\)\.min\(1\)\.max\(PAGE_MAX\)/);
  assert.match(bornes, /leads_taille: z\.coerce\.number\(\)\.int\(\)\.min\(1\)\.max\(TAILLE_PAGE_MAX\)/);
  assert.match(bornes, /tickets_page: z\.coerce\.number\(\)\.int\(\)\.min\(1\)\.max\(PAGE_MAX\)/);
  assert.match(bornes, /tickets_taille: z\.coerce\.number\(\)\.int\(\)\.min\(1\)\.max\(TAILLE_PAGE_MAX\)/);
  assert.match(bornes, /leads_statut: z\.enum\(STATUTS_DEVIS/);
  assert.match(bornes, /tickets_priorite: z\.enum\(PRIORITES_TICKET/);
  assert.match(bornes, /tickets_responsable: responsableTicket\.optional\(\)/);
  assert.match(routeAdmin, /const TAILLE_PAGE_MAX = 100;/);
  assert.match(routeAdmin, /const PAGE_MAX = 10_000;/);
});

test("l'ecran ramene a la borne une page de file hors des bornes", () => {
  assert.match(tableauDeBord, /filesARelire/);
  assert.match(tableauDeBord, /bornerPage\(pagination\.page, pagination\.pages\)/);
});

test("les deux files lisent leurs filtres cote serveur, avant de paginer", () => {
  const lectureDevis = routeAdmin.slice(
    routeAdmin.indexOf("async function lireLeads"),
    routeAdmin.indexOf("type LigneTicket"),
  );
  const lectureTickets = routeAdmin.slice(
    routeAdmin.indexOf("async function lireTickets"),
    routeAdmin.indexOf("/** Les dernieres annonces"),
  );
  // Devis : recherche sur nom, coordonnees et contenu ; statut sur la colonne.
  assert.match(lectureDevis, /if \(filtres\.leads_q\) \{/);
  assert.match(lectureDevis, /name\.ilike\.\$\{motif\},email\.ilike\.\$\{motif\},phone\.ilike\.\$\{motif\},message\.ilike\.\$\{motif\}/);
  assert.match(lectureDevis, /if \(filtres\.leads_statut\) requete = requete\.eq\("status", filtres\.leads_statut\)/);
  assert.match(lectureDevis, /\.from\("leads"\)\s*\n\s*\.select\("id,name/);
  // Tickets : recherche sur le sujet, le message et les coordonnees ; statut,
  // priorite et responsable sur leurs colonnes.
  assert.match(lectureTickets, /if \(filtres\.tickets_q\) \{/);
  assert.match(lectureTickets, /subject\.ilike\.\$\{motif\},message\.ilike\.\$\{motif\},requester_name\.ilike\.\$\{motif\},requester_email\.ilike\.\$\{motif\}/);
  assert.match(lectureTickets, /if \(filtres\.tickets_statut\) requete = requete\.eq\("status", filtres\.tickets_statut\)/);
  assert.match(lectureTickets, /if \(filtres\.tickets_priorite\) requete = requete\.eq\("priority", filtres\.tickets_priorite\)/);
  assert.match(lectureTickets, /requete = requete\.is\("assigned_to", null\)/);
  assert.match(lectureTickets, /requete = requete\.eq\("assigned_to", filtres\.tickets_responsable\)/);
  // Le total exact accompagne les deux files, jamais une longueur de tableau.
  assert.match(lectureDevis, /count: "exact"/);
  assert.match(lectureTickets, /count: "exact"/);
  // Les parametres sont transmis au GET avec les autres filtres de section.
  const transmission = routeAdmin.slice(
    routeAdmin.indexOf("const filtresDemandes = paginationDemandes.safeParse"),
    routeAdmin.indexOf("const filtresFacturation", routeAdmin.indexOf("const filtresDemandes")),
  );
  assert.match(transmission, /leads_q: parametre\(url, "leads_q"\)/);
  assert.match(transmission, /leads_statut: parametre\(url, "leads_statut"\)/);
  assert.match(transmission, /tickets_q: parametre\(url, "tickets_q"\)/);
  assert.match(transmission, /tickets_statut: parametre\(url, "tickets_statut"\)/);
  assert.match(transmission, /tickets_priorite: parametre\(url, "tickets_priorite"\)/);
  assert.match(transmission, /tickets_responsable: parametre\(url, "tickets_responsable"\)/);
});

test("un element archive est exclu de la file active par defaut et se restaure intact", () => {
  const lectureDevis = routeAdmin.slice(
    routeAdmin.indexOf("async function lireLeads"),
    routeAdmin.indexOf("type LigneTicket"),
  );
  const lectureTickets = routeAdmin.slice(
    routeAdmin.indexOf("async function lireTickets"),
    routeAdmin.indexOf("/** Les dernieres annonces"),
  );
  // Chaque file exclut `archived_at is null` par defaut et ne montre les
  // archives que sur demande explicite.
  for (const lecture of [lectureDevis, lectureTickets]) {
    assert.match(lecture, /=== "actifs"\) requete = requete\.is\("archived_at", null\)/);
    assert.match(lecture, /=== "archives"\) requete = requete\.not\("archived_at", "is", null\)/);
  }
  // Archiver ne reecrit que `archived_at` : statut, priorite, attribution,
  // message et sujet restent identiques. Restaurer repose NULL, la ligne
  // revient telle quelle dans la file active.
  assert.match(routeAdmin, /cleanValues\.archived_at = demandeArchivage \? new Date\(\)\.toISOString\(\) : null/);
  const restauration = routeAdmin.slice(routeAdmin.indexOf("const demandeArchivage"));
  assert.match(restauration, /delete cleanValues\.archived;/);
  // L'ecran propose les deux gestes distinctement, dans chaque file.
  assert.match(panneauDemandes, /Archiver la demande/);
  assert.match(panneauDemandes, /Restaurer la demande/);
  assert.match(panneauDemandes, /Archiver le ticket/);
  assert.match(panneauDemandes, /Restaurer le ticket/);
});

test("les mutations des deux files exigent support.manage, jamais moins", () => {
  // Aucun chemin de mutation lead/ticket n'est atteignable sans support.manage :
  // la porte unique est `permissionMutation`, verifiee avant toute ecriture.
  assert.match(routeAdmin, /if \(kind === "lead" \|\| kind === "ticket"\) return "support\.manage";/);
  const patch = routeAdmin.slice(routeAdmin.indexOf("export async function PATCH"));
  // Rupture assumee (objectif 2026-11) : une moderation courante n'exige
  // plus le code personnel — seule une mutation destructrice (diagnostic
  // partage) passe encore par la confirmation. La branche DELETE
  // (retrait d'un administrateur) la garde, d'ou le match sur
  // exigerReauthentification.
  assert.match(patch, /requirePlatformPermission\(request, "dashboard\.view"\)/);
  assert.match(patch, /permissionMutation\(payload\.kind\)/);
  assert.match(patch, /roleAutorisePermission\(authorization\.role, permission\)/);
  assert.doesNotMatch(patch, /exigerCodePersonnel/);
  assert.match(patch, /exigerReauthentification/);
  const suppression = routeAdmin.slice(routeAdmin.indexOf("export async function DELETE"));
  assert.match(suppression, /requirePlatformPermission\(request, "dashboard\.view"\)/);
  assert.match(suppression, /permissionMutation\(kind\)/);
  assert.match(suppression, /exigerReauthentification/);
  // Les rôles sans support.manage refusent l'ecriture sur les deux files.
  for (const role of ["developer", "accounting", "read_only"]) {
    assert.equal(roleAutorisePermission(role, "support.manage"), false);
  }
  for (const role of ["owner", "administrator", "support"]) {
    assert.equal(roleAutorisePermission(role, "support.manage"), true);
  }
  // La lecture des deux files est `support.view`, donc lisible en lecture seule.
  assert.match(routeAdmin, /leads: "support\.view",/);
  assert.match(routeAdmin, /tickets: "support\.view",/);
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
  // Le registre cite l'instantane minimal pour les deux files, pas la ligne brute.
  assert.match(routeAdmin, /kind === "lead"\s*\n\s*\? instantaneAuditDemande\(avant\)/);
  assert.match(routeAdmin, /kind === "lead"\s*\n\s*\? instantaneAuditDemande\(apres\)/);
  assert.match(routeAdmin, /kind === "lead" && supprime\?\.\[0\][\s\S]{0,120}?instantaneAuditDemande\(supprime\[0\]\)/);
});

test("les demandes ne creent pas de lien d'espaces : le transfert exige un espace agence explicite et actif", () => {
  // Le transfert lead -> agence est le seul geste qui rattache une demande a
  // un espace : il passe par l'operateur, jamais par la base toute seule.
  assert.match(routeConversion, /requirePlatformPermission\(request, "agency\.manage"\)/);
  assert.match(routeConversion, /rpc\("transferer_lead_vers_agence"/);
  // Le transfert exige un espace ACTIF, et uniquement via le service ; sans
  // espace actif, la base refuse la creation (23514) et la route repond 409.
  assert.match(migrationTransfert, /where id = p_tenant_id and status = 'active'/);
  assert.match(migrationTransfert, /grant execute on function public\.transferer_lead_vers_agence\(uuid, uuid, text\) to service_role/);
  assert.match(routeConversion, /23514/);
  // Le suivi agence reste borne a la portee de l'agent : un espace pilote par
  // un autre ne remonte jamais dans sa file.
  assert.match(routeAgencyRequests, /agent\.portee/);
  assert.match(routeAgencyRequests, /requete\.in\("tenant_id", agent\.portee\)/);
  // Et le transfert echoue explicitement si l'espace n'est pas exploitable.
  assert.match(routeConversion, /L’espace choisi est introuvable ou inactif\./);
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
