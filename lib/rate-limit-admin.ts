import { createHash } from "node:crypto";

/**
 * Limitation de debit en memoire, pour les routes d'administration.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI EN MEMOIRE, ET CE QUE CELA VEUT DIRE
 * ---------------------------------------------------------------------------
 * Les limites critiques (connexion, code personnel) vivent en base, via
 * `admin_auth_rate_limit_events` : elles comptent juste derriere plusieurs
 * instances serverless. Ce module ne les remplace pas et ne pretend pas
 * compter juste a travers tout le serveur : chaque instance porte son propre
 * compteur, donc la limite reelle est le produit du nombre d'instances par
 * la limite configuree. C'est assumé : ce compteur est une defense en
 * profondeur qui absorbe les rafales evidentes en memoire, pas un quota
 * comptable. Les verifications qui doivent etre exactes restent deleguees aux
 * limites en base.
 *
 * La contrepartie acceptee : une attaque distribuee sur plusieurs instances
 * passe au-dessus de la limite unitaire. Elle ne passe pas sous les limites
 * en base pour les flux qui en ont une, et elle se heurte ici au comptage par
 * IP en plus du comptage par compte.
 *
 * ---------------------------------------------------------------------------
 * CLES PAR COMPTE ET PAR IP
 * ---------------------------------------------------------------------------
 * Chaque appelant consomme les deux compteurs ; le refus frappe des que l'un
 * des deux est plein. Une rafale d'un seul poste contre plusieurs comptes
 * remplit le compteur IP ; une rafale distribuee contre un seul compte
 * remplit le compteur du compte. Les adresses IP n'y sont jamais ecrites en
 * clair : elles sont hachees avant de servir de cle.
 *
 * ---------------------------------------------------------------------------
 * BLOCAGE PROGRESSIF
 * ---------------------------------------------------------------------------
 * Chaque depassement incremente un compteur de fautes rattache a la cle. Tant
 * que ce compteur reste sous `seuilGrace`, le refus vaut pour la requete
 * seulement. Au-dela, la cle est bloquee pour `banBaseMs`, puis `2x`, puis
 * `4x`... plafonne a `banMaxMs`. Les fautes expirent apres
 * `strikesHorizonMs` sans depassement.
 */

export type ProfilLimite = {
  /** Fenetre glissante de comptage, en millisecondes. */
  fenetreMs: number;
  /** Nombre de requetes admises par fenetre et par compte. */
  limiteCompte: number;
  /** Nombre de requetes admises par fenetre et par IP (les NAT partagés). */
  limiteIp: number;
  /** Depassements toleres avant le premier blocage. */
  seuilGrace: number;
  /** Duree du premier blocage, en millisecondes. */
  banBaseMs: number;
  /** Duree maximale d'un blocage, en millisecondes. */
  banMaxMs: number;
  /** Horizon de conservation des fautes, en millisecondes. */
  strikesHorizonMs: number;
};

export const PROFIL_STRICT: ProfilLimite = {
  fenetreMs: 15 * 60_000,
  limiteCompte: 10,
  limiteIp: 40,
  seuilGrace: 0,
  banBaseMs: 15 * 60_000,
  banMaxMs: 2 * 60 * 60_000,
  strikesHorizonMs: 2 * 60 * 60_000,
};

export const PROFIL_MODEREE: ProfilLimite = {
  fenetreMs: 60_000,
  limiteCompte: 180,
  limiteIp: 720,
  seuilGrace: 2,
  banBaseMs: 5 * 60_000,
  banMaxMs: 30 * 60_000,
  strikesHorizonMs: 60 * 60_000,
};

export type DecisionLimite = {
  autorisee: boolean;
  /** Secondes avant la fin du blocage, ou null si la requete est admise. */
  retryAfterSecondes: number | null;
  /** Fautes accumulees sur la cle la plus chargee (0 quand tout est admis). */
  strikes: number;
};

type EtatCle = {
  fenetreDebut: number;
  compte: number;
  strikes: number;
  strikesJusqua: number;
  bloqueJusqua: number;
  derniereActivite: number;
};

/** Le magasin en memoire. Exporte pour les tests, a ne pas utiliser ailleurs. */
export type MagasinLimite = Map<string, EtatCle>;

/** Cree un magasin isole (les tests l'utilisent pour ne pas se polluer). */
export function creerMagasinLimite(): MagasinLimite {
  return new Map();
}

const MAGASIN_PARTAGE: MagasinLimite = creerMagasinLimite();
const TAILLE_MAX_MAGASIN = 5000;

/** Hache une IP avant d'en faire une cle ; aucune adresse ecrite en clair. */
function cleIp(ip: string): string {
  return createHash("sha256").update(`ip :: ${ip.trim().toLowerCase()}`).digest("hex").slice(0, 32);
}

/** Hache un compte avant d'en faire une cle : les journaux ne fuient pas. */
function cleCompte(compte: string): string {
  return createHash("sha256").update(`compte :: ${compte.trim().toLowerCase()}`).digest("hex").slice(0, 32);
}

function etatNeuf(maintenant: number): EtatCle {
  return { fenetreDebut: maintenant, compte: 0, strikes: 0, strikesJusqua: 0, bloqueJusqua: 0, derniereActivite: maintenant };
}

/** Purge les entrees mortes quand le magasin grossit. */
function purgerSiBesoin(magasin: MagasinLimite, profil: ProfilLimite, maintenant: number): void {
  if (magasin.size <= TAILLE_MAX_MAGASIN) return;
  const horizon = profil.strikesHorizonMs + profil.fenetreMs;
  for (const [cle, etat] of magasin) {
    if (etat.bloqueJusqua <= maintenant && etat.derniereActivite + horizon <= maintenant) {
      magasin.delete(cle);
    }
  }
  // Toujours trop plein : la moitie la plus ancienne part, la limite reste
  // conservatrice (jamais plus permissive).
  if (magasin.size > TAILLE_MAX_MAGASIN) {
    const triees = [...magasin.entries()].sort((a, b) => a[1].derniereActivite - b[1].derniereActivite);
    for (const [cle] of triees.slice(0, Math.floor(magasin.size / 2))) magasin.delete(cle);
  }
}

function consommerCle(
  magasin: MagasinLimite,
  profil: ProfilLimite,
  cle: string,
  limite: number,
  maintenant: number,
): { refusee: boolean; retryAfterSecondes: number; strikes: number } {
  const etat = magasin.get(cle) ?? etatNeuf(maintenant);
  etat.derniereActivite = maintenant;

  if (etat.bloqueJusqua > maintenant) {
    magasin.set(cle, etat);
    return {
      refusee: true,
      retryAfterSecondes: Math.max(1, Math.ceil((etat.bloqueJusqua - maintenant) / 1000)),
      strikes: etat.strikes,
    };
  }

  if (maintenant - etat.fenetreDebut >= profil.fenetreMs) {
    etat.fenetreDebut = maintenant;
    etat.compte = 0;
  }
  etat.compte += 1;

  // Les fautes expirent apres l'horizon de conservation, meme sans nouveau
  // depassement : le blocage progressif ne doit pas punir eternellement.
  if (etat.strikesJusqua < maintenant && etat.strikes !== 0) {
    etat.strikes = 0;
  }

  if (etat.compte <= limite) {
    magasin.set(cle, etat);
    return { refusee: false, retryAfterSecondes: 0, strikes: etat.strikes };
  }

  // Depassement : la faute est comptee, et le blocage croit a partir de
  // `seuilGrace` fautes.
  if (etat.strikesJusqua < maintenant) etat.strikes = 0;
  etat.strikes += 1;
  etat.strikesJusqua = maintenant + profil.strikesHorizonMs;
  const depassement = Math.max(0, etat.strikes - profil.seuilGrace);
  if (depassement > 0) {
    const duree = Math.min(profil.banBaseMs * 2 ** (depassement - 1), profil.banMaxMs);
    etat.bloqueJusqua = maintenant + duree;
  }
  magasin.set(cle, etat);
  const attente = etat.bloqueJusqua > maintenant
    ? Math.ceil((etat.bloqueJusqua - maintenant) / 1000)
    : Math.max(1, Math.ceil((etat.fenetreDebut + profil.fenetreMs - maintenant) / 1000));
  return { refusee: true, retryAfterSecondes: attente, strikes: etat.strikes };
}

export type ConsommationLimite = {
  resultat: DecisionLimite;
  magasin: MagasinLimite;
};

/**
 * Consomme un jeton pour le compte ET pour l'IP. Le refus s'applique des que
 * l'un des deux est plein ; les deux compteurs sont incrementes, sinon une
 * rafale d'IP differentes contournerait le compteur du compte en l'ecrivant
 * sans jamais l'epuiser.
 */
export function consommerLimite(
  profil: ProfilLimite,
  bucket: string,
  compte: string,
  ip: string,
  maintenant: number = Date.now(),
  magasin: MagasinLimite = MAGASIN_PARTAGE,
): DecisionLimite {
  purgerSiBesoin(magasin, profil, maintenant);
  const surCompte = consommerCle(magasin, profil, `${bucket} :: ${cleCompte(compte)}`, profil.limiteCompte, maintenant);
  const surIp = consommerCle(magasin, profil, `${bucket} :: ${cleIp(ip)}`, profil.limiteIp, maintenant);
  if (!surCompte.refusee && !surIp.refusee) {
    return { autorisee: true, retryAfterSecondes: null, strikes: Math.max(surCompte.strikes, surIp.strikes) };
  }
  return {
    autorisee: false,
    retryAfterSecondes: Math.max(surCompte.retryAfterSecondes, surIp.retryAfterSecondes),
    strikes: Math.max(surCompte.strikes, surIp.strikes),
  };
}

/** Empreinte de l'IP d'appel, reutilisee par les routes. */
export function empreinteIpPourLimite(ip: string): string {
  return cleIp(ip);
}
