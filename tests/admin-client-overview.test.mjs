import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const route = readFileSync(
  new URL("../app/api/admin/clients/[userId]/overview/route.ts", import.meta.url),
  "utf8",
);
const fiche = readFileSync(
  new URL("../components/admin/fiche-client.tsx", import.meta.url),
  "utf8",
);
const registre = readFileSync(
  new URL("../components/admin/registre-admins.tsx", import.meta.url),
  "utf8",
);

test("la fiche client est une lecture relayee a mgs-vps apres la garde clients.view", () => {
  assert.match(route, /requirePlatformPermission\(request, "clients\.view"\)/);
  assert.match(route, /if \("response" in authorization\) return authorization\.response;/);
  assert.match(route, /encodeURIComponent\(userId\)/);
  assert.match(route, /chemin: `\/v1\/admin\/clients\/\$\{encodeURIComponent\(userId\)\}\/overview`/);
  assert.match(route, /proxyAdmin\(request,/);
  // La route ne lit ni n'ecrit dans une base : elle relaie, comme les membres.
  assert.doesNotMatch(route, /getAdminClient|supabase|\.from\(|pseudo|SERVICE_ROLE/);
  assert.doesNotMatch(route, /export async function (POST|PUT|PATCH|DELETE)/);
});

test("la fiche affiche identite, espaces et sites, achats, demarches et tickets", () => {
  assert.match(fiche, /\/api\/admin\/clients\/\$\{encodeURIComponent\(idClient\)\}\/overview/);
  assert.match(fiche, /Adresse e-mail/);
  assert.match(fiche, /E-mail vérifié/);
  assert.match(fiche, /Membre depuis/);
  assert.match(fiche, /Vérification en deux étapes/);
  assert.match(fiche, /Rôle plateforme/);
  assert.match(fiche, /Espaces et sites/);
  assert.match(fiche, /Achats/);
  assert.match(fiche, /Démarches et tickets/);
  assert.match(fiche, /Aucune démarche/);
  assert.match(fiche, /Aucun ticket/);
  assert.match(fiche, /Non renseigné/);
  // Formatters de la console : dates via affichage, centimes via le contrat partage.
  assert.match(fiche, /displayDate/);
  assert.match(fiche, /formaterMontant\(achat\.montant_cents/);
  assert.match(fiche, /Squelette/);
  assert.match(fiche, /Réponse invalide lors du chargement de la fiche du client/);
  // Refonte Clients : achats en liste sobre filetee, plus de tableau borde.
  assert.match(fiche, /className=\{styles\.achat\}/);
  assert.doesNotMatch(fiche, /TableauDonnees|colonnesAchats/);
});

test("la fiche client est en lecture seule, sauf le renvoi de lien par la nomination existante", () => {
  // Un seul POST : le renvoi de lien de connexion, par le meme chemin que la
  // nomination de membre (`POST /api/admin`, kind `site_admin`, step-up).
  assert.equal((fiche.match(/method:\s*"POST"/g) ?? []).length, 1);
  assert.match(fiche, /fetchAvecReauthentification\("\/api\/admin", \{/);
  assert.match(fiche, /kind: "site_admin",/);
  assert.match(fiche, /estAnnulationStepUp\(reponse\)/);
  assert.doesNotMatch(fiche, /method:\s*"(PUT|PATCH|DELETE)"/);
  assert.doesNotMatch(fiche, /<form[\s>]/);
  assert.doesNotMatch(fiche, />\s*(Retirer|Supprimer|Enregistrer|Valider)\s*</);
});

test("la fiche s'ouvre depuis la carte d'un membre du registre", () => {
  assert.match(registre, /import \{ FicheClient \} from "\.\/fiche-client";/);
  assert.match(registre, /Voir la fiche/);
  assert.match(registre, /setFicheClient\(\{ userId: membre\.user_id, libelle: identite\.principal \}\)/);
  assert.match(registre, /<FicheClient client=\{ficheClient\} onClose=\{\(\) => setFicheClient\(null\)\} \/>/);
});
