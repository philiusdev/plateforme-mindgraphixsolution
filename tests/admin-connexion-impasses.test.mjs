import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("connexion indisponible : sortie et reaessai equivalents au patron envoye", async () => {
  const formulaire = await lire("../components/admin-login-form.tsx");
  const debut = formulaire.indexOf("if (indisponible) {");
  const fin = formulaire.indexOf("if (envoye) {");
  assert.ok(debut >= 0 && fin > debut, "bloc indisponible introuvable avant le bloc envoye");
  const bloc = formulaire.slice(debut, fin);
  assert.match(bloc, /<Bouton[\s\S]*?variante="text"[\s\S]*?className="auth-login-restart"/);
  assert.match(bloc, /onClick=\{\(\) => \{ setIndisponible\(false\); setErreur\(null\); \}\}/);
  assert.match(bloc, /Réessayer ou utiliser une autre adresse/);
});

test("enrolement TOTP sans codes de secours : avertissement et reaessai, jamais saute en silence", async () => {
  const totp = await lire("../components/admin-login-totp.tsx");
  // Meme patron que la reponse sans cle (totpURI) : erreur lue, pas d'enrolement,
  // puis le panneau existant erreur + Reessayer (relancerEnrolement).
  assert.match(totp, /codes\.length === 0\) \{[\s\S]*?setErreur\("[^"]*codes de secours[^"]*"\)/);
  const garde = totp.indexOf("codes.length === 0");
  const pose = totp.indexOf("setEnrolement({");
  assert.ok(garde >= 0 && pose > garde, "la garde codes vides doit preceder setEnrolement");
  assert.match(totp, /mode === "enrollment" && !enrolement[\s\S]*?onClick=\{relancerEnrolement\}[\s\S]*?Réessayer/);
  // L'ecran d'avertissement reste reserve au cas ou des codes sont presents.
  assert.match(totp, /if \(!codesVus && enrolement\.codes\.length > 0\) \{/);
});
