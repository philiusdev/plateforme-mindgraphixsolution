import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  hacherPhraseSecurite,
  phraseSecuriteValide,
  verifierPhraseSecurite,
} from "../lib/admin-security-phrase.ts";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("les codes personnels acceptent 8 lettres, chiffres et symboles sans espace", () => {
  assert.equal(phraseSecuriteValide("1234567"), false);
  assert.equal(phraseSecuriteValide("12345678"), true);
  assert.equal(phraseSecuriteValide("aB4!xY2?"), true);
  assert.equal(phraseSecuriteValide("!@#$%^&*"), true);
  assert.equal(phraseSecuriteValide(" 2345678"), false);
  assert.equal(phraseSecuriteValide("１２３４５６７８"), false);
  assert.equal(phraseSecuriteValide("abcd12345"), false);
});

test("une phrase est conservée sous empreinte salée et vérifiée sans comparaison naïve", async () => {
  const phrase = "aB4!xY2?";
  const empreinte = await hacherPhraseSecurite(phrase);

  assert.notEqual(empreinte.hash, phrase);
  assert.equal(await verifierPhraseSecurite(phrase, empreinte.salt, empreinte.hash), true);
  assert.equal(await verifierPhraseSecurite("01234568", empreinte.salt, empreinte.hash), false);

  const autreEmpreinte = await hacherPhraseSecurite(phrase);
  assert.notEqual(autreEmpreinte.salt, empreinte.salt);
  assert.notEqual(autreEmpreinte.hash, empreinte.hash);
});

test("le parcours « Modifier mon code de sécurité » affiche les trois codes dans le même dialogue, dans l’ordre", async () => {
  const dialogue = await lire("../components/admin/reauthentification.tsx");

  // Les trois champs sont étiquetés « Code actuel », « Nouveau code » et
  // « Confirmer le nouveau code », dans le même dialogue, dans l'ordre des
  // trois phases.
  const vueActuel = dialogue.indexOf('legende="Code actuel"');
  const vueNouveau = dialogue.indexOf('"Nouveau code"');
  const vueConfirmation = dialogue.indexOf('"Confirmer le nouveau code"');
  assert.ok(vueActuel !== -1, "le champ « Code actuel » est étiqueté");
  assert.ok(vueNouveau !== -1, "le champ « Nouveau code » est étiqueté");
  assert.ok(vueConfirmation !== -1, "le champ « Confirmer le nouveau code » est étiqueté");
  assert.ok(vueActuel < vueNouveau && vueNouveau < vueConfirmation,
    "les trois phases s’affichent dans l’ordre : actuel, nouveau, confirmation");

  // Le bouton « Modifier » reste désactivé tant que l'ancien code n'est pas
  // valide et que la confirmation ne correspond pas au nouveau code.
  assert.match(dialogue, /const confirmationCorrespond = nouveauValide && phrase === confirmation;/);
  assert.match(dialogue, /const peutSoumettre = mode === "saisir"[\s\S]*?modifier\s*\n?[\s\S]*?ancienneValide && confirmationCorrespond/);
  // Le mode « creer » exige aussi un nouveau code valide et confirme.
  assert.match(dialogue, /: nouveauValide && confirmationCorrespond;/);
  assert.match(dialogue, /disabled=\{!peutSoumettre\}/);
  assert.match(dialogue, /\? "Modifier"/);

  // Des indices sous chaque champ, reliés aux cases par aria-describedby.
  assert.match(dialogue, /id="code-actuel-hint"/);
  assert.match(dialogue, /id="phrase-securite-hint"/);
  assert.match(dialogue, /id="phrase-confirmation-hint"/);
  assert.match(dialogue, /aideId="code-actuel-hint"/);
  assert.match(dialogue, /aideId=\{modifier \? "phrase-confirmation-hint" : undefined\}/);
  assert.match(dialogue, /aria-live="polite"/);

  // Message d'erreur à la validation.
  assert.match(dialogue, /"Saisissez votre code actuel de 8 caractères\."/);
  assert.match(dialogue, /"Le code actuel doit contenir exactement 8 caractères sans espace\."/);
  assert.match(dialogue, /"Les deux codes ne correspondent pas\."/);

  // Le mode « creer » ne régresse pas : même étiquette, même confirmation.
  assert.match(dialogue, /"Créer mon code personnel"/);
  assert.match(dialogue, /"Confirmer le code \(8 caractères\)"/);
  assert.match(dialogue, /"Enregistrer mon code"/);
});

test("la modification envoie l’ancien code en en-tête x-admin-security-phrase et le nouveau code en corps", async () => {
  const tableau = await lire("../components/admin-dashboard.tsx");

  assert.match(tableau, /\/api\/admin\/security-phrase/);
  assert.match(tableau, /method: "PATCH"/);
  assert.match(tableau, /"x-admin-security-phrase": encoderPhraseSecurite\(changement\.anciennePhrase\)/);
  assert.match(tableau, /body: JSON\.stringify\(\{ phrase: changement\.nouvellePhrase \}\)/);
  assert.match(tableau, /"Votre code de sécurité a été modifié\."/);
});

test("la route PATCH exige l’ancien code et le fait vérifier par mgs-vps", async () => {
  const route = await lire("../app/api/admin/security-phrase/route.ts");
  assert.match(route, /export async function PATCH/);
  assert.match(route, /proxyAdmin\(request, \{ chemin: "\/v1\/admin\/security-phrase" \}\)/);
  assert.doesNotMatch(route, /getAdminClient|supabase-admin|admin_security_phrases/);

  // La garde partagée relaie l'en-tête x-admin-security-phrase et le cookie
  // à l'API : c'est elle qui décode, compare l'empreinte scrypt et pose le
  // verrou après trois échecs.
  const garde = await lire("../lib/admin-step-up-http.ts");
  assert.match(garde, /\/v1\/admin\/security-phrase\/verifier/);
  assert.match(garde, /entetesRelayes\(request\.headers\)/);
  assert.doesNotMatch(garde, /getAdminClient|supabase-admin|verifierPhraseSecurite/);
  assert.match(garde, /code = typeof objet\?\.code === "string" \? objet\.code : undefined/);

  // Le tableau de bord distingue « ancien code incorrect » des autres erreurs.
  const tableau = await lire("../components/admin-dashboard.tsx");
  assert.match(tableau, /CODE_PHRASE_SECURITE_INCORRECTE/);
  assert.match(tableau, /"Le code actuel est incorrect\."/);
});
