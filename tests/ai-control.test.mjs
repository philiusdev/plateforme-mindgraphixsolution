import assert from "node:assert/strict";
import test from "node:test";

import {
  estModeIAValide,
  niveauIAParDefaut,
  peutExecuterAction,
  validationHumaineRequise,
} from "../lib/ai-control.ts";

test("l'assistant a une portée de lecture et de plan sans modifier le projet", () => {
  assert.equal(estModeIAValide("assistant"), true);
  assert.equal(peutExecuterAction("assistant", "read", "development"), true);
  assert.equal(peutExecuterAction("assistant", "plan", "development"), true);
  assert.equal(peutExecuterAction("assistant", "edit", "development"), false);
  assert.equal(peutExecuterAction("assistant", "test", "development"), false);
});

test("le collaborateur peut modifier puis valider en development et preview", () => {
  assert.equal(peutExecuterAction("collaborator", "edit", "development"), false);
  assert.equal(peutExecuterAction("collaborator", "edit", "development", true), true);
  assert.equal(validationHumaineRequise("collaborator", "edit", "development"), true);
  assert.equal(validationHumaineRequise("collaborator", "edit", "development", true), false);
  assert.equal(peutExecuterAction("collaborator", "preview", "preview"), true);
  assert.equal(peutExecuterAction("collaborator", "deploy", "preview"), false);
  assert.equal(validationHumaineRequise("collaborator", "deploy", "preview", false), true);
});

test("l'agent controle peut tester et valider, mais pas mettre en production sans validation humaine", () => {
  assert.equal(peutExecuterAction("agent_controlled", "test", "development"), true);
  assert.equal(peutExecuterAction("agent_controlled", "edit", "development"), false);
  assert.equal(peutExecuterAction("agent_controlled", "edit", "development", true), true);
  assert.equal(peutExecuterAction("agent_controlled", "deploy", "preview", true), false);
  assert.equal(peutExecuterAction("agent_controlled", "deploy", "production", true), false);
  assert.equal(peutExecuterAction("agent_controlled", "deploy", "preview", false), false);
  assert.equal(validationHumaineRequise("agent_controlled", "deploy", "preview", false), true);
});

test("le mode par defaut pour chaque action reste compatible avec la politique de validation", () => {
  assert.equal(niveauIAParDefaut("read"), "assistant");
  assert.equal(niveauIAParDefaut("edit"), "collaborator");
  assert.equal(niveauIAParDefaut("deploy"), "agent_controlled");
  assert.equal(peutExecuterAction(niveauIAParDefaut("edit"), "edit", "development"), false);
  assert.equal(peutExecuterAction(niveauIAParDefaut("edit"), "edit", "development", true), true);
  assert.equal(peutExecuterAction(niveauIAParDefaut("deploy"), "deploy", "preview", false), false);
});
