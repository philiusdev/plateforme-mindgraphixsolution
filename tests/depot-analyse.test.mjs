import assert from "node:assert/strict";
import test from "node:test";

import {
  choisirFichiersCandidats,
  construirePeigne,
  extraireEmails,
  trouverProjetVercelPeigne,
} from "../lib/depot-analyse.ts";

test("choisirFichiersCandidats classe par pertinence puis par chemin", () => {
  const chemins = [
    ".env.example",
    "prisma/seed.ts",
    "services/api/seed.sql",
    "app/components/Button.tsx",
    "supabase/migrations/202610010001_seed_admins.sql",
    "supabase/migrations/202610010002_admin_utilisateurs.sql",
    "prisma/schema.prisma",
  ];
  const choisis = choisirFichiersCandidats(chemins);
  assert.deepEqual(choisis, [
    "supabase/migrations/202610010001_seed_admins.sql",
    "prisma/seed.ts",
    "services/api/seed.sql",
    "supabase/migrations/202610010002_admin_utilisateurs.sql",
  ]);
});

test("choisirFichiersCandidats exclut dependances, verrous et vrais .env", () => {
  const sale = [
    "node_modules/paquet/seed.sql",
    "dist/seed.sql",
    ".next/seed.js",
    "vendor/lib/seed.sql",
    "package-lock.json",
    "yarn.lock",
    "config/pnpm-lock.yaml",
    ".env",
    ".env.local",
    "config/.env.production",
    "apps/web/.env",
    "src/seed.sql",
  ];
  assert.deepEqual(choisirFichiersCandidats(sale), ["src/seed.sql"]);
});

test("choisirFichiersCandidats est deterministe quel que soit l'ordre d'entree", () => {
  const arbre = [
    "prisma/seed.ts",
    "supabase/migrations/202610010001_seed_admins.sql",
    "seed.sql",
    ".env.example",
    ".env.local.example",
    "docs/guide.md",
  ];
  const premier = choisirFichiersCandidats(arbre);
  const second = choisirFichiersCandidats([...arbre].reverse());
  assert.deepEqual(premier, second);
});

test("choisirFichiersCandidats plafonne a 4 fichiers", () => {
  const arbre = Array.from({ length: 8 }, (_, i) => `fixtures/seed_${i}.sql`);
  assert.equal(choisirFichiersCandidats(arbre).length, 4);
  assert.equal(choisirFichiersCandidats([]).length, 0);
});

test("choisirFichiersCandidats retient les .env d'exemple quand rien de mieux", () => {
  assert.deepEqual(
    choisirFichiersCandidats([".env.local.example", ".env.example"]),
    [".env.example", ".env.local.example"],
  );
});

test("extraireEmails trouve les comptes d'un seed SQL et dedoublonne", () => {
  const seed = `-- comptes d'amorcage
insert into auth.users (email) values
  ('admin@lupin.fr'),
  ('OWNER@Acme-Corp.com'),
  ('admin@lupin.fr'),
  ('directeur@samoussa.sn');
`;
  assert.deepEqual(extraireEmails(seed), [
    "admin@lupin.fr",
    "owner@acme-corp.com",
    "directeur@samoussa.sn",
  ]);
});

test("extraireEmails rejette les adresses placeholder", () => {
  const contenu = [
    "admin@example.com",
    "contact@example.org",
    "dev@test.com",
    "poste@domain.com",
    "moi@your-domain.com",
    "moi@votre-domaine.fr",
    "xx@xxxxx.xxx",
    "seed@placeholder.io",
    "reel@vraie-boite.com",
  ].join(" ");
  assert.deepEqual(extraireEmails(contenu), ["reel@vraie-boite.com"]);
});

test("extraireEmails respecte la limite demandee", () => {
  const contenu = Array.from({ length: 12 }, (_, i) => `user${i}@client-${i}.com`).join(" ");
  assert.equal(extraireEmails(contenu).length, 10);
  assert.equal(extraireEmails(contenu, 3).length, 3);
});

test("trouverProjetVercelPeigne matche link.type github en casse insensible", () => {
  const projets = [
    { id: "prj_1", name: "site-boutique", link: { type: "github", repo: "Philiusdev/Plateforme-Mindgraphixsolution" } },
    { id: "prj_2", name: "autre-lien", link: { type: "gitlab", repo: "philiusdev/plateforme-mindgraphixsolution" } },
  ];
  const trouve = trouverProjetVercelPeigne(projets, "philiusdev/plateforme-mindgraphixsolution");
  assert.equal(trouve?.id, "prj_1");
  assert.equal(trouve?.name, "site-boutique");
});

test("trouverProjetVercelPeigne rend null pour un autre depot ou un nom different", () => {
  const projets = [
    { id: "prj_1", name: "site-boutique", link: { type: "github", repo: "philiusdev/plateforme-mindgraphixsolution" } },
    { id: "prj_2", name: "autre", link: { type: "github", repo: "philiusdev/plateforme-autre" } },
  ];
  assert.equal(trouverProjetVercelPeigne(projets, "philiusdev/depot-inexistant"), null);
  assert.equal(trouverProjetVercelPeigne(projets, "autre/plateforme-mindgraphixsolution"), null);
  assert.equal(trouverProjetVercelPeigne([], "philiusdev/plateforme-mindgraphixsolution"), null);
});

test("trouverProjetVercelPeigne ignore link.repoId et exige le nom du depot", () => {
  const projets = [
    { id: "prj_4", name: "lie-par-id", link: { type: "github", repoId: 123456, repo: "autre/chose" } },
    { id: "prj_5", name: "id-seul", link: { type: "github", repoId: 123456 } },
    { id: "prj_6", name: "sans-lien" },
    { id: "prj_7", name: "lien-chaine", link: "github" },
  ];
  assert.equal(trouverProjetVercelPeigne(projets, "philiusdev/plateforme-mindgraphixsolution"), null);
});

test("construirePeigne detecte la branche par defaut et refuse un depot archive", () => {
  const maintenant = new Date("2026-11-18T00:00:00.000Z");
  const base = {
    defaultBranch: "main",
    archived: false,
    pushedAt: new Date(maintenant.getTime() - 10 * 86_400_000).toISOString(),
    chemins: ["README.md", "package.json", "src/index.ts"],
    urls: ["https://github.com/owner/repo"],
    arbre: "complet",
    maintenant,
  };

  const sain = construirePeigne(base);
  assert.equal(sain.find((c) => c.libelle === "Branche par défaut présente")?.ok, true);
  assert.equal(sain.find((c) => c.libelle === "Dépôt non archivé")?.ok, true);

  const archive = construirePeigne({ ...base, archived: true });
  assert.equal(archive.find((c) => c.libelle === "Dépôt non archivé")?.ok, false);

  const sansBranche = construirePeigne({ ...base, defaultBranch: null });
  const checkBranche = sansBranche.find((c) => c.libelle === "Branche par défaut présente");
  assert.equal(checkBranche?.ok, false);
  assert.equal(typeof checkBranche?.detail, "string");
});

test("construirePeigne applique le seuil de 400 jours pour le dernier push", () => {
  const maintenant = new Date("2026-11-18T00:00:00.000Z");
  const base = {
    defaultBranch: "main",
    archived: false,
    pushedAt: null,
    chemins: ["README.md", "package.json"],
    urls: [],
    arbre: "complet",
    maintenant,
  };
  const recent = construirePeigne({ ...base, pushedAt: new Date(maintenant.getTime() - 399 * 86_400_000).toISOString() });
  assert.equal(recent.find((c) => c.libelle === "Dépôt publié récemment")?.ok, true);
  const ancien = construirePeigne({ ...base, pushedAt: new Date(maintenant.getTime() - 500 * 86_400_000).toISOString() });
  assert.equal(ancien.find((c) => c.libelle === "Dépôt publié récemment")?.ok, false);
  const inconnu = construirePeigne(base);
  assert.equal(inconnu.find((c) => c.libelle === "Dépôt publié récemment")?.ok, false);
});

test("construirePeigne note l'absence de README, de package.json et l'arbre tronque", () => {
  const maintenant = new Date("2026-11-18T00:00:00.000Z");
  const base = {
    defaultBranch: "main",
    archived: false,
    pushedAt: maintenant.toISOString(),
    chemins: ["src/index.ts"],
    urls: [],
    arbre: "tronque",
    maintenant,
  };
  const checks = construirePeigne(base);
  assert.equal(checks.find((c) => c.libelle === "README présent")?.ok, false);
  assert.equal(checks.find((c) => c.libelle === "package.json présent")?.ok, false);
  const arbre = checks.find((c) => c.libelle === "Arbre de fichiers complet");
  assert.equal(arbre?.ok, false);
  assert.match(arbre?.detail ?? "", /tronqu/i);

  const http = construirePeigne({
    ...base,
    arbre: "complet",
    chemins: ["README.md", "package.json"],
    urls: ["http://portail.example.net/insecure"],
  });
  assert.equal(http.find((c) => c.libelle === "URLs en HTTPS")?.ok, false);
});
