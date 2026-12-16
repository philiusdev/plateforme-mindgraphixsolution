import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  etatSonde,
  instantValideOuNull,
  normaliserSondes,
} from "../lib/site-sondes.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const routeSondes = lire("../app/api/admin/sites/[siteId]/sondes/route.ts");
const fiche = lire("../components/admin/fiche-site.tsx");
const contrat = lire("../components/admin/contrat.ts");
const cssFiche = lire("../components/admin/fiche-site.module.css");

// ---------------------------------------------------------------------------
// Normalisation defensive : une liste vide est un fait, un payload illisible
// est une erreur — jamais confondus, jamais remplaces par des zeros.
// ---------------------------------------------------------------------------

const payloadSondes = {
  site_id: "11111111-2222-3333-4444-555555555555",
  sondes: [
    { reachable: true, http_status: 200, probed_at: "2026-12-16T10:00:00Z" },
    { reachable: false, http_status: null, probed_at: "2026-12-16T09:55:00Z" },
    { reachable: false, http_status: 503, probed_at: "2026-12-16T09:50:00Z" },
  ],
};

test("sondes : le payload nominal se normalise, code HTTP null preserve", () => {
  const lu = normaliserSondes(payloadSondes);
  assert.equal(lu?.site_id, payloadSondes.site_id);
  assert.equal(lu?.sondes.length, 3);
  assert.equal(lu?.sondes[0].reachable, true);
  assert.equal(lu?.sondes[0].http_status, 200);
  assert.equal(lu?.sondes[1].http_status, null);
  assert.equal(lu?.sondes[2].http_status, 503);
});

test("sondes : liste vide acceptee, mesure illisible rend null", () => {
  assert.deepEqual(normaliserSondes({ site_id: "x", sondes: [] })?.sondes, []);
  assert.equal(normaliserSondes(null), null);
  assert.equal(normaliserSondes({ site_id: "x" }), null);
  assert.equal(
    normaliserSondes({ site_id: "x", sondes: [{ reachable: "true", http_status: 200, probed_at: "2026-12-16T10:00:00Z" }] }),
    null,
  );
  assert.equal(
    normaliserSondes({ site_id: "x", sondes: [{ reachable: true, http_status: "200", probed_at: "2026-12-16T10:00:00Z" }] }),
    null,
  );
  assert.equal(
    normaliserSondes({ site_id: "x", sondes: [{ reachable: true, http_status: 200, probed_at: "pas-une-date" }] }),
    null,
  );
  assert.equal(
    normaliserSondes({ site_id: "x", sondes: [{ reachable: true, http_status: 200 }] }),
    null,
  );
});

test("sondes : pastille joignable/injoignable et instant valide ou null", () => {
  assert.deepEqual(etatSonde(payloadSondes.sondes[0]), { libelle: "Joignable", ton: "vert" });
  assert.deepEqual(etatSonde(payloadSondes.sondes[1]), { libelle: "Injoignable", ton: "rouge" });
  // Champ additif absent (ancien backend) ou illisible : null, degrade propre.
  assert.equal(instantValideOuNull(undefined), null);
  assert.equal(instantValideOuNull(null), null);
  assert.equal(instantValideOuNull("pas-une-date"), null);
  assert.equal(instantValideOuNull(42), null);
  assert.equal(instantValideOuNull("2026-12-16T09:00:00Z"), "2026-12-16T09:00:00Z");
});

// ---------------------------------------------------------------------------
// Relais console : meme garde que le monitoring (GET lecture, sites.view,
// sans reauthentification), limite bornee avant transmission.
// ---------------------------------------------------------------------------

test("sondes GET : garde sites.view puis relais proxyAdmin, limite bornee", () => {
  assert.match(routeSondes, /requirePlatformPermission\(request, "sites\.view"\)/);
  assert.match(routeSondes, /\/v1\/admin\/sites\/\$\{encodeURIComponent\(siteId\)\}\/sondes/);
  assert.match(routeSondes, /proxyAdmin\(request,/);
  assert.match(routeSondes, /Math\.min\(brut, 200\)/);
  assert.match(routeSondes, /search:\s*`\?limite=\$\{limite\}`/);
  assert.match(routeSondes, /SITE_ID_ECART/);
  const ordre = [
    routeSondes.indexOf("requirePlatformPermission(request,"),
    routeSondes.indexOf("proxyAdmin(request,"),
  ];
  assert.deepEqual(ordre, [...ordre].sort((a, b) => a - b));
  // Lecture GET : aucun code personnel, comme le relais monitoring voisin.
  assert.doesNotMatch(routeSondes, /exigerReauthentification/);
  assert.doesNotMatch(routeSondes, /getAdminClient|@supabase|console\.log/);
});

// ---------------------------------------------------------------------------
// Contrat : champs additifs de la ligne site, optionnels tant que l'ancien
// backend ne les renvoie pas.
// ---------------------------------------------------------------------------

test("contrat : last_http_status et unreachable_since additifs et optionnels", () => {
  assert.match(contrat, /last_http_status\?:\s*number \| null/);
  assert.match(contrat, /unreachable_since\?:\s*string \| null/);
});

// ---------------------------------------------------------------------------
// Fiche : bloc Historique des controles sous le dernier controle, etats
// vide et erreur distincts, ancienne phrase « pas conserve » retiree.
// ---------------------------------------------------------------------------

test("fiche Sante : historique des controles charge, borne et affiche", () => {
  assert.match(fiche, /Historique des contrôles/);
  assert.match(fiche, /\/api\/admin\/sites\/\$\{encodeURIComponent\(siteId\)\}\/sondes\?limite=20/);
  assert.match(fiche, /normaliserSondes\(corps\)/);
  assert.match(fiche, /etatSonde\(sonde\)/);
  assert.match(fiche, /displayRelatif\(sonde\.probed_at\)/);
  assert.match(fiche, /HTTP \{sonde\.http_status\}/);
  assert.match(fiche, /unreachable_since/);
  assert.match(fiche, /Injoignable depuis le/);
  // Etat vide honnete, distinct de l'erreur du relais (message explicite).
  assert.match(fiche, /Aucun contrôle enregistré pour le moment/);
  assert.match(fiche, /historique des contrôles est indisponible pour le moment/);
  assert.match(fiche, /Réessayer/);
  assert.doesNotMatch(fiche, /historique des sondes n’est pas conservé dans la fiche actuelle/);
  // Le bloc ne monte que dans la section Sante, derriere sites.view.
  assert.match(fiche, /<HistoriqueControles/);
});

test("fiche CSS : bloc historique sobre sur les jetons de la fiche", () => {
  assert.match(cssFiche, /\.historiqueControles/);
  assert.match(cssFiche, /\.listeControles/);
  assert.match(cssFiche, /--fiche-bord/);
});
