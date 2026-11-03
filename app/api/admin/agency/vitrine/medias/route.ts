import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import {
  BUCKET_MEDIAS_VITRINE,
  datesMedias,
  estCheminMediaValide,
  MEDIAS_MAX,
  normaliserJoursMedias,
} from "@/lib/vitrine-medias";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const schemaSuppression = z.object({
  chemin: z.string().max(120),
});

function reponseErreur(message: string, status: number) {
  return NextResponse.json({ error: message }, {
    status,
    headers: { "cache-control": "no-store, private" },
  });
}

export async function GET(request: Request) {
  const autorisation = await requirePlatformPermission(request, "agency.view");
  if ("response" in autorisation) return autorisation.response;

  const url = new URL(request.url);
  const jours = normaliserJoursMedias(url.searchParams.get("jours"));
  const admin = getAdminClient();
  const medias: {
    nom: string;
    chemin: string;
    url: string;
    taille: number;
    modifie: string | null;
  }[] = [];
  let dossiersIllisibles = 0;

  for (const date of datesMedias(jours)) {
    const { data, error } = await admin.storage
      .from(BUCKET_MEDIAS_VITRINE)
      .list(date, {
        limit: Math.min(MEDIAS_MAX - medias.length, 100),
        sortBy: { column: "created_at", order: "desc" },
      });
    if (error) {
      // Un dossier absent ou illisible ne doit pas vider l'ecran : les autres
      // journees restent consultables et l'envoi d'une nouvelle image marche
      // toujours. La reponse signale seulement que la liste est partielle.
      console.error("[mgs-vitrine-admin] Dossier d’images illisible.", {
        date,
        erreur: error.message,
      });
      dossiersIllisibles += 1;
      continue;
    }

    for (const objet of data ?? []) {
      const chemin = `${date}/${objet.name}`;
      if (!estCheminMediaValide(chemin)) continue;
      const taille = typeof objet.metadata?.size === "number"
        ? objet.metadata.size
        : typeof objet.metadata?.size === "string"
          ? Number(objet.metadata.size)
          : 0;
      medias.push({
        nom: objet.name,
        chemin,
        url: admin.storage.from(BUCKET_MEDIAS_VITRINE).getPublicUrl(chemin).data.publicUrl,
        taille: Number.isFinite(taille) && taille >= 0 ? taille : 0,
        modifie: objet.updated_at ?? null,
      });
      if (medias.length === MEDIAS_MAX) break;
    }
    if (medias.length === MEDIAS_MAX) break;
  }

  return NextResponse.json({ medias, partiel: dossiersIllisibles > 0 }, {
    headers: { "cache-control": "no-store, private" },
  });
}

export async function DELETE(request: Request) {
  const autorisation = await requirePlatformPermission(request, "agency.manage");
  if ("response" in autorisation) return autorisation.response;
  const reauthentification = await exigerReauthentification(request, autorisation.email);
  if (reauthentification) return reauthentification;

  const corps = schemaSuppression.safeParse(await request.json().catch(() => null));
  if (!corps.success || !estCheminMediaValide(corps.data.chemin)) {
    return reponseErreur("Le chemin de l’image à supprimer est invalide.", 400);
  }

  const admin = getAdminClient();
  const { data, error } = await admin.storage
    .from(BUCKET_MEDIAS_VITRINE)
    .remove([corps.data.chemin]);
  if (error) {
    console.error("[mgs-vitrine-admin] Suppression d’image impossible.", error.message);
    return reponseErreur("L’image n’a pas pu être supprimée du stockage.", 503);
  }
  if (!data?.length) {
    return reponseErreur("Cette image n’existe plus dans la bibliothèque.", 404);
  }

  await journaliserAction(admin, autorisation.email, {
    action: "media_vitrine_supprime",
    cible: `storage.${BUCKET_MEDIAS_VITRINE}`,
    cible_id: corps.data.chemin,
    avant: { chemin: corps.data.chemin },
    apres: null,
  });

  return NextResponse.json({ ok: true }, {
    headers: { "cache-control": "no-store, private" },
  });
}
