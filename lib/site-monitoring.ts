/**
 * Monitoring recent d'un site : lecture defensive du payload et libelles.
 *
 * Le service rend `{ site_id, fenetre_minutes, requetes, erreurs,
 * par_endpoint, alertes }` sur une fenetre courte (60 minutes), avec les
 * alertes derivees de ces appels et leur etat d'acquittement persiste
 * (`acquittee`, `acquittee_le`). Ce module ramene ce payload a une forme
 * que le panneau peut afficher sans rien inventer : une mesure absente ou
 * illisible rend la lecture entiere indisponible (le panneau le dit et
 * propose de reessayer) plutot que de dessiner des zeros.
 */

/** Une alerte derivee du monitoring, acquittee ou non. */
export type AlerteMonitoring = {
  type: string;
  message: string;
  date: string | null;
  acquittee: boolean;
  acquittee_le: string | null;
};

export type EndpointMonitoring = {
  endpoint: string;
  requetes: number;
  erreurs: number;
};

export type MonitoringSite = {
  site_id: string;
  fenetre_minutes: number;
  requetes: number;
  erreurs: number;
  par_endpoint: EndpointMonitoring[];
  alertes: AlerteMonitoring[];
  /** Present seulement si le service le renvoie ; absent = pas de carte. */
  dernier_appel?: string | null;
};

function nombreValide(valeur: unknown): number | null {
  return typeof valeur === "number" && Number.isFinite(valeur) ? valeur : null;
}

function texteOuNull(valeur: unknown): string | null {
  return typeof valeur === "string" && valeur ? valeur : null;
}

function normaliserEndpoints(valeur: unknown): EndpointMonitoring[] | null {
  if (valeur === undefined || valeur === null) return [];
  if (Array.isArray(valeur)) {
    const endpoints: EndpointMonitoring[] = [];
    for (const entree of valeur) {
      if (!entree || typeof entree !== "object") return null;
      const ligne = entree as Record<string, unknown>;
      const endpoint =
        texteOuNull(ligne.endpoint) ?? texteOuNull(ligne.path) ?? texteOuNull(ligne.route);
      const requetes = nombreValide(ligne.requetes);
      const erreurs = nombreValide(ligne.erreurs);
      if (!endpoint || requetes === null || erreurs === null) return null;
      endpoints.push({ endpoint, requetes, erreurs });
    }
    return endpoints;
  }
  if (typeof valeur === "object") {
    const endpoints: EndpointMonitoring[] = [];
    for (const [endpoint, entree] of Object.entries(valeur as Record<string, unknown>)) {
      if (!entree || typeof entree !== "object") return null;
      const ligne = entree as Record<string, unknown>;
      const requetes = nombreValide(ligne.requetes);
      const erreurs = nombreValide(ligne.erreurs);
      if (requetes === null || erreurs === null) return null;
      endpoints.push({ endpoint, requetes, erreurs });
    }
    return endpoints;
  }
  return null;
}

function normaliserAlertes(valeur: unknown): AlerteMonitoring[] | null {
  if (!Array.isArray(valeur)) return null;
  const alertes: AlerteMonitoring[] = [];
  for (const entree of valeur) {
    if (!entree || typeof entree !== "object") return null;
    const ligne = entree as Record<string, unknown>;
    const type = texteOuNull(ligne.type);
    if (!type) return null;
    alertes.push({
      type,
      message: texteOuNull(ligne.message) ?? type,
      date: texteOuNull(ligne.date),
      acquittee: ligne.acquittee === true,
      acquittee_le: texteOuNull(ligne.acquittee_le),
    });
  }
  return alertes;
}

/**
 * Ramene le payload du service a la forme du panneau, ou `null` si une
 * mesure indispensable est illisible. `dernier_appel` n'est recopie que
 * s'il est present dans le payload : son absence ne dessine aucune carte.
 */
export function normaliserMonitoring(valeur: unknown): MonitoringSite | null {
  if (!valeur || typeof valeur !== "object") return null;
  const corps = valeur as Record<string, unknown>;
  const requetes = nombreValide(corps.requetes);
  const erreurs = nombreValide(corps.erreurs);
  const parEndpoint = normaliserEndpoints(corps.par_endpoint);
  const alertes = normaliserAlertes(corps.alertes);
  if (requetes === null || erreurs === null || parEndpoint === null || alertes === null) return null;
  const fenetre = nombreValide(corps.fenetre_minutes);
  const monitoring: MonitoringSite = {
    site_id: texteOuNull(corps.site_id) ?? "",
    fenetre_minutes: fenetre !== null && fenetre > 0 ? fenetre : 60,
    requetes,
    erreurs,
    par_endpoint: parEndpoint,
    alertes,
  };
  if ("dernier_appel" in corps) {
    monitoring.dernier_appel = texteOuNull(corps.dernier_appel);
  }
  return monitoring;
}

const FORMAT_POURCENT = new Intl.NumberFormat("fr-FR", {
  style: "percent",
  maximumFractionDigits: 1,
});

/**
 * Taux d'erreur affiche : « — » quand aucune requete n'a ete recue sur la
 * fenetre (le quotient n'existe pas), jamais un pourcentage invente.
 */
export function tauxErreursAffichage(requetes: number, erreurs: number): string {
  if (!Number.isFinite(requetes) || !Number.isFinite(erreurs) || requetes <= 0) return "—";
  return FORMAT_POURCENT.format(erreurs / requetes);
}

/** Libelle de la fenetre courte du monitoring, depuis le payload. */
export function libelleFenetreMonitoring(fenetreMinutes: number): string {
  return `${fenetreMinutes} min`;
}

export type EtatAlerteMonitoring = {
  cle: "acquittee" | "en_attente";
  libelle: string;
  ton: "vert" | "orange";
};

/** Pastille d'etat d'une alerte : acquittee sur le vert, en attente sur l'orange. */
export function etatAlerteMonitoring(alerte: AlerteMonitoring): EtatAlerteMonitoring {
  return alerte.acquittee
    ? { cle: "acquittee", libelle: "Acquittée", ton: "vert" }
    : { cle: "en_attente", libelle: "Non acquittée", ton: "orange" };
}

/**
 * Vrai quand le bouton Acquitter peut etre rendu : l'alerte n'est pas deja
 * acquittee et le role courant peut gerer les sites (`sites.manage`, la
 * garde du PATCH cote service comme cote console).
 */
export function peutAcquitterAlerte(alerte: AlerteMonitoring, peutGerer: boolean): boolean {
  return peutGerer && !alerte.acquittee && Boolean(alerte.type);
}

/**
 * Applique la reponse du PATCH d'acquittement aux donnees affichees.
 *
 * La reponse peut etre le monitoring entier relue, ou l'alerte mise a jour
 * (`{ type, acquittee, acquittee_le }`) : dans les deux cas le panneau
 * reflete l'etat du service. Sans reponse exploitable, `null` — l'appelant
 * relit alors le monitoring, seul juge de l'acquittement.
 */
export function appliquerAcquittement(
  donnees: MonitoringSite,
  type: string,
  reponse: unknown,
): MonitoringSite | null {
  const relue = normaliserMonitoring(reponse);
  if (relue && relue.alertes.some((alerte) => alerte.type === type)) return relue;
  if (!reponse || typeof reponse !== "object") return null;
  const corps = reponse as Record<string, unknown>;
  const typeRenvoye = texteOuNull(corps.type) ?? type;
  if (typeRenvoye !== type) return null;
  if (corps.acquittee !== true && !texteOuNull(corps.acquittee_le)) return null;
  const cible = donnees.alertes.find((alerte) => alerte.type === type);
  if (!cible) return null;
  return {
    ...donnees,
    alertes: donnees.alertes.map((alerte) =>
      alerte.type === type
        ? {
            ...alerte,
            acquittee: true,
            acquittee_le: texteOuNull(corps.acquittee_le) ?? alerte.acquittee_le,
          }
        : alerte,
    ),
  };
}
