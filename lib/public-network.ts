import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

function ipv4EstPublique(adresse: string): boolean {
  const octets = adresse.split(".").map(Number);
  if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
    return false;
  }
  const [a, b, c] = octets;
  if (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
  ) {
    return false;
  }
  return true;
}

function ipv6Mots(adresse: string): number[] | null {
  const normalisee = adresse.toLowerCase();
  const parties = normalisee.split("::");
  if (parties.length > 2) return null;
  const convertir = (partie: string): number[] | null => {
    if (!partie) return [];
    const morceaux = partie.split(":");
    const mots: number[] = [];
    for (const morceau of morceaux) {
      if (morceau.includes(".")) {
        if (morceau !== morceaux[morceaux.length - 1] || !ipv4EstPublique(morceau)) return null;
        const octets = morceau.split(".").map(Number);
        mots.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      } else {
        if (!/^[\da-f]{1,4}$/.test(morceau)) return null;
        mots.push(Number.parseInt(morceau, 16));
      }
    }
    return mots;
  };
  const gauche = convertir(parties[0]);
  const droite = convertir(parties[1] ?? "");
  if (!gauche || !droite) return null;
  if (parties.length === 1) return gauche.length === 8 ? gauche : null;
  const zeros = 8 - gauche.length - droite.length;
  if (zeros < 1) return null;
  return [...gauche, ...Array<number>(zeros).fill(0), ...droite];
}

/** Vrai uniquement pour les adresses globales routables, pas les plages spéciales. */
export function adresseEstPublique(adresse: string): boolean {
  const famille = isIP(adresse);
  if (famille === 4) return ipv4EstPublique(adresse);
  if (famille !== 6) return false;
  const mots = ipv6Mots(adresse);
  if (!mots) return false;
  if (mots.slice(0, 5).every((mot) => mot === 0) && mots[5] === 0xffff) {
    const v4 = `${mots[6] >>> 8}.${mots[6] & 255}.${mots[7] >>> 8}.${mots[7] & 255}`;
    return ipv4EstPublique(v4);
  }
  // Les seules adresses IPv6 publiques usuelles sont dans 2000::/3.
  // Les plages de documentation, benchmark et transition sont exclues.
  if ((mots[0] & 0xe000) !== 0x2000) return false;
  if (mots[0] === 0x2001 && (
    mots[1] === 0x0db8 ||
    (mots[1] === 0x0002 && mots[2] === 0) ||
    (mots[1] & 0xfe00) === 0
  )) return false;
  if (mots[0] === 0x2002) return false;
  return true;
}

export function nomHoteEstLocal(nomHote: string): boolean {
  const hote = nomHote.toLowerCase().replace(/\.+$/, "");
  return hote === "localhost" ||
    hote.endsWith(".localhost") ||
    hote === "local" ||
    hote.endsWith(".local") ||
    hote === "internal" ||
    hote.endsWith(".internal") ||
    hote === "localdomain" ||
    hote.endsWith(".localdomain");
}

export function urlEstTestable(brute: string | null | undefined): boolean {
  if (!brute) return false;
  let url: URL;
  try {
    url = new URL(brute);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username || url.password || nomHoteEstLocal(url.hostname)) return false;
  const adresse = url.hostname.replace(/^\[|\]$/g, "");
  return !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(adresse) && !adresse.includes(":")
    ? true
    : adresseEstPublique(adresse);
}

/**
 * Resolves and validates every DNS answer, then returns those exact addresses
 * for the HTTP client's lookup callback, avoiding a second unvalidated lookup.
 */
export async function resoudreHotePublic(nomHote: string) {
  if (nomHoteEstLocal(nomHote)) throw new Error("Nom d’hôte local interdit.");
  const adresses = await lookup(nomHote, { all: true, verbatim: true });
  if (!adresses.length || adresses.some(({ address }) => !adresseEstPublique(address))) {
    throw new Error("Adresse réseau non publique ou invalide.");
  }
  return adresses;
}
