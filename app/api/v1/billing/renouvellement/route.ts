import { autoriserCron } from "@/lib/cron-auth";
import { appelMgs, entetesRelayes } from "@/lib/mgs-api/server";

/**
 * Renouvellement des abonnements, une fois par jour.
 *
 * Le moteur vit desormais dans `mgs-vps` : le worker l'execute lui-meme selon
 * sa planification, et cette route n'est qu'un declencheur de secours pour la
 * tache planifiee de Vercel. Elle conserve son chemin et son contrat de
 * reponse ; elle ne lit plus aucune table Supabase.
 *
 * Deux secrets, deux roles : `CRON_SECRET` est celui que Vercel ajoute a la
 * requete planifiee, verifie ici en temps constant ; `MGS_CRON_SECRET` est le
 * secret partage avec l'API mgs, ajoute au relais a la place de l'entete
 * entrant. Absent cote console, la route refuse explicitement plutot que
 * d'appeler mgs sans preuve.
 */

export const dynamic = "force-dynamic";

export const maxDuration = 60;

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

export async function GET(request: Request) {
  if (!autoriserCron(request)) {
    return refus(401, "NON_AUTORISE", "Non autorisé.");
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
    resultat = await appelMgs("/api/v1/billing/renouvellement", { headers: entetes });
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
