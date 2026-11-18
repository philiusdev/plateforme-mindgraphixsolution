import assert from "node:assert/strict";
import test from "node:test";

import {
  cheminPackageJsonPrioritaire,
  detecterTypeSite,
} from "../lib/depot-analyse-type.ts";

const pkg = (objet) => JSON.stringify(objet);

test("detecterTypeSite : expo dans les dependances rend une application", () => {
  const resultat = detecterTypeSite({
    chemins: ["package.json", "app/index.tsx"],
    packageJson: pkg({ dependencies: { expo: "~52.0.0", react: "19.0.0" } }),
  });
  assert.equal(resultat.valeur, "application");
  assert.match(resultat.raison, /expo/);
});

test("detecterTypeSite : react-native dans les dependances rend une application", () => {
  const resultat = detecterTypeSite({
    chemins: ["package.json"],
    packageJson: pkg({ dependencies: { "react-native": "0.76.0", react: "19.0.0" } }),
  });
  assert.equal(resultat.valeur, "application");
  assert.match(resultat.raison, /react-native/);
});

test("detecterTypeSite : expo mentionne dans les scripts rend une application", () => {
  const resultat = detecterTypeSite({
    chemins: ["package.json"],
    packageJson: pkg({
      dependencies: { next: "16.0.0" },
      scripts: { start: "expo start" },
    }),
  });
  assert.equal(resultat.valeur, "application");
  assert.match(resultat.raison, /scripts/);
});

test("detecterTypeSite : next sans expo ni marqueur commerce rend une vitrine", () => {
  const resultat = detecterTypeSite({
    chemins: ["package.json", "app/page.tsx"],
    packageJson: pkg({ dependencies: { next: "16.0.0", react: "19.0.0" } }),
  });
  assert.equal(resultat.valeur, "vitrine");
  assert.match(resultat.raison, /next/);
});

test("detecterTypeSite : next avec prisma rend custom (plateforme sur mesure)", () => {
  const resultat = detecterTypeSite({
    chemins: ["package.json", "prisma/schema.prisma"],
    packageJson: pkg({
      dependencies: { next: "16.0.0", prisma: "6.0.0", "@prisma/client": "6.0.0" },
    }),
  });
  assert.equal(resultat.valeur, "custom");
  assert.match(resultat.raison, /prisma/);
});

test("detecterTypeSite : stripe dans les dependances rend une boutique, meme avec next", () => {
  const resultat = detecterTypeSite({
    chemins: ["package.json"],
    packageJson: pkg({
      dependencies: { next: "16.0.0", "@stripe/stripe-js": "4.0.0", stripe: "17.0.0" },
    }),
  });
  assert.equal(resultat.valeur, "boutique");
  assert.match(resultat.raison, /stripe/);
});

test("detecterTypeSite : shopify dans les dependances rend une boutique", () => {
  const resultat = detecterTypeSite({
    chemins: ["package.json"],
    packageJson: pkg({ dependencies: { "@shopify/shopify-api": "11.0.0" } }),
  });
  assert.equal(resultat.valeur, "boutique");
  assert.match(resultat.raison, /shopify/);
});

test("detecterTypeSite : woocommerce dans les dependances rend une boutique", () => {
  const resultat = detecterTypeSite({
    chemins: ["package.json"],
    packageJson: pkg({ dependencies: { "woocommerce-rest-api": "1.0.0" } }),
  });
  assert.equal(resultat.valeur, "boutique");
  assert.match(resultat.raison, /woocommerce/);
});

test("detecterTypeSite : marqueur boutique dans l'arbre sans package.json lisible", () => {
  const resultat = detecterTypeSite({
    chemins: ["README.md", "shopify.app.toml", "extensions/theme/block.liquid"],
    packageJson: null,
  });
  assert.equal(resultat.valeur, "boutique");
  assert.match(resultat.raison, /shopify\.app\.toml/);
});

test("detecterTypeSite : application prime sur un marqueur boutique", () => {
  const resultat = detecterTypeSite({
    chemins: ["package.json", "lib/stripe.ts"],
    packageJson: pkg({ dependencies: { expo: "~52.0.0", stripe: "17.0.0" } }),
  });
  assert.equal(resultat.valeur, "application");
});

test("detecterTypeSite : package.json lisible sans pile connue rend custom", () => {
  const resultat = detecterTypeSite({
    chemins: ["package.json"],
    packageJson: pkg({ dependencies: { lodash: "4.17.21" }, scripts: { test: "node test.js" } }),
  });
  assert.equal(resultat.valeur, "custom");
});

test("detecterTypeSite : package.json illisible rend null, jamais un type invente", () => {
  const resultat = detecterTypeSite({
    chemins: ["package.json"],
    packageJson: "{ pas du json",
  });
  assert.equal(resultat.valeur, null);
  assert.match(resultat.raison ?? "", /illisible/);
});

test("detecterTypeSite : rien dans l'arbre ni dans package.json rend null", () => {
  const resultat = detecterTypeSite({ chemins: [], packageJson: null });
  assert.equal(resultat.valeur, null);
});

test("cheminPackageJsonPrioritaire : prefere la racine puis la profondeur minimale", () => {
  assert.equal(
    cheminPackageJsonPrioritaire(["apps/web/package.json", "package.json", "docs/guide.md"]),
    "package.json",
  );
  assert.equal(
    cheminPackageJsonPrioritaire(["apps/web/package.json", "services/api/package.json"]),
    "apps/web/package.json",
  );
  assert.equal(cheminPackageJsonPrioritaire(["README.md"]), null);
  assert.equal(cheminPackageJsonPrioritaire([]), null);
});
