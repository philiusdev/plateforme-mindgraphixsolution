import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  analyserResultatLot,
  cheminsOngletsSensiblesModifies,
  construireCorpsEnregistrementLot,
  EDITS_IA_MAX,
  INSTRUCTION_IA_MAX,
  libelleConfirmationLot,
} from "../lib/editeur-code-lot.ts";
import {
  appliquerAcquittement,
  etatAlerteMonitoring,
  libelleFenetreMonitoring,
  normaliserMonitoring,
  peutAcquitterAlerte,
  tauxErreursAffichage,
} from "../lib/site-monitoring.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const routeMonitoring = lire("../app/api/admin/sites/[siteId]/monitoring/route.ts");
const routeAlertes = lire("../app/api/admin/sites/[siteId]/monitoring/alertes/[type]/route.ts");
const fiche = lire("../components/admin/fiche-site.tsx");
const panneau = lire("../components/admin/panneau-site-monitoring.tsx");
const editeur = lire("../components/admin/editeur-code.tsx");

// ---------------------------------------------------------------------------
// Lot IA : construction du payload et relecture de la reponse additive.
// ---------------------------------------------------------------------------

const ongletsLot = [
  { path: "app/a.ts", content: "nouveau a", originalContent: "ancien a", sha: "sha-a", nouveau: false, secretsMasked: 0 },
  { path: "app/b.ts", content: "cree b", originalContent: "", sha: null, nouveau: true, secretsMasked: 0 },
  { path: "app/c.ts", content: "intouche", originalContent: "intouche", sha: "sha-c", nouveau: false, secretsMasked: 0 },
];

test("lot : le corps files[] ne porte que les modifies, avec sha quand connu", () => {
  const corps = construireCorpsEnregistrementLot(ongletsLot, "  MGS · lot  ");
  assert.deepEqual(corps, {
    files: [
      { path: "app/a.ts", content: "nouveau a", sha: "sha-a" },
      { path: "app/b.ts", content: "cree b" },
    ],
    message: "MGS · lot",
  });
});

test("lot : message vide, rien de modifie ou secret masque rendent null", () => {
  assert.equal(construireCorpsEnregistrementLot(ongletsLot, "   "), null);
  assert.equal(construireCorpsEnregistrementLot([ongletsLot[2]], "MGS · rien"), null);
  const sensibles = [
    { path: "app/secret.ts", content: "modifie", originalContent: "avant", sha: "sha-s", nouveau: false, secretsMasked: 2 },
    ...ongletsLot,
  ];
  assert.deepEqual(cheminsOngletsSensiblesModifies(sensibles), ["app/secret.ts"]);
  assert.equal(construireCorpsEnregistrementLot(sensibles, "MGS · lot"), null);
});

test("lot : la confirmation liste les chemins sans le contenu", () => {
  const texte = libelleConfirmationLot(["app/a.ts", "app/b.ts"], "MGS · lot");
  assert.match(texte, /Enregistrer les 2 fichiers modifiés ensemble/);
  assert.match(texte, /app\/a\.ts/);
  assert.match(texte, /une seule pull request/);
  assert.doesNotMatch(texte, /nouveau a/);
});

test("lot : la reponse additive est relue strictement", () => {
  const envoyes = ["app/a.ts", "app/b.ts"];
  assert.deepEqual(
    analyserResultatLot(
      { pr_url: "https://github.com/o/r/pull/12", pr_number: 12, branche: "mgs/lot", fichiers: ["app/b.ts", "app/a.ts"] },
      envoyes,
    ),
    { pr_url: "https://github.com/o/r/pull/12", pr_number: 12, branche: "mgs/lot", fichiers: ["app/b.ts", "app/a.ts"] },
  );
  // Nombre de fichiers confirmes, ou champ additif absent : acceptes.
  assert.equal(
    analyserResultatLot({ pr_url: "https://github.com/o/r/pull/12", fichiers: 2 }, envoyes)?.pr_number,
    null,
  );
  assert.deepEqual(
    analyserResultatLot({ pr_url: "https://github.com/o/r/pull/12" }, envoyes)?.fichiers,
    envoyes,
  );
  // Confirmation incomplete ou lien non HTTP : rien n'est marque enregistre.
  assert.equal(
    analyserResultatLot({ pr_url: "https://github.com/o/r/pull/12", fichiers: ["app/a.ts"] }, envoyes),
    null,
  );
  assert.equal(
    analyserResultatLot({ pr_url: "https://github.com/o/r/pull/12", fichiers: 1 }, envoyes),
    null,
  );
  assert.equal(analyserResultatLot({ pr_url: "javascript:alert(1)" }, envoyes), null);
  assert.equal(analyserResultatLot({}, envoyes), null);
});

// ---------------------------------------------------------------------------
// Monitoring : normalisation, libelles et acquittement (helpers purs).
// ---------------------------------------------------------------------------

const payloadMonitoring = {
  site_id: "11111111-2222-3333-4444-555555555555",
  fenetre_minutes: 60,
  requetes: 120,
  erreurs: 3,
  par_endpoint: [{ endpoint: "/v1/site-content", requetes: 100, erreurs: 1 }],
  alertes: [
    { type: "site_injoignable", message: "Site injoignable", date: "2026-12-12T10:00:00Z", acquittee: false, acquittee_le: null },
  ],
};

test("monitoring : le payload nominal se normalise, dernier_appel seulement si present", () => {
  const lu = normaliserMonitoring(payloadMonitoring);
  assert.equal(lu?.requetes, 120);
  assert.equal(lu?.erreurs, 3);
  assert.equal(lu?.alertes[0].acquittee, false);
  assert.equal("dernier_appel" in (lu ?? {}), false);
  const avecAppel = normaliserMonitoring({ ...payloadMonitoring, dernier_appel: "2026-12-12T10:05:00Z" });
  assert.equal(avecAppel?.dernier_appel, "2026-12-12T10:05:00Z");
  const appelNull = normaliserMonitoring({ ...payloadMonitoring, dernier_appel: null });
  assert.equal("dernier_appel" in (appelNull ?? {}), true);
  assert.equal(appelNull?.dernier_appel, null);
});

test("monitoring : par_endpoint en objet est accepte, mesure illisible rend null", () => {
  const enObjet = normaliserMonitoring({
    ...payloadMonitoring,
    par_endpoint: { "/v1/commandes": { requetes: 4, erreurs: 1 } },
  });
  assert.deepEqual(enObjet?.par_endpoint, [{ endpoint: "/v1/commandes", requetes: 4, erreurs: 1 }]);
  assert.equal(normaliserMonitoring({ ...payloadMonitoring, requetes: "120" }), null);
  assert.equal(normaliserMonitoring({ ...payloadMonitoring, alertes: undefined }), null);
  assert.equal(normaliserMonitoring({ ...payloadMonitoring, par_endpoint: [{ endpoint: "/x" }] }), null);
  assert.equal(normaliserMonitoring(null), null);
});

test("monitoring : taux, fenetre, pastille et garde du bouton Acquitter", () => {
  assert.equal(tauxErreursAffichage(0, 0), "—");
  assert.match(tauxErreursAffichage(200, 5), /2,5/);
  assert.equal(libelleFenetreMonitoring(60), "60 min");
  assert.deepEqual(etatAlerteMonitoring(payloadMonitoring.alertes[0]), {
    cle: "en_attente",
    libelle: "Non acquittée",
    ton: "orange",
  });
  const acquittee = { ...payloadMonitoring.alertes[0], acquittee: true, acquittee_le: "2026-12-12T11:00:00Z" };
  assert.deepEqual(etatAlerteMonitoring(acquittee), { cle: "acquittee", libelle: "Acquittée", ton: "vert" });
  assert.equal(peutAcquitterAlerte(payloadMonitoring.alertes[0], true), true);
  assert.equal(peutAcquitterAlerte(payloadMonitoring.alertes[0], false), false);
  assert.equal(peutAcquitterAlerte(acquittee, true), false);
});

test("monitoring : l'acquittement applique la reponse du service, sinon null", () => {
  const donnees = normaliserMonitoring(payloadMonitoring);
  assert.ok(donnees);
  const parPatch = appliquerAcquittement(donnees, "site_injoignable", {
    type: "site_injoignable",
    acquittee: true,
    acquittee_le: "2026-12-12T11:00:00Z",
  });
  assert.equal(parPatch?.alertes[0].acquittee, true);
  assert.equal(parPatch?.alertes[0].acquittee_le, "2026-12-12T11:00:00Z");
  const relue = appliquerAcquittement(
    donnees,
    "site_injoignable",
    normaliserMonitoring({ ...payloadMonitoring, alertes: [{ ...payloadMonitoring.alertes[0], acquittee: true, acquittee_le: "2026-12-12T11:30:00Z" }] }),
  );
  assert.equal(relue?.alertes[0].acquittee_le, "2026-12-12T11:30:00Z");
  assert.equal(appliquerAcquittement(donnees, "site_injoignable", {}), null);
  assert.equal(appliquerAcquittement(donnees, "autre_type", { type: "autre_type", acquittee: true }), null);
});

// ---------------------------------------------------------------------------
// Relais console : gardes et ordre (GET sites.view ; PATCH sites.manage
// + origine + code personnel, comme les routes sensibles voisines).
// ---------------------------------------------------------------------------

test("monitoring GET : garde sites.view puis relais proxyAdmin", () => {
  assert.match(routeMonitoring, /requirePlatformPermission\(request, "sites\.view"\)/);
  assert.match(routeMonitoring, /\/v1\/admin\/sites\/\$\{encodeURIComponent\(siteId\)\}\/monitoring/);
  assert.match(routeMonitoring, /proxyAdmin\(request,/);
  assert.ok(
    routeMonitoring.indexOf("requirePlatformPermission") < routeMonitoring.indexOf("proxyAdmin(request,"),
    "la garde doit etre lue avant le relais",
  );
});

test("monitoring PATCH acquittement : origine, sites.manage, code personnel, puis relais", () => {
  assert.match(routeAlertes, /export async function PATCH\(/);
  assert.match(routeAlertes, /verifierOrigineMutation\(request\)/);
  assert.match(routeAlertes, /requirePlatformPermission\(request, "sites\.manage"\)/);
  assert.match(routeAlertes, /await exigerReauthentification\(request, authorization\.email\)/);
  assert.match(
    routeAlertes,
    /\/v1\/admin\/sites\/\$\{encodeURIComponent\(siteId\)\}\/monitoring\/alertes\/\$\{encodeURIComponent\(type\)\}/,
  );
  assert.match(routeAlertes, /LONGUEUR_MAX_TYPE_ALERTE = 100/);
  const ordre = [
    routeAlertes.indexOf("verifierOrigineMutation(request)"),
    routeAlertes.indexOf("requirePlatformPermission(request,"),
    routeAlertes.indexOf("exigerReauthentification(request,"),
    routeAlertes.indexOf("proxyAdmin(request,"),
  ];
  assert.deepEqual(ordre, [...ordre].sort((a, b) => a - b));
  assert.doesNotMatch(routeAlertes, /getAdminClient|@supabase|console\.log/);
});

// ---------------------------------------------------------------------------
// Panneau dans la fiche : monte seulement si sites.view, bouton gate.
// ---------------------------------------------------------------------------

test("fiche Sante : panneau monte si sites.view, acquittement si sites.manage", () => {
  // Chargement a la demande (passe pro) : le module n'arrive qu'avec la section Sante.
  assert.match(fiche, /import\("\.\/panneau-site-monitoring"\)\.then\(\(module\) => module\.PanneauSiteMonitoring\)/);
  assert.match(fiche, /section === "health"/);
  assert.match(fiche, /roleAutorisePermission\(role, "sites\.view"\) && \(\s*<PanneauSiteMonitoring/);
  assert.match(fiche, /peutAcquitter=\{permissions\?\.sites_manage === true\}/);
});

test("panneau monitoring : metriques, par_endpoint, alertes et acquittement reel", () => {
  assert.match(panneau, /fetch\(\s*`\/api\/admin\/sites\/\$\{encodeURIComponent\(siteId\)\}\/monitoring`/);
  assert.match(panneau, /normaliserMonitoring\(corps\)/);
  assert.match(panneau, /tauxErreursAffichage\(donnees\.requetes, donnees\.erreurs\)/);
  assert.match(panneau, /donnees\.par_endpoint\.map/);
  assert.match(panneau, /etatAlerteMonitoring\(alerte\)/);
  assert.match(panneau, /<Badge ton=\{etat\.ton\}/);
  assert.match(panneau, /peutAcquitterAlerte\(alerte, peutAcquitter\)/);
  assert.match(panneau, /"Acquitter"/);
  assert.match(panneau, /fetchAvecReauthentification\(/);
  assert.match(panneau, /monitoring\/alertes\/\$\{encodeURIComponent\(alerte\.type\)\}/);
  assert.match(panneau, /estAnnulationStepUp\(reponse\)/);
  assert.match(panneau, /appliquerAcquittement\(donnees, alerte\.type, corps\)/);
  assert.match(panneau, /Acquittée le/);
  assert.match(panneau, /Le monitoring est indisponible pour le moment/);
  assert.match(panneau, /Réessayer/);
  assert.match(panneau, /Aucune alerte sur cette fenêtre/);
});

// ---------------------------------------------------------------------------
// Editeur : lot reel (files[]), unitaire inchange, bornes IA alignees.
// ---------------------------------------------------------------------------

test("editeur : Tout enregistrer envoie files[] en une branche et une PR", () => {
  assert.match(editeur, /Tout enregistrer \(\{/);
  // Lot coherence-parcours (G8) : l'entree prepare la confirmation, l'execution async differee envoie le lot.
  assert.match(editeur, /function enregistrerTous\(\)/);
  assert.match(editeur, /async function executerEnregistrementLot\(/);
  assert.match(editeur, /construireCorpsEnregistrementLot\(onglets, message\)/);
  assert.match(editeur, /libelleConfirmationLot\(corpsLot\.files\.map/);
  assert.match(editeur, /body: JSON\.stringify\(corpsLot\)/);
  assert.match(editeur, /analyserResultatLot\(payload, cheminsEnvoyes\)/);
  assert.match(editeur, /setLienPr\(/);
  assert.match(editeur, /cheminsOngletsSensiblesModifies\(onglets\)/);
  assert.doesNotMatch(editeur, /action: "commit_files"/);
});

test("editeur : l'enregistrement unitaire reste le parcours d'origine", () => {
  // Lot coherence-parcours (G8) : meme corps d'envoi, derriere la boite de confirmation.
  assert.match(editeur, /function enregistrer\(\)/);
  assert.match(editeur, /async function executerEnregistrement\(message: string\)/);
  assert.match(editeur, /path: fichierOuvert\.path,/);
  assert.match(editeur, /content: contenuEnregistre,/);
  assert.match(editeur, /\.\.\.\(fichierOuvert\.sha \? \{ sha: fichierOuvert\.sha \} : \{\}\)/);
});

test("editeur : bornes IA alignees sur le backend (8 fichiers, 4000 caracteres)", () => {
  assert.equal(EDITS_IA_MAX, 8);
  assert.equal(INSTRUCTION_IA_MAX, 4000);
  assert.match(editeur, /maxLength=\{INSTRUCTION_IA_MAX\}/);
  assert.match(editeur, /limité à \{EDITS_IA_MAX\} fichiers/);
  assert.doesNotMatch(editeur, /maxLength=\{8_000\}/);
  assert.doesNotMatch(editeur, /Chaque lot est limité à 10 fichiers/);
});

test("editeur : la portee depot annonce des bornes veridiques", () => {
  assert.match(editeur, /Lire aussi le dépôt lié/);
  assert.match(editeur, /Fichiers ouverts prioritaires, puis dépôt lié borné/);
  assert.match(editeur, /les fichiers contenant des secrets sont exclus/);
  assert.doesNotMatch(editeur, /Analyser tout le dépôt/);
  // Le payload de l'assistant ne change pas : scope inchange.
  assert.match(editeur, /scope: porteeIA,/);
});
