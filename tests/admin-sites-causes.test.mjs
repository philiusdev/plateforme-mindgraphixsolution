import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const {
  analyserCauseStatutSite,
  CODE_JETON_VERCEL_INVALIDE,
  doitMasquerBadgeExpirationDomaine,
  estCauseJetonVercelInvalide,
  estSousDomaineVercelApp,
  libelleCauseStatutSite,
  libellesActiviteSite,
  TITRE_EXPIRATION_DOMAINE_NON_RENSEIGNEE,
} = await import("../components/admin/causes-sites.ts");

const tableau = lire("../components/admin/tableau-sites.tsx");
const affichage = lire("../components/admin/affichage.tsx");
const css = lire("../components/admin/panneau-sites.module.css");

/* ------------------------------------------------------------------ *
 * Cause depuis la reponse status existante : relue, jamais inventee. *
 * ------------------------------------------------------------------ */

test("cause status : la forme relais console {error, code} est relue telle quelle", () => {
  const message =
    "Le jeton Vercel configuré est invalide ou expiré : régénérez un jeton API dans le tableau de bord Vercel.";
  assert.deepEqual(
    analyserCauseStatutSite({ error: message, code: "JETON_VERCEL_INVALIDE" }),
    { code: "JETON_VERCEL_INVALIDE", message },
  );
  assert.deepEqual(analyserCauseStatutSite({ error: "Service refuse." }), {
    code: null,
    message: "Service refuse.",
  });
});

test("cause status : l'enveloppe mgs {error:{code,message}} est relue avant relais", () => {
  assert.deepEqual(
    analyserCauseStatutSite({ error: { code: "FOURNISSEUR_REFUSE", message: "Vercel a refuse." } }),
    { code: "FOURNISSEUR_REFUSE", message: "Vercel a refuse." },
  );
  assert.equal(analyserCauseStatutSite({ error: {} }), null);
  assert.equal(analyserCauseStatutSite(null), null);
  assert.equal(analyserCauseStatutSite("pas un objet"), null);
});

test("cause status : enveloppe imbriquee et freres plats ensemble, l'imbrique rester prioritaire", () => {
  assert.deepEqual(
    analyserCauseStatutSite({
      error: { code: "FOURNISSEUR_REFUSE", message: "Vercel a refuse." },
      code: "FOURNISSEUR_REFUSE",
      message: "Vercel a refuse.",
    }),
    { code: "FOURNISSEUR_REFUSE", message: "Vercel a refuse." },
  );
});

test("cause status : le 200 actuel lu en base par mgs ne porte aucune cause (repli honnete)", () => {
  // Payload reel de GET /v1/admin/sites/:siteId/status (mgs-vps, lecture seule) :
  // etat en base, synchronise false, aucun champ d'erreur fournisseur.
  assert.equal(
    analyserCauseStatutSite({
      ok: true,
      deployment_status: null,
      vercel_configured: true,
      source: "base",
      synchronise: false,
    }),
    null,
  );
});

test("jeton Vercel invalide : code stable ou message explicite de mgs seulement", () => {
  assert.equal(estCauseJetonVercelInvalide({ code: CODE_JETON_VERCEL_INVALIDE, message: null }), true);
  assert.equal(
    estCauseJetonVercelInvalide({ code: null, message: "Jeton Vercel invalide ou expiré" }),
    true,
  );
  assert.equal(
    estCauseJetonVercelInvalide({
      code: null,
      message:
        "Le jeton Vercel configuré est invalide ou expiré : régénérez un jeton API dans le tableau de bord Vercel (compte complet, sans expiration courte) et posez-le dans MGS_VERCEL_TOKEN côté serveur.",
    }),
    true,
  );
  assert.equal(estCauseJetonVercelInvalide({ code: "FOURNISSEUR_REFUSE", message: "Refuse." }), false);
  assert.equal(estCauseJetonVercelInvalide({ code: null, message: "Jeton GitHub invalide ou expiré" }), false);
  assert.equal(estCauseJetonVercelInvalide(null), false);
  assert.equal(estCauseJetonVercelInvalide(undefined), false);
});

test("libelle de cause : forme courte pour le jeton, message relu sinon, code en dernier repli", () => {
  assert.equal(
    libelleCauseStatutSite({ code: "JETON_VERCEL_INVALIDE", message: "message long mgs" }),
    "Clé d’accès Vercel invalide ou expirée",
  );
  assert.equal(libelleCauseStatutSite({ code: null, message: "Vercel a refuse." }), "Vercel a refuse.");
  assert.equal(libelleCauseStatutSite({ code: "FOURNISSEUR_REFUSE", message: null }), "FOURNISSEUR_REFUSE");
});

/* ------------------------------------------------------------------ *
 * Activite : le signal mesure des appels authentifies, pas des visites. *
 * ------------------------------------------------------------------ */

test("activite sans date : « Aucun appel authentifié », sous-texte sans le mot visite", () => {
  // Le mot « visite » est banni des libelles : le signal mesure des appels
  // authentifies, le sous-texte le dit sans nommer ce qu'il ne mesure pas.
  const attendu = {
    titre: "Aucun appel authentifié",
    sousTexte: "Seuls les appels authentifiés sont comptés ici",
    prefixeDate: null,
  };
  assert.deepEqual(libellesActiviteSite(false, null), attendu);
  // Meme actif, une date absente ne peut pas declarer une activite mesuree.
  assert.deepEqual(libellesActiviteSite(true, null), attendu);
});

test("activite avec date ancienne : prefixe « Dernier appel authentifié — » devant la date relative", () => {
  assert.deepEqual(libellesActiviteSite(false, "2026-12-07T10:00:00.000Z"), {
    titre: "Sans activité",
    sousTexte: null,
    prefixeDate: "Dernier appel authentifié —",
  });
  // Meme prefixe quand le site est actif : la colonne se nomme partout par
  // ce qu'elle mesure, le titre garde la recence.
  assert.deepEqual(libellesActiviteSite(true, "2026-12-12T10:00:00.000Z"), {
    titre: "Activité récente",
    sousTexte: null,
    prefixeDate: "Dernier appel authentifié —",
  });
});

/* ------------------------------------------------------------------ *
 * Expiration : rien a renouveler sur *.vercel.app, titre sinon.      *
 * ------------------------------------------------------------------ */

test("sous-domaine vercel.app : reconnu avec ou sans protocole, les imitations non", () => {
  assert.equal(estSousDomaineVercelApp("https://fasomode.vercel.app"), true);
  assert.equal(estSousDomaineVercelApp("https://preview-123.fasomode.vercel.app/path"), true);
  assert.equal(estSousDomaineVercelApp("fasomode.vercel.app"), true);
  assert.equal(estSousDomaineVercelApp("https://www.client-test.com"), false);
  assert.equal(estSousDomaineVercelApp("https://vercel.app.evil.example"), false);
  assert.equal(estSousDomaineVercelApp("https://notvercel.app"), false);
  assert.equal(estSousDomaineVercelApp(null), false);
  assert.equal(estSousDomaineVercelApp(""), false);
});

test("badge d'expiration masque seulement sans date sur *.vercel.app, jamais avec une date", () => {
  assert.equal(doitMasquerBadgeExpirationDomaine("https://fasomode.vercel.app", null), true);
  assert.equal(doitMasquerBadgeExpirationDomaine("https://fasomode.vercel.app", "2027-01-01"), false);
  assert.equal(doitMasquerBadgeExpirationDomaine("https://www.client-test.com", null), false);
  assert.equal(doitMasquerBadgeExpirationDomaine(null, null), false);
  assert.equal(
    TITRE_EXPIRATION_DOMAINE_NON_RENSEIGNEE,
    "Date d’expiration non enregistrée — renseignez-la dans la fiche du site",
  );
});

/* ------------------------------------------------------------------ *
 * Synchronisation : la cause est memorisee par site depuis le sondage. *
 * ------------------------------------------------------------------ */

test("le sondage existant memorise la cause par site sans changer sa boucle", () => {
  // Hors 401 : une session expiree n'est pas une cause fournisseur, elle
  // remonte en banniere unique (voir admin-session-expiree-transverse).
  assert.match(tableau, /cause: response\.status === 401 \? null : analyserCauseStatutSite\(corps\)/);
  assert.match(tableau, /setCausesStatutParSite\(\(courant\) => \(\{ \.\.\.courant, \.\.\.causes \}\)\)/);
  assert.match(tableau, /causesStatutParSite\[site\.id\] \?\? null/);
  // Comportement de synchronisation inchange : un sondage par site, relecture parent si trouve.
  assert.match(tableau, /sitesSondes\.current\.has\(site\.id\)/);
  assert.match(tableau, /resultat\.status === "fulfilled" && resultat\.value\.synchronise/);
  assert.match(tableau, /\.slice\(0, 10\)/);
  assert.doesNotMatch(tableau, /status[\s\S]{0,80}setInterval/);
});

test("cause jeton : ligne sous « État non reçu » + navigation Systeme seulement dans ce cas", () => {
  // Le lien est porte par le badge Vercel (`decisionVercel`), pas duplique
  // sous « État non reçu » : meme mecanisme `onNavigate("development")`.
  assert.match(tableau, /decisionVercel\.lienConnexionsFournisseurs \? \([\s\S]{0,400}Voir Connexions fournisseurs/);
  assert.match(tableau, /\(\) => onNavigate\("development"\)/);
  assert.equal((tableau.match(/onNavigate\("development"\)/g) ?? []).length, 1);
  assert.match(tableau, /libelleCauseStatutSite\(cause\)/);
  assert.doesNotMatch(tableau, /onVoirConnexionsFournisseurs/);
});

test("sans cause renvoyee : repli « État Vercel non synchronisé » affiche, aucune raison inventee", () => {
  assert.match(tableau, /: "État Vercel non synchronisé";/);
  assert.match(tableau, /"État non reçu"/);
});

test("« Resynchroniser » : sur la ligne projet lie sans statut, meme appel status, busy par ligne", () => {
  assert.match(
    tableau,
    /site\.deploiement\?\.vercel_project_id && site\.deploiement\.statut === null && \([\s\S]{0,600}Resynchroniser/,
  );
  const debut = tableau.indexOf("async function resynchroniserStatutSite");
  const fin = tableau.indexOf("async function retesterSite", debut);
  const handler = tableau.slice(debut, fin);
  assert.ok(debut > 0 && fin > debut, "handler Resynchroniser introuvable");
  assert.match(handler, /fetch\(`\/api\/admin\/sites\/\$\{site\.id\}\/status`, \{ cache: "no-store" \}\)/);
  assert.match(handler, /analyserCauseStatutSite\(corps\)/);
  assert.match(handler, /setCausesStatutParSite/);
  assert.match(handler, /onSynchronisqueSites\?\.\(\)/);
  assert.match(handler, /setActionEnCours\(site\.id\)/);
  assert.match(handler, /finally \{\s*\n\s*setActionEnCours\(null\);/);
  assert.match(handler, /setCorrectionErreur\(/);
  // Aucun retry ni nouveau polling dans le handler : un appel par clic.
  assert.doesNotMatch(handler, /setInterval|setTimeout|sitesSondes/);
});

/* ------------------------------------------------------------------ *
 * Retester : injoignable ou inconnu seulement, sonde dediee reelle.  *
 * ------------------------------------------------------------------ */

test("« Retester » : boutons seulement injoignable/inconnu, jamais pour un joignable sans activite", () => {
  assert.match(
    tableau,
    /\(site\.joignable === "injoignable" \|\| site\.joignable === "inconnu"\) && \([\s\S]{0,500}Retester/,
  );
  const debut = tableau.indexOf("async function retesterSite");
  const fin = tableau.indexOf("function ouvrirEditionExpiration", debut);
  const handler = tableau.slice(debut, fin);
  assert.ok(debut > 0 && fin > debut, "handler Retester introuvable");
  // Sonde dediee appellee au clic, busy par ligne, resultat reel affiche.
  assert.match(handler, /fetch\(`\/api\/admin\/sites\/\$\{encodeURIComponent\(site\.id\)\}\/sonde`, \{[\s\S]{0,120}method: "POST"/);
  assert.match(handler, /setActionEnCours\(site\.id\)/);
  assert.match(handler, /joignable — vérifié à l’instant/);
  assert.match(handler, /toujours injoignable — vérifié à l’instant/);
  assert.match(handler, /onSynchronisqueSites/);
  assert.match(handler, /onReessayerSites\(\)/);
  // Plus aucun reenregistrement d'adresse detourne pour un retest.
  assert.doesNotMatch(handler, /onAdresse\(site, site\.url\)/);
  assert.doesNotMatch(tableau, /cache de validite de cinq minutes/);
  const routeSonde = lire("../app/api/admin/sites/[siteId]/sonde/route.ts");
  assert.match(routeSonde, /requirePlatformPermission\(request, "sites\.view"\)/);
  assert.match(routeSonde, /\/v1\/admin\/sites\/\$\{encodeURIComponent\(siteId\)\}\/sonde/);
});

/* ------------------------------------------------------------------ *
 * Rotation des cles depuis la ligne : flux existant reutilise tel quel. *
 * ------------------------------------------------------------------ */

test("rotation des cles : l'entree Options existante garde confirmation, garde secrets et affichage unique", () => {
  assert.match(tableau, /peutGererIdentifiants && \([\s\S]{0,1800}Créer ou renouveler les clés/);
  assert.match(tableau, /titre: `Créer ou renouveler les identifiants de « \$\{site\.name\} » \?`/);
  assert.match(tableau, /Les valeurs sont affichées une seule fois\./);
  assert.match(tableau, /action: \(\) => renouvelerIdentifiants\(site\)/);
  assert.match(tableau, /setIdentifiantsRenouveles\(await onRenouvelerCles\(site\)\)/);
  assert.match(tableau, /Nouvelle clé de « \{identifiantsRenouveles\.nom\} »/);
  assert.match(tableau, /Les identifiants précédents ont été révoqués/);
});

/* ------------------------------------------------------------------ *
 * Echeance sur place : bouton vers le dialogue d'edition existant.   *
 * ------------------------------------------------------------------ */

test("echeance : les deux branches URL passent par le badge de ligne et ouvrent le dialogue existant", () => {
  assert.equal(
    (tableau.match(/badgeExpirationPourSite\(site, peutModifierSites \? ouvrirEditionExpiration : undefined\)/g) ?? [])
      .length,
    2,
  );
  assert.match(tableau, /if \(doitMasquerBadgeExpirationDomaine\(site\.url, site\.domain_expires_at\)\) return null;/);
  assert.match(tableau, /setEdition\(\{ site, champ: "expiration", valeur: site\.domain_expires_at \?\? "" \}\);/);
  assert.match(tableau, /onClick=\{\(\) => onEditionExpiration\(site\)\}/);
  assert.match(tableau, /title=\{TITRE_EXPIRATION_DOMAINE_NON_RENSEIGNEE\}/);
  assert.match(tableau, /onExpirationDomaine\(edition\.site, edition\.valeur \|\| null\)/);
  // Valeurs non nulles : badgeExpirationDomaine inchange.
  assert.match(affichage, /if \(jours < 0\) return <Badge ton="rouge">Échue depuis/);
  assert.match(affichage, /if \(jours <= 30\) return <Badge ton="orange">À renouveler sous/);
});

test("activite dans la ligne : libelles du helper, prefixe de date, sous-texte sans date", () => {
  assert.match(tableau, /const activite = libellesActiviteSite\(site\.actif, site\.last_seen_at\);/);
  assert.match(tableau, /\{activite\.titre\}/);
  assert.match(tableau, /prefixe=\{activite\.prefixeDate \?\? undefined\}/);
  assert.doesNotMatch(tableau, /Aucun appel reçu/);
});

test("verdict : la disponibilite seule fait le badge, jamais le mot visite", () => {
  // Un seul verdict : joignable au dernier test rend « En service » meme sans
  // appel recent ; l'activite se lit dans sa colonne (« Dernier appel
  // authentifie » / « Aucun appel authentifie »), jamais dans le verdict.
  assert.doesNotMatch(affichage, /Sans visite/);
  assert.match(affichage, /if \(site\.joignable === "injoignable"\) return <Badge ton="rouge">Ne répond pas<\/Badge>;/);
  assert.match(affichage, /return <Badge ton="vert">En service<\/Badge>;/);
});

test("styles des ajouts : cause discrete, bouton echeance et sous-texte activite", () => {
  assert.match(css, /\.causeDeploiement \{/);
  assert.match(css, /\.lienCauseDeploiement \{/);
  assert.match(css, /\.boutonExpirationNonRenseignee \{/);
  assert.match(css, /\.activiteSousTexte \{[\s\S]{0,80}white-space: normal;/);
});
