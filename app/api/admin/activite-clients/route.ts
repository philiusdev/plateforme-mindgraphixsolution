import { NextResponse } from "next/server";
import { z } from "zod";
import { requirePlatformAdmin } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Lit les achats et actions du backend partage apres controle du droit de lecture.
 *
 * Les routes source de Faso Mode, Royal Shop et des boutiques instanciees
 * separement ne sont pas interrogees ici : elles ne sont pas migrees vers cette base.
 */
const filtresSchema = z.object({
  type: z.enum(["actions", "achats"]).default("actions"),
  tenant_id: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  taille: z.coerce.number().int().min(1).max(100).default(20),
});

const achatSchema = z.object({
  tenant_id: z.string().uuid(),
  boutique: z.string(),
  commande_id: z.string(),
  acheteur: z.string(),
  contact: z.string().nullable(),
  statut: z.string(),
  montant: z.coerce.number(),
  created_at: z.string(),
  articles: z.array(z.object({
    nom: z.string(),
    quantite: z.coerce.number(),
  })),
});

const achatsReponseSchema = z.object({
  lignes: z.array(achatSchema),
  total: z.coerce.number().int().nonnegative(),
});

export async function GET(request: Request) {
  const authorization = await requirePlatformAdmin(request, "lecture");
  if ("response" in authorization) return authorization.response;

  const url = new URL(request.url);
  const parsed = filtresSchema.safeParse({
    type: url.searchParams.get("type") ?? undefined,
    tenant_id: url.searchParams.get("tenant_id") || undefined,
    page: url.searchParams.get("page") ?? undefined,
    taille: url.searchParams.get("taille") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Filtres invalides." }, { status: 400 });
  }

  const filtres = parsed.data;
  const supabase = getAdminClient();
  const { data: boutiques, error: erreurBoutiques } = await supabase
    .from("tenants")
    .select("id,slug,name")
    .in("slug", ["faso-mode", "royal-shop"])
    .order("name");

  if (erreurBoutiques) {
    console.error("[mgs-admin] Liste des boutiques illisible.", erreurBoutiques.message);
    return NextResponse.json({ error: "La liste des boutiques est momentanément indisponible." }, { status: 503 });
  }

  if (filtres.type === "achats") {
    const { data, error } = await supabase.rpc("lire_achats_clients_admin", {
      p_tenant_id: filtres.tenant_id ?? null,
      p_page: filtres.page,
      p_taille: filtres.taille,
    });
    if (error) {
      console.error("[mgs-admin] Historique des achats illisible.", error.message);
      return NextResponse.json({ error: "L’historique des achats est momentanément indisponible." }, { status: 503 });
    }

    const reponse = achatsReponseSchema.safeParse(data);
    if (!reponse.success) {
      console.error("[mgs-admin] Historique des achats avec une forme invalide.", reponse.error.issues);
      return NextResponse.json({ error: "L’historique des achats a renvoyé des données illisibles." }, { status: 503 });
    }

    return NextResponse.json({
      type: filtres.type,
      lignes: reponse.data.lignes,
      pagination: {
        page: filtres.page,
        taille: filtres.taille,
        total: reponse.data.total,
        pages: Math.min(10_000, Math.max(1, Math.ceil(reponse.data.total / filtres.taille))),
        total_exact: true,
      },
      boutiques: boutiques ?? [],
    });
  }

  const depuis = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
  let requete = supabase
    .from("customer_activity")
    .select("id,created_at,tenant_id,site_id,actor_id,actor_label,actor_kind,action,resource,resource_id,details", {
      count: "exact",
    })
    .gte("created_at", depuis);

  if (filtres.tenant_id) requete = requete.eq("tenant_id", filtres.tenant_id);

  const debut = (filtres.page - 1) * filtres.taille;
  const { data, error, count } = await requete
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(debut, debut + filtres.taille - 1);

  if (error) {
    console.error("[mgs-admin] Activité des clients illisible.", error.message);
    return NextResponse.json({ error: "L’activité des clients est momentanément indisponible." }, { status: 503 });
  }

  const total = count ?? data?.length ?? 0;
  return NextResponse.json({
    type: filtres.type,
    lignes: data ?? [],
    pagination: {
      page: filtres.page,
      taille: filtres.taille,
      total,
      pages: Math.min(10_000, Math.max(1, Math.ceil(total / filtres.taille))),
      total_exact: count !== null,
    },
    boutiques: boutiques ?? [],
    retention_jours: 90,
  });
}
