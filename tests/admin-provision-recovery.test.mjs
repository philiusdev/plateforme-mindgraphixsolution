import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("provision : l'ecran reprend l'identifiant client pris avec des suggestions serves", async () => {
  const route = await lire("../app/api/admin/sites/provision/route.ts");
  // Suggestions de slug (`CLIENT_EXISTE`, 409), depot deja associe
  // (`REPOS_ASSEZ_SITE`) et unicite du nom sont produits par mgs-vps ;
  // la console relaie le corps apres ses verrous et rend le 409 tel quel,
  // ce que la modale consomme (second test ci-dessous).
  assert.match(route, /const CHEMIN = "\/v1\/admin\/sites\/provision"/);
  assert.match(route, /requirePlatformPermission\(request, "sites\.provision"\)/);
  assert.match(route, /proxyAdmin\(request, \{ chemin: CHEMIN, body: corps \}\)/);
  assert.doesNotMatch(route, /slugsLibres|CLIENT_EXISTE|REPOS_ASSEZ_SITE|verifierDisponibiliteNom|getAdminClient|23505/);
});

test("modal : suggestions et site_id sont relus dans details quand le relais les y range", async () => {
  const modal = await lire("../components/admin/provisionner-site.tsx");
  // proxyAdmin rend { error, code, details: { suggestions | site_id } } sur
  // les refus imbriques de mgs : l'ecran lit details en repli du plat.
  assert.match(modal, /details\?\.suggestions/);
  assert.match(modal, /details\?\.site_id/);
});

test("modal : retentative proposée apres l'echec du provisionnement", async () => {
  const modal = await lire("../components/admin/provisionner-site.tsx");
  // Signature optionnelle pour le rejoue post-erreur.
  assert.match(modal, /async function provisionner\(event\?: FormEvent<HTMLFormElement>\)/);
  // Bouton de réessai dans la zone d'erreur.
  assert.match(modal, /void provisionner\(\)/);
  assert.match(modal, /className="text-button" type="button"[^>]*onClick=\{\(\) => void provisionner\(\)\}/);
  // L'erreur affiche la suggestion comme un nom de reprise reparable.
  assert.match(modal, /setSuggestionsNom\(identifiantsProposes\)/);
  assert.match(modal, /data\?\.code === "CLIENT_EXISTE"|suggestions/);
  // 409 "dépôt associé" : ouverture du site existant proposée.
  assert.match(modal, /reposAssezSite/);
  assert.match(modal, /data\.code === "REPOS_ASSEZ_SITE"/);
  assert.match(modal, /Ouvrir le site client/);
  assert.match(modal, /setReposAssezSite\(null\)/);
  // Prevenance d'un connecteur GitHub absent : dépôt obligatoire, sans
  // suggestion de désactiver Vercel.
  assert.match(modal, /Aucun connecteur GitHub n’est visible[\s\S]{0,400}création du dépôt GitHub est obligatoire/);
  assert.doesNotMatch(modal, /décochez le déploiement sur Vercel/i);
});
