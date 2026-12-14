import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  ENTETE_CSP,
  ENTETE_NONCE,
  creerNonce,
  politiqueDeSecurite,
} from "../lib/csp.ts";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("le nonce est aleatoire, opaque et propre a chaque requete", () => {
  const nonces = new Set();
  for (let index = 0; index < 200; index += 1) {
    const nonce = creerNonce();
    assert.match(nonce, /^[a-f0-9]{32}$/);
    nonces.add(nonce);
  }
  // 128 bits : une collision sur 200 tirages signalerait un generateur fige.
  assert.equal(nonces.size, 200);
});

test("la politique bloque tout script qui ne porte pas le nonce", () => {
  const nonce = "0123456789abcdef0123456789abcdef";
  const politique = politiqueDeSecurite(nonce, false);

  const script = politique
    .split(";")
    .map((directive) => directive.trim())
    .find((directive) => directive.startsWith("script-src "));
  assert.ok(script);
  assert.match(script, new RegExp(`'nonce-${nonce}'`));
  assert.match(script, /'strict-dynamic'/);
  assert.doesNotMatch(script, /'unsafe-inline'/);

  assert.match(politique, /script-src-attr 'none'/);
  assert.match(politique, /object-src 'none'/);
  assert.match(politique, /base-uri 'self'/);
  assert.match(politique, /form-action 'self'/);
  assert.match(politique, /frame-ancestors 'self'/);
  assert.match(politique, /upgrade-insecure-requests/);
  assert.doesNotMatch(politique, /'unsafe-eval'/);
});

test("les styles en ligne restent autorises, et sont la seule exception", () => {
  const politique = politiqueDeSecurite("nonce-de-test", false);
  assert.match(politique, /style-src 'self' 'unsafe-inline'/);
  assert.equal((politique.match(/'unsafe-inline'/g) ?? []).length, 1);
});

test("le developpement autorise eval et le websocket, la production non", () => {
  const developpement = politiqueDeSecurite("nonce-de-test", true);
  assert.match(developpement, /'unsafe-eval'/);
  assert.match(developpement, /connect-src 'self' ws:/);
  assert.doesNotMatch(developpement, /upgrade-insecure-requests/);

  const production = politiqueDeSecurite("nonce-de-test", false);
  assert.match(production, /connect-src 'self';/);
  assert.doesNotMatch(production, /ws:/);
});

test("le proxy pose la politique sur la requete et sur la reponse", async () => {
  const proxy = await lire("../proxy.ts");
  assert.match(proxy, /creerNonce\(\)/);
  assert.match(proxy, /entetesRequete\.set\(ENTETE_CSP, politique\)/);
  assert.match(proxy, /entetesRequete\.set\(ENTETE_NONCE, nonce\)/);
  assert.match(proxy, /reponse\.headers\.set\(ENTETE_CSP, politique\)/);
  assert.match(proxy, /NextResponse\.next\(\{ request: \{ headers: entetesRequete \} \}\)/);
  assert.match(proxy, /"\/api\/admin\/:path\*"/);
  assert.match(proxy, /_next\/static/);
});

test("le layout transmet le nonce au script inline du theme", async () => {
  const layout = await lire("../app/layout.tsx");
  assert.match(layout, /\(await headers\(\)\)\.get\("x-nonce"\)/);
  assert.match(layout, /<script\s+nonce=\{nonce\}/);
});

test("les reponses API echappent a la CSP a nonce mais gardent la CSP fermee du config", async () => {
  // Le proxy laisse passer /api/ sans nonce : un relais de fichier (PDF de
  // devis, export CSV) n'est pas un document. En revanche next.config.ts
  // pose sur /api/:path* la CSP fermee "default-src 'none'", qui ne touche
  // ni le type ni la disposition du fichier relaie : proxyAdmin recopie les
  // en-tetes du backend (voir tests/admin-devis-pdf-whatsapp.test.mjs, qui
  // prouve que content-type application/pdf et content-disposition
  // survivent au relais).
  const proxy = await lire("../proxy.ts");
  assert.match(proxy, /if \(chemin\.startsWith\("\/api\/"\)\) return NextResponse\.next\(\);/);

  const config = await lire("../next.config.ts");
  assert.match(config, /source: "\/api\/:path\*"/);
  assert.match(config, /value: "default-src 'none'; frame-ancestors 'none'"/);
});

test("les noms d'en-tetes sont partages entre le module et le proxy", async () => {
  assert.equal(ENTETE_CSP, "Content-Security-Policy");
  assert.equal(ENTETE_NONCE, "x-nonce");

  const proxy = await lire("../proxy.ts");
  assert.match(proxy, /from "@\/lib\/csp"/);
});
