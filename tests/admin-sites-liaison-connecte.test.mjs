import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const {
  decisionLiaisonFournisseur,
  libelleLiaison,
  TITRE_LIAISON_NON_VERIFIEE_DEPUIS_LISTE,
} = await import("../components/admin/liaison-site.ts");

const tableau = lire("../components/admin/tableau-sites.tsx");
const fiche = lire("../components/admin/fiche-site.tsx");
const css = lire("../components/admin/panneau-sites.module.css");

const TITRES = {
  titreAbsent: "Aucun fournisseur référencé pour ce site",
  titreLieNonVerifie: TITRE_LIAISON_NON_VERIFIEE_DEPUIS_LISTE,
  titreConnecte: "Fournisseur interrogé avec succès lors de la dernière synchronisation",
};

/* ------------------------------------------------------------------ *
 * Table de decision : present/absent x preuve x cause explicite.     *
 * ------------------------------------------------------------------ */

test("absent : « non lié » neutre, meme si une preuve ou une cause est passee par erreur", () => {
  const attendu = {
    etat: "absent",
    libelle: "non lié",
    ton: "neutre",
    titre: TITRES.titreAbsent,
    causeCourte: null,
    lienConnexionsFournisseurs: false,
  };
  assert.deepEqual(decisionLiaisonFournisseur({ present: false, ...TITRES }), attendu);
  assert.deepEqual(
    decisionLiaisonFournisseur({
      present: false,
      preuveVerifiee: true,
      causeCourte: "Jeton Vercel invalide ou expiré",
      jetonVercelInvalide: true,
      ...TITRES,
    }),
    attendu,
  );
});

test("lié vérifié : « lié · connecté » vert, titre de preuve, aucun lien systeme", () => {
  assert.deepEqual(decisionLiaisonFournisseur({ present: true, preuveVerifiee: true, ...TITRES }), {
    etat: "lie-connecte",
    libelle: "lié · connecté",
    ton: "vert",
    titre: TITRES.titreConnecte,
    causeCourte: null,
    lienConnexionsFournisseurs: false,
  });
});

test("lié sans preuve ni cause : « lié » seul, titre de non-verification exacte", () => {
  assert.equal(TITRE_LIAISON_NON_VERIFIEE_DEPUIS_LISTE, "Connexion fournisseur non vérifiée depuis cette liste");
  assert.deepEqual(decisionLiaisonFournisseur({ present: true, ...TITRES }), {
    etat: "lie",
    libelle: "lié",
    ton: "neutre",
    titre: TITRES.titreLieNonVerifie,
    causeCourte: null,
    lienConnexionsFournisseurs: false,
  });
  assert.deepEqual(
    decisionLiaisonFournisseur({ present: true, preuveVerifiee: false, causeCourte: null, ...TITRES }).etat,
    "lie",
  );
});

test("lié en échec jeton Vercel : « lié · connexion à vérifier », cause courte au titre, lien systeme seul", () => {
  assert.deepEqual(
    decisionLiaisonFournisseur({
      present: true,
      causeCourte: "Jeton Vercel invalide ou expiré",
      jetonVercelInvalide: true,
      ...TITRES,
    }),
    {
      etat: "lie-a-verifier",
      libelle: "lié · connexion à vérifier",
      ton: "orange",
      titre: "Jeton Vercel invalide ou expiré",
      causeCourte: "Jeton Vercel invalide ou expiré",
      lienConnexionsFournisseurs: true,
    },
  );
});

test("lié en échec générique ou non synchronisé après sondage : à vérifier, aucun lien systeme", () => {
  for (const causeCourte of ["Vercel a refusé.", "État Vercel non synchronisé"]) {
    const decision = decisionLiaisonFournisseur({
      present: true,
      causeCourte,
      jetonVercelInvalide: false,
      ...TITRES,
    });
    assert.equal(decision.etat, "lie-a-verifier", causeCourte);
    assert.equal(decision.libelle, "lié · connexion à vérifier");
    assert.equal(decision.ton, "orange");
    assert.equal(decision.titre, causeCourte);
    assert.equal(decision.lienConnexionsFournisseurs, false);
  }
  // Le drapeau jeton seul, sans cause relue, ne fabrique ni échec ni lien.
  const sansCause = decisionLiaisonFournisseur({
    present: true,
    jetonVercelInvalide: true,
    ...TITRES,
  });
  assert.equal(sansCause.etat, "lie");
  assert.equal(sansCause.lienConnexionsFournisseurs, false);
});

test("cause explicite et preuve ensemble : l'échec prime, jamais « connecté »", () => {
  const decision = decisionLiaisonFournisseur({
    present: true,
    preuveVerifiee: true,
    causeCourte: "Jeton Vercel invalide ou expiré",
    jetonVercelInvalide: true,
    ...TITRES,
  });
  assert.equal(decision.etat, "lie-a-verifier");
  assert.equal(decision.libelle, "lié · connexion à vérifier");
  assert.equal(decision.ton, "orange");
});

test("libelleLiaison historique : signature et verdict inchanges pour ses appelants", () => {
  assert.equal(libelleLiaison(true, true), "lié");
  assert.equal(libelleLiaison(true, false), "lié");
  assert.equal(libelleLiaison(false, true), "non lié");
  assert.equal(libelleLiaison(false, false), "non lié");
});

/* ------------------------------------------------------------------ *
 * Liste des sites : badges conditionnes, preuve = sondage deja lance. *
 * ------------------------------------------------------------------ */

test("badges de ligne : libelle, titre et ton viennent de la decision, jamais d'un statut fabriqué", () => {
  assert.match(tableau, /GitHub · \{decisionGithub\.libelle\}/);
  assert.match(tableau, /Vercel · \{decisionVercel\.libelle\}/);
  assert.match(tableau, /title=\{decisionGithub\.titre\}/);
  assert.match(tableau, /title=\{decisionVercel\.titre\}/);
  assert.match(tableau, /data-ton=\{decisionGithub\.ton\}/);
  assert.match(tableau, /data-ton=\{decisionVercel\.ton\}/);
  assert.doesNotMatch(tableau, /GitHub · \{libelleLiaison\(/);
  assert.doesNotMatch(tableau, /Vercel · \{libelleLiaison\(/);
});

test("liste GitHub : aucune preuve fournisseur dans le payload de liste, donc jamais « connecté » ici", () => {
  const debut = tableau.indexOf("const decisionGithub = decisionLiaisonFournisseur({");
  const fin = tableau.indexOf("const decisionVercel = decisionLiaisonFournisseur({", debut);
  assert.ok(debut > 0 && fin > debut, "decision GitHub de liste introuvable");
  const bloc = tableau.slice(debut, fin);
  assert.doesNotMatch(bloc, /preuveVerifiee/);
  assert.doesNotMatch(bloc, /causeCourte/);
  assert.match(bloc, /present: Boolean\(repo\)/);
});

test("liste Vercel : preuve = champ `synchronise` des reponses status deja chargees, cause = sondage relu", () => {
  assert.match(tableau, /preuveVerifiee: synchronisationVercelParSite\[site\.id\] === true/);
  assert.match(tableau, /synchronisationVercelParSite\[site\.id\] === false\s*\n\s*\? "État Vercel non synchronisé"/);
  assert.match(tableau, /causeCourte: causeStatutVercel\s*\n\s*\? libelleCauseStatutSite\(causeStatutVercel\)/);
  assert.match(tableau, /jetonVercelInvalide: estCauseJetonVercelInvalide\(causeStatutVercel\)/);
  // Meme reponse status que le sondage existant : aucune nouvelle requete par ligne.
  assert.match(tableau, /synchroniseFournisseur/);
  assert.match(tableau, /setSynchronisationVercelParSite\(\(courant\) => \(\{ \.\.\.courant, \.\.\.synchronisations \}\)\)/);
  assert.equal((tableau.match(/\/api\/admin\/sites\/\$\{site\.id\}\/status/g) ?? []).length, 2);
  // Le statut en base de la ligne ne devient jamais une preuve de connexion.
  assert.doesNotMatch(tableau, /preuveVerifiee: Boolean\(site\.deploiement/);
});

test("lien Connexions fournisseurs : badge Vercel seulement, sur decision jeton, navigation existante", () => {
  assert.match(
    tableau,
    /decisionVercel\.lienConnexionsFournisseurs \? \([\s\S]{0,400}onClick=\{\(\) => onNavigate\("development"\)\}[\s\S]{0,200}Voir Connexions fournisseurs/,
  );
  assert.equal((tableau.match(/onNavigate\("development"\)/g) ?? []).length, 1);
  assert.doesNotMatch(tableau, /decisionGithub\.lienConnexionsFournisseurs/);
});

test("pastille de liaison : vert sur preuve, orange sur cause explicite, neutre sinon", () => {
  assert.match(css, /\.pointLiaison\[data-ton="vert"\] \{\s*\n\s*background: var\(--success\);/);
  assert.match(css, /\.pointLiaison\[data-ton="orange"\] \{\s*\n\s*background: var\(--warning\);/);
});

/* ------------------------------------------------------------------ *
 * Fiche site, section Developpement : rattachement et connexion.      *
 * ------------------------------------------------------------------ */

test("fiche : deux faits nommes par fournisseur, rattachement en base puis connexion prouvee ou cause", () => {
  assert.match(fiche, /<dt>Dépôt GitHub<\/dt>/);
  assert.match(fiche, /<dt>Connexion GitHub<\/dt><dd title=\{decisionGithubFiche\.titre\}>\{libelleConnexionGithubFiche\}<\/dd>/);
  assert.match(fiche, /<dt>Projet Vercel<\/dt>/);
  assert.match(fiche, /<dt>Connexion Vercel<\/dt><dd title=\{decisionVercelFiche\.titre\}>\{libelleConnexionVercelFiche\}<\/dd>/);
  assert.match(fiche, /decisionGithubFiche\.etat === "lie-connecte"\s*\n\s*\? "Connecté"/);
  assert.match(fiche, /decisionVercelFiche\.etat === "lie-a-verifier"/);
});

test("fiche : les preuves viennent des integrations deja chargees, jamais en dur", () => {
  assert.match(fiche, /const decisionGithubFiche = decisionLiaisonFournisseur\(\{[\s\S]{0,600}preuveVerifiee: Boolean\(depotGitHub\)/);
  assert.match(fiche, /const decisionVercelFiche = decisionLiaisonFournisseur\(\{[\s\S]{0,600}preuveVerifiee: Boolean\(integrationsDuSite\) && !erreurVercelFiche/);
  assert.match(fiche, /causeCourte: depotGitHub \? null : \(integrationsDuSite\?\.github\.error \?\? null\)/);
  assert.match(fiche, /jetonVercelInvalide: estCauseJetonVercelInvalide\(\{ code: null, message: erreurVercelFiche \}\)/);
  assert.doesNotMatch(fiche, /preuveVerifiee:\s*true/);
});
