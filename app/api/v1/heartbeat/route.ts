import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSite } from "@/lib/site-auth";

/**
 * Battement de coeur, conserve pour compatibilite.
 *
 * Ce n'est plus necessaire pour prouver qu'une boutique est en ligne :
 * `authenticateSite` rafraichit `public.sites.last_seen_at` a chaque requete
 * authentifiee, sur toutes les routes `/api/v1/*`. Les boutiques n'ont donc
 * plus rien a envoyer pour etre vues en ligne — en pratique, aucune n'appelle
 * cette route regulierement, et c'est precisement ce qui faisait passer deux
 * boutiques actives pour hors ligne.
 *
 * La route reste en place : un client externe, ou un ancien deploiement, peut
 * encore l'appeler. Elle garde son utilite propre, celle de declarer la version
 * du template.client (`template_version`), que la presence ne remplace pas.
 * Elle ne touche plus a la presence : `last_seen_at` vient de l'authentification
 * et `health_status` n'existe plus (migration 202609290012).
 */
const schema = z.object({ template_version: z.string().max(30), meta: z.record(z.string(), z.unknown()).optional() });

export async function POST(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Données invalides" }, { status: 400 });

  const { error } = await auth.supabase
    .from("sites")
    .update({ template_version: parsed.data.template_version })
    .eq("id", auth.siteId);
  if (error) return NextResponse.json({ error: "Signal non enregistré" }, { status: 503 });

  return NextResponse.json({ ok: true });
}
