import { NextResponse } from "next/server";

import { authenticateSite } from "@/lib/site-auth";
import { filtrerAnnoncesVisibles } from "@/lib/announcement-ciblage";
import { nettoyerHtmlAnnonce } from "@/lib/sanitize-annonce";

export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const now = new Date().toISOString();
  const { data, error } = await auth.supabase
    .from("announcements")
    .select("id,title,body,severity,starts_at,ends_at,target_site_ids")
    .lte("starts_at", now)
    .or(
      [
        `and(ends_at.is.null,target_site_ids.is.null)`,
        `and(ends_at.is.null,target_site_ids.cs.{${auth.siteId}})`,
        `and(ends_at.gte.${now},target_site_ids.is.null)`,
        `and(ends_at.gte.${now},target_site_ids.cs.{${auth.siteId}})`,
      ].join(","),
    )
    .order("starts_at", { ascending: false });

  if (error) {
    console.error("[mgs-api] Annonces de la boutique illisibles.", error.message);
    return NextResponse.json({ error: "Service indisponible" }, { status: 503 });
  }

  // Seconde barriere, apres le filtre SQL : un site non cible ne recoit
  // jamais l'annonce, meme si la requete etait mal exprimee. Le corps passe
  // par le filtre HTML avant envoi — le client le rend en HTML.
  // target_site_ids n'est PAS expose : un site cible ne doit pas connaitre
  // les identifiants des autres destinataires, qui appartiennent souvent a
  // d'autres espaces clients.
  const visibles = filtrerAnnoncesVisibles(data ?? [], auth.siteId, new Date(now)).map((annonce) => ({
    id: annonce.id,
    title: annonce.title,
    body: nettoyerHtmlAnnonce(annonce.body),
    severity: annonce.severity,
    starts_at: annonce.starts_at,
    ends_at: annonce.ends_at,
  }));

  return NextResponse.json(visibles, { headers: { "cache-control": "no-store, private" } });
}
