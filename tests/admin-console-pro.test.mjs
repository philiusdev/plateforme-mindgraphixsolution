import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  corpsMiseAJourOpenRouter,
  deriverEtatBarreSante,
  detailEquipeVercel,
  detailOrganisationGithub,
  erreurFournisseur,
  etatFournisseur,
  etatOpenRouter,
  formaterOctets,
  formaterUptime,
  ligneCompteFournisseur,
  ligneSourceFournisseur,
  lireReponseOpenRouter,
  masqueOpenRouter,
  modeleOpenRouter,
  nombreOuNonRenseigne,
  pourcentage,
  tonEtatTache,
  tronquerTexte,
} from "../components/admin/console-pro.ts";
import { estToucheSante } from "../components/admin/clavier.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

/* ========================================================================= *
 * BARRE DE SANTE GLOBALE
 * ========================================================================= */

test("barre de sante : statut seul, sans suffixe compteur ; hs est indisponible", () => {
  assert.deepEqual(deriverEtatBarreSante({ status: "ok", sites: { injoignables: 0 } }), {
    ton: "vert",
    libelle: "Opérationnel",
  });
  // Le nombre de sites injoignables vit sur le badge de navigation, jamais
  // en suffixe de la pilule : degrade reste « Dégradé » quel que soit le total.
  assert.deepEqual(deriverEtatBarreSante({ status: "degrade", sites: { injoignables: 3 } }), {
    ton: "orange",
    libelle: "Dégradé",
  });
  assert.equal(
    deriverEtatBarreSante({ status: "degrade", sites: { injoignables: 1 } }).libelle,
    "Dégradé",
  );
  assert.equal(deriverEtatBarreSante({ status: "degrade", sites: null }).libelle, "Dégradé");
  assert.deepEqual(deriverEtatBarreSante({ status: "hs" }), {
    ton: "rouge",
    libelle: "Indisponible",
  });
});

test("pilule sante : sans boite permanente, libelle masque a <= 900 px", () => {
  const styles = lire("../components/admin/barre-sante-globale.module.css");
  assert.match(styles, /\.barre\s*\{[^}]*border:\s*1px solid transparent[^}]*background:\s*transparent/s);
  assert.match(styles, /\.barre:hover\s*\{[^}]*background:\s*var\(--surface-3\)/s);
  assert.match(styles, /@media \(max-width: 900px\) \{[\s\S]*?\.libelle\s*\{\s*display:\s*none/s);
});

test("barre de sante : une reponse illisible ou inconnue n'est jamais operationnelle", () => {
  for (const corps of [null, undefined, "ok", 42, {}, { status: "inconnu" }, { status: 200 }]) {
    const etat = deriverEtatBarreSante(corps);
    assert.equal(etat.ton, "rouge");
    assert.equal(etat.libelle, "Indisponible");
  }
});

test("barre de sante : un seul intervalle de 60 s, pause quand l'onglet est cache", () => {
  const barre = lire("../components/admin/barre-sante-globale.tsx");
  assert.match(barre, /INTERVALLE_SANTE_GLOBALE_MS = 60_000/);
  assert.equal((barre.match(/setInterval/g) ?? []).length, 1);
  assert.match(barre, /clearInterval\(intervalle\)/);
  assert.match(barre, /document\.visibilityState === "visible"/);
  assert.match(barre, /fetch\("\/api\/health"/);
  assert.match(barre, /aria-live="polite"/);
  assert.match(barre, /<button/);
  assert.match(barre, /onClick=\{onOuvrirSante\}/);
});

test("barre de sante : montee dans l'entete du tableau de bord", () => {
  const tableauBord = lire("../components/admin-dashboard.tsx");
  const entete = tableauBord.slice(
    tableauBord.indexOf('className={styles.accountActions}'),
    tableauBord.indexOf("</header>"),
  );
  assert.match(entete, /<BarreSanteGlobale onOuvrirSante=\{ouvrirSante\} \/>/);
});

/* ========================================================================= *
 * ROUTES RELAIS
 * ========================================================================= */

test("relais sessions : GET et DELETE gardes par security.view vers les chemins du contrat", () => {
  const liste = lire("../app/api/admin/securite/sessions/route.ts");
  assert.match(liste, /requirePlatformPermission\(request, "security\.view"\)/);
  assert.match(liste, /proxyAdmin\(request, \{/);
  assert.match(liste, /chemin: "\/v1\/admin\/securite\/sessions"/);

  const revoke = lire("../app/api/admin/securite/sessions/[id]/route.ts");
  assert.match(revoke, /export async function DELETE/);
  assert.match(revoke, /requirePlatformPermission\(request, "security\.view"\)/);
  assert.match(revoke, /encodeURIComponent\(id\)/);
  assert.match(revoke, /\/v1\/admin\/securite\/sessions\/\$\{encodeURIComponent\(id\)\}/);
  // Revocation tierce = geste destructif : le relais exige aussi le code
  // personnel (step-up), apres la permission, avant tout relais.
  assert.match(revoke, /import \{ exigerReauthentification \} from "@\/lib\/admin-step-up-http";/);
  assert.match(revoke, /await exigerReauthentification\(request, authorization\.email\)/);
  const permission = revoke.indexOf('requirePlatformPermission(request, "security.view")');
  const reauth = revoke.indexOf("await exigerReauthentification(request, authorization.email)");
  const relais = revoke.indexOf("proxyAdmin(request");
  assert.ok(permission > -1 && reauth > permission && relais > reauth);
});

test("relais jobs et systeme : permissions du contrat, lecture seule", () => {
  const jobs = lire("../app/api/admin/jobs/route.ts");
  assert.match(jobs, /requirePlatformPermission\(request, "development\.view"\)/);
  assert.match(jobs, /chemin: "\/v1\/admin\/jobs"/);
  assert.doesNotMatch(jobs, /export async function (POST|PUT|PATCH|DELETE)/);

  const systeme = lire("../app/api/admin/systeme/route.ts");
  assert.match(systeme, /requirePlatformPermission\(request, "security\.view"\)/);
  assert.match(systeme, /chemin: "\/v1\/admin\/systeme"/);
  assert.doesNotMatch(systeme, /export async function (POST|PUT|PATCH|DELETE)/);
});

/* ========================================================================= *
 * VUE SESSIONS
 * ========================================================================= */

test("sessions : revocation confirmee en rouge, session actuelle protegee des le bouton", () => {
  const vue = lire("../components/admin/vue-sessions.tsx");
  assert.match(vue, /confirmer\(\{/);
  assert.match(vue, /ton: "rouge"/);
  assert.match(vue, /libelleConfirmer: "Révoquer la session"/);
  assert.match(vue, /method: "DELETE"/);
  assert.match(vue, /\/api\/admin\/securite\/sessions\/\$\{encodeURIComponent\(session\.id\)\}/);
  // Auto-session : desactivee dans le rendu ET refusee par le garde de `revoquer`.
  assert.match(vue, /session\.actuelle \|\| !confirmer/);
  assert.match(vue, /if \(!confirmer \|\| session\.actuelle\) return;/);
  assert.match(vue, /Impossible sur votre session actuelle/);
  assert.match(vue, /Cette session/);
});

test("sessions : revocation par fetchAvecReauthentification, annulation du dialogue silencieuse, aucun fetch nu", () => {
  const vue = lire("../components/admin/vue-sessions.tsx");
  assert.match(vue, /import \{ estAnnulationStepUp, fetchAvecReauthentification \} from "\.\/reauthentification";/);
  assert.match(vue, /fetchAvecReauthentification\(\s*`\/api\/admin\/securite\/sessions\/\$\{encodeURIComponent\(session\.id\)\}`/);
  assert.match(vue, /method: "DELETE"/);
  // Echap ou voile dans le dialogue 428 du centre : rien n'a ete revoque,
  // rien ne s'affiche (meme patron que les autres gestes sensibles).
  assert.match(vue, /if \(estAnnulationStepUp\(reponse\)\) return;/);
  assert.doesNotMatch(vue, /await fetch\(\s*`\/api\/admin\/securite\/sessions\/\$\{encodeURIComponent\(session\.id\)\}`/);
});

test("sessions : erreurs du serveur affichees telles quelles, dates relatives avec titre absolu", () => {
  const vue = lire("../components/admin/vue-sessions.tsx");
  assert.match(vue, /messageErreurServeur\(corps/);
  assert.match(vue, /typeof erreur === "string" && erreur\.trim\(\)\) return erreur;/);
  assert.match(vue, /<Horodatage valeur=\{session\.cree_le\} \/>/);
  assert.match(vue, /tronquerTexte\(session\.user_agent, 48\)/);
  assert.match(vue, /title=\{valeurTexte\(session\.user_agent\)\}/);
});

test("securite : la vue sessions est montee et recoit la confirmation du tableau de bord", () => {
  const securite = lire("../components/admin-securite.tsx");
  assert.match(securite, /<VueSessions confirmer=\{confirmer\} relecture=\{relecture\} \/>/);
  const tableauBord = lire("../components/admin-dashboard.tsx");
  assert.match(tableauBord, /<AdminSecurite[\s\S]{0,300}confirmer=\{demander\}/);
});

/* ========================================================================= *
 * VUES TACHES ET SYSTEME
 * ========================================================================= */

test("taches : lecture seule, avertissements affiches, erreur tronquee telle quelle", () => {
  const vue = lire("../components/admin/vue-taches-systeme.tsx");
  assert.match(vue, /fetch\("\/api\/admin\/jobs"/);
  assert.match(vue, /fetch\("\/api\/admin\/systeme"/);
  assert.match(vue, /<Avertissements valeurs=\{donnees\?\.\avertissements\} \/>/g);
  assert.match(vue, /tronquerTexte\(tache\.erreur, 120\)/);
  assert.match(vue, /title=\{valeurTexte\(tache\.erreur\)\}/);
  // Aucun bouton de relance invente : le contrat ne porte aucune action.
  assert.doesNotMatch(vue, /Relancer|relance.*<Bouton|POST/);
});

test("taches et systeme vivent en developpement, systeme garde par security.view cote ecran", () => {
  const dev = lire("../components/admin/panneau-developpement.tsx");
  assert.match(dev, /<VueTaches \/>/);
  assert.match(dev, /canViewSysteme \? \(/);
  // Lot coherence-parcours (G10) : VueSysteme recoit en plus l'ouverture des Comptes fournisseurs depuis une erreur fournisseur.
  assert.match(dev, /<VueSysteme[\s\S]{0,400}peutGererOpenRouter=\{canManageOpenRouter\}[\s\S]{0,200}confirmer=\{confirmer\}/);
  const tableauBord = lire("../components/admin-dashboard.tsx");
  assert.match(tableauBord, /canViewSysteme=\{roleAutorisePermission\(role, "security\.view"\)\}/);
});

test("degradation sans champs : les helpers disent « Non renseigné », jamais un zero invente", () => {
  assert.equal(nombreOuNonRenseigne(null), "Non renseigné");
  assert.equal(nombreOuNonRenseigne(undefined), "Non renseigné");
  assert.equal(nombreOuNonRenseigne(0), "0");
  assert.equal(formaterOctets(null), "Non renseigné");
  assert.equal(formaterOctets(-1), "Non renseigné");
  assert.equal(formaterOctets(0), "0 o");
  assert.equal(formaterUptime(null), "Non renseigné");
  assert.equal(pourcentage(null, 100), null);
  assert.equal(pourcentage(50, null), null);
  assert.equal(pourcentage(50, 0), null);
  assert.equal(pourcentage(150, 100), 100);
  assert.equal(pourcentage(25, 100), 25);
  assert.equal(tronquerTexte(null, 10), "Non renseigné");
  assert.equal(tronquerTexte("court", 10), "court");
  assert.equal(tronquerTexte("0123456789ABC", 10), "0123456789…");
});

test("taches : le ton d'un etat suit son libelle brut, sans le traduire", () => {
  assert.equal(tonEtatTache("failed"), "rouge");
  assert.equal(tonEtatTache("completed"), "vert");
  assert.equal(tonEtatTache("running"), "bleu");
  assert.equal(tonEtatTache("pending"), "orange");
  assert.equal(tonEtatTache("quelque_chose"), "neutre");
  assert.equal(tonEtatTache(null), "neutre");
});

test("systeme : jauges seulement avec mesure, uptime humain, coeurs optionnels defensifs", () => {
  const vue = lire("../components/admin/vue-taches-systeme.tsx");
  assert.match(vue, /role="progressbar"/);
  assert.match(vue, /pct !== null \? \(/);
  assert.match(vue, /formaterUptime\(donnees\.uptime_sec\)/);
  assert.match(vue, /typeof donnees\.coeurs === "number"/);
  assert.match(vue, /charge_moyenne/);
});

/* ========================================================================= *
 * CONNEXIONS FOURNISSEURS (diagnostic de /v1/admin/systeme)
 * ========================================================================= */

test("fournisseurs : badge vert seulement si acces confirme, orange sinon", () => {
  assert.deepEqual(etatFournisseur({ acces: true }), {
    ton: "vert",
    libelle: "Connecté",
  });
  for (const fournisseur of [
    { acces: false },
    { acces: null },
    { acces: undefined },
    {},
    null,
    undefined,
  ]) {
    assert.deepEqual(etatFournisseur(fournisseur), {
      ton: "orange",
      libelle: "À vérifier",
    });
  }
});

test("fournisseurs : le compte ne s'affiche que s'il est present", () => {
  assert.equal(ligneCompteFournisseur("compte-mgs"), "Compte : compte-mgs");
  assert.equal(ligneCompteFournisseur(null), null);
  assert.equal(ligneCompteFournisseur(undefined), null);
  assert.equal(ligneCompteFournisseur(""), null);
  assert.equal(ligneCompteFournisseur("   "), null);
});

test("fournisseurs : source du jeton, les quatre sources du contrat ont leur libelle stable", () => {
  assert.equal(
    ligneSourceFournisseur({ source: "plateforme" }),
    "Source du jeton : Jeton plateforme",
  );
  assert.equal(
    ligneSourceFournisseur({ source: "compte_unique" }),
    "Source du jeton : Compte unique de la plateforme",
  );
  assert.equal(
    ligneSourceFournisseur({ source: "compte_personnel" }),
    "Source du jeton : Compte du site",
  );
  assert.equal(
    ligneSourceFournisseur({ source: "aucune" }),
    "Source du jeton : Aucune source configurée",
  );
});

test("fournisseurs : source absente ou inconnue, repli neutre sans libelle invente", () => {
  for (const fournisseur of [
    {},
    { source: null },
    { source: undefined },
    { source: "" },
    { source: "inconnue" },
    { source: "PLATEFORME" },
    { source: 42 },
    { source: true },
    null,
    undefined,
    "plateforme",
  ]) {
    assert.equal(ligneSourceFournisseur(fournisseur), null);
  }
});

test("fournisseurs : equipe Vercel configuree, accessibilite seulement si booleen present", () => {
  assert.equal(
    detailEquipeVercel({ equipe_configuree: "equipe-1", equipe_accessible: true }),
    "Équipe configurée : equipe-1 · accessible",
  );
  assert.equal(
    detailEquipeVercel({ equipe_configuree: "equipe-1", equipe_accessible: false }),
    "Équipe configurée : equipe-1 · non accessible",
  );
  // Sans booleen, aucune accessibilite inventee : le nom seul est dit.
  assert.equal(
    detailEquipeVercel({ equipe_configuree: "equipe-1", equipe_accessible: null }),
    "Équipe configurée : equipe-1",
  );
  assert.equal(detailEquipeVercel({ equipe_configuree: "equipe-1" }), "Équipe configurée : equipe-1");
  // Sans equipe configuree, jamais « accessible » pour une equipe inconnue.
  assert.equal(
    detailEquipeVercel({ equipe_configuree: null, equipe_accessible: true }),
    "Équipe configurée : Non renseignée",
  );
  assert.equal(detailEquipeVercel({}), "Équipe configurée : Non renseignée");
  assert.equal(detailEquipeVercel(null), "Équipe configurée : Non renseignée");
  assert.equal(detailEquipeVercel(undefined), "Équipe configurée : Non renseignée");
});

test("fournisseurs : organisation GitHub configuree, coherence seulement si booleen present", () => {
  assert.equal(
    detailOrganisationGithub({
      organisation_configuree: "org-1",
      organisation_coherente: true,
    }),
    "Organisation : org-1 · cohérente",
  );
  assert.equal(
    detailOrganisationGithub({
      organisation_configuree: "org-1",
      organisation_coherente: false,
    }),
    "Organisation : org-1 · différente du jeton",
  );
  assert.equal(
    detailOrganisationGithub({
      organisation_configuree: "org-1",
      organisation_coherente: null,
    }),
    "Organisation : org-1",
  );
  assert.equal(
    detailOrganisationGithub({
      organisation_configuree: null,
      organisation_coherente: true,
    }),
    "Organisation : Non renseignée",
  );
  assert.equal(detailOrganisationGithub({}), "Organisation : Non renseignée");
  assert.equal(detailOrganisationGithub(null), "Organisation : Non renseignée");
  assert.equal(detailOrganisationGithub(undefined), "Organisation : Non renseignée");
});

test("fournisseurs : l'erreur du backend est affichee telle quelle, seulement sans acces confirme", () => {
  const message = "Jeton Vercel invalide ou expire : regenerez le jeton du compte connecte.";
  assert.equal(erreurFournisseur({ acces: false, erreur: message }), message);
  // Acces confirme : aucune erreur affichee, meme si le champ trainait.
  assert.equal(erreurFournisseur({ acces: true, erreur: message }), null);
  // Sans message serveur, rien n'est reformule ni invente.
  assert.equal(erreurFournisseur({ acces: false, erreur: null }), null);
  assert.equal(erreurFournisseur({ acces: false, erreur: "   " }), null);
  assert.equal(erreurFournisseur({ acces: false }), null);
  assert.equal(erreurFournisseur(null), null);
  assert.equal(erreurFournisseur(undefined), null);
});

test("fournisseurs : la section Connexions fournisseurs vit dans VueSysteme, sans nouveau polling", () => {
  const vue = lire("../components/admin/vue-taches-systeme.tsx");
  const debut = vue.indexOf("export function VueSysteme(");
  const blocSysteme = vue.slice(debut);
  // Lot coherence-parcours (G10) : la prop d'ouverture des comptes s'ajoute a la lecture des fournisseurs, sans nouveau polling.
  assert.match(blocSysteme, /<ConnexionsFournisseurs[\s\S]{0,200}fournisseurs=\{donnees\.fournisseurs\}/);
  assert.match(blocSysteme, /fetch\("\/api\/admin\/systeme"/);
  assert.doesNotMatch(blocSysteme, /setInterval/);
  // L'erreur globale de chargement prime : comportement inchange en amont de la section.
  assert.match(blocSysteme, /Les mesures système sont momentanément indisponibles\./);

  assert.match(vue, /Connexions fournisseurs/);
  assert.match(vue, /Fournisseurs : \{nonRenseigneAccorde\("Fournisseurs"\)\}/);
  assert.match(vue, /nom="Vercel"/);
  assert.match(vue, /nom="GitHub"/);
  assert.match(vue, /<GrilleCartes>/);
  assert.match(vue, /<CarteConsole/);
  assert.match(vue, /etatFournisseur\(fournisseur\)/);
  assert.match(vue, /ligneCompteFournisseur\(fournisseur\?\.compte\)/);
  assert.match(vue, /ligneSourceFournisseur\(fournisseur\)/);
  // Source rendue seulement si le helper la nomme, juste apres le compte :
  // absent ou inconnu garde l'affichage actuel, sans aucun branchement
  // sur un champ de jeton invente (la reponse n'en contient aucun).
  assert.match(
    vue,
    /const source = ligneSourceFournisseur\(fournisseur\);[\s\S]{0,800}\{source \? <p className=\{styles\.fournisseurDetail\}>\{source\}<\/p> : null\}/,
  );
  const positionCompte = vue.indexOf("{compte ? <p");
  const positionSource = vue.indexOf("{source ? <p");
  const positionDetail = vue.indexOf("<p className={styles.fournisseurDetail}>{detail}</p>");
  assert.ok(positionCompte > -1 && positionSource > positionCompte && positionDetail > positionSource);
  assert.doesNotMatch(vue, /fournisseur\?\.(jeton|token|secret)/i);
  assert.match(vue, /detailEquipeVercel\(vercel\)/);
  assert.match(vue, /detailOrganisationGithub\(github\)/);
  // L'erreur serveur est rendue telle quelle, jamais tronquee ni reformulee ici.
  assert.match(vue, /erreurFournisseur\(fournisseur\)/);
  assert.match(vue, /\{erreur\}/);
  assert.doesNotMatch(vue, /tronquerTexte\(erreur/);
});

test("fournisseurs : le type de reponse systeme porte le contrat optionnel sans casser l'existant", () => {
  const pro = lire("../components/admin/console-pro.ts");
  assert.match(pro, /fournisseurs\?: FournisseursSysteme \| null;/);
  assert.match(pro, /vercel\?: FournisseurVercelSysteme \| null;/);
  assert.match(pro, /github\?: FournisseurGithubSysteme \| null;/);
  assert.match(pro, /equipe_configuree\?: string \| null;/);
  assert.match(pro, /equipe_accessible\?: boolean \| null;/);
  assert.match(pro, /organisation_configuree\?: string \| null;/);
  assert.match(pro, /organisation_coherente\?: boolean \| null;/);
  assert.match(pro, /acces\?: boolean \| null;/);
  assert.match(pro, /compte\?: string \| null;/);
  // Source additive du contrat : optionnelle sur les deux fournisseurs,
  // jamais requise d'un ancien backend qui ne la renvoie pas.
  assert.match(
    pro,
    /export type SourceFournisseurSysteme =\s*\| "plateforme"\s*\| "compte_unique"\s*\| "compte_personnel"\s*\| "aucune";/,
  );
  assert.equal((pro.match(/source\?: SourceFournisseurSysteme \| null;/g) ?? []).length, 2);
});

/* ========================================================================= *
 * REGLAGE OPENROUTER (assistant IA de l'editeur, proprietaire seul)
 * ========================================================================= */

test("openrouter : le relais garde security.view en lecture et platform_admins.manage en gestion", () => {
  const relais = lire("../app/api/admin/systeme/openrouter/route.ts");
  assert.match(relais, /export async function GET/);
  assert.match(relais, /requirePlatformPermission\(request, "security\.view"\)/);
  assert.match(relais, /export async function PUT/);
  assert.match(relais, /export async function DELETE/);
  assert.equal(
    (relais.match(/requirePlatformPermission\(request, "platform_admins\.manage"\)/g) ?? []).length,
    2,
  );
  assert.equal(
    (relais.match(/chemin: "\/v1\/admin\/systeme\/openrouter"/g) ?? []).length,
    3,
  );
  assert.match(relais, /proxyAdmin\(request, \{/);
  assert.doesNotMatch(relais, /export async function (POST|PATCH)/);
});

test("openrouter : etat par source relue, masque seul affiche, jamais autre chose que l'apercu recu", () => {
  assert.deepEqual(
    etatOpenRouter({ configure: true, apercu: "••••xx12", modele: "modele-1", source: "centre" }),
    { ton: "vert", libelle: "Configurée — clé ••••xx12 (centre)" },
  );
  // Sans masque recu, aucune partie de cle n'est inventee.
  assert.deepEqual(
    etatOpenRouter({ configure: true, apercu: null, modele: "modele-1", source: "centre" }),
    { ton: "vert", libelle: "Configurée (centre)" },
  );
  assert.deepEqual(
    etatOpenRouter({ configure: true, apercu: null, modele: "modele-1", source: "environnement" }),
    { ton: "vert", libelle: "Clé du serveur (environnement)" },
  );
  assert.deepEqual(
    etatOpenRouter({ configure: false, apercu: null, modele: "modele-1", source: "aucune" }),
    { ton: "orange", libelle: "Aucune clé" },
  );
  // Reponse absente ou incoherente : jamais une affirmation inventee.
  for (const reponse of [
    null,
    undefined,
    { configure: true, apercu: null, modele: null, source: "aucune" },
    { configure: false, apercu: null, modele: null, source: "centre" },
    { configure: false, apercu: null, modele: null, source: "environnement" },
  ]) {
    assert.deepEqual(etatOpenRouter(reponse), { ton: "neutre", libelle: "Non renseigné" });
  }
  assert.equal(
    masqueOpenRouter({ configure: true, apercu: "••••ab34", modele: null, source: "centre" }),
    "••••ab34",
  );
  assert.equal(masqueOpenRouter(null), null);
  assert.equal(masqueOpenRouter(undefined), null);
  assert.equal(
    masqueOpenRouter({ configure: true, apercu: "   ", modele: null, source: "centre" }),
    null,
  );
  assert.equal(
    modeleOpenRouter({ configure: true, apercu: null, modele: "modele-1", source: "centre" }),
    "modele-1",
  );
  assert.equal(modeleOpenRouter(null), null);
});

test("openrouter : lecture defensive, une reponse ancienne ou invalide degrade en Non renseigne", () => {
  assert.deepEqual(
    lireReponseOpenRouter({ configure: true, apercu: "••••xx12", modele: "modele-1", source: "centre" }),
    { configure: true, apercu: "••••xx12", modele: "modele-1", source: "centre" },
  );
  assert.deepEqual(
    lireReponseOpenRouter({ configure: false, apercu: null, modele: "", source: "aucune" }),
    { configure: false, apercu: null, modele: null, source: "aucune" },
  );
  for (const corps of [
    null,
    undefined,
    "ok",
    42,
    {},
    { configure: "oui", apercu: null, modele: null, source: "centre" },
    { configure: true, apercu: null, modele: null, source: "inconnue" },
    { configure: true, apercu: 12, modele: null, source: "centre" },
    { configure: true, apercu: null, modele: 12, source: "centre" },
  ]) {
    assert.equal(lireReponseOpenRouter(corps), null);
    assert.equal(etatOpenRouter(lireReponseOpenRouter(corps)).libelle, "Non renseigné");
  }
});

test("openrouter : le corps de mise a jour ne contient que les champs non vides et changes", () => {
  // Cle seule : rotation, aucun modele renvoye.
  assert.deepEqual(
    corpsMiseAJourOpenRouter({ cle: "  cle-tapee-1  ", modele: "modele-1", modeleActuel: "modele-1" }),
    { cle: "cle-tapee-1" },
  );
  // Modele seul different : aucune cle renvoyee.
  assert.deepEqual(
    corpsMiseAJourOpenRouter({ cle: "", modele: "modele-2", modeleActuel: "modele-1" }),
    { modele: "modele-2" },
  );
  // Rien de nouveau : corps vide, l'ecran desactive l'enregistrement.
  assert.deepEqual(
    corpsMiseAJourOpenRouter({ cle: "   ", modele: "modele-1", modeleActuel: "modele-1" }),
    {},
  );
  assert.deepEqual(
    corpsMiseAJourOpenRouter({ cle: "", modele: "", modeleActuel: null }),
    {},
  );
  assert.deepEqual(
    corpsMiseAJourOpenRouter({ cle: "cle-2", modele: "modele-2", modeleActuel: "modele-1" }),
    { cle: "cle-2", modele: "modele-2" },
  );
});

test("openrouter : la carte n'existe que pour le proprietaire, du tableau de bord a la vue", () => {
  const tableauBord = lire("../components/admin-dashboard.tsx");
  assert.match(
    tableauBord,
    /canManageOpenRouter=\{roleAutorisePermission\(role, "platform_admins\.manage"\)\}/,
  );
  const dev = lire("../components/admin/panneau-developpement.tsx");
  assert.match(dev, /canManageOpenRouter\?: boolean;/);
  assert.match(dev, /peutGererOpenRouter=\{canManageOpenRouter\}/);
  const vue = lire("../components/admin/vue-taches-systeme.tsx");
  // Prop fermee par defaut et garde avant tout rendu ou toute lecture reseau.
  assert.match(vue, /peutGererOpenRouter = false/);
  assert.match(vue, /\{peutGererOpenRouter \? \(\s*<CarteOpenRouter/);
  assert.match(vue, /if \(!peutGererOpenRouter\) \{\s*setOpenRouter\(null\);/);
  assert.match(vue, /fetch\("\/api\/admin\/systeme\/openrouter"/);
});

test("openrouter : le champ de cle est un mot de passe jamais pre-rempli ni affiche, vide apres succes", () => {
  const vue = lire("../components/admin/vue-taches-systeme.tsx");
  const debut = vue.indexOf("function CarteOpenRouter(");
  const bloc = vue.slice(debut, vue.indexOf("export function VueSysteme("));
  assert.notEqual(debut, -1);
  assert.match(bloc, /const \[nouvelleCle, setNouvelleCle\] = useState\(""\)/);
  assert.match(bloc, /type="password"/);
  assert.match(bloc, /autoComplete="off"/);
  assert.match(bloc, /value=\{nouvelleCle\}/);
  // La valeur tapee n'est jamais rendue comme texte ni melangee au masque relu.
  assert.doesNotMatch(bloc, />\s*\{nouvelleCle\}/);
  assert.doesNotMatch(bloc, /nouvelleCle[\s\S]{0,120}apercu|apercu[\s\S]{0,120}nouvelleCle/);
  assert.doesNotMatch(bloc, /masqueOpenRouter\(nouvelleCle\)/);
  // Le champ n'est vide qu'apres verification que le serveur a accepte.
  const refus = bloc.indexOf("if (!reponseServeur.ok)");
  const vidage = bloc.indexOf('setNouvelleCle("")');
  assert.ok(refus > -1 && vidage > refus);
  // Modele pre-rempli depuis la reponse relue, jamais depuis la cle.
  assert.match(bloc, /const \[modele, setModele\] = useState\(modeleRelu \?\? ""\)/);
});

test("openrouter : mutations par le step-up existant, refus du serveur affiche tel quel, cle conservee", () => {
  const vue = lire("../components/admin/vue-taches-systeme.tsx");
  const debut = vue.indexOf("function CarteOpenRouter(");
  const bloc = vue.slice(debut, vue.indexOf("export function VueSysteme("));
  assert.match(bloc, /fetchAvecReauthentification\(\s*"\/api\/admin\/systeme\/openrouter"/);
  assert.match(bloc, /method: "PUT"/);
  assert.match(bloc, /method: "DELETE"/);
  assert.match(bloc, /estAnnulationStepUp\(reponseServeur\)/);
  // Aucun appel reseau nu pour les mutations dans la carte.
  assert.doesNotMatch(bloc, /(?<![A-Za-z])fetch\("\/api\/admin\/systeme\/openrouter"/);
  // Erreur serveur affichee telle quelle via le helper deja partage par la vue.
  assert.match(bloc, /messageErreurServeur\(/);
  assert.match(bloc, /role="alert"/);
  // Succes : masque, modele et source relus sont confirmes a l'ecran.
  assert.match(bloc, /Configuration enregistrée :/);
  assert.match(bloc, /etatOpenRouter\(nouvelle\)\.libelle/);
});

test("openrouter : une session non fraiche (403 SESSION_NON_FRAICHE) affiche la reconnexion guidee", () => {
  const vue = lire("../components/admin/vue-taches-systeme.tsx");
  const debut = vue.indexOf("function CarteOpenRouter(");
  const bloc = vue.slice(debut, vue.indexOf("export function VueSysteme("));
  // Reconnaissance stricte du code 403 recu du relais, avant le refus generique.
  assert.match(bloc, /estSessionNonFraiche\(reponseServeur\.status, codeServeur\)/);
  assert.match(bloc, /setErreur\(MESSAGE_SESSION_EXPIREE\)/);
  // Notice d'erreur reliee a « Se reconnecter », patron session expiree existant.
  assert.match(bloc, /erreur === MESSAGE_SESSION_EXPIREE/);
  assert.match(bloc, /href="\/connexion"/);
  assert.match(bloc, /Se reconnecter/);
});

test("openrouter : effacement visible seulement si source centre, confirme par la boite du dashboard", () => {
  const vue = lire("../components/admin/vue-taches-systeme.tsx");
  const debut = vue.indexOf("function CarteOpenRouter(");
  const bloc = vue.slice(debut, vue.indexOf("export function VueSysteme("));
  assert.match(bloc, /reponse\?\.source === "centre" \? \(/);
  assert.match(bloc, /Effacer la clé du centre/);
  assert.match(bloc, /confirmer\(\{/);
  assert.match(bloc, /ton: "rouge"/);
  // Lot coherence-parcours (G8) : le repli sans `confirmer` passe par la boite locale, plus de window.confirm sur l'ecriture serveur.
  assert.doesNotMatch(bloc, /window\.confirm\(/);
  assert.match(bloc, /setConfirmationEffacementOuverte\(true\)/);
  assert.match(bloc, /<Confirmation/);
});

test("openrouter : lecture au cycle de chargement de VueSysteme, sans nouveau polling", () => {
  const vue = lire("../components/admin/vue-taches-systeme.tsx");
  const debut = vue.indexOf("export function VueSysteme(");
  const blocSysteme = vue.slice(debut);
  assert.match(blocSysteme, /fetch\("\/api\/admin\/systeme\/openrouter"/);
  assert.match(blocSysteme, /lireReponseOpenRouter\(corps\)/);
  assert.doesNotMatch(blocSysteme, /setInterval/);
});

/* ========================================================================= *
 * PALETTE ET RACCOURCI SANTE
 * ========================================================================= */

test("palette : commandes sante, sessions, taches et systeme, gardees par les onglets visibles", () => {
  const tableauBord = lire("../components/admin-dashboard.tsx");
  const debut = tableauBord.indexOf("const commandesPalette = useMemo(");
  const fin = tableauBord.indexOf("Le compte a rebours de l'actualisation automatique");
  const bloc = tableauBord.slice(debut, fin);
  assert.match(bloc, /id: "action-sante"/);
  assert.match(bloc, /id: "action-sessions"/);
  assert.match(bloc, /allerSection\("security", "vue-sessions"\)/);
  assert.match(bloc, /id: "action-taches"/);
  assert.match(bloc, /allerSection\("development", "vue-taches"\)/);
  assert.match(bloc, /id: "action-systeme"/);
  assert.match(bloc, /allerSection\("development", "vue-systeme"\)/);
  assert.match(bloc, /visibles\.some\(\(item\) => item\.id === "security"\)/);
  assert.match(bloc, /roleAutorisePermission\(role, "security\.view"\)/);
  // Les commandes deleguent aux ecrans : aucune revocation directe depuis la palette.
  assert.doesNotMatch(bloc, /method: "DELETE"|Révoquer la session/);
});

test("raccourci sante : H seul, sans modificateur, documente dans l'aide", () => {
  const sans = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false };
  assert.equal(estToucheSante({ key: "h", ...sans }), true);
  assert.equal(estToucheSante({ key: "H", ...sans }), true);
  assert.equal(estToucheSante({ key: "h", ...sans, ctrlKey: true }), false);
  assert.equal(estToucheSante({ key: "h", ...sans, metaKey: true }), false);
  assert.equal(estToucheSante({ key: "h", ...sans, altKey: true }), false);
  assert.equal(estToucheSante({ key: "g", ...sans }), false);

  const aide = lire("../components/admin/aide-raccourcis.tsx");
  assert.match(aide, /touches: \["H"\]/);
  const tableauBord = lire("../components/admin-dashboard.tsx");
  assert.match(tableauBord, /estToucheSante\(e\)/);
  assert.match(tableauBord, /ouvrirSante\(\)/);
});
