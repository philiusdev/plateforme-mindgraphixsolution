/**
 * Assainissement XSS du contenu de la vitrine avant publication.
 *
 * Le suivi des demandes (agency-validation.ts) applique la meme regle : les
 * balises ne sont pas acceptees. Le site vitrine echappe son texte, mais le
 * contenu publie peut aussi atterrir dans des attributs, des donnees
 * structurees ou une future page qui l'injecte en HTML ; refuser ou neutraliser
 * en production en dernier rempart coute moins cher qu'un audit de chaque
 * rendu.
 *
 * Regles appliquees, dans cet ordre, a chaque chaine du document :
 *  1. les caracteres de controle invisibles sont retires (comme `texteSaisi`) ;
 *  2. toute sequence qui ouvre une balise est supprimee. La liste blanche est
 *     vide : aucune balise n'est conservee. La reconnaissance reprend celle
 *     du HTML5 — `<` suivi d'une lettre, de `!`, de `?`, ou de `/` puis
 *     d'espaces et d'une lettre ; un `<` suivi d'un espace ou d'un chiffre
 *     reste du texte ordinaire, et « 3 < 5 » est preserve ;
 *  3. une chaine qui ressemble a une URL (scheme suivi d'un caractere non
 *     espace) dont le scheme n'est pas http, https, mailto ou tel est
 *     remplacee par `#` : `javascript:`, `data:`, `vbscript:` et les schemes
 *     de fichiers sortent du document. Les chemins relatifs (« / », « # »,
 *     « ./ ») et les textes comme « Note : important » (espace apres les
 *     deux-points) ne sont pas des URLs et restent intacts.
 *
 * Deux limites assumees :
 *  - les entites HTML ne sont pas decodees (les decoder reintroduirait les
 *    balises retirees) ; elles seront affichees litteralement ;
 *  - une prose sans espace apres les deux-points, du type « objectif :chiffre »
 *    sans espace, peut etre prise pour une URL au scheme inconnu et devenir
 *    « # ». C'est le prix d'une regle sans liste de champs ; elle est ecrite
 *    ici pour que la console puisse le signaler, jamais silencieusement.
 *
 * Le document n'est pas mute : la fonction renvoie une copie. Elle signale
 * combien de chaines ont ete modifiees et ou (chemins de premier niveau
 * testes, bornes a 50 chemins) pour que la publication puisse l'avouer.
 *
 * Le code reste sans accents, comme le reste de la plateforme ; les messages
 * destines a l'administrateur sont accentues dans la route et les composants.
 */

/** Caracteres de controle invisibles, hors tabulation et sauts de ligne. */
const CARACTERES_CONTROLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/**
 * Ouverture de balise : `<` puis lettre/!/?, ou `</` puis espaces et
 * lettre/!/? (fin de balise avec espaces comme `</ script>`). Tout le
 * corps de la balise s'etend jusqu'au premier `>` ; un `>` quote a l'interieur
 * peut donc couper la balise plus tot — ce qui est sans danger, le fragment
 * restant ne pouvant plus former une balise.
 */
const BALISE_HTML = /<(?:![\w-]|[A-Za-z?]|\/\s*[A-Za-z!?])[^>]*>/g;

/** Chane qui commence par un scheme suivi d'un caractere non espace. */
const SCHEMA_URL = /^([A-Za-z][A-Za-z0-9+.-]{0,31}):[^\s]/;

/** Schemes autorises dans une URL publiee. */
const SCHEMAS_AUTORISES = new Set(["http", "https", "mailto", "tel"]);

/** Au-dela, on cesse de collecter les chemins modifies. */
const CHEMINS_SIGNALES_MAX = 50;

export type RapportAssainissementVitrine = {
  document: unknown;
  /** Nombre de chaines modifiees. */
  assainissements: number;
  /** Chemins `cle.sousCle[0]` des chaines modifiees, bornes a 50. */
  chemins: string[];
};

function assainirChaine(valeur: string): { valeur: string; modifiee: boolean } {
  const sansControle = valeur.replace(CARACTERES_CONTROLE, "");
  // Les balises imbriquees reagissent a la suppression : « <scri<b>pt> »
  // redevient « <script> » des que « <b> » tombe. On boucle jusqu'a point
  // fixe, toujours en retrecissant la chaine.
  let sansBalises = sansControle;
  for (;;) {
    const suivant = sansBalises.replace(BALISE_HTML, "");
    if (suivant === sansBalises) break;
    sansBalises = suivant;
  }
  const epuree = sansBalises.trim();
  // Les navigateurs ignorent tabulations et retours ligne a l'interieur d'un
  // scheme : « java\talert(1)... » doit etre juge comme « javascript: ».
  const candidat = epuree.replace(/[\u0009\u000A\u000D]/g, "");
  const schema = SCHEMA_URL.exec(candidat)?.[1]?.toLowerCase();
  const valeurFinale = schema !== undefined && !SCHEMAS_AUTORISES.has(schema) ? "#" : sansBalises;
  return { valeur: valeurFinale, modifiee: valeurFinale !== valeur };
}

function cheminLecture(segments: readonly (string | number)[]): string {
  let chemin = "";
  for (const segment of segments) {
    if (typeof segment === "number") {
      chemin += `[${segment}]`;
    } else {
      chemin += chemin ? `.${segment}` : segment;
    }
  }
  return chemin || "document";
}

function assainirValeur(valeur: unknown, segments: readonly (string | number)[], rapport: {
  assainissements: number;
  chemins: string[];
}): unknown {
  if (typeof valeur === "string") {
    const { valeur: epuree, modifiee } = assainirChaine(valeur);
    if (modifiee) {
      rapport.assainissements += 1;
      if (rapport.chemins.length < CHEMINS_SIGNALES_MAX) {
        rapport.chemins.push(cheminLecture(segments));
      }
    }
    return epuree;
  }
  if (Array.isArray(valeur)) {
    return valeur.map((element, index) => assainirValeur(element, [...segments, index], rapport));
  }
  if (valeur && typeof valeur === "object") {
    const resultat: Record<string, unknown> = {};
    for (const [cle, element] of Object.entries(valeur as Record<string, unknown>)) {
      resultat[cle] = assainirValeur(element, [...segments, cle], rapport);
    }
    return resultat;
  }
  return valeur;
}

/**
 * Renvoie une copie assainie du document. Les cles inconnues et la forme sont
 * conservees : seul le contenu des chaines est neutralise.
 */
export function assainirContenuVitrine(document: unknown): RapportAssainissementVitrine {
  const rapport = { assainissements: 0, chemins: [] as string[] };
  const resultat = assainirValeur(document, [], rapport);
  return { document: resultat, assainissements: rapport.assainissements, chemins: rapport.chemins };
}
