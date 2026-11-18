/**
 * Detection heuristique du type de site a partir de l'arbre d'un depot
 * GitHub, pour le parcours « Nouveau client depuis un depot » de la console.
 *
 * Fonctions pures : aucune lecture reseau, aucun acces fichier. Chaque valeur
 * rendue est sourcee d'un fait present (dependance ou script de package.json,
 * chemin de l'arbre) ; quand rien n'est clair, la valeur rendue est null et
 * la raison explique pourquoi. Jamais de type devine sans source.
 *
 * Precedence, deterministe et documentee :
 *   1. application — expo ou react-native dans package.json ;
 *   2. boutique — shopify, stripe ou woocommerce dans package.json ou dans
 *      un chemin de l'arbre ;
 *   3. next sans expo — vitrine, ou custom si prisma est present ;
 *   4. sinon — custom si package.json est lisible, null sinon.
 *
 * Limites assumees : la detection ne lit que le shallowest package.json (le
 * plus proche de la racine), les dependances directes declarees et un
 * sous-ensemble de marqueurs ; elle ne prouve ni le theme, ni le back-office,
 * ni le mode de paiement reel. C'est une aide au pre-remplissage, jamais une
 * preuve — l'utilisateur peut toujours modifier le type propose.
 */

export type TypeSiteAnalyseValeur = "boutique" | "vitrine" | "custom" | "application";

export type TypeSiteAnalyse = {
  /** Valeur retenue, ou null quand rien n'est clair. */
  valeur: TypeSiteAnalyseValeur | null;
  /** Fait source de la detection (ou raison du null), jamais invente. */
  raison: string | null;
};

export type EntreesTypeSite = {
  /** Chemins de fichiers du depot (vides si l'arbre est indisponible). */
  chemins: string[];
  /** Contenu brut de package.json, ou null si absent/illisible. */
  packageJson: string | null;
};

function estObjet(valeur: unknown): valeur is Record<string, unknown> {
  return typeof valeur === "object" && valeur !== null && !Array.isArray(valeur);
}

/** Chemin retenu pour l'API contents : barres unifiees, sans prefixe ./ ni /. */
function cheminNettoye(chemin: string): string {
  return chemin.replace(/\\/g, "/").replace(/\/{2,}/g, "/").replace(/^\.?\//, "").trim();
}

/**
 * Chemin du package.json le plus proche de la racine (le moins segmente),
 * departage par chemin trie : deterministe quel que soit l'ordre de l'entree.
 * Rend null si l'arbre ne contient aucun package.json.
 */
export function cheminPackageJsonPrioritaire(chemins: string[]): string | null {
  let meilleur: { chemin: string; profondeur: number } | null = null;
  for (const brut of chemins) {
    if (typeof brut !== "string") continue;
    const chemin = cheminNettoye(brut);
    if (!chemin) continue;
    const segments = chemin.toLowerCase().split("/");
    if (segments[segments.length - 1] !== "package.json") continue;
    const profondeur = segments.length;
    if (
      !meilleur
      || profondeur < meilleur.profondeur
      || (profondeur === meilleur.profondeur && chemin < meilleur.chemin)
    ) {
      meilleur = { chemin, profondeur };
    }
  }
  return meilleur?.chemin ?? null;
}

type PackageJsonLu =
  | { genre: "ok"; deps: Set<string>; scripts: string }
  | { genre: "absent" }
  | { genre: "invalide" };

const CHAMPS_DEPENDANCES = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];

/** Parse tolerant : JSON illisible ou non-objet => « invalide », jamais une exception. */
function lirePackageJson(brut: string | null): PackageJsonLu {
  if (typeof brut !== "string" || brut.trim().length === 0) return { genre: "absent" };
  let objet: unknown;
  try {
    objet = JSON.parse(brut);
  } catch {
    return { genre: "invalide" };
  }
  if (!estObjet(objet)) return { genre: "invalide" };
  const deps = new Set<string>();
  for (const champ of CHAMPS_DEPENDANCES) {
    const bloc = objet[champ];
    if (!estObjet(bloc)) continue;
    for (const cle of Object.keys(bloc)) {
      const normale = cle.trim().toLowerCase();
      if (normale) deps.add(normale);
    }
  }
  const blocScripts = objet.scripts;
  const scripts = estObjet(blocScripts)
    ? Object.entries(blocScripts)
      .filter((entree): entree is [string, string] => typeof entree[1] === "string")
      .map(([cle, valeur]) => `${cle} ${valeur}`)
      .join("\n")
      .toLowerCase()
    : "";
  return { genre: "ok", deps, scripts };
}

const MARQUEURS_BOUTIQUE = ["shopify", "stripe", "woocommerce"] as const;

/** Scripts : marqueurs en mots entiers (casse deja ignoree par l'appelant). */
const REGEX_SCRIPTS_BOUTIQUE = /(^|[^a-z0-9])(shopify|stripe|woocommerce)([^a-z0-9]|$)/;
const REGEX_SCRIPTS_EXPO = /(^|[^a-z0-9])expo([^a-z0-9]|$)/;
const REGEX_SCRIPTS_REACT_NATIVE = /(^|[^a-z0-9])react-native([^a-z0-9]|$)/;

function premiereDepBoutique(deps: Set<string>): string | null {
  const trouvees = [...deps]
    .filter((dep) => MARQUEURS_BOUTIQUE.some((marqueur) => dep.includes(marqueur)))
    .sort();
  return trouvees[0] ?? null;
}

/** Premier chemin (tri stable) contenant un marqueur boutique ; casse d'origine conservee. */
function premierCheminBoutique(chemins: string[]): string | null {
  const retenus = chemins
    .filter((chemin): chemin is string => typeof chemin === "string")
    .map(cheminNettoye)
    .filter(Boolean)
    .sort();
  for (const chemin of retenus) {
    const bas = chemin.toLowerCase();
    if (MARQUEURS_BOUTIQUE.some((marqueur) => bas.includes(marqueur))) return chemin;
  }
  return null;
}

/**
 * Detecte le type de site probable d'un depot. Voir le docblock de module
 * pour la precedence et les limites ; la valeur null signifie « rien de clair ».
 */
export function detecterTypeSite(entrees: EntreesTypeSite): TypeSiteAnalyse {
  const chemins = Array.isArray(entrees.chemins) ? entrees.chemins : [];
  const pkg = lirePackageJson(entrees.packageJson ?? null);

  // 1. Application : expo ou react-native dans package.json.
  if (pkg.genre === "ok") {
    if (pkg.deps.has("expo")) {
      return { valeur: "application", raison: "détecté expo dans package.json" };
    }
    if (pkg.deps.has("react-native")) {
      return { valeur: "application", raison: "détecté react-native dans package.json" };
    }
    if (REGEX_SCRIPTS_EXPO.test(pkg.scripts)) {
      return { valeur: "application", raison: "détecté expo dans les scripts de package.json" };
    }
    if (REGEX_SCRIPTS_REACT_NATIVE.test(pkg.scripts)) {
      return { valeur: "application", raison: "détecté react-native dans les scripts de package.json" };
    }
  }

  // 2. Boutique : shopify, stripe ou woocommerce, dans package.json puis dans l'arbre.
  if (pkg.genre === "ok") {
    const dep = premiereDepBoutique(pkg.deps);
    if (dep) {
      return { valeur: "boutique", raison: `détecté ${dep} dans package.json` };
    }
    const scriptsBoutique = REGEX_SCRIPTS_BOUTIQUE.exec(pkg.scripts);
    if (scriptsBoutique) {
      return { valeur: "boutique", raison: `détecté ${scriptsBoutique[2]} dans les scripts de package.json` };
    }
  }
  const cheminBoutique = premierCheminBoutique(chemins);
  if (cheminBoutique) {
    return { valeur: "boutique", raison: `détecté « ${cheminBoutique} » dans l'arbre du dépôt` };
  }

  // 3. Next sans expo (les scripts expo ont deja rendu application au pas 1) :
  //    vitrine, ou custom quand prisma trahit une plateforme sur mesure.
  if (pkg.genre === "ok" && pkg.deps.has("next") && !REGEX_SCRIPTS_EXPO.test(pkg.scripts)) {
    if (pkg.deps.has("prisma") || pkg.deps.has("@prisma/client")) {
      return { valeur: "custom", raison: "détecté next et prisma dans package.json" };
    }
    return { valeur: "vitrine", raison: "détecté next dans package.json" };
  }

  // 4. Sinon : custom quand package.json est lisible ; null quand rien n'est clair.
  if (pkg.genre === "ok") {
    return { valeur: "custom", raison: "aucune pile connue détectée dans package.json" };
  }
  if (pkg.genre === "invalide") {
    return { valeur: null, raison: "package.json illisible (JSON invalide)." };
  }
  return { valeur: null, raison: "package.json introuvable dans l'arbre du dépôt." };
}
