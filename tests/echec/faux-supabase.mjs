/**
 * Faux client Supabase pour les tests d'echec.
 *
 * Il ne simule pas Supabase : il enregistre chaque appel (table, methode
 * ou RPC) et rend des reponses fixees. Deux roles :
 *
 *   1. simuler une base indisponible ou vide — `erreur` fixe la reponse
 *      d'erreur pour toute lecture ;
 *   2. permettre aux tests de prouver qu'une dependance en panne empeche
 *      toute ECRITURE — les appels `update`/`insert`/`upsert` sur `sites` et
 *      les RPC d'ecriture sont traces dans `appels`, et le test echoue si
 *      l'un d'eux apparait alors qu'une dependance a echoue.
 *
 * Le builder chaine les predicats comme le client reel : `select`, `eq`,
 * `in`... renvoient le meme objet, `maybeSingle`/`single` et l'attente
 * directe du builder (`then`) terminent la requete.
 */

export function creerFauxSupabase({ site = null, erreur = null } = {}) {
  const appels = [];

  function decider(table, methode) {
    appels.push({ table, methode });
    if (table === "sites" && methode === "select" && site) {
      return { data: site, error: null };
    }
    if (table === "sites" && methode !== "select") {
      // Toute tentative d'ecriture sur la fiche du site apres une panne :
      // consignee dans `appels`, le test tranchera. La reponse refusee
      // colle au comportement d'une base en panne.
      return { data: null, error: { message: "ecriture refusee (base indisponible simulee)" } };
    }
    if (erreur) return { data: null, error: erreur };
    return { data: null, error: null };
  }

  function builder(table) {
    let methode = "select";
    const predicat = () => b;
    const b = {
      select: () => b,
      insert: () => { methode = "insert"; return b; },
      update: () => { methode = "update"; return b; },
      upsert: () => { methode = "upsert"; return b; },
      delete: () => { methode = "delete"; return b; },
      eq: predicat,
      neq: predicat,
      not: predicat,
      is: predicat,
      in: predicat,
      ilike: predicat,
      gte: predicat,
      gt: predicat,
      lte: predicat,
      lt: predicat,
      order: predicat,
      range: predicat,
      limit: predicat,
      maybeSingle: async () => decider(table, methode),
      single: async () => decider(table, methode),
      then(resolve, rejet) {
        return Promise.resolve(decider(table, methode)).then(resolve, rejet);
      },
    };
    return b;
  }

  return {
    from: builder,
    rpc: async (nom, args) => {
      appels.push({ rpc: nom, args });
      return { data: null, error: null };
    },
    appels,
  };
}

/** Fiche site client ordinaire : le cas d'une suspension legitime. */
export const SITE_TEST = {
  id: "123e4567-e89b-42d3-a456-426614174000",
  tenant_id: "123e4567-e89b-42d3-a456-426614174001",
  url: "https://boutique-echec.example.dev/",
  vercel_project_id: "prj_echec_test",
  archived_at: null,
  archive_vercel_sso_protection: null,
  archive_vercel_protection_saved: false,
  archive_vercel_project_paused_before: null,
  archive_vercel_pause_state_saved: false,
  archive_suspension_reason: null,
  archive_public_access_verified: false,
  protected: false,
  tenant: { id: "123e4567-e89b-42d3-a456-426614174001", status: "active" },
};
