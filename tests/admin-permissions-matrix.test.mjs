import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import {
  NIVEAUX_ADMINISTRATION,
  estPermissionAdministration,
  roleAutorisePermission,
} from "../lib/permissions-administration.ts";
import { filtrerDemandesSelonPortee } from "../lib/agency-portee.ts";

const RACINE = new URL("..", import.meta.url).pathname;
const ADMIN = path.join(RACINE, "app", "api", "admin");

/** Routes publiques declarees : connexion, session, sortie, code de connexion. */
const ROUTES_PUBLIQUES = new Set([
  "app/api/admin/connexion/route.ts",
  "app/api/admin/session/route.ts",
  "app/api/admin/deconnexion/route.ts",
]);

/** Niveaux acceptes par requirePlatformAdmin. */
const NIVEAUX = new Set(NIVEAUX_ADMINISTRATION);

async function* marcher(repertoire) {
  for (const entree of await readdir(repertoire, { withFileTypes: true })) {
    const chemin = path.join(repertoire, entree.name);
    if (entree.isDirectory()) yield* marcher(chemin);
    else if (entree.isFile() && entree.name === "route.ts") yield chemin;
  }
}

const GARDE = /requirePlatformPermission|requirePlatformAdmin|exigerEspaceAdmin|exigerReauthentification|exigerCodePersonnel|authenticateSite|exigerSecretCron|verifierOrigineMutation/;

test("chaque route admin porte une garde approuvee et des permissions du catalogue", async () => {
  const fichiers = [];
  for await (const fichier of marcher(ADMIN)) fichiers.push(fichier);
  assert.ok(fichiers.length > 40, "le balayage trouve les routes");

  const permissionsVues = new Set();
  const manquantes = [];
  const permissionsInconnues = [];
  const niveauxInconnus = [];

  for (const fichier of fichiers) {
    const rel = path.relative(RACINE, fichier).split(path.sep).join("/");
    const src = await readFile(fichier, "utf8");

    if (!GARDE.test(src)) {
      if (!ROUTES_PUBLIQUES.has(rel)) manquantes.push(rel);
      continue;
    }
    for (const match of src.matchAll(/requirePlatformPermission\(\s*[^,]+,\s*"([a-z_.]+)"/g)) {
      const permission = match[1];
      permissionsVues.add(permission);
      if (!estPermissionAdministration(permission)) permissionsInconnues.push(`${rel}: ${permission}`);
    }
    for (const match of src.matchAll(/requirePlatformAdmin\(\s*request(?:\s*,\s*"([a-z_]+)")?/g)) {
      if (match[1] && !NIVEAUX.has(match[1])) niveauxInconnus.push(`${rel}: ${match[1]}`);
    }
    for (const match of src.matchAll(/exigerEspaceAdmin\(\s*[^,]+,\s*"([a-z_.]+)"/g)) {
      const permission = match[1];
      permissionsVues.add(permission);
      if (!estPermissionAdministration(permission)) permissionsInconnues.push(`${rel}: ${permission}`);
    }
  }

  assert.deepEqual(manquantes, [], "routes sans garde approuvee et hors liste publique");
  assert.deepEqual(permissionsInconnues, [], "permissions hors catalogue");
  assert.deepEqual(niveauxInconnus, [], "niveaux hors catalogue");
  assert.ok(permissionsVues.size >= 20, "le balayage des permissions est reel");
});

test("les mutations declaratives n'ouvrent pas aux roles les plus faibles", () => {
  // Un `read_only`, un `support` et un `accounting` ne doivent jamais
  // detenir une permission de deploiement, de secrets ou d'administration.
  const interdites = [
    "sites.credentials.manage",
    "platform_admins.manage",
    "secrets.manage",
    "production.deploy",
    "vercel.deploy",
    "development.edit",
    "agency.manage",
    "billing.manage",
    "sites.manage",
    "clients.manage",
    "support.manage",
    "announcements.manage",
    "github.manage",
    "dossier_tracking.manage",
  ];
  for (const permission of interdites) {
    assert.equal(estPermissionAdministration(permission), true, permission);
    assert.equal(roleAutorisePermission("read_only", permission), false, `read_only ${permission}`);
  }
  // `support` gere le support, pas les deploiements ni la facturation.
  for (const permission of ["vercel.deploy", "production.deploy", "billing.manage", "sites.manage"]) {
    assert.equal(roleAutorisePermission("support", permission), false, `support ${permission}`);
  }
  // `accounting` ne touche pas aux secrets ni aux roles.
  for (const permission of ["secrets.manage", "platform_admins.manage", "sites.credentials.manage"]) {
    assert.equal(roleAutorisePermission("accounting", permission), false, `accounting ${permission}`);
  }
  // `developer` ne touche ni a la facturation ni aux administrateurs.
  for (const permission of ["billing.manage", "platform_admins.manage", "secrets.manage"]) {
    assert.equal(roleAutorisePermission("developer", permission), false, `developer ${permission}`);
  }
});

test("deux espaces distincts ne voient pas les demandes l'un de l'autre", () => {
  const demandes = [
    { id: "d-1", tenant_id: "espace-a" },
    { id: "d-2", tenant_id: "espace-a" },
    { id: "d-3", tenant_id: "espace-b" },
  ];
  const agentA = filtrerDemandesSelonPortee(demandes, ["espace-a"]);
  const agentB = filtrerDemandesSelonPortee(demandes, ["espace-b"]);
  const plateforme = filtrerDemandesSelonPortee(demandes, null);

  assert.deepEqual(agentA.map((d) => d.id), ["d-1", "d-2"]);
  assert.deepEqual(agentB.map((d) => d.id), ["d-3"]);
  assert.deepEqual(plateforme.map((d) => d.id), ["d-1", "d-2", "d-3"]);

  // Un identifiant etranger repond 404, pas 403 : l'existence n'est pas diviulguee.
  const agentAInconnu = filtrerDemandesSelonPortee(demandes.filter((d) => d.id === "d-3"), ["espace-a"]);
  assert.deepEqual(agentAInconnu, [], "l'espace etranger n'est pas visible");
});

test("la garde plateforme renvoie 403 (jamais 500 ni 200) quand le role ne suffit pas", async () => {
  const source = await readFile(
    new URL("../lib/platform-admin-auth.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /Droits insuffisants/);
  assert.match(source, /status:\s*403/);
  // La permission inconnue ferme la porte avec 403, pas avec une exception.
  assert.match(source, /Permission inconnue/);
  const agence = await readFile(
    new URL("../lib/agency-requests.ts", import.meta.url),
    "utf8",
  );
  // L'ancienne garde d'espace des demandes est retiree : refus explicite
  // 503, jamais un acces accorde ; les routes relaiees gardent
  // requirePlatformPermission (voir le balayage ci-dessus).
  assert.match(agence, /AGENCE_METIER_NON_PORTE/);
  assert.match(agence, /status:\s*503/);
  assert.doesNotMatch(agence, /@supabase\/|getAdminClient|creerClientServeur/);
});
