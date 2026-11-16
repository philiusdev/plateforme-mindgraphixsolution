/**
 * Assainissement du HTML accepte dans le corps des annonces.
 *
 * Pourquoi ce module existe
 * ------------------------
 * Le corps d'une annonce est le seul contenu redige par un humain qui sera
 * rendu comme du HTML dans les sites clients. Passe tel quel, "<img src=x
 * onerror=alert(1)>" devient du code execute chez chaque commercant de la
 * plateforme — un seul operateur compromis suffirait a infecter le parc.
 *
 * Ce module est le filtre unique applique AVANT le stockage (routes admin)
 * et AVANT le rendu (console d'administration, apercu). Il ne depend ni de
 * `next` ni de Node : le meme code tourne cote serveur et cote client, donc
 * les deux cotes voient exactement le meme arbre de sortie.
 *
 * Choix d'implementation
 * ----------------------
 * Un tokenizer a la main plutot qu'une dependance : la liste blanche est
 * courte, et une dependance de parsing HTML de plus serait une surface
 * d'attaque a elle seule. Les regles sont volontairement asymetriques —
 * tout ce qui n'est pas explicitement autorise est supprime.
 *
 * - Liste blanche de balises : strong, em, b, i, br, p, ul, ol, li, code et
 *   `a` (avec `href` limite aux URL http(s) absolues, `rel="noopener
 *   noreferrer"` ajoute). Aucun autre attribut n'est emis, jamais.
 * - Balises a contenu brut (script, style, iframe, object, embed, template,
 *   svg, math, ...) : la balise ET son contenu sont supprimes.
 * - Toute autre balise (div, img, ...) : la balise est supprimee, son texte
 *   est conserve.
 * - Le texte entre balises est emis tel quel : il ne peut contenir ni `<`
 *   ni sequence de fermeture de balise, puisqu'il est decoupe par le
 *   tokenizer lui-meme.
 * - Les URL sont validees APRES decodage des entites numeriques et nommees
 *   et suppression des caracteres de controle : `&#106;avascript:` ou
 *   "java\nscript:" ne passent donc pas le test http(s).
 */

const BALISES_AUTORISEES = new Set([
  "strong",
  "em",
  "b",
  "i",
  "br",
  "p",
  "ul",
  "ol",
  "li",
  "code",
  "a",
]);

/** Balises dont le contenu (texte brut) est supprime avec elles. */
const BALISES_CONTENU_SUPPRIME = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "template",
  "noscript",
  "svg",
  "math",
  "textarea",
  "title",
  "xmp",
  "plaintext",
]);

/** Entites nommees utiles a la validation des URL. */
const ENTITES_NOMMEES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  tab: "\t",
  newline: "\n",
};

const PATTERN_URL_HTTP = /^https?:\/\//i;
const PATTERN_NOM_BALISE = /^[a-zA-Z][a-zA-Z0-9-]*/;
const PATTERN_NOM_ATTRIBUT = /^[a-zA-Z][a-zA-Z0-9_:-]*/;

function decoderEntites(texte: string): string {
  return texte.replace(/&(#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (brut, corps: string) => {
    if (corps.startsWith("#")) {
      const hexa = corps[1]?.toLowerCase() === "x";
      const code = hexa ? Number.parseInt(corps.slice(2), 16) : Number.parseInt(corps.slice(1), 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return brut;
      try {
        return String.fromCodePoint(code);
      } catch {
        return brut;
      }
    }
    return ENTITES_NOMMEES[corps.toLowerCase()] ?? brut;
  });
}

/**
 * Renvoie l'URL http(s) normalisee contenue dans la valeur d'attribut, ou
 * null si la valeur n'en est pas une.
 *
 * Le controle porte sur la valeur decodee et comprimee : entites decodees,
 * tout caractere non imprimable ASCII supprime, puis test du prefixe
 * http:// ou https://. Tout le reste (javascript:, data:, vbscript:,
 * //hote.com, file:, ...) est refuse. La meme valeur normalisee est utilisee
 * pour l'emission : ce qui est valide est exactement ce qui est rendu.
 */
export function normaliserUrlHttp(valeurBrute: string): string | null {
  const decodee = decoderEntites(valeurBrute);
  // Tout ce qui sort des caracteres imprimables ASCII (32-126) est retire :
  // tabulations, retours ligne, espaces exotiques, caracteres de controle.
  const compacte = decodee.replace(/[^!-~]/g, "");
  return PATTERN_URL_HTTP.test(compacte) ? compacte : null;
}

/** Vrai si la valeur d'attribut designe une URL http(s) absolue. */
export function hrefHttpAutorisee(valeurBrute: string): boolean {
  return normaliserUrlHttp(valeurBrute) !== null;
}

function echapperAttribut(valeur: string): string {
  return valeur
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function estEspace(caractere: string): boolean {
  return /\s/.test(caractere);
}

/**
 * Assainit une entree suppose etre du HTML et ne renvoie que la liste
 * blanche. Toute entree non textuelle est reduite a une chaine vide.
 */
export function nettoyerHtmlAnnonce(source: unknown): string {
  if (typeof source !== "string" || source.length === 0) return "";
  // Ceinture de protection : la route borne deja a 4000 caracteres, ce
  // plafond evite qu'un appelant direct fasse gonfler la sortie.
  const entree = source.length > 20000 ? source.slice(0, 20000) : source;
  const sortie: string[] = [];
  const pile: string[] = [];
  const n = entree.length;
  let i = 0;

  while (i < n) {
    const lt = entree.indexOf("<", i);
    if (lt === -1) {
      sortie.push(entree.slice(i));
      i = n;
      break;
    }
    // Le texte entre balises est emis tel quel : il ne contient ni "<"
    // ni balise de fermeture, puisque c'est ce tokenizer qui le decoupe.
    sortie.push(entree.slice(i, lt));

    // Commentaire : supprime en entier.
    if (entree.startsWith("<!--", lt)) {
      const fin = entree.indexOf("-->", lt + 4);
      i = fin === -1 ? n : fin + 3;
      continue;
    }
    // Doctype, declaration, PI, CDATA : supprimes jusqu'au prochain ">".
    if (entree.startsWith("<!", lt) || entree.startsWith("<?", lt) || entree.startsWith("<%", lt)) {
      const fin = entree.indexOf(">", lt + 2);
      i = fin === -1 ? n : fin + 1;
      continue;
    }

    const fermante = entree.startsWith("</", lt);
    const debutNom = lt + (fermante ? 2 : 1);
    const correspondanceNom = PATTERN_NOM_BALISE.exec(entree.slice(debutNom, debutNom + 30));
    if (!correspondanceNom) {
      // "<" isole : emis echappe, jamais comme debut de balise.
      sortie.push("&lt;");
      i = lt + 1;
      continue;
    }
    const nom = correspondanceNom[0].toLowerCase();
    let j = debutNom + correspondanceNom[0].length;

    // Balise a contenu brut : la balise ET son contenu disparaissent.
    if (!fermante && BALISES_CONTENU_SUPPRIME.has(nom)) {
      const motifFermante = new RegExp(`</\\s*${nom}\\s*>`, "ig");
      motifFermante.lastIndex = j;
      const fermanteTrouvee = motifFermante.exec(entree);
      i = fermanteTrouvee ? motifFermante.lastIndex : n;
      continue;
    }

    // Lecture des attributs jusqu'au ">" qui ferme la balise.
    const attributs: Array<{ nom: string; valeur: string }> = [];
    while (j < n) {
      while (j < n && estEspace(entree[j] ?? "")) j += 1;
      if (j >= n) break;
      const caractere = entree[j] ?? "";
      if (caractere === ">") {
        j += 1;
        break;
      }
      if (caractere === "/") {
        j += 1;
        continue;
      }
      const correspondanceAttribut = PATTERN_NOM_ATTRIBUT.exec(entree.slice(j, j + 40));
      if (!correspondanceAttribut) {
        j += 1;
        continue;
      }
      const nomAttribut = correspondanceAttribut[0].toLowerCase();
      j += correspondanceAttribut[0].length;
      while (j < n && estEspace(entree[j] ?? "")) j += 1;
      let valeur = "";
      if (entree[j] === "=") {
        j += 1;
        while (j < n && estEspace(entree[j] ?? "")) j += 1;
        const ouverture = entree[j];
        if (ouverture === '"' || ouverture === "'") {
          const finValeur = entree.indexOf(ouverture, j + 1);
          if (finValeur === -1) {
            valeur = entree.slice(j + 1);
            j = n;
          } else {
            valeur = entree.slice(j + 1, finValeur);
            j = finValeur + 1;
          }
        } else {
          const debutValeur = j;
          while (j < n && !estEspace(entree[j] ?? "") && entree[j] !== ">") j += 1;
          valeur = entree.slice(debutValeur, j);
        }
      }
      attributs.push({ nom: nomAttribut, valeur });
    }
    i = j;

    if (fermante) {
      const indexOuverte = pile.lastIndexOf(nom);
      if (indexOuverte !== -1) {
        // Toute balise ouverte apres celle qu'on ferme est refermee avant elle.
        while (pile.length > indexOuverte) {
          const ouverte = pile.pop();
          if (ouverte) sortie.push(`</${ouverte}>`);
        }
      }
      // Fermante sans ouverture : ignoree.
      continue;
    }

    if (!BALISES_AUTORISEES.has(nom)) {
      // Balise hors liste blanche : supprimee, son contenu texte est garde.
      continue;
    }
    if (nom === "br") {
      sortie.push("<br>");
      continue;
    }
    if (nom === "a") {
      const brut = attributs.find((attribut) => attribut.nom === "href")?.valeur;
      const url = brut === undefined ? null : normaliserUrlHttp(brut);
      if (url === null) {
        // Lien sans cible http(s) valide : aplati, le texte reste.
        continue;
      }
      sortie.push(`<a href="${echapperAttribut(url)}" rel="noopener noreferrer">`);
      pile.push("a");
      continue;
    }
    // Aucun attribut n'est jamais emis pour les autres balises.
    sortie.push(`<${nom}>`);
    pile.push(nom);
  }

  // Refermer proprement ce qui resterait ouvert : la sortie est toujours
  // un fragment bien forme.
  while (pile.length) {
    const ouverte = pile.pop();
    if (ouverte) sortie.push(`</${ouverte}>`);
  }
  return sortie.join("");
}
