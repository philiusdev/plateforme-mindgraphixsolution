import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../lib/site-provision-policy.ts", import.meta.url), "utf8");
const sourceExecutable = source.replace(
  'import { nomProjetSite } from "@/lib/site-naming";',
  "const nomProjetSite = (value) => value.normalize('NFKD').replace(/\\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50).replace(/-+$/g, '');",
);
const javascript = ts.transpile(sourceExecutable, {
  module: ts.ModuleKind.ESNext,
  target: ts.ScriptTarget.ES2022,
});
const moduleUrl = `data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`;
const { adresseCompatibleAvecProjet } = await import(moduleUrl);

test("permet une reprise sans adresse ou sur le domaine Vercel attendu", () => {
  assert.equal(adresseCompatibleAvecProjet(null, "Faso Mode"), true);
  assert.equal(adresseCompatibleAvecProjet("https://faso-mode.vercel.app/", "Faso Mode"), true);
});

test("refuse une reprise qui écraserait un domaine ou une adresse non sûre", () => {
  assert.equal(adresseCompatibleAvecProjet("https://boutique.example", "Faso Mode"), false);
  assert.equal(adresseCompatibleAvecProjet("http://faso-mode.vercel.app", "Faso Mode"), false);
  assert.equal(adresseCompatibleAvecProjet("https://faso-mode.vercel.app/catalogue", "Faso Mode"), false);
  assert.equal(adresseCompatibleAvecProjet("https://user:pass@faso-mode.vercel.app", "Faso Mode"), false);
});
