import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url));

// Sans accents, comme le reste du code de ce depot (voir AGENTS.md).

test("favicon.ico existe dans app/ et est un vrai fichier ICO", () => {
  const ico = lire("../app/favicon.ico");
  // En-tete ICO : 00 00 puis type 1 (icone, pas curseur) en little-endian.
  assert.deepEqual([...ico.subarray(0, 4)], [0, 0, 1, 0]);
  const nombreImages = ico.readUInt16LE(4);
  assert.ok(nombreImages >= 1, "au moins une image embarquee");
  // Chaque entree du repertoire fait 16 octets apres l'en-tete de 6 octets.
  const tailles = [];
  for (let i = 0; i < nombreImages; i += 1) {
    const entree = 6 + i * 16;
    const largeur = ico[entree] === 0 ? 256 : ico[entree];
    const hauteur = ico[entree + 1] === 0 ? 256 : ico[entree + 1];
    tailles.push(`${largeur}x${hauteur}`);
    assert.ok(ico.readUInt32LE(entree + 12) < ico.length, "image contenue dans le fichier");
  }
  assert.ok(tailles.includes("48x48"), `48x48 present (${tailles.join(", ")})`);
});

test("icon.svg reste present : le favicon .ico ne le remplace pas", () => {
  const svg = lire("../app/icon.svg").toString("utf8");
  assert.match(svg, /<svg/);
  // Le proxy exclut deja favicon.ico du nonce (proxy.ts, matcher) : la route
  // fichier de Next sert l'icone telle quelle, sans CSP de document dessus.
  const proxy = lire("../proxy.ts").toString("utf8");
  assert.match(proxy, /favicon\.ico/);
});
