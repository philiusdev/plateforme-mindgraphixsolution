import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Presence des boutiques : la plateforme a-t-elle vu cette boutique recemment ?
 *
 * Une seule source de verite, `public.sites.last_seen_at`, et une seule regle
 * pour en tirer un etat. Tout ce qui affiche « en ligne » ou « hors ligne »
 * passe par `siteEstEnLigne` : la sonde et le tableau de bord lisent la meme
 * donnee avec la meme fenetre, donc ne peuvent pas se contredire.
 *
 * L'etat n'est jamais stocke, il se derive de l'horodatage a chaque lecture.
 * La colonne `health_status` faisait le contraire : elle garderait « en_ligne »
 * indefiniment alors que le calcul disait « hors ligne », et le tableau de bord
 * affichait les deux a cote l'un de l'autre. Un etat duplique est toujours
 * bon pour une source et faux pour l'autre ; mieux vaut le calcul unique.
 */

/**
 * Duree sans appel API au-dela de laquelle une boutique est consideree hors
 * ligne.
 *
 * Volontairement large : une boutique n'appelle `/api/v1/*` que lorsqu'une page
 * a besoin de la plateforme, pas en permanence. Une fenetre courte ferait
 * clignoter l'etat au moindre creux de trafic, et l'observateur apprendrait
 * vite a l'ignorer.
 *
 * Seul endroit du depot ou cette duree est ecrite. Les trois consommateurs
 * (tableau de bord, sonde, ecriture a l'authentification) l'importent.
 */
export const FENETRE_PRESENCE_MS = 90 * 60 * 1000;

/**
 * Etat calcule d'une boutique.
 *
 * `maintenant` est injectable pour que tous les sites d'une meme reponse soient
 * evalues au meme instant, et pour que l'appel reste testable.
 */
export function siteEstEnLigne(
  lastSeenAt: string | null | undefined,
  maintenant: number = Date.now(),
): boolean {
  if (!lastSeenAt) return false;
  const vu = Date.parse(lastSeenAt);
  if (Number.isNaN(vu)) return false;
  // Un horodatage dans le futur vient d'une horloge desynchronisee : on ne le
  // compte pas comme une preuve de disponibilite.
  const ecart = maintenant - vu;
  return ecart >= 0 && ecart < FENETRE_PRESENCE_MS;
}

/**
 * Note qu'une boutique vient de s'authentifier avec succes.
 *
 * Appelee par `authenticateSite` : une requete qui passe l'authentification
 * prouve que la boutique repond reellement, mieux qu'un battement de coeur
 * declare. C'est donc ici, et seulement ici, que la presence se rafraichit.
 *
 * Cette fonction n'echoue jamais. Une requete deja validee par la cle du site
 * doit aboutir meme si la note de presence est refusee : renvoyer une erreur
 * ici ferait echouer un appel metier parfaitement legitime pour un detail
 * Cosmetique. L'echec est journalise, la reponse est honoree.
 *
 * Horodatage ecrit par l'application, pas par la base, pour que la valeur
 * comparee plus tard (`siteEstEnLigne`, comparee a `Date.now()`) vienne de la
 * meme horloge. Le cout est une ecriture par requete authentifiee, ce qui est
 * negligeable au volume actuel, et bien inferieur au cout d'un tableau de bord
 * qui affiche des boutiques actives comme hors ligne.
 */
export async function noterPresenceSite(
  supabase: SupabaseClient<any, any, any>,
  siteId: string,
): Promise<boolean> {
  try {
    const { error } = await supabase
      .from("sites")
      .update({ last_seen_at: new Date().toISOString() })
      .eq("id", siteId);
    if (error) {
      console.error("[mgs-api] Presence du site non rafraichie.", error.message);
      return false;
    }
    return true;
  } catch (error) {
    console.error("[mgs-api] Presence du site non rafraichie.", error);
    return false;
  }
}
