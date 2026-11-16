/**
 * Crochet de resolution pour les tests d'echec (`tests/echec-*.test.mjs`).
 *
 * Pourquoi ce fichier existe : les routes de l'application importent leurs
 * dependances via l'alias `@/` (subpath imports de TypeScript, resolu par
 * Next.js au build) et via `next/server`. Ni l'un ni l'autre ne se resout
 * tels quels dans un `node --test` nu. Ce crochet fait trois choses, et
 * rien d'autre :
 *
 *   1. `@/lib/platform-admin-auth`, `@/lib/admin-step-up-http`,
 *      `@/lib/site-critical`, `@/lib/comptes-fournisseurs` et
 *      `@/lib/supabase-admin` sont remplaces par les doubles de
 *      `tests/echec/stubs/` quand le test le demande. Le double de
 *      `supabase-admin` se comporte comme le module reel (lecture des
 *      variables d'environnement) sauf si `globalThis.__MGS_FAUX_SUPABASE__`
 *      est pose : il rend alors ce client aux tests qui simulent une base
 *      indisponible.
 *   2. `next/server` pointe sur `next/server.js`, le fichier reel du paquet
 *      (le paquet n'a pas de table `exports` : seul le suffixe `.js` se
 *      resout en ESM).
 *   3. Le reste de l'alias `@/` se resout sur le depot, avec les extensions
 *      `.ts`, `.tsx`, `.mjs` puis index.
 *   4. `load` transpile les `.ts`/`.tsx` avec le compilateur TypeScript du
 *      depot plutot qu'avec le mode « strip types » : la route d'archivage
 *      utilise des proprietes de parametre (`readonly statut: number`), qu'un
 *      stripper ne peut pas accepter alors que le build Next.js les compile
 *      tres bien. La transpilation ne type-check pas ; elle reproduit
 *      seulement ce que le bundler fait de la syntaxe.
 *
 * Aucune logique metier n'est reecrite ici : seules des dependances
 * d'infrastructure sont substituees, et seulement pour les tests d'echec.
 * Les tests qui n'enregistrent pas ce crochet ne sont pas affectes.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

const typescript = (await import(pathToFileURL(
  path.join(RACINE, "node_modules", "typescript", "lib", "typescript.js"),
).href)).default;

const REMPLACEMENTS = new Map([
  ["@/lib/platform-admin-auth", "tests/echec/stubs/platform-admin-auth.mjs"],
  ["@/lib/admin-step-up-http", "tests/echec/stubs/admin-step-up-http.mjs"],
  ["@/lib/site-critical", "tests/echec/stubs/site-critical.mjs"],
  ["@/lib/comptes-fournisseurs", "tests/echec/stubs/comptes-fournisseurs.mjs"],
  ["@/lib/supabase-admin", "tests/echec/stubs/supabase-admin.mjs"],
]);

const EXTENSIONS = [".ts", ".tsx", ".mjs", ".js", "/index.ts", "/index.tsx", "/index.mjs", "/index.js"];

export async function resolve(specifier, contexte, resolutionSuivante) {
  const remplacement = REMPLACEMENTS.get(specifier);
  if (remplacement) {
    return resolutionSuivante(pathToFileURL(path.join(RACINE, remplacement)).href, contexte);
  }
  if (specifier === "next/server") {
    return resolutionSuivante(
      pathToFileURL(path.join(RACINE, "node_modules", "next", "server.js")).href,
      contexte,
    );
  }
  if (specifier.startsWith("@/")) {
    const base = path.join(RACINE, specifier.slice(2));
    for (const extension of EXTENSIONS) {
      const candidat = base + extension;
      if (existsSync(candidat) && statSync(candidat).isFile()) {
        return resolutionSuivante(pathToFileURL(candidat).href, contexte);
      }
    }
    if (existsSync(base) && statSync(base).isFile()) {
      return resolutionSuivante(pathToFileURL(base).href, contexte);
    }
    throw new Error(`Alias introuvable pour ${specifier}`);
  }
  return resolutionSuivante(specifier, contexte);
}

export async function load(url, contexte, chargementSuivant) {
  if (url.endsWith(".ts") || url.endsWith(".tsx")) {
    const source = readFileSync(fileURLToPath(url), "utf8");
    const out = typescript.transpileModule(source, {
      compilerOptions: {
        target: typescript.ScriptTarget.ES2022,
        module: typescript.ModuleKind.ESNext,
        jsx: typescript.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    });
    return { format: "module", source: out.outputText, shortCircuit: true };
  }
  return chargementSuivant(url, contexte);
}
