import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("provision : l'ecran reprend l'identifiant client pris avec des suggestions serves", async () => {
  const route = await lire("../app/api/admin/sites/provision/route.ts");
  assert.match(route, /slugsLibres\(admin, input\.slug\)/);
  assert.match(route, /code: "CLIENT_EXISTE"/);
  assert.match(route, /suggestions\s*\},\s*\{ status: 409 \},/);
  assert.match(route, /slugsLibres\(admin: ReturnType<typeof getAdminClient>, slug: string, limite = 5\)/);
  assert.match(route, /error\.code === "23505"/);
  //409 dépôt déjà associé : le site existant est exposé pour reprise.
  assert.match(route, /code: "REPOS_ASSEZ_SITE"/);
  assert.match(route, /site_id: depotLie\.id/);
  // Pas de suppression préalable possible pour mieux retenir l'erreur: la vérification github reste avant écriture.
  assert.match(route, /verifierDisponibiliteNom\b[\s\S]{0,500}disponibilite\.disponible/);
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
  // Prevenance d'un connecteur github absent : message explicite.
  assert.match(modal, /Aucun connecteur GitHub n’est visible[\s\S]{0,400}déploiement sur Vercel/);
});
