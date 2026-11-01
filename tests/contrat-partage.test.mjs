import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

// Ce controle compare la copie du contrat d'un site client a sa source. Il ne
// s'applique pas a la plateforme, qui est justement la source : sans le script
// du site, il n'y a rien a comparer et le test se declare ignore au lieu
// d'echouer sur un fichier absent.
const candidats = [
  resolve(process.cwd(), "scripts", "verifier-contrat-partage.mjs"),
  resolve(process.cwd(), "..", "scripts", "verifier-contrat-partage.mjs"),
];
const script = candidats.find((chemin) => existsSync(chemin));

test(
  "parité du contrat partagé",
  { skip: script ? false : "script de vérification absent : ce dépôt n'est pas un site client" },
  () => {
    const out = execFileSync(process.execPath, [script], { encoding: "utf8" });
    assert.match(out, /Parité parfaite/);
  },
);
