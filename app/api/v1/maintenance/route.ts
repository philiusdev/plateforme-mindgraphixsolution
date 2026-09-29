import { NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Maintenance periodique, appelee par une tache Vercel Cron.
 *
 * Elle supprime les journaux d'appels au-dela de la duree de conservation, et
 * signale les espaces dont l'identifiant de site n'a jamais ete rempli, qui
 * empechent le tableau de bord de les relier a un espace.
 *
 * Protection : l'en-tete `Authorization: Bearer <CRON_SECRET>` compare en temps
 * constant. Sans ce secret, la route renvoie 401 — la comparaison par chaine
 * directe (`===`) se laisse deviner octet par octet, et une purge accessible
 * a tous est une effacement de donnees accessible a tous.
 */

export const dynamic = "force-dynamic";

const JOURS_CONSERVATION = 30;

function autorise(request: Request) {
  const secret = process.env.CRON_SECRET;
  // Un secret absent ne doit pas desactiver la protection : au pire la route
  // refuse tout le monde tant qu'il n'est pas configure.
  if (!secret) return false;

  const fourni = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const attendu = Buffer.from(secret, "utf8");
  const recu = Buffer.from(fourni, "utf8");
  // timingSafeEqual exige deuxtampons de meme longueur : comparer d'abord les
  // longueurs evite de lever, et ne fuit rien de utile.
  if (attendu.length !== recu.length) return false;
  return timingSafeEqual(attendu, recu);
}

// CRC utilise quand aucun secret n'est configure, uniquement pour le journal.
function empreinte(source: string) {
  return createHmac("sha256", "mgs-maintenance").update(source).digest("hex").slice(0, 8);
}

export async function GET(request: Request) {
  if (!autorise(request)) {
    return NextResponse.json(
      {
        error: "Non autorisé.",
        ...(process.env.CRON_SECRET ? {} : { detail: "CRON_SECRET n'est pas configuré sur le déploiement." }),
      },
      { status: 401 },
    );
  }

  const supabase = getAdminClient();

  const { data, error } = await supabase.rpc("purger_journaux", { p_jours: JOURS_CONSERVATION });
  if (error) {
    console.error("[mgs-maintenance] Purge des journaux impossible.", error.message);
    return NextResponse.json({ error: "Purge impossible." }, { status: 503 });
  }
  const supprimees = Number((data?.[0] as { supprimees?: number } | undefined)?.supprimees ?? 0);

  // Espaces sans identifiant de site : signale, jamais modifie. Completer cette
  // colonne est une decision de donnee metier, pas une tache de maintenance.
  const { data: orphelins, error: erreurOrphelins } = await supabase
    .from("sites")
    .select("id,name,tenant_id,client_id")
    .is("client_id", null);
  if (erreurOrphelins) {
    console.error("[mgs-maintenance] Lecture des sites impossible.", erreurOrphelins.message);
  }

  return NextResponse.json({
    ok: true,
    journaux_supprimes: supprimees,
    retention_jours: JOURS_CONSERVATION,
    sites_sans_identifiant: (orphelins ?? []).length,
    empreinte: empreinte(String(supprimees)),
  });
}
