/**
 * Logique d'affichage de l'onglet Clients et de la fiche client.
 *
 * ---------------------------------------------------------------------------
 * PERIMETRE
 * ---------------------------------------------------------------------------
 * Ce module ne connait que les champs du contrat de `/v1/admin/clients` et
 * de l'overview (`GET /v1/admin/clients/:userId/overview`) : aucune donnee
 * n'est inventee, completee ou recalculee avec une autre regle que celle que
 * le serveur applique deja. Le filtrage par segment reste cote serveur
 * (`?segment=` et `?espace=`) ; les fonctions d'ici ne servent qu'a NOMMER ce
 * que la ligne porte deja (badges de synthese, derniere activite) et a
 * fusionner, dans la fiche, les listes que l'overview a deja renvoyees.
 *
 * Un champ absent ne devient jamais un fait : un total d'achats absent n'est
 * pas zero, un `totp_active` illisible n'est pas « sans TOTP », et un compte
 * sans date ni achat connu n'est pas « a relancer ». La degradation est donc
 * explicite : pas de badge plutot qu'un badge invente.
 *
 * ---------------------------------------------------------------------------
 * LE RENVOI DE LIEN DE CONNEXION
 * ---------------------------------------------------------------------------
 * Le seul geste d'ecriture de la fiche reutilise la nomination de membre du
 * registre : meme route (`POST /api/admin`), meme `kind` (`site_admin`),
 * meme step-up eventuel. Ce kind n'accepte que les droits que la nomination
 * peut donner (`admin`, `customer`, voir `DROITS` dans le registre et
 * `ROLES_INVITABLES_CLIENT`) : un espace n'est donc eligible que si le role
 * deja porte par le client se traduit sans ecrasement dans cette paire —
 * `admin` reste `admin`, `membre`/`customer` devient `customer`. Un
 * `proprietaire`, un role absent ou inconnu n'ont pas d'equivalent sur ce
 * chemin et donnent donc aucun bouton plutot qu'un renvoi qui degraderait
 * le droit du client.
 */

/** Seuil de relance, le meme que le segment serveur `a_relancer` : 30 jours. */
export const SEUIL_RELANCE_MS = 30 * 86_400_000;

/** Ton d'un badge de synthese, aligne sur les tons de `Badge`. */
export type TonBadgeClient = "neutre" | "vert" | "orange" | "rouge" | "bleu";

export type BadgeClient = {
  cle: "a_relancer" | "sans_achat" | "sans_totp";
  libelle: string;
  ton: TonBadgeClient;
};

/** Les champs du contrat dont les badges derivent, et rien d'autre. */
export type ClientPourBadges = {
  totp_active?: boolean | null;
  cree_le?: string | null;
  achats_total?: unknown;
  dernier_achat?: unknown;
};

function nombreDepuisValeur(valeur: unknown): number | null {
  if (typeof valeur === "number" && Number.isFinite(valeur)) return valeur;
  if (typeof valeur === "string" && valeur.trim()) {
    const lu = Number(valeur.trim().replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(lu) ? lu : null;
  }
  if (valeur && typeof valeur === "object") {
    const objet = valeur as Record<string, unknown>;
    return nombreDepuisValeur(
      objet.nombre ?? objet.count ?? objet.achats ?? objet.commandes ?? objet.total_achats ?? objet.total,
    );
  }
  return null;
}

/**
 * La date du dernier achat telle que le contrat la porte : une chaine ISO,
 * ou un objet date (`date`, `cree_le`, `created_at`, `date_achat`). Toute
 * autre forme vaut absence : on ne devine pas une date.
 */
export function dateDernierAchatValeur(valeur: unknown): string | null {
  if (typeof valeur === "string" && valeur.trim()) return valeur;
  if (valeur && typeof valeur === "object") {
    const objet = valeur as Record<string, unknown>;
    const date = objet.date ?? objet.cree_le ?? objet.created_at ?? objet.date_achat;
    if (typeof date === "string" && date.trim()) return date;
  }
  return null;
}

function instantMs(valeur: string | null | undefined): number | null {
  if (typeof valeur !== "string" || !valeur.trim()) return null;
  const instant = new Date(valeur).getTime();
  return Number.isFinite(instant) ? instant : null;
}

/**
 * « Aucun achat » est-il un fait connu ?
 *
 * Oui quand le total renvoye vaut explicitement zero, ou quand le serveur
 * renvoie `achats_total: null` sans dernier achat — les deux formes que le
 * panneau savait deja lire. Non quand les champs sont absents (`undefined`,
 * reponse d'un ancien serveur) : l'absence n'est pas un zero.
 */
export function aucunAchatConnu(client: ClientPourBadges): boolean {
  if (dateDernierAchatValeur(client.dernier_achat) !== null) return false;
  if (nombreDepuisValeur(client.achats_total) === 0) return true;
  return client.achats_total === null;
}

/**
 * Faut-il relancer ? Meme regle que le segment serveur `a_relancer` :
 * dernier achat il y a plus de 30 jours, ou aucun achat connu sur un compte
 * cree il y a plus de 30 jours. Le filtrage reste serveur ; ce calcul ne
 * sert qu'au badge de la ligne affichee.
 */
export function estArelancer(client: ClientPourBadges, maintenant = Date.now()): boolean {
  const dernier = instantMs(dateDernierAchatValeur(client.dernier_achat));
  if (dernier !== null) return maintenant - dernier > SEUIL_RELANCE_MS;
  if (!aucunAchatConnu(client)) return false;
  const cree = instantMs(client.cree_le);
  return cree !== null && maintenant - cree > SEUIL_RELANCE_MS;
}

/** Les badges de synthese d'une ligne, dans l'ordre ou l'operateur doit les lire. */
export function badgesClient(client: ClientPourBadges, maintenant = Date.now()): BadgeClient[] {
  const badges: BadgeClient[] = [];
  if (estArelancer(client, maintenant)) {
    badges.push({ cle: "a_relancer", libelle: "À relancer", ton: "orange" });
  }
  if (aucunAchatConnu(client)) {
    badges.push({ cle: "sans_achat", libelle: "Aucun achat", ton: "neutre" });
  }
  if (client.totp_active === false) {
    badges.push({ cle: "sans_totp", libelle: "Sans code de vérification", ton: "orange" });
  }
  return badges;
}

/* ========================================================================= *
 * L'ACTIVITE UNIFIEE DE LA FICHE
 * ========================================================================= */

export type TypeActivite = "achat" | "demande" | "ticket";

export type EntreeActivite = {
  type: TypeActivite;
  /** Le libelle que la section d'origine affiche deja (boutique, objet). */
  libelle: string;
  statut: string | null;
  date: string | null;
  cle: string;
};

export type AchatActivite = {
  reference?: string | null;
  boutique?: string | null;
  statut?: string | null;
  date?: string | null;
  cree_le?: string | null;
  created_at?: string | null;
};

export type LigneActivite = {
  id?: string | null;
  objet?: string | null;
  status?: string | null;
  date?: string | null;
};

function texteTrim(valeur: string | null | undefined): string {
  return typeof valeur === "string" ? valeur.trim() : "";
}

/**
 * Fusionne achats, demandes et tickets deja presents dans l'overview en une
 * timeline triee par date descendante.
 *
 * Une liste absente ou `null` est ignoree proprement : elle ne produit
 * aucune ligne. Une entree sans date lisible reste en fin de liste, dans
 * l'ordre d'origine, plutot que d'etre datee arbitrairement. La limite
 * (10 par defaut) borne l'affichage sans rien inventer.
 */
export function activiteUnifiee(
  entrees: {
    achats?: AchatActivite[] | null;
    demandes?: LigneActivite[] | null;
    tickets?: LigneActivite[] | null;
  },
  limite = 10,
): EntreeActivite[] {
  const fusionnees: EntreeActivite[] = [];

  if (Array.isArray(entrees.achats)) {
    entrees.achats.forEach((achat, index) => {
      if (!achat || typeof achat !== "object") return;
      fusionnees.push({
        type: "achat",
        libelle: texteTrim(achat.boutique) || texteTrim(achat.reference) || "Achat",
        statut: texteTrim(achat.statut) || null,
        date: texteTrim(achat.date) || texteTrim(achat.cree_le) || texteTrim(achat.created_at) || null,
        cle: `achat-${achat.reference ?? ""}|${achat.boutique ?? ""}|${index}`,
      });
    });
  }

  const ajouterLignes = (lignes: LigneActivite[] | null | undefined, type: "demande" | "ticket") => {
    if (!Array.isArray(lignes)) return;
    lignes.forEach((ligne, index) => {
      if (!ligne || typeof ligne !== "object") return;
      fusionnees.push({
        type,
        libelle: texteTrim(ligne.objet) || texteTrim(ligne.id) || (type === "demande" ? "Démarche" : "Ticket"),
        statut: texteTrim(ligne.status) || null,
        date: texteTrim(ligne.date) || null,
        cle: `${type}-${ligne.id ?? ""}|${index}`,
      });
    });
  };
  ajouterLignes(entrees.demandes, "demande");
  ajouterLignes(entrees.tickets, "ticket");

  const borne = Number.isFinite(limite) && limite > 0 ? Math.floor(limite) : 10;
  return fusionnees
    .map((entree, ordre) => ({ entree, ordre, instant: instantMs(entree.date) }))
    .sort((gauche, droite) => {
      if (gauche.instant === null && droite.instant === null) return gauche.ordre - droite.ordre;
      if (gauche.instant === null) return 1;
      if (droite.instant === null) return -1;
      if (droite.instant !== gauche.instant) return droite.instant - gauche.instant;
      return gauche.ordre - droite.ordre;
    })
    .slice(0, borne)
    .map(({ entree }) => entree);
}

/* ========================================================================= *
 * LE RENVOI DE LIEN DE CONNEXION (meme chemin que la nomination)
 * ========================================================================= */

/** Les droits que la nomination peut donner, et rien d'autre. */
export type RoleNominationLien = "admin" | "customer";

/**
 * Le droit de nomination equivalent au role deja porte dans l'espace, ou
 * `null` quand le chemin de nomination ne peut pas le restituer sans
 * l'ecraser : un role absent, inconnu, ou `proprietaire`/`owner` n'a aucun
 * equivalent dans la paire que le kind accepte. Pas d'equivalent, pas de
 * bouton.
 */
export function roleNominationPourLien(role: string | null | undefined): RoleNominationLien | null {
  const texte = typeof role === "string" ? role.trim() : "";
  if (texte === "admin") return "admin";
  if (texte === "membre" || texte === "customer") return "customer";
  return null;
}

export type EspacePourLien = {
  tenant?: { id?: string | null; slug?: string | null; nom?: string | null } | null;
  role?: string | null;
};

export type EspaceEligibleLien = {
  tenantId: string;
  nom: string;
  roleNomination: RoleNominationLien;
};

/**
 * Les espaces ou un lien de connexion peut etre renvoye au client : ceux
 * dont il est membre avec un role traduisible par la nomination, pour peu
 * que son adresse soit connue. Sans adresse, sans identifiant d'espace ou
 * sans role traduisible, l'espace est simplement absent de la liste — et
 * donc sans bouton.
 */
export function espacesEligiblesPourLien(
  espaces: EspacePourLien[] | null | undefined,
  email: string | null | undefined,
): EspaceEligibleLien[] {
  if (!texteTrim(email)) return [];
  if (!Array.isArray(espaces)) return [];
  const eligibles: EspaceEligibleLien[] = [];
  const vus = new Set<string>();
  for (const espace of espaces) {
    if (!espace || typeof espace !== "object") continue;
    const tenantId = texteTrim(espace.tenant?.id);
    if (!tenantId || vus.has(tenantId)) continue;
    const roleNomination = roleNominationPourLien(espace.role);
    if (!roleNomination) continue;
    vus.add(tenantId);
    eligibles.push({
      tenantId,
      nom: texteTrim(espace.tenant?.nom) || texteTrim(espace.tenant?.slug) || tenantId,
      roleNomination,
    });
  }
  return eligibles;
}

/* ========================================================================= *
 * LES ESPACES RENCONTRES DANS LES RESULTATS (filtre `espace`)
 * ========================================================================= */

export type EspaceVu = { id: string; nom: string };

/**
 * Les espaces presents dans les lignes chargees, sans doublon.
 *
 * Le panneau Clients ne charge aucune section du dashboard : son filtre
 * d'espace se construit donc depuis les clients que le serveur a deja
 * renvoyes dans cette session, jamais depuis un appel invente. L'accumulation
 * conserve les espaces des pages precedentes ; l'ecran le dit a l'operateur.
 */
export function fusionnerEspacesVus(
  actuels: EspaceVu[],
  clients: { espaces?: EspacePourLien[] | null }[],
): EspaceVu[] {
  const fusionnes = [...actuels];
  const ids = new Set(fusionnes.map((espace) => espace.id));
  for (const client of clients) {
    if (!client || !Array.isArray(client.espaces)) continue;
    for (const espace of client.espaces) {
      const id = texteTrim(espace?.tenant?.id);
      if (!id || ids.has(id)) continue;
      ids.add(id);
      fusionnes.push({
        id,
        nom: texteTrim(espace.tenant?.nom) || texteTrim(espace.tenant?.slug) || id,
      });
    }
  }
  return fusionnes;
}
