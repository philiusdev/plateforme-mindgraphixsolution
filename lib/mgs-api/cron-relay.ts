import { autoriserCron } from "../cron-auth.ts";
import { appelMgs, entetesRelayes } from "./server.ts";

/**
 * Relais d'une tache planifiee de la console vers `mgs-vps`.
 *
 * Vercel signe l'appel avec `CRON_SECRET` ; mgs connait un autre secret, propre
 * au service. Ce module verifie donc le premier en temps constant, puis
 * remplace l'en-tete `Authorization` par `MGS_CRON_SECRET` avant de relayer.
 * Il n'y a aucun acces Supabase ici.
 *
 * Absent cote console, `MGS_CRON_SECRET` refuse explicitement : une tache qui
 * ne peut pas prouver son droit ne doit pas appeler mgs sans preuve.
 */

const ENTETES_REPONSE_NON_RELAYABLES = new Set([
  "connection",
  "content-encoding",
  "content-length",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "set-cookie",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

function refus(status: number, code: string, message: string): Response {
  return Response.json(
    { error: message, code },
    { status, headers: { "cache-control": "no-store" } },
  );
}

export async function relayerCron(request: Request, chemin: string): Promise<Response> {
  if (!autoriserCron(request)) {
    return refus(401, "NON_AUTORISE", "Non autorisé.");
  }

  if (!chemin.startsWith("/api/v1/")) {
    return refus(500, "CHEMIN_INVALIDE", "Chemin de tâche planifiée invalide.");
  }

  const secret = process.env.MGS_CRON_SECRET?.trim();
  if (!secret) {
    return refus(
      503,
      "CRON_NON_CONFIGURE",
      "MGS_CRON_SECRET n'est pas configuré sur ce déploiement.",
    );
  }

  const entetes = entetesRelayes(request.headers);
  entetes.set("authorization", `Bearer ${secret}`);

  let resultat: Response;
  try {
    resultat = await appelMgs(chemin, { headers: entetes });
  } catch {
    return refus(503, "SERVICE_INDISPONIBLE", "Service momentanément indisponible.");
  }

  const sortie = new Headers();
  resultat.headers.forEach((valeur, cle) => {
    if (!ENTETES_REPONSE_NON_RELAYABLES.has(cle.toLowerCase())) {
      sortie.set(cle, valeur);
    }
  });
  if (!sortie.has("cache-control")) sortie.set("cache-control", "no-store");

  return new Response(resultat.body, { status: resultat.status, headers: sortie });
}
