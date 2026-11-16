import assert from "node:assert/strict";
import test from "node:test";

import {
  hoteLitteralPublic,
  validerRedirectionSecurisee,
  validerUrlSortante,
  URL_SORTANTE_LONGUEUR_MAX,
} from "../lib/url-securite.ts";

const HOTES_REFUSES = [
  "http://example.test/",                     // pas https
  "https://example.test:444/",                // port non standard
  "ftp://example.test/fichier",               // protocole exotique
  "https://user:pass@example.test/",          // identifiants dans l'URL
  "https://10.0.0.1/",                        // 10/8
  "https://10.255.255.254/sonde",             // 10/8 haut
  "https://172.16.0.1/",                      // 172.16/12
  "https://172.31.255.255/",                  // 172.16/12 haut
  "https://192.168.1.1/",                     // 192.168/16
  "https://127.0.0.1/",                       // 127/8 loopback
  "https://127.55.0.9/",                      // 127/8 autre octet
  "https://169.254.169.254/latest/meta-data", // 169.254/16 metadata cloud
  "https://0.0.0.0/",                         // 0/8
  "https://100.64.0.1/",                      // CGNAT 100.64/10
  "https://224.0.0.1/",                       // multicast 224/4
  "https://198.18.0.1/",                      // benchmark 198.18/15
  "https://203.0.113.7/",                      // plage de documentation 203.0.113.0/24
  "https://192.0.2.1/",                        // plage de documentation 192.0.2.0/24
  "https://198.51.100.1/",                     // plage de documentation 198.51.100.0/24
  "https://[2001:db8::1]/",                    // plage de documentation IPv6 2001:db8::/32
  "https://[::1]/",                           // loopback IPv6
  "https://[::]/",                            // non specifiee IPv6
  "https://[fd00::1]/",                       // ULA fc00::/7
  "https://[fe80::1]/",                       // link-local fe80::/10
  "https://[ff02::1]/",                       // multicast ff00::/8
  "https://[::ffff:127.0.0.1]/",              // IPv4 mappee loopback
  "https://[::ffff:10.1.2.3]/",               // IPv4 mappee privee
  "https://[::ffff:7f00:1]/",                 // IPv4 mappee hex normalisee
  "https://localhost/",                        // hote local
  "https://foo.localhost/",                    // sous-domaine local
  "https://localhost.localdomain/",            // alias local historique
  "https://metadata.google.internal/",         // metadonnees machine GCP
  "https://app.internal/",                     // domaine interne
  "https://machine.local/",                   // hote .local
  "https://user@example.test/",               // identifiant sans mot de passe
  "https://example.test/\tpath",              // caractere de controle
  "https://example.test/ chemin",             // espace
  "",                                          // vide
];

const HOTES_ACCEPTES = [
  "https://example.test/",
  "https://sous.domaine.example.test/chemin?requete=1#fragment",
  "https://8.8.8.8/",                          // IPv4 publique litterale
  "https://[2606:4700:4700::1111]/",           // IPv6 globale
  "https://example.test:443/",                 // port HTTPS standard explicite
  "https://example.test./",                    // point final FQDN
];

test("les hotes dangereux ou non conformes sont refuses", () => {
  for (const url of HOTES_REFUSES) {
    const resultat = validerUrlSortante(url);
    assert.equal(resultat.ok, false, `aurait du etre refusee : ${JSON.stringify(url)}`);
    if (!resultat.ok) assert.ok(resultat.erreur.length > 0);
  }
});

test("les hotes publics conformes sont acceptes", () => {
  for (const url of HOTES_ACCEPTES) {
    const resultat = validerUrlSortante(url);
    assert.equal(resultat.ok, true, `aurait du etre acceptee : ${JSON.stringify(url)}`);
  }
});

test("la longueur est bornee", () => {
  const tropLongue = `https://example.test/${"a".repeat(URL_SORTANTE_LONGUEUR_MAX)}`;
  assert.equal(validerUrlSortante(tropLongue).ok, false);
  const limite = `https://example.test/${"a".repeat(URL_SORTANTE_LONGUEUR_MAX - "https://example.test/".length)}`;
  assert.equal(validerUrlSortante(limite).ok, true);
  assert.equal(typeof validerUrlSortante(42).ok, "boolean");
});

test("les redirections ne menent jamais hors des hotes autorises", () => {
  const base = new URL("https://example.test/depart");
  assert.equal(validerRedirectionSecurisee("https://10.0.0.7/mechant", base), null);
  assert.equal(validerRedirectionSecurisee("https://169.254.169.254/", base), null);
  assert.equal(validerRedirectionSecurisee("http://example.test/en-clair", base), null);
  assert.equal(validerRedirectionSecurisee("javascript:alert(1)", base), null);
  assert.equal(validerRedirectionSecurisee(null, base), null);
  // Un chemin relatif encodé reste sur le meme hote : admis.
  assert.notEqual(validerRedirectionSecurisee("%%%", base), null);
  // Un hote avec espace est refuse par le parseur avant tout examen.
  assert.equal(validerRedirectionSecurisee("https://exa mple.test/", base), null);
  const ok = validerRedirectionSecurisee("/suite", base);
  assert.equal(ok?.toString(), "https://example.test/suite");
  const okAbsolu = validerRedirectionSecurisee("https://cdn.example.test/asset.js", base);
  assert.equal(okAbsolu?.toString(), "https://cdn.example.test/asset.js");
});

test("hoteLitteralPublic distingue litteraux et noms", () => {
  assert.equal(hoteLitteralPublic("8.8.8.8"), true);
  assert.equal(hoteLitteralPublic("192.168.0.1"), false);
  assert.equal(hoteLitteralPublic("[::1]"), false);
  assert.equal(hoteLitteralPublic("example.test"), true);
});
