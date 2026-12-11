import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const {
  analyserSuggestionsSite,
  chargerSuggestionsSite,
  corpsLiaisonSuggestionGithub,
  corpsLiaisonSuggestionVercel,
  propositionsExecutables,
} = await import("../components/admin/liaison-site.ts");

const tableau = lire("../components/admin/tableau-sites.tsx");
const fiche = lire("../components/admin/fiche-site.tsx");
const operations = lire("../components/admin/operations-site.tsx");
const liaison = lire("../components/admin/liaison-site.ts");

function siteDe(patch = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Site test",
    tenant: { name: "Client test", slug: "client-test" },
    url: "https://www.client-test.com",
    site_type: "vitrine",
    domain_expires_at: null,
    archived_at: null,
    public_access_disabled: false,
    public_access_verified: false,
    last_seen_at: null,
    template_version: "1",
    joignable: "joignable",
    actif: true,
    deploiement: {
      github_repository: "philiusdev/site-test",
      vercel_project_id: "prj_abc123",
      statut: "ready",
      updated_at: null,
    },
    ...patch,
  };
}

const sansLiaison = (patch = {}) =>
  siteDe({
    deploiement: { github_repository: null, vercel_project_id: null, statut: null, updated_at: null },
    ...patch,
  });

const AVEC_TOUT = { peutProvisionner: true, peutModifier: true, peutDeployer: true };
// Administrateur : sites.manage + vercel.deploy, mais pas secrets.manage,
// donc pas le droit de provisionner (reprise) — le cas « lier le détecté ».
const SANS_PROVISION = { peutProvisionner: false, peutModifier: true, peutDeployer: true };
const SANS_DROIT = { peutProvisionner: false, peutModifier: false, peutDeployer: false };

const SUGGESTIONS = {
  vercel: { id: "prj_detecte1", nom: "site-test", domaines: ["www.client-test.com"] },
  github: { full_name: "PhiliusDev/site-test", url: "https://github.com/PhiliusDev/site-test", description: "Vitrine" },
  avertissements: [],
};
const AUCUNE_SUGGESTION = { vercel: null, github: null, avertissements: [] };

/* ------------------------------------------------------------------ *
 * Priorite executable : une vraie correction par ligne, pas un champ. *
 * ------------------------------------------------------------------ */

test("pas de projet, droit de provisionner : « Déployer sur Vercel » execute la reprise depuis la liste", () => {
  const executables = propositionsExecutables(sansLiaison(), AVEC_TOUT, false, null);
  assert.equal(executables[0].kind, "vercel");
  assert.equal(executables[0].mode, "deployer");
  assert.equal(executables[0].libelle, "Déployer sur Vercel");
  // Le manuel reste en repli, jamais en geste principal.
  assert.ok(executables.some((e) => e.mode === "manuel" && e.libelle === "Saisir un autre projet"));
});

test("adresse en .invalid sans projet : le déploiement (vraie URL créée par mgs) est primaire, « Corriger l'adresse » en secondaire", () => {
  const site = sansLiaison({ url: "https://site-test.invalid" });
  const executables = propositionsExecutables(site, AVEC_TOUT, false, null);
  assert.equal(executables[0].mode, "deployer");
  const adresse = executables.findIndex((e) => e.kind === "adresse");
  assert.ok(adresse > 0, "la correction manuelle reste dans les Options");
  assert.equal(executables[adresse].mode, "manuel");
  assert.equal(executables[adresse].libelle, "Corriger l’adresse");
});

test("sans droit de provisionner mais sites.manage : le projet détecté devient l'action primaire, liée en un clic", () => {
  const executables = propositionsExecutables(sansLiaison(), SANS_PROVISION, true, SUGGESTIONS);
  assert.equal(executables[0].kind, "vercel-lier");
  assert.equal(executables[0].mode, "lier-detecte");
  assert.equal(executables[0].libelle, "Lier le projet détecté : site-test");
  assert.deepEqual(corpsLiaisonSuggestionVercel(executables[0].suggestionVercel), {
    vercel_project_id: "prj_detecte1",
  });
  // Aucun déploiement proposé sans le droit de provisionner.
  assert.ok(!executables.some((e) => e.mode === "deployer"));
});

test("sans provision et sans candidat détecté : renvoi honnête à la fiche, manuel « saisir un autre » en repli", () => {
  const executables = propositionsExecutables(sansLiaison(), SANS_PROVISION, true, AUCUNE_SUGGESTION);
  assert.equal(executables[0].mode, "fiche");
  assert.equal(executables[0].libelle, "Lier le projet depuis la fiche");
  assert.ok(executables.some((e) => e.mode === "manuel" && e.libelle === "Saisir un autre projet"));
});

test("suggestions pas encore chargées : résolution au clic, jamais une requête par ligne au chargement", () => {
  const executables = propositionsExecutables(sansLiaison(), SANS_PROVISION, false, null);
  assert.equal(executables[0].mode, "resoudre");
  assert.equal(executables[0].libelle, "Lier un projet existant");
});

test("projet lié, dépôt manquant, dépôt détecté : « Lier {full_name} » direct avec le payload exact", () => {
  const site = siteDe({
    deploiement: { github_repository: null, vercel_project_id: "prj_abc123", statut: "ready", updated_at: null },
  });
  const executables = propositionsExecutables(site, AVEC_TOUT, true, SUGGESTIONS);
  assert.equal(executables[0].kind, "depot");
  assert.equal(executables[0].mode, "lier-detecte");
  assert.equal(executables[0].libelle, "Lier PhiliusDev/site-test");
  assert.deepEqual(corpsLiaisonSuggestionGithub(executables[0].suggestionGithub), {
    github_repository: "PhiliusDev/site-test",
  });
});

test("projet lié, dépôt manquant, aucun candidat : action vers la fiche (section Git), libellée honnêtement", () => {
  const site = siteDe({
    deploiement: { github_repository: null, vercel_project_id: "prj_abc123", statut: "ready", updated_at: null },
  });
  const executables = propositionsExecutables(site, AVEC_TOUT, true, AUCUNE_SUGGESTION);
  assert.equal(executables[0].mode, "fiche");
  assert.equal(executables[0].libelle, "Lier le dépôt depuis la fiche");
});

test("tout lié mais injoignable : « Redéployer » direct, seulement avec vercel.deploy", () => {
  const site = siteDe({ joignable: "injoignable" });
  const executables = propositionsExecutables(site, AVEC_TOUT, false, null);
  assert.deepEqual(
    executables.map((e) => [e.kind, e.mode]),
    [["redeployer", "redeployer"]],
  );
  assert.deepEqual(propositionsExecutables(site, SANS_DROIT, false, null), []);
});

test("priorité complète : pas de projet avant pas de dépôt avant ne répond pas", () => {
  const site = siteDe({
    joignable: "injoignable",
    deploiement: { github_repository: null, vercel_project_id: "prj_abc123", statut: "ready", updated_at: null },
  });
  const executables = propositionsExecutables(site, AVEC_TOUT, true, SUGGESTIONS);
  assert.equal(executables[0].kind, "depot");
  assert.equal(executables[executables.length - 1].kind, "redeployer");
});

test("aucun droit : aucune proposition executable, donc aucun bouton sur la ligne", () => {
  assert.deepEqual(propositionsExecutables(sansLiaison({ url: "https://x.invalid" }), SANS_DROIT, true, SUGGESTIONS), []);
  assert.deepEqual(propositionsExecutables(sansLiaison({ archived_at: "2026-01-01T00:00:00Z" }), AVEC_TOUT, true, SUGGESTIONS), []);
});

test("projet lié mais adresse fictive : corriger l'adresse reste le geste primaire (pas de reprise possible)", () => {
  const site = siteDe({ url: "https://site-test.invalid" });
  const executables = propositionsExecutables(site, AVEC_TOUT, false, null);
  assert.equal(executables[0].kind, "adresse");
  assert.equal(executables[0].mode, "manuel");
});

/* ------------------------------------------------------------------ *
 * Détection mgs : relue strictement, affichée seulement si elle     *
 * existe, jamais inventée.                                           *
 * ------------------------------------------------------------------ */

test("analyserSuggestionsSite relit le contrat {vercel:{id,nom,domaines},github:{full_name,url,description}}", () => {
  assert.deepEqual(
    analyserSuggestionsSite({
      vercel: { id: "prj_abc123", nom: "site-test", domaines: ["www.client-test.com", 42, ""] },
      github: { full_name: "PhiliusDev/site-test", url: "https://github.com/PhiliusDev/site-test", description: "Vitrine" },
      avertissements: ["Un autre projet porte ce domaine.", 12],
    }),
    {
      vercel: { id: "prj_abc123", nom: "site-test", domaines: ["www.client-test.com"] },
      github: { full_name: "PhiliusDev/site-test", url: "https://github.com/PhiliusDev/site-test", description: "Vitrine" },
      avertissements: ["Un autre projet porte ce domaine."],
    },
  );
});

test("un candidat hors format ou absent vaut null : rien n'est proposé à la liaison", () => {
  assert.deepEqual(analyserSuggestionsSite({ vercel: null, github: null, avertissements: [] }), AUCUNE_SUGGESTION);
  assert.deepEqual(
    analyserSuggestionsSite({ vercel: { id: "sans-prefixe", nom: "x" }, github: { full_name: "sans-format" } }),
    AUCUNE_SUGGESTION,
  );
  assert.equal(analyserSuggestionsSite(null), null);
  assert.equal(analyserSuggestionsSite("pas un objet"), null);
});

test("chargerSuggestionsSite appelle le relais console et lève le refus mgs tel quel", async () => {
  const original = globalThis.fetch;
  let capture = null;
  globalThis.fetch = async (url, init) => {
    capture = { url: String(url), init };
    return Response.json(SUGGESTIONS, { status: 200 });
  };
  try {
    const suggestions = await chargerSuggestionsSite("11111111-1111-4111-8111-111111111111");
    assert.equal(capture.url, "/api/admin/sites/11111111-1111-4111-8111-111111111111/suggestions");
    assert.deepEqual(suggestions, SUGGESTIONS);
  } finally {
    globalThis.fetch = original;
  }
  globalThis.fetch = async () => Response.json({ error: "Plateforme indisponible." }, { status: 503 });
  try {
    await assert.rejects(() => chargerSuggestionsSite("x"), /Plateforme indisponible\./);
  } finally {
    globalThis.fetch = original;
  }
});

test("la route relais suggestions exige sites.manage et relaie vers /v1/admin/sites/{id}/suggestions", () => {
  const route = lire("../app/api/admin/sites/[siteId]/suggestions/route.ts");
  assert.match(route, /export async function GET\(/);
  assert.match(route, /requirePlatformPermission\(request, "sites\.manage"\)/);
  assert.match(route, /proxyAdmin\(request, \{\s*chemin: `\/v1\/admin\/sites\/\$\{encodeURIComponent\(siteId\)\}\/suggestions`/);
});

/* ------------------------------------------------------------------ *
 * Exécution depuis la liste : step-up partagé, lien après succès,    *
 * rechargement — sans dupliquer la logique de la fiche.              *
 * ------------------------------------------------------------------ */

test("le demandeur partagé de déploiement garde confirmation reprise + code personnel + payload exact", () => {
  assert.match(operations, /export function demanderPremierDeploiement\(/);
  assert.match(operations, /seront renouvelés \(l’ancien secret cessera de fonctionner\)/);
  assert.match(operations, /fetchAvecReauthentification\("\/api\/admin\/sites\/deploy", \{[\s\S]{0,200}body: JSON\.stringify\(\{ site_id: args\.site\.id, reprise: true \}\)/);
  assert.match(operations, /estAnnulationStepUp\(reponse\)\) return;/);
});

test("le demandeur partagé de redéploiement garde confirmation + code personnel + route redeploy", () => {
  assert.match(operations, /export function demanderRedeploiement\(/);
  assert.match(operations, /fetchAvecReauthentification\(`\/api\/admin\/sites\/\$\{encodeURIComponent\(args\.site\.id\)\}\/redeploy`/);
  assert.match(operations, /libelleConfirmer: "Redéployer en production"/);
});

test("la fiche consomme les mêmes demandeurs (aucune seconde copie de la logique)", () => {
  assert.match(operations, /const lancerPremierDeploiement = \(\) => \{\s*\n\s*demanderPremierDeploiement\(\{/);
  assert.match(operations, /const lancerRedeploiement = \(\) => \{\s*\n\s*demanderRedeploiement\(\{/);
  assert.match(operations, /onClick=\{lancerPremierDeploiement\}/);
  assert.match(operations, /onClick=\{lancerRedeploiement\}/);
});

test("la liste exécute déployer/redéployer via ces demandeurs, affiche le website_url rendu et relit la page", () => {
  assert.match(tableau, /demanderPremierDeploiement\(\{\s*\n\s*site: \{ id: site\.id, name: site\.name \}/);
  assert.match(tableau, /demanderRedeploiement\(\{\s*\n\s*site: \{ id: site\.id, name: site\.name \}/);
  assert.match(tableau, /lien: urlHttpExterne\(resultat\.website_url\)/);
  assert.match(tableau, /href=\{correctionResultat\.lien\}/);
  assert.match(tableau, /onSucces: \(\) => rafraichirApresLiaison\(\),/);
  // Aucun appel step-up recopied dans la liste : un seul demandeur partagé.
  assert.doesNotMatch(tableau, /fetchAvecReauthentification/);
});

test("la liste lie le détecté par le PATCH direct (demanderLiaisonDetectee), manuel seulement en repli", () => {
  assert.match(liaison, /export function demanderLiaisonDetectee\(/);
  assert.match(liaison, /patchLiaisonSite\(args\.site\.id, args\.corps\)/);
  assert.match(tableau, /demanderLiaisonDetectee\(\{/);
  assert.match(tableau, /corpsLiaisonSuggestionVercel\(executable\.suggestionVercel\)/);
  assert.match(tableau, /corpsLiaisonSuggestionGithub\(executable\.suggestionGithub\)/);
  assert.match(liaison, /Saisir un autre projet/);
  assert.match(liaison, /Saisir un autre dépôt/);
  // Les libellés détectés portent la valeur rendue par mgs.
  assert.match(liaison, /Lier le projet détecté : \$\{suggestions\.vercel\.nom\}/);
  assert.match(liaison, /libelle: `Lier \$\{suggestions\.github\.full_name\}`/);
});

test("les suggestions de la liste sont chargées à l'ouverture du menu Options, pas au rendu des lignes", () => {
  const debutMenu = tableau.indexOf("function basculerMenu");
  const finMenu = tableau.indexOf("const peutModifierSites", debutMenu);
  const trancheMenu = tableau.slice(debutMenu, finMenu);
  assert.match(trancheMenu, /void chargerSuggestions\(site\)\.catch/);
  assert.match(trancheMenu, /roleAutorisePermission\(role, "sites\.manage"\)/);
  assert.match(trancheMenu, /aUnChampNonLie/);
  // La résolution au clic est le second (et seul autre) déclencheur.
  assert.match(tableau, /await chargerSuggestions\(site\)/);
  // Le rendu d'une ligne ne lit que le cache : aucun appel de détection par ligne.
  const renduLignes = tableau.slice(tableau.indexOf("{sites.map((site) => {"));
  assert.doesNotMatch(renduLignes, /chargerSuggestions\(|chargerSuggestionsSite\(/);
});

test("le menu Options affiche chargement, refus et avertissements de détection tels quels", () => {
  assert.match(tableau, /suggestionsErreurParSite\[site\.id\]/);
  assert.match(tableau, /suggestionsSite\?\.avertissements\.map/);
  assert.match(tableau, /Détection du projet Vercel et du dépôt GitHub…/);
});

/* ------------------------------------------------------------------ *
 * Fiche site : carte « Détecté » seulement si candidat, garde par    *
 * sites_manage, formulaire manuel conservé en repli.                 *
 * ------------------------------------------------------------------ */

test("la fiche affiche « Détecté : {projet/dépôt} » + bouton Lier seulement pour un champ non lié", () => {
  assert.match(fiche, /suggestionsDuSite\?\.vercel &&\s*\n?\s*!detail\.development\?\.vercel_project_id/);
  assert.match(fiche, /<strong>Détecté : \{suggestionsDuSite\.vercel\.nom\}<\/strong>/);
  assert.match(fiche, /suggestionsDuSite\?\.github &&\s*\n?\s*!detail\.development\?\.github_repository/);
  assert.match(fiche, /<strong>Détecté : \{suggestionsDuSite\.github\.full_name\}<\/strong>/);
  assert.match(fiche, /Lier ce projet/);
  assert.match(fiche, /Lier ce dépôt/);
  assert.match(fiche, /corpsLiaisonSuggestionVercel\(suggestion\)/);
  assert.match(fiche, /corpsLiaisonSuggestionGithub\(suggestion\)/);
  assert.match(fiche, /demanderLiaisonDetectee\(\{/);
});

test("la fiche charge les suggestions paresseusement, section Développement ouverte, garde sites_manage", () => {
  assert.match(fiche, /section !== "development"/);
  assert.match(fiche, /donnees\?\.permissions\.sites_manage === true/);
  assert.match(fiche, /chargerSuggestionsSite\(siteIdPourSuggestions as string\)/);
  // Le formulaire manuel reste en place sous les cartes.
  assert.match(fiche, /id="liaison-depot"/);
  assert.match(fiche, /id="liaison-projet"/);
  assert.match(fiche, /Enregistrer la liaison/);
});

test("après liaison détectée depuis la fiche, détail et liste sont relus et le lien de mgs s'affiche", () => {
  assert.match(fiche, /Adresse publique : \$\{reponse\.url_publique\}/);
  assert.match(fiche, /setTentative\(\(valeur\) => valeur \+ 1\);/);
  assert.match(fiche, /onLiaisonMiseAJour\?\.\(\)/);
  assert.match(fiche, /setTentativeSuggestions\(\(valeur\) => valeur \+ 1\);/);
});
