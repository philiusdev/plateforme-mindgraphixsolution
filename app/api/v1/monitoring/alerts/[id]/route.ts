import { proxySite } from "@/lib/mgs-api/site-proxy";

/**
 * Acquittement d'une alerte de monitoring par site : relaye a mgs-vps.
 *
 * PATCH /v1/monitoring/alerts/[id]
 *
 * Le parametre `id` porte le type d'alerte (`site_injoignable` par exemple) :
 * la console le borne (non vide, longueur limitee) puis relaie la requete
 * telle quelle — cle/secret, corps vide accepte cote mgs, statut et corps de
 * la reponse compris. mgs reste seul juge du type et de l'acquittement : un
 * type inconnu (400 mgs), comme le 404 d'un backend sans encore cette route,
 * repart tel quel. Aucun succes n'est fabrique ici.
 */
const LONGUEUR_MAX_TYPE_ALERTE = 100;

export async function PATCH(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const { id } = await contexte.params;
  if (!id.trim() || id.length > LONGUEUR_MAX_TYPE_ALERTE) {
    return Response.json(
      { error: "Type d'alerte invalide." },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }
  return proxySite(request, `/v1/monitoring/alerts/${encodeURIComponent(id)}`);
}
