import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Assistant personnel du propriétaire plateforme.
 *
 * Ce module porte les lectures du « résumé du propriétaire » : trois
 * indicateurs de présence globale, la file de support, les demandes ouvertes,
 * les comptes administrateurs en échec et les dernières actions du journal.
 * Chaque lecture est isolée : un échec rend la clé concernée `null` (ou la
 * liste vide) et n'emporte jamais les autres. Aucune empreinte, aucun champ
 * technique de compte n'entre dans les objets construits ici — seules les
 * colonnes listées dans chaque `select` sont lues, et les emails sont masqués
 * avant de quitter ce module.
 */

const STATUTS_TICKETS_CLOS = ["clos", "resolu", "ferme"] as const;
/** Le schéma `tickets.priority` n'admet que urgent / high / normal / low. */
const PRIORITES_CRITIQUES = ["urgent", "high"] as const;
const STATUTS_LEADS_OUVERTS = ["nouveau", "contacte"] as const;

export const LIMITE_COMPTES_EN_ECHEC = 5;
export const LIMITE_DERNIERES_ACTIONS = 8;
export const ACTION_MAX_CARACTERES = 160;

export type PresenceAssistant = {
  actifs_5min: number | null;
  actifs_60min: number | null;
  uniques_30j: number | null;
};

export type SupportAssistant = {
  ouverts: number | null;
  critiques: number | null;
};

export type CompteEnEchec = {
  email_masque: string;
  essais: number;
  verrouille_jusqu_a: string | null;
};

export type ActionJournal = {
  quand: string;
  action: string;
};

export type ResumeAssistant = {
  date: string;
  presence: PresenceAssistant;
  support: SupportAssistant;
  leads_ouverts: number | null;
  comptes_en_echec: CompteEnEchec[];
  dernieres_actions: ActionJournal[];
};

/** Un nombre fini, ou `null` — jamais `NaN` dans la réponse. */
export function nombreOuNull(valeur: unknown): number | null {
  const nombre = typeof valeur === "number" ? valeur : Number(valeur);
  return Number.isFinite(nombre) ? nombre : null;
}

/**
 * Masque une adresse : première lettre de la partie locale, étoiles, domaine.
 * `philippefaizsanon@gmail.com` devient `p***@gmail.com`. Toute entrée sans
 * partie locale ou sans domaine devient `***` : rien ne sort à moitié masqué.
 */
export function masquerEmail(email: string): string {
  const brut = typeof email === "string" ? email.trim() : "";
  const arobase = brut.indexOf("@");
  if (arobase <= 0) return "***";
  const local = brut.slice(0, arobase);
  const domaine = brut.slice(arobase + 1).trim();
  if (!domaine || domaine.includes("@")) return "***";
  return `${local.charAt(0)}***@${domaine}`;
}

/**
 * Tronque un libellé d'action pour l'affichage : espaces et sauts de ligne
 * normalisés, coupure franche à `ACTION_MAX_CARACTERES` caractères.
 */
export function tronquerAction(action: unknown, maxCaracteres: number = ACTION_MAX_CARACTERES): string {
  const texte = typeof action === "string" ? action.replace(/\s+/g, " ").trim() : "";
  if (texte.length <= maxCaracteres) return texte;
  return texte.slice(0, maxCaracteres);
}

/** Le jour local, en ISO `AAAA-MM-JJ` (fuseau du serveur). */
export function jourLocalIso(maintenant: Date = new Date()): string {
  const annee = maintenant.getFullYear();
  const mois = String(maintenant.getMonth() + 1).padStart(2, "0");
  const jour = String(maintenant.getDate()).padStart(2, "0");
  return `${annee}-${mois}-${jour}`;
}

/** Présence agrégée via la même fonction SQL que le résumé exécutif. */
export async function lirePresence(
  admin: SupabaseClient<any, any, any>,
): Promise<PresenceAssistant> {
  const repli: PresenceAssistant = { actifs_5min: null, actifs_60min: null, uniques_30j: null };
  try {
    const { data, error } = await admin.rpc("presence_plateforme");
    if (error) {
      console.error("[mgs-assistant] Présence illisible.", error.message);
      return repli;
    }
    const brut = (data ?? {}) as Record<string, unknown>;
    return {
      actifs_5min: nombreOuNull(brut.actifs_5min),
      actifs_60min: nombreOuNull(brut.actifs_60min),
      uniques_30j: nombreOuNull(brut.uniques_30j),
    };
  } catch (erreur) {
    console.error("[mgs-assistant] Présence illisible.", erreur);
    return repli;
  }
}

/** Nombre de tickets ouverts (statut hors clos/resolu/ferme, non archivés), et dont la priorité est critique. */
export async function lireSupport(
  admin: SupabaseClient<any, any, any>,
): Promise<SupportAssistant> {
  const repli: SupportAssistant = { ouverts: null, critiques: null };
  const requeteBase = () =>
    admin
      .from("tickets")
      .select("id", { count: "exact", head: true })
      .not("status", "in", `(${STATUTS_TICKETS_CLOS.join(",")})`)
      .is("archived_at", null);
  try {
    const [ouverts, critiques] = await Promise.all([
      requeteBase(),
      requeteBase().in("priority", [...PRIORITES_CRITIQUES]),
    ]);
    if (ouverts.error) {
      console.error("[mgs-assistant] Tickets ouverts illisibles.", ouverts.error.message);
    }
    if (critiques.error) {
      console.error("[mgs-assistant] Tickets critiques illisibles.", critiques.error.message);
    }
    return {
      ouverts: ouverts.error ? null : ouverts.count ?? 0,
      critiques: critiques.error ? null : critiques.count ?? 0,
    };
  } catch (erreur) {
    console.error("[mgs-assistant] Support illisible.", erreur);
    return repli;
  }
}

/** Demandes ouvertes : même critère que le bandeau (nouveau / contacte, non archivées). */
export async function lireLeadsOuverts(
  admin: SupabaseClient<any, any, any>,
): Promise<number | null> {
  try {
    const { count, error } = await admin
      .from("leads")
      .select("id", { count: "exact", head: true })
      .in("status", [...STATUTS_LEADS_OUVERTS])
      .is("archived_at", null);
    if (error) {
      console.error("[mgs-assistant] Demandes ouvertes illisibles.", error.message);
      return null;
    }
    return count ?? 0;
  } catch (erreur) {
    console.error("[mgs-assistant] Demandes ouvertes illisibles.", erreur);
    return null;
  }
}

/**
 * Comptes administrateurs en échec : trois essais ou plus, ou un verrou encore
 * actif. Le propriétaire est exclu quoi qu'il arrive. L'email sort masqué.
 */
export async function lireComptesEnEchec(
  admin: SupabaseClient<any, any, any>,
  emailProprietaire: string,
): Promise<CompteEnEchec[]> {
  const proprietaire = emailProprietaire.trim().toLowerCase();
  try {
    const { data, error } = await admin
      .from("admin_security_phrases")
      .select("admin_email,failed_attempts,locked_until")
      .or(`failed_attempts.gte.3,locked_until.gt.${new Date().toISOString()}`)
      .order("failed_attempts", { ascending: false })
      .limit(LIMITE_COMPTES_EN_ECHEC + 1);
    if (error) {
      console.error("[mgs-assistant] Comptes en échec illisibles.", error.message);
      return [];
    }
    const comptes: CompteEnEchec[] = [];
    for (const ligne of data ?? []) {
      const brut = typeof ligne.admin_email === "string" ? ligne.admin_email.trim().toLowerCase() : "";
      if (!brut || brut === proprietaire) continue;
      comptes.push({
        email_masque: masquerEmail(brut),
        essais: nombreOuNull(ligne.failed_attempts) ?? 0,
        verrouille_jusqu_a: typeof ligne.locked_until === "string" ? ligne.locked_until : null,
      });
      if (comptes.length >= LIMITE_COMPTES_EN_ECHEC) break;
    }
    return comptes;
  } catch (erreur) {
    console.error("[mgs-assistant] Comptes en échec illisibles.", erreur);
    return [];
  }
}

/**
 * Les dernières actions du journal écrites PAR le propriétaire. Le journal
 * n'enregistre que des modifications d'état — jamais une lecture — et ses
 * valeurs sont expurgées à l'écriture ; ici on ne relit que la date et le
 * libellé d'action, tronqué proprement.
 */
export async function lireDernieresActions(
  admin: SupabaseClient<any, any, any>,
  emailProprietaire: string,
): Promise<ActionJournal[]> {
  try {
    const { data, error } = await admin
      .from("admin_audit_log")
      .select("at,action")
      .eq("acteur", emailProprietaire.trim().toLowerCase())
      .order("at", { ascending: false })
      .limit(LIMITE_DERNIERES_ACTIONS);
    if (error) {
      console.error("[mgs-assistant] Journal du propriétaire illisible.", error.message);
      return [];
    }
    const actions: ActionJournal[] = [];
    for (const ligne of data ?? []) {
      if (typeof ligne.at !== "string" || !ligne.at) continue;
      const action = tronquerAction(ligne.action);
      if (!action) continue;
      actions.push({ quand: ligne.at, action });
    }
    return actions;
  } catch (erreur) {
    console.error("[mgs-assistant] Journal du propriétaire illisible.", erreur);
    return [];
  }
}
