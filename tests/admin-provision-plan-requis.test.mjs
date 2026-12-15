import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (relative) => readFileSync(new URL(`../${relative}`, import.meta.url), "utf8");

const modal = lire("components/admin/provisionner-site.tsx");
const proxy = lire("lib/mgs-api/admin-proxy.ts");
const route = lire("app/api/admin/sites/provision/route.ts");

// Fenetre autour d'un marqueur : les props d'un meme controle tiennent dans
// quelques centaines de caracteres, mais l'ordre varie.
function fenetre(source, marqueur, apres = 800) {
  const position = source.indexOf(marqueur);
  assert.notEqual(position, -1, `marqueur introuvable : ${marqueur}`);
  return source.slice(Math.max(0, position - 200), position + apres);
}

test("le forfait est requis : plus d'option vide ni de mention facultative", () => {
  assert.doesNotMatch(modal, /Aucun forfait pour le moment/);
  assert.doesNotMatch(modal, /Facultatif : le forfait peut/);
  const champ = fenetre(modal, 'id="provisionner-plan"');
  assert.match(champ, /\brequired\b/);
  assert.match(champ, /aria-invalid=/);
  assert.match(champ, /aria-describedby=/);
});

test("sans plan compatible, l'envoi est bloque avec une erreur liee au champ", () => {
  // Valeur affichee et valeur envoyee sont la meme : le premier forfait
  // compatible quand aucun choix explicite ne tient pour le type courant.
  assert.match(modal, /planSelectionne/);
  assert.match(modal, /plan_id: planSelectionne\.id/);
  assert.doesNotMatch(modal, /\.\.\.\(planId \? \{ plan_id: planId \} : \{\}\)/);
  const garde = fenetre(modal, "provisionner-plan");
  assert.match(modal, /if \(!planSelectionne\) \{[\s\S]{0,300}getElementById\("provisionner-plan"\)\?\.focus\(\)/);
  assert.ok(garde.length > 0);
  // Le bouton de creation reste desactive tant qu'aucun plan n'est eligible.
  assert.match(modal, /disabled=\{[\s\S]{0,400}!planSelectionne/);
});

test("aucun forfait compatible : message visible au lieu d'une section masquee", () => {
  assert.match(modal, /Aucun forfait compatible pour ce type de site — création impossible/);
  assert.match(modal, /plansChargees && plansCompatibles\.length === 0/);
});

test("le refus 400 nommant plan_id traverse le relais et s'affiche tel quel", () => {
  // La route relaie le corps tel quel apres ses verrous.
  assert.match(route, /proxyAdmin\(request, \{ chemin: CHEMIN, body: corps \}\)/);
  // messageErreur aplatit error.message imbrique, message frere et error
  // chaine en un message unique...
  assert.match(proxy, /typeof objet\?\.message === "string"/);
  assert.match(proxy, /typeof freres\.message === "string"/);
  assert.match(proxy, /typeof erreur === "string"/);
  assert.match(proxy, /error: erreur\.message/);
  // ...que le composant lit dans data.error et affiche dans la zone d'erreur.
  assert.match(modal, /typeof data\?\.error === "string" \? data\.error : "La création a échoué\."/);
  assert.match(modal, /id="provisionner-erreur"/);
});

test("l'erreur serveur nommant plan_id reste liee au select du forfait", () => {
  const champ = fenetre(modal, 'id="provisionner-plan"');
  assert.match(champ, /aria-describedby=\{[^}]*provisionner-erreur/);
});
