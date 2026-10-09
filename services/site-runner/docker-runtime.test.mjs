import assert from "node:assert/strict";
import test from "node:test";

import { arreterConteneurDocker } from "./docker-runtime.mjs";

const conteneur = "mgs-site-11111111-1111-4111-8111-111111111111";

test("l'arret Docker reussit sans suppression supplementaire", async () => {
  const appels = [];

  const resultat = await arreterConteneurDocker(conteneur, async (argumentsDocker) => {
    appels.push(argumentsDocker);
    return 0;
  });

  assert.equal(resultat, true);
  assert.deepEqual(appels, [["kill", conteneur], ["rm", "--force", conteneur]]);
});

test("la suppression forcee est tentee si Docker ne confirme pas l'arret", async () => {
  const appels = [];

  const resultat = await arreterConteneurDocker(conteneur, async (argumentsDocker) => {
    appels.push(argumentsDocker);
    return argumentsDocker[0] === "kill" ? 1 : 0;
  });

  assert.equal(resultat, true);
  assert.deepEqual(appels, [["kill", conteneur], ["rm", "--force", conteneur]]);
});

test("une erreur d'arret declenche quand meme une suppression forcee", async () => {
  const appels = [];

  const resultat = await arreterConteneurDocker(conteneur, async (argumentsDocker) => {
    appels.push(argumentsDocker);
    if (argumentsDocker[0] === "kill") throw new Error("daemon indisponible");
    return 0;
  }, () => {});

  assert.equal(resultat, true);
  assert.deepEqual(appels, [["kill", conteneur], ["rm", "--force", conteneur]]);
});

test("le nettoyage retente lorsque le conteneur apparait apres la premiere tentative", async () => {
  const appels = [];
  let tentativesKill = 0;
  let executionActive = true;

  const resultat = await arreterConteneurDocker(
    conteneur,
    async (argumentsDocker) => {
      appels.push(argumentsDocker);
      if (argumentsDocker[0] === "kill") {
        tentativesKill += 1;
        if (tentativesKill === 2) executionActive = false;
        return tentativesKill === 1 ? 1 : 0;
      }
      return argumentsDocker[0] === "rm" && tentativesKill > 1 ? 0 : 1;
    },
    () => {},
    { tentatives: 3, pauseMs: 0, continuer: () => executionActive },
  );

  assert.equal(resultat, true);
  assert.deepEqual(appels, [
    ["kill", conteneur],
    ["rm", "--force", conteneur],
    ["kill", conteneur],
    ["rm", "--force", conteneur],
  ]);
});

test("le nettoyage insiste tant que la commande Docker run est encore active", async () => {
  const appels = [];
  let executionActive = true;
  let tentativesKill = 0;

  const resultat = await arreterConteneurDocker(
    conteneur,
    async (argumentsDocker) => {
      appels.push(argumentsDocker);
      if (argumentsDocker[0] === "kill") {
        tentativesKill += 1;
        if (tentativesKill === 3) executionActive = false;
        return tentativesKill < 3 ? 1 : 0;
      }
      return tentativesKill === 3 ? 0 : 1;
    },
    () => {},
    { tentatives: 8, pauseMs: 0, continuer: () => executionActive },
  );

  assert.equal(resultat, true);
  assert.equal(tentativesKill, 3);
  assert.deepEqual(appels.at(-1), ["rm", "--force", conteneur]);
});

test("un nom de conteneur inattendu est refuse", async () => {
  await assert.rejects(
    arreterConteneurDocker("mgs-site; touch /tmp/mgs-test", async () => 0),
    /Nom de conteneur Docker invalide/,
  );
});
