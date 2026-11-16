import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  chiffrementComptesDisponible,
  chiffrerJeton,
  dechiffrerJeton,
} from "../lib/comptes-fournisseurs.ts";
import {
  depotDepuisOrigine,
  ecrireFichierLocal,
  empreinte,
  listerDossierLocal,
  listerProjetsLocaux,
  lireFichierLocal,
} from "../lib/dossiers-locaux.ts";

const lireSource = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

test("un jeton chiffre ne se relit qu'avec la meme cle et sans alteration", () => {
  const cle = randomBytes(32).toString("base64");
  const autreCle = randomBytes(32).toString("base64");
  const precedente = process.env.MGS_COMPTES_FOURNISSEURS_CLE;
  try {
    delete process.env.MGS_COMPTES_FOURNISSEURS_CLE;
    assert.equal(chiffrementComptesDisponible(), false);
    assert.throws(() => chiffrerJeton("ghp_exemple"));

    process.env.MGS_COMPTES_FOURNISSEURS_CLE = cle;
    const jeton = "github_pat_11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyz";
    const chiffre = chiffrerJeton(jeton);
    assert.ok(!chiffre.includes(jeton));
    assert.notEqual(chiffrerJeton(jeton), chiffre, "chaque chiffrement a son propre IV");
    assert.equal(dechiffrerJeton(chiffre), jeton);

    const morceaux = chiffre.split(":");
    const dernier = morceaux[3];
    morceaux[3] = (dernier[0] === "A" ? "B" : "A") + dernier.slice(1);
    assert.equal(dechiffrerJeton(morceaux.join(":")), null, "une alteration est detectee");

    process.env.MGS_COMPTES_FOURNISSEURS_CLE = autreCle;
    assert.equal(dechiffrerJeton(chiffre), null, "une autre cle ne dechiffre pas");

    process.env.MGS_COMPTES_FOURNISSEURS_CLE = "trop-courte";
    assert.equal(chiffrementComptesDisponible(), false);
  } finally {
    if (precedente === undefined) delete process.env.MGS_COMPTES_FOURNISSEURS_CLE;
    else process.env.MGS_COMPTES_FOURNISSEURS_CLE = precedente;
  }
});

test("l'origine Git d'un dossier local donne le depot GitHub", () => {
  assert.equal(depotDepuisOrigine("https://github.com/philiusdev/FasoMode.git\n"), "philiusdev/FasoMode");
  assert.equal(depotDepuisOrigine("git@github.com:philiusdev/site.vitrine.git"), "philiusdev/site.vitrine");
  assert.equal(depotDepuisOrigine("https://gitlab.com/a/b.git"), null);
  assert.equal(depotDepuisOrigine(null), null);
});

async function racineTemporaire() {
  const base = await mkdtemp(join(tmpdir(), "mgs-dossiers-"));
  const racine = join(base, "Projects");
  const projet = join(racine, "vitrine");
  await mkdir(join(projet, ".git"), { recursive: true });
  await mkdir(join(projet, "app"), { recursive: true });
  await mkdir(join(projet, "node_modules", "x"), { recursive: true });
  await mkdir(join(racine, "pas-un-depot"), { recursive: true });
  await writeFile(join(projet, "app", "page.tsx"), "export default 1;\n");
  await writeFile(join(projet, ".env.local"), "SECRET=1\n");
  await writeFile(join(base, "hors-racine.txt"), "ne pas lire\n");
  await symlink(join(base, "hors-racine.txt"), join(projet, "lien-sortant.txt"));
  return { base, racine, projet };
}

test("seuls les dossiers Git de la racine sont des projets locaux", async () => {
  const { base, racine } = await racineTemporaire();
  try {
    const projets = await listerProjetsLocaux(racine);
    assert.deepEqual(projets.map((projet) => projet.id), ["vitrine"]);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test("la navigation locale masque secrets et dependances et ne sort pas du projet", async () => {
  const { base, racine } = await racineTemporaire();
  try {
    const entrees = await listerDossierLocal(racine, "vitrine", "");
    const noms = entrees.map((entree) => entree.nom);
    assert.ok(noms.includes("app"));
    assert.ok(!noms.includes(".env.local"));
    assert.ok(!noms.includes("node_modules"));
    assert.ok(!noms.includes(".git"));

    await assert.rejects(lireFichierLocal(racine, "vitrine", ".env.local"), { status: 403 });
    await assert.rejects(lireFichierLocal(racine, "vitrine", "../hors-racine.txt"), { status: 403 });
    await assert.rejects(lireFichierLocal(racine, "vitrine", "lien-sortant.txt"), { status: 403 });
    await assert.rejects(lireFichierLocal(racine, "..", "hors-racine.txt"), { status: 400 });
    await assert.rejects(lireFichierLocal(racine, "pas-un-depot", "x"), { status: 404 });
    await assert.rejects(
      ecrireFichierLocal(racine, "vitrine", "node_modules/x/index.js", "1", null),
      { status: 403 },
    );
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test("une ecriture locale exige la version lue et ne cree jamais par-dessus un fichier", async () => {
  const { base, racine, projet } = await racineTemporaire();
  try {
    const lu = await lireFichierLocal(racine, "vitrine", "app/page.tsx");
    assert.equal(lu.version, empreinte("export default 1;\n"));

    // Un autre editeur modifie le fichier entre la lecture et l'ecriture.
    await writeFile(join(projet, "app", "page.tsx"), "export default 2;\n");
    await assert.rejects(
      ecrireFichierLocal(racine, "vitrine", "app/page.tsx", "export default 3;\n", lu.version),
      { status: 409 },
    );
    assert.equal(await readFile(join(projet, "app", "page.tsx"), "utf8"), "export default 2;\n");

    const relu = await lireFichierLocal(racine, "vitrine", "app/page.tsx");
    const ecrit = await ecrireFichierLocal(racine, "vitrine", "app/page.tsx", "export default 3;\n", relu.version);
    assert.equal(ecrit.cree, false);
    assert.equal(await readFile(join(projet, "app", "page.tsx"), "utf8"), "export default 3;\n");

    await assert.rejects(
      ecrireFichierLocal(racine, "vitrine", "app/page.tsx", "x", null),
      { status: 409 },
      "version nulle sur un fichier existant : refus",
    );
    const cree = await ecrireFichierLocal(racine, "vitrine", "app/nouveau.ts", "export {};\n", null);
    assert.equal(cree.cree, true);
    await assert.rejects(
      ecrireFichierLocal(racine, "vitrine", "inexistant/fichier.ts", "1", null),
      { status: 404 },
    );
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test("l'explorateur GitHub demande la fiche du depot sans barre finale", () => {
  const route = lireSource("../app/api/admin/development/providers/github/repository/route.ts");
  // GitHub repond 404 a /repos/<owner>/<repo>/ : c'etait le « Dépôt introuvable ».
  assert.match(route, /return new URL\(endpoint \? `\$\{base\}\/\$\{endpoint\}` : base\);/);
  assert.doesNotMatch(route, /encodeURIComponent\(repo\)\}\/\$\{endpoint\}`/);
});

test("les jetons personnels ne sortent jamais du serveur et chaque ecriture est gardee", () => {
  const comptes = lireSource("../app/api/admin/development/comptes/route.ts");
  const fichiers = lireSource("../app/api/admin/development/comptes/fichiers/route.ts");
  const local = lireSource("../app/api/admin/development/local/route.ts");
  const lib = lireSource("../lib/comptes-fournisseurs.ts");
  const interfaceComptes = lireSource("../components/admin/comptes-fournisseurs.tsx");

  assert.doesNotMatch(lib, /COLONNES_COMPTE_PUBLIC =[^;]*token_chiffre/);
  assert.match(comptes, /\.select\(COLONNES_COMPTE_PUBLIC\)/);
  assert.doesNotMatch(comptes, /token_chiffre[^:]/);
  assert.match(lib, /compte\.admin_email !== demandeur && !compte\.shared/);

  for (const route of [comptes, fichiers, local]) {
    assert.match(route, /exigerCodePersonnel\(request, authorization\.email\)/);
  }
  assert.match(fichiers, /BRANCHE_COLLABORATION = \/\^mgs\\\/collaboration\\\//);
  assert.match(fichiers, /depot\.default_branch === parsed\.data\.branch/);
  assert.match(fichiers, /masquerSecrets\(parsed\.data\.content\)\.masquages > 0/);
  assert.match(local, /requirePlatformPermission\(request, "development\.edit"\)/);
  assert.match(lireSource("../lib/dossiers-locaux.ts"), /if \(process\.env\.VERCEL\) return null;/);
  assert.match(interfaceComptes, /github\.com\/settings\/personal-access-tokens\/new/);
  assert.match(interfaceComptes, /vercel\.com\/account\/tokens/);
  assert.match(interfaceComptes, /rel="noopener noreferrer"/);
  assert.match(interfaceComptes, /vérifié puis chiffré côté serveur/);
});

test("un nouveau projet suit les comptes personnels de son administrateur", () => {
  const provision = lireSource("../app/api/admin/sites/provision/route.ts");
  const deploy = lireSource("../app/api/admin/sites/deploy/route.ts");
  assert.match(provision, /compte_personnel: z\.boolean\(\)\.optional\(\)/);
  assert.match(provision, /configurationPublication\(authorization\.email, input\.compte_personnel === true\)/);
  assert.match(provision, /configuration\(personnelle\)/);
  assert.match(deploy, /githubOwner = personnelle \? personnelle\.github\.compte\.account_login/);
  assert.match(deploy, /compte_github_id: config\.compteGithubId/);
  assert.match(deploy, /configurationPersonnelleSite\(parsedReprise\.data\.site_id\)/);
});

test("le mode compte unique sert pour les nouvelles creations et laisse les comptes personnels actifs", () => {
  const lib = lireSource("../lib/comptes-fournisseurs.ts");
  const mode = lireSource("../app/api/admin/development/comptes/mode/route.ts");
  const comptes = lireSource("../app/api/admin/development/comptes/route.ts");
  const migration = lireSource("../supabase/migrations/202611070001_comptes_fournisseurs_admin.sql");

  // Le compte unique de l'entreprise sert pour les NOUVEAUTES (provisionnement) :
  // configurationPublication ignore les choix personnels en mode unique.
  assert.match(lib, /if \(mode\.mode === "unique"\) \{\n\s+if \(!mode\.compte_github_id\) return \{ mode, personnelle: null \};/);
  // Existants d'abord, puis le compte unique, puis les jetons serveur :
  // les administrateurs personnels restent actifs pour leurs propres sites.
  assert.match(lib, /const sitePerso = await jetonsSiteLies\(admin, siteId\);/);
  assert.doesNotMatch(lib, /mode\.mode === "unique" && !estCompteUnique\(mode, compte\.id\)\) \{\n\s+return \{ erreur: MESSAGE_COMPTES_DESACTIVES/);
  assert.match(mode, /requirePlatformPermission\(request, "platform_admins\.manage"\)/);
  assert.match(mode, /exigerReauthentification\(request, authorization\.email\)/);
  assert.match(comptes, /mode\.mode === "unique" && !roleAutorisePermission\(authorization\.role, "platform_admins\.manage"\)/);
  // Le compte designe publie pour toute la plateforme : le deconnecter ne doit
  // pas rabattre les nouveaux projets sur les jetons serveur en silence.
  assert.match(comptes, /if \(estCompteUnique\(mode, cible\.id\)\) \{[\s\S]{0,320}status: 409/);
  assert.match(migration, /create table if not exists public\.admin_provider_mode/);
  assert.match(migration, /revoke all on public\.admin_provider_mode from public, anon, authenticated;/);
});
