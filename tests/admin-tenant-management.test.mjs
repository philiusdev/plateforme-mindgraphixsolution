import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { chercherSiteAvecUrlHttps, TAILLE_PAGE_SITES_INVITATION } from "../lib/site-invitation.ts";

const migration = readFileSync(
  new URL("../supabase/migrations/202610300004_proteger_administrateurs_des_espaces.sql", import.meta.url),
  "utf8",
);
const routeAdmin = readFileSync(new URL("../app/api/admin/route.ts", import.meta.url), "utf8");

test("l'invitation parcourt les pages jusqu'a trouver une adresse HTTPS", async () => {
  const appels = [];
  const site = await chercherSiteAvecUrlHttps(async (debut, taille) => {
    appels.push({ debut, taille });
    if (debut === 0) {
      return {
        sites: Array.from({ length: taille }, (_, index) => ({
          id: `site-${index}`,
          url: "http://site.example",
        })),
        erreur: null,
      };
    }
    return {
      sites: [
        { id: "site-http", url: "http://site.example" },
        { id: "site-https", url: "https://site.example" },
      ],
      erreur: null,
    };
  });

  assert.equal(site?.id, "site-https");
  assert.deepEqual(appels, [
    { debut: 0, taille: TAILLE_PAGE_SITES_INVITATION },
    { debut: TAILLE_PAGE_SITES_INVITATION, taille: TAILLE_PAGE_SITES_INVITATION },
  ]);
});

test("l'invitation propage une erreur de lecture au lieu de conclure sans adresse", async () => {
  await assert.rejects(
    chercherSiteAvecUrlHttps(async () => ({ sites: null, erreur: { message: "base indisponible" } })),
    /base indisponible/,
  );
});

test("les mutations de membres sont atomiques et protegees par un verrou par espace", () => {
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /v_nombre_admins <= 1/);
  assert.match(migration, /outcome', 'last_admin/);
  assert.match(migration, /grant execute on function public\.modifier_membre_tenant[\s\S]*to service_role/);
  // La mutation est faite par `mgs-vps` dans sa transaction ; la console ne
  // peut plus appeler la RPC ni écrire `memberships` elle-même.
  assert.match(routeAdmin, /chemin: "\/v1\/admin"/);
  assert.doesNotMatch(routeAdmin, /modifier_membre_tenant|tenant_memberships|\.rpc\(/);
});
