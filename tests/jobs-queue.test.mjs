import assert from "node:assert/strict";
import test from "node:test";

import {
  annulerJob,
  creerJob,
  rejouerJobEchec,
  serialiserStable,
} from "../lib/jobs/queue.ts";

function creerFauxClient() {
  const lignes = new Map();

  function correspond(ligne, etat) {
    const egal = etat.eq.every(([colonne, valeur]) => ligne[colonne] === valeur);
    const inclus = etat.in.every(([colonne, valeurs]) => valeurs.includes(ligne[colonne]));
    return egal && inclus;
  }

  function from() {
    return {
      insert(ligne) {
        const reponse = lignes.has(ligne.id)
          ? { data: null, error: { code: "23505", message: "duplicate" } }
          : { data: null, error: null };
        if (!reponse.error) lignes.set(ligne.id, { ...ligne });
        return {
          select() {
            return {
              async single() {
                return reponse.error
                  ? reponse
                  : { data: { ...ligne }, error: null };
              },
            };
          },
        };
      },

      select() {
        const etat = { eq: [], in: [] };
        const builder = {
          eq(colonne, valeur) {
            etat.eq.push([colonne, valeur]);
            return builder;
          },
          in(colonne, valeurs) {
            etat.in.push([colonne, valeurs]);
            return builder;
          },
          async maybeSingle() {
            for (const ligne of lignes.values()) {
              if (correspond(ligne, etat)) return { data: { ...ligne }, error: null };
            }
            return { data: null, error: null };
          },
        };
        return builder;
      },

      update(patch) {
        const etat = { eq: [], in: [] };
        const builder = {
          eq(colonne, valeur) {
            etat.eq.push([colonne, valeur]);
            return builder;
          },
          in(colonne, valeurs) {
            etat.in.push([colonne, valeurs]);
            return builder;
          },
          select() {
            return {
              async maybeSingle() {
                let derniere = null;
                for (const ligne of lignes.values()) {
                  if (!correspond(ligne, etat)) continue;
                  Object.assign(ligne, patch);
                  derniere = ligne;
                }
                return {
                  data: derniere ? { id: derniere.id } : null,
                  error: null,
                };
              },
            };
          },
        };
        return builder;
      },
    };
  }

  return { from, lignes };
}

test("creerJob est idempotent par site et detecte un payload different", async () => {
  const client = creerFauxClient();

  const premier = await creerJob(client, {
    type: "email.send",
    payload: { to: "a@example.test" },
    siteId: "site-a",
    idempotencyKey: "meme-cle",
  });
  assert.equal(premier.cree, true);
  assert.equal(premier.job.siteId, "site-a");
  assert.equal(premier.job.status, "en_attente");
  assert.equal(premier.job.maxTentatives, 5);

  const autreSite = await creerJob(client, {
    type: "email.send",
    payload: { to: "b@example.test" },
    siteId: "site-b",
    idempotencyKey: "meme-cle",
  });
  assert.equal(autreSite.cree, true, "la meme cle sur deux sites ne doit pas collisionner");
  assert.notEqual(premier.job.id, autreSite.job.id);

  const doublon = await creerJob(client, {
    type: "email.send",
    payload: { to: "a@example.test" },
    siteId: "site-a",
    idempotencyKey: "meme-cle",
  });
  assert.equal(doublon.cree, false);
  assert.equal(doublon.job.id, premier.job.id);

  const conflit = await creerJob(client, {
    type: "email.send",
    payload: { to: "autre@example.test" },
    siteId: "site-a",
    idempotencyKey: "meme-cle",
  });
  assert.equal(conflit.cree, false);
  assert.equal(conflit.job, null);
  assert.equal(conflit.conflit, true);

  const trop = await creerJob(client, {
    type: "email.send",
    payload: { texte: "x".repeat(128 * 1024) },
  });
  assert.equal(trop.cree, false);
  assert.match(trop.error, /trop volumineux/);
});

test("serialiserStable ignore l'ordre des cles", () => {
  assert.equal(
    serialiserStable({ b: 2, a: { d: 4, c: 3 } }),
    serialiserStable({ a: { c: 3, d: 4 }, b: 2 }),
  );
});

test("annulerJob annule une ligne en attente et refuse une ligne deja prise", async () => {
  const client = creerFauxClient();
  client.lignes.set("job_attente", {
    id: "job_attente",
    site_id: "site-a",
    status: "en_attente",
    disponible_a: "2026-10-24T12:00:00.000Z",
  });
  client.lignes.set("job_cours", {
    id: "job_cours",
    site_id: "site-a",
    status: "en_cours",
  });

  const annule = await annulerJob(client, "job_attente", "site-a");
  assert.equal(annule.ok, true);
  assert.equal(annule.statutActuel, "annule");
  assert.equal(client.lignes.get("job_attente").status, "annule");
  assert.equal(client.lignes.get("job_attente").disponible_a, null);

  const refuse = await annulerJob(client, "job_cours", "site-a");
  assert.equal(refuse.ok, false);
  assert.equal(refuse.statutActuel, "en_cours");

  const inconnu = await annulerJob(client, "job_cours", "site-b");
  assert.equal(inconnu.ok, false);
  assert.equal(inconnu.statutActuel, null);
});

test("rejouerJobEchec remet en attente et signale un statut incompatible", async () => {
  const client = creerFauxClient();
  client.lignes.set("job_echec", {
    id: "job_echec",
    site_id: "site-a",
    status: "echec",
    tentatives: 5,
  });
  client.lignes.set("job_termine", {
    id: "job_termine",
    site_id: "site-a",
    status: "termine",
    tentatives: 1,
  });

  const rejoue = await rejouerJobEchec(client, "job_echec", "site-a");
  assert.equal(rejoue.ok, true);
  assert.equal(client.lignes.get("job_echec").status, "en_attente");
  assert.equal(client.lignes.get("job_echec").tentatives, 0);

  const refuse = await rejouerJobEchec(client, "job_termine", "site-a");
  assert.equal(refuse.ok, false);
  assert.equal(refuse.statutActuel, "termine");
});
