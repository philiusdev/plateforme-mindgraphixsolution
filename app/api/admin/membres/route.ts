import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { resoudreIdentites } from "@/lib/admin-membres-cache";
import { getAdminClient } from "@/lib/supabase-admin";

const filtres = z.object({
  tenant_id: z.string().uuid("Espace invalide."),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  taille: z.coerce.number().int().min(1).max(100).default(20),
});

type LigneMembre = {
  tenant_id: string;
  user_id: string;
  role: string | null;
  created_at: string | null;
};

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "clients.view");
  if ("response" in authorization) return authorization.response;

  const url = new URL(request.url);
  const parsed = filtres.safeParse({
    tenant_id: url.searchParams.get("tenant_id"),
    page: url.searchParams.get("page") ?? undefined,
    taille: url.searchParams.get("taille") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Filtres invalides." }, { status: 400 });
  }

  const { tenant_id, page: pageDemandee, taille } = parsed.data;
  const supabase = getAdminClient();
  const { data: tenant, error: erreurTenant } = await supabase
    .from("tenants")
    .select("id")
    .eq("id", tenant_id)
    .maybeSingle();
  if (erreurTenant) {
    console.error("[mgs-admin] Espace illisible avant lecture des membres.", erreurTenant.message);
    return NextResponse.json({ error: "Impossible de charger les membres de cet espace." }, { status: 503 });
  }
  if (!tenant) return NextResponse.json({ error: "Cet espace n’existe plus." }, { status: 404 });

  const lirePage = (page: number) => supabase
    .from("tenant_memberships")
    .select("tenant_id,user_id,role,created_at", { count: "exact" })
    .eq("tenant_id", tenant_id)
    .order("role", { ascending: true })
    .order("created_at", { ascending: true })
    .order("user_id", { ascending: true })
    .range((page - 1) * taille, page * taille - 1);

  let { data, error, count } = await lirePage(pageDemandee);
  if (error) {
    console.error("[mgs-admin] Membres de l’espace illisibles.", error.message);
    return NextResponse.json({ error: "Impossible de charger les membres de cet espace." }, { status: 503 });
  }
  if (count === null) {
    console.error("[mgs-admin] Comptage des membres impossible.");
    return NextResponse.json({ error: "Impossible de compter les membres de cet espace." }, { status: 503 });
  }

  const pages = Math.max(1, Math.ceil(count / taille));
  const page = Math.min(pageDemandee, pages);

  const lignes = (data ?? []) as LigneMembre[];
  const identites = await resoudreIdentites(supabase, lignes.map((membre) => membre.user_id));
  const membres = lignes.map((membre) => {
    const identite = identites.get(membre.user_id);
    return {
      tenant_id: membre.tenant_id,
      user_id: membre.user_id,
      email: identite?.email ?? null,
      role: membre.role,
      confirmed: identite?.confirmed ?? null,
      joined_at: membre.created_at,
      identite: identite?.etat ?? "non_resolue",
    };
  });

  return NextResponse.json({
    membres,
    pagination: { page, taille, total: count, pages },
  });
}
