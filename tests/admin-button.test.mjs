import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const source = readFileSync(new URL("../components/ui/bouton.tsx", import.meta.url), "utf8");
const output = ts.transpileModule(source, {
  compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX,
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  },
}).outputText;
const compiled = { exports: {} };
new Function("require", "exports", "module", output)(
  createRequire(import.meta.url),
  compiled.exports,
  compiled,
);
const { Bouton } = compiled.exports;

test("un lien desactive ne garde ni destination ni activation clavier", () => {
  const html = renderToStaticMarkup(
    createElement(Bouton, { href: "/destination", desactive: true }, "Ouvrir"),
  );

  assert.match(html, /aria-disabled="true"/);
  assert.match(html, /tabindex="-1"/);
  assert.doesNotMatch(html, /\shref=/);
});

test("un lien en chargement expose son etat et son indicateur", () => {
  const html = renderToStaticMarkup(
    createElement(Bouton, { href: "/destination", chargement: true }, "Chargement"),
  );

  assert.match(html, /aria-disabled="true"/);
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /class="ui-bouton-chargement"/);
  assert.doesNotMatch(html, /\shref=/);
});
