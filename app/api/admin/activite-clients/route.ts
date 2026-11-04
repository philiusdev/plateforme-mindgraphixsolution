import { NextResponse } from "next/server";
import { z } from "zod";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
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
  q: z.string().trim().max(120, "Recherche trop longue.").optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  taille: z.coerce.number().int().min(1).max(100).default(20),
  boutiques_q: z.string().trim().max(120, "Recherche de boutique trop longue.").default(""),
  boutiques_page: z.coerce.number().int().min(1).max(10_000).default(1),
});

const statistiquesSchema = z.object({
  periode_jours: z.number().int().positive(),
  actions: z.number().int().nonnegative(),
  clients: z.number().int().nonnegative(),
  commandes: z.number().int().nonnegative(),
  montant: z.coerce.number().nonnegative(),
  boutiques_actives: z.number().int().nonnegative(),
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

function echapperRecherche(valeur: string) {
  return valeur
    .replace(/[,()"'`\\]/g, " ")
    .replace(/[%_]/g, (caractere) => `\\${caractere}`);
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "analytics.view");
  if ("response" in authorization) return authorization.response;

  const url = new URL(request.url);
  const parsed = filtresSchema.safeParse({
    type: url.searchParams.get("type") ?? undefined,
    tenant_id: url.searchParams.get("tenant_id") || undefined,
    q: url.searchParams.get("q") ?? undefined,
    page: url.searchParams.get("page") ?? undefined,
    taille: url.searchParams.get("taille") ?? undefined,
    boutiques_q: url.searchParams.get("boutiques_q") ?? undefined,
    boutiques_page: url.searchParams.get("boutiques_page") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Filtres invalides." }, { status: 400 });
  }

  const filtres = parsed.data;
  const supabase = getAdminClient();
  const tailleBoutiques = 20;
  const lireBoutiques = (page: number) => {
    let requete = supabase.from("tenants").select("id,slug,name", { count: "exact" });
    if (filtres.boutiques_q) {
      const motif = `%${echapperRecherche(filtres.boutiques_q)}%`;
      requete = requete.or(`name.ilike.${motif},slug.ilike.${motif}`);
    }
    const debut = (page - 1) * tailleBoutiques;
    return requete
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .range(debut, debut + tailleBoutiques - 1);
  };
  const [resultatBoutiquesInitial, resultatStatistiques] = await Promise.all([
    lireBoutiques(filtres.boutiques_page),
    supabase.rpc("statistiques_activite_clients_admin", {
      p_tenant_id: filtres.tenant_id ?? null,
    }),
  ]);

  if (resultatBoutiquesInitial.error || resultatBoutiquesInitial.count === null) {
    console.error("[mgs-admin] Liste des boutiques illisible.", resultatBoutiquesInitial.error?.message);
    return NextResponse.json({ error: "La liste des boutiques est momentanément indisponible." }, { status: 503 });
  }
  if (resultatStatistiques.error) {
    console.error("[mgs-admin] Statistiques d’activité illisibles.", resultatStatistiques.error.message);
    return NextResponse.json({ error: "Les chiffres d’activité sont momentanément indisponibles." }, { status: 503 });
  }
  const statistiques = statistiquesSchema.safeParse(resultatStatistiques.data);
  if (!statistiques.success) {
    console.error("[mgs-admin] Statistiques d’activité avec une forme invalide.", statistiques.error.issues);
    return NextResponse.json({ error: "Les chiffres d’activité ont renvoyé des données illisibles." }, { status: 503 });
  }
  const totalBoutiques = resultatBoutiquesInitial.count;
  const pagesBoutiques = Math.max(1, Math.ceil(totalBoutiques / tailleBoutiques));
  const pageBoutiques = Math.min(filtres.boutiques_page, pagesBoutiques);
  const resultatBoutiques = pageBoutiques === filtres.boutiques_page
    ? resultatBoutiquesInitial
    : await lireBoutiques(pageBoutiques);
  if (resultatBoutiques.error) {
    console.error("[mgs-admin] Dernière page des boutiques illisible.", resultatBoutiques.error.message);
    return NextResponse.json({ error: "La page des boutiques est momentanément indisponible." }, { status: 503 });
  }
  const boutiques = (resultatBoutiques.data ?? []).map((boutique) => {
    return { id: boutique.id, slug: boutique.slug, name: boutique.name };
  });

  if (filtres.type === "achats") {
    const { data, error } = await supabase.rpc("rechercher_achats_clients_admin", {
      p_tenant_id: filtres.tenant_id ?? null,
      p_page: filtres.page,
      p_taille: filtres.taille,
      p_recherche: filtres.q ?? "",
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
      boutiques,
      boutiques_pagination: {
        page: pageBoutiques,
        taille: tailleBoutiques,
        total: totalBoutiques,
        pages: pagesBoutiques,
      },
      statistiques: statistiques.data,
    }, { headers: { "Cache-Control": "no-store, private" } });
  }

  const depuis = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
  let requete = supabase
    .from("customer_activity")
    .select("id,created_at,tenant_id,site_id,actor_id,actor_label,actor_kind,action,resource,resource_id,details", {
      count: "exact",
    })
    .gte("created_at", depuis);

  if (filtres.tenant_id) requete = requete.eq("tenant_id", filtres.tenant_id);
  if (filtres.q) {
    const motif = `%${echapperRecherche(filtres.q)}%`;
    requete = requete.or(
      `actor_label.ilike.${motif},action.ilike.${motif},resource.ilike.${motif},resource_id.ilike.${motif},details->>article.ilike.${motif},details->>commande.ilike.${motif},details->>statut_apres.ilike.${motif}`,
    );
  }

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
    boutiques,
    boutiques_pagination: {
      page: pageBoutiques,
      taille: tailleBoutiques,
      total: totalBoutiques,
      pages: pagesBoutiques,
    },
    statistiques: statistiques.data,
    retention_jours: 90,
  }, { headers: { "Cache-Control": "no-store, private" } });
}
