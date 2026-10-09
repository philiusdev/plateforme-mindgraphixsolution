import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const schema = z.object({
  jours: z.coerce.number().int().min(1).max(30).default(7),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  taille: z.coerce.number().int().min(1).max(100).default(25),
});

function joindre<T>(valeur: T | T[] | null): T | null {
  return Array.isArray(valeur) ? valeur[0] ?? null : valeur;
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "security.view");
  if ("response" in authorization) return authorization.response;

  const url = new URL(request.url);
  const filtres = schema.safeParse({
    jours: url.searchParams.get("jours") ?? undefined,
    page: url.searchParams.get("page") ?? undefined,
    taille: url.searchParams.get("taille") ?? undefined,
  });
  if (!filtres.success) {
    return NextResponse.json({ error: "Filtres de sécurité invalides." }, { status: 400 });
  }

  const { jours, page, taille } = filtres.data;
  const depuis = new Date(Date.now() - jours * 24 * 60 * 60 * 1000).toISOString();
  const debut = (page - 1) * taille;
  const admin = getAdminClient();

  const [acces, identifiants, identifiantsActifs, identifiantsRevoques] = await Promise.all([
    admin
      .from("api_request_log")
      .select("id,endpoint,status,created_at,site:sites(name,tenant:tenants(name))", { count: "exact" })
      .gte("created_at", depuis)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(debut, debut + taille - 1),
    admin
      .from("site_credentials")
      .select("created_at,rotated_at,revoked_at,site:sites(name,tenant:tenants(name))")
      .order("created_at", { ascending: false })
      .limit(25),
    admin
      .from("site_credentials")
      .select("site_id", { count: "exact", head: true })
      .is("revoked_at", null),
    admin
      .from("site_credentials")
      .select("site_id", { count: "exact", head: true })
      .not("revoked_at", "is", null),
  ]);

  if (acces.error || identifiants.error || identifiantsActifs.error || identifiantsRevoques.error) {
    console.error("[mgs-admin] Security center data could not be read.", {
      acces: acces.error?.message,
      identifiants: identifiants.error?.message,
      identifiantsActifs: identifiantsActifs.error?.message,
      identifiantsRevoques: identifiantsRevoques.error?.message,
    });
    return NextResponse.json({ error: "Les données de sécurité sont momentanément indisponibles." }, { status: 503 });
  }

  const lignes = (acces.data ?? []).map((ligne) => {
    const site = joindre(ligne.site as { name: string; tenant: { name: string } | { name: string }[] | null } | { name: string; tenant: { name: string } | { name: string }[] | null }[] | null);
    return {
      id: ligne.id,
      endpoint: ligne.endpoint,
      status: ligne.status,
      created_at: ligne.created_at,
      site_name: site?.name ?? "Site supprimé",
      tenant_name: joindre(site?.tenant ?? null)?.name ?? "Espace non disponible",
    };
  });
  const total = acces.count ?? lignes.length;
  const historiqueIdentifiants = (identifiants.data ?? []).map((ligne) => {
    const site = joindre(ligne.site as { name: string; tenant: { name: string } | { name: string }[] | null } | { name: string; tenant: { name: string } | { name: string }[] | null }[] | null);
    return {
      created_at: ligne.created_at,
      rotated_at: ligne.rotated_at,
      revoked_at: ligne.revoked_at,
      site_name: site?.name ?? "Site supprimé",
      tenant_name: joindre(site?.tenant ?? null)?.name ?? "Espace non disponible",
    };
  });

  return NextResponse.json({
    fenetre_jours: jours,
    acces: {
      lignes,
      pagination: {
        page,
        taille,
        total,
        pages: Math.min(10_000, Math.max(1, Math.ceil(total / taille))),
      },
    },
    identifiants: {
      actifs: identifiantsActifs.count ?? 0,
      revoques: identifiantsRevoques.count ?? 0,
      historique: historiqueIdentifiants,
    },
    portee: "Les événements API ne sont inscrits qu’après authentification réussie et admission par la limite de débit. Les refus d’authentification et les réponses métier HTTP ne sont pas historisés dans cette table.",
  }, { headers: { "cache-control": "no-store, private" } });
}
