/**
 * Dimensions reelles d'une image, lues dans son en-tete de fichier.
 *
 * Un parseur minimal borne, sans dependance : seules les signatures PNG,
 * JPEG et WebP (VP8, VP8L, VP8X) sont reconnues, et seuls les octets
 * necessaires a l'en-tete sont lus. Tout le reste — fichier tronque,
 * signature inconnue, dimension nulle ou absurde — rend `null` : l'appelant
 * declare alors l'image sans dimensions plutot qu'avec des valeurs inventees.
 *
 * Le plafond borne les en-tetes corrompus qui annonceraient des images
 * impossibles ; aucune image reelle ne l'approche.
 */

export type DimensionsImage = {
  largeur: number;
  hauteur: number;
};

/** Plafond de sanite pour une dimension declaree dans un en-tete. */
export const DIMENSION_IMAGE_MAX = 100_000;

function dimensionsValides(largeur: number, hauteur: number): DimensionsImage | null {
  const bornees =
    Number.isInteger(largeur) &&
    Number.isInteger(hauteur) &&
    largeur > 0 &&
    hauteur > 0 &&
    largeur <= DIMENSION_IMAGE_MAX &&
    hauteur <= DIMENSION_IMAGE_MAX;
  return bornees ? { largeur, hauteur } : null;
}

function u16BE(octets: Uint8Array, debut: number): number {
  return (octets[debut] << 8) | octets[debut + 1];
}

function u32BE(octets: Uint8Array, debut: number): number {
  return (
    ((octets[debut] << 24) | (octets[debut + 1] << 16) | (octets[debut + 2] << 8) | octets[debut + 3]) >>>
    0
  );
}

function u16LE(octets: Uint8Array, debut: number): number {
  return octets[debut] | (octets[debut + 1] << 8);
}

function u24LE(octets: Uint8Array, debut: number): number {
  return octets[debut] | (octets[debut + 1] << 8) | (octets[debut + 2] << 16);
}

function u32LE(octets: Uint8Array, debut: number): number {
  return (octets[debut] | (octets[debut + 1] << 8) | (octets[debut + 2] << 16) | (octets[debut + 3] << 24)) >>> 0;
}

function texte(octets: Uint8Array, debut: number, fin: number): string {
  let resultat = "";
  for (let i = debut; i < fin; i += 1) resultat += String.fromCharCode(octets[i]);
  return resultat;
}

/** PNG : signature puis chunk IHDR (largeur et hauteur en BE des l'octet 16). */
function dimensionsPng(octets: Uint8Array): DimensionsImage | null {
  if (octets.length < 24 || texte(octets, 12, 16) !== "IHDR") return null;
  return dimensionsValides(u32BE(octets, 16), u32BE(octets, 20));
}

/**
 * JPEG : parcours des segments jusqu'au premier SOF (C0-CF hors C4, C8, CC),
 * qui porte precision, hauteur puis largeur en BE. Les marqueurs sans
 * longueur (RSTn, SOI, TEM) sont sautes sans lire de segment.
 */
function dimensionsJpeg(octets: Uint8Array): DimensionsImage | null {
  let position = 2;
  while (position + 4 <= octets.length) {
    if (octets[position] !== 0xff) return null;
    let marqueur = octets[position + 1];
    // Octets de remplissage FF avant le marqueur reel.
    while (marqueur === 0xff && position + 2 < octets.length) {
      position += 1;
      marqueur = octets[position + 1];
    }
    if (marqueur === 0x01 || (marqueur >= 0xd0 && marqueur <= 0xd9)) {
      position += 2;
      continue;
    }
    const longueur = u16BE(octets, position + 2);
    if (longueur < 2) return null;
    const estSof =
      marqueur >= 0xc0 && marqueur <= 0xcf && marqueur !== 0xc4 && marqueur !== 0xc8 && marqueur !== 0xcc;
    if (estSof) {
      if (longueur < 7 || position + 9 > octets.length) return null;
      return dimensionsValides(u16BE(octets, position + 7), u16BE(octets, position + 5));
    }
    position += 2 + longueur;
  }
  return null;
}

/** WebP : les trois sous-formats portent leurs dimensions dans le premier chunk. */
function dimensionsWebp(octets: Uint8Array): DimensionsImage | null {
  if (octets.length < 20 || texte(octets, 0, 4) !== "RIFF" || texte(octets, 8, 12) !== "WEBP") {
    return null;
  }
  const chunk = texte(octets, 12, 16);
  if (chunk === "VP8X") {
    // Charge utile : drapeaux (1 octet) + reserves (3), puis largeur et
    // hauteur du canevas moins un, sur 24 bits chacune.
    if (octets.length < 30) return null;
    return dimensionsValides(u24LE(octets, 24) + 1, u24LE(octets, 27) + 1);
  }
  if (chunk === "VP8L") {
    if (octets.length < 25 || octets[20] !== 0x2f) return null;
    const bits = u32LE(octets, 21);
    return dimensionsValides((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  if (chunk === "VP8 ") {
    // Apres le tag de trame (3 octets) vient le code de demarrage 9D 01 2A,
    // puis largeur et hauteur sur 14 bits chacune.
    if (octets.length < 30 || octets[23] !== 0x9d || octets[24] !== 0x01 || octets[25] !== 0x2a) {
      return null;
    }
    return dimensionsValides(u16LE(octets, 26) & 0x3fff, u16LE(octets, 28) & 0x3fff);
  }
  return null;
}

/**
 * Lit les dimensions reelles d'un fichier image depuis ses premiers octets.
 *
 * Rend `null` quand le format est inconnu (AVIF compris), tronque ou
 * incoherent : ne jamais inventer une dimension.
 */
export function lireDimensionsImage(octets: Uint8Array): DimensionsImage | null {
  if (octets.length >= 24 && octets[0] === 0x89 && octets[1] === 0x50 && octets[2] === 0x4e && octets[3] === 0x47) {
    return dimensionsPng(octets);
  }
  if (octets.length >= 4 && octets[0] === 0xff && octets[1] === 0xd8) {
    return dimensionsJpeg(octets);
  }
  return dimensionsWebp(octets);
}
