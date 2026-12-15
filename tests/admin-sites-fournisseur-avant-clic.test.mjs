import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");

const operationsSite = lire("components/admin/operations-site.tsx");
const tableauSites = lire("components/admin/tableau-sites.tsx");
const liaisonSite = lire("components/admin/liaison-site.ts");
const ficheSite = lire("components/admin/fiche-site.tsx");

const { propositionsExecutables } = await import("../components/admin/liaison-site.ts");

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

const DROITS = { peutProvisionner: true, peutModifier: true, peutDeployer: true };

/* ------------------------------------------------------------------ *
 * Liste des sites : une cause Vercel deja connue pour la ligne retire
 * les ecritures Vercel des propositions, avant tout clic ou step-up.
 * ------------------------------------------------------------------ */

test("liste : Vercel indisponible connu retire deployer et lier un projet Vercel, pas le depot", () => {
  const site = sansLiaison({ joignable: "injoignable" });
  const modes = propositionsExecutables(site, { ...DROITS, vercelIndisponible: true }, false, null).map(
    (executable) => `${executable.kind}:${executable.mode}`,
  );
  assert.ok(!modes.some((mode) => mode.startsWith("vercel:")), modes.join(", "));
  assert.ok(!modes.some((mode) => mode.startsWith("vercel-lier:")), modes.join(", "));
  assert.ok(modes.some((mode) => mode.startsWith("depot:")), modes.join(", "));
});

test("liste : Vercel indisponible connu retire le redeploiement propose", () => {
  const site = siteDe({ joignable: "injoignable" });
  const sansFlag = propositionsExecutables(site, DROITS, false, null).map((executable) => executable.mode);
  assert.ok(sansFlag.includes("redeployer"), sansFlag.join(", "));
  const avecFlag = propositionsExecutables(site, { ...DROITS, vercelIndisponible: true }, false, null);
  assert.deepEqual(avecFlag, []);
});

test("liste : la cause du sondage de statut de la ligne alimente le flag des propositions", () => {
  assert.match(tableauSites, /vercelIndisponible: causeStatutVercel !== null/);
  assert.match(liaisonSite, /vercelIndisponible\?: boolean;/);
});

/* ------------------------------------------------------------------ *
 * Fiche, branche premier deploiement : la meme prop erreurVercel que   *
 * la branche principale desactive aussi l'ecriture de reprise.        *
 * ------------------------------------------------------------------ */

test("operations-site : le premier deploiement est desactive quand Vercel est indisponible", () => {
  assert.match(
    operationsSite,
    /disabled=\{!permissions\.sitesProvision \|\| premierDeploiementEnCours \|\| vercelIndisponible\}/,
  );
  const branche = operationsSite.slice(operationsSite.indexOf("if (!vercelProjectId)"));
  assert.match(branche, /Fournisseur Vercel indisponible/);
  assert.match(branche, /Connexions fournisseurs/);
});

/* ------------------------------------------------------------------ *
 * Fiche : les autres ecritures Vercel (retablissement, annulation,     *
 * liaison detectee, archivage d'un site relie) sont desactivees par   *
 * l'erreur deja lue, avant la confirmation et le code personnel.      *
 * ------------------------------------------------------------------ */

test("fiche : retablir et annuler un deploiement sont desactives quand Vercel est indisponible", () => {
  assert.match(ficheSite, /disabled=\{actionDeploymentId !== null \|\| Boolean\(erreurVercelFiche\)\}/);
  assert.match(ficheSite, /Vercel indisponible : vérifiez les Connexions fournisseurs/);
});

test("fiche : lier le projet detecte est desactive quand Vercel est indisponible", () => {
  assert.match(
    ficheSite,
    /disabled=\{sauvegardeLiaison \|\| liaisonDetecteeEnCours \|\| Boolean\(erreurVercelFiche\)\}/,
  );
});

test("fiche : archiver ou reprendre un site relie a Vercel est desactive quand Vercel est indisponible", () => {
  assert.match(ficheSite, /const blocageVercelArchive =\s*Boolean\(erreurVercelFiche\)/);
  assert.match(ficheSite, /disabled=\{!peutArchiverSite \|\| blocageVercelArchive\}/);
});
