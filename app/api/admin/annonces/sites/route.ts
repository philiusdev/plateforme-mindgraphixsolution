import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const filtres = z.object({
  q: z.string().trim().max(120, "Recherche trop longue.").default(""),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
});

const TAILLE_PAGE = 20;

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "announcements.view");
  if ("response" in authorization) return authorization.response;

  const url = new URL(request.url);
  const parsed = filtres.safeParse({
    q: url.searchParams.get("q") ?? "",
    page: url.searchParams.get("page") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Filtres invalides." }, { status: 400 });
  }

  const { q, page: pageDemandee } = parsed.data;
  const debut = (pageDemandee - 1) * TAILLE_PAGE;
  const supabase = getAdminClient();
  const lirePage = (page: number) => {
    let requete = supabase
      .from("sites")
      .select("id,name,url,tenant:tenants(name)", { count: "exact" });
    if (q) {
      const motif = `%${q.replace(/[,()"'`\\]/g, " ").replace(/[%_]/g, (caractere) => `\\${caractere}`)}%`;
      requete = requete.or(`name.ilike.${motif},url.ilike.${motif}`);
    }
    const debutPage = (page - 1) * TAILLE_PAGE;
    return requete
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .range(debutPage, debutPage + TAILLE_PAGE - 1);
  };
  const { data, error, count } = await lirePage(pageDemandee);

  if (error || count === null) {
    console.error("[mgs-admin] Destinataires des annonces illisibles.", error?.message);
    return NextResponse.json({ error: "Impossible de charger les sites destinataires." }, { status: 503 });
  }

  const pages = Math.max(1, Math.ceil(count / TAILLE_PAGE));
  const page = Math.min(pageDemandee, pages);
  if (page !== pageDemandee) {
    const resultat = await lirePage(page);
    if (resultat.error) {
      console.error("[mgs-admin] Derniere page de destinataires illisible.", resultat.error.message);
      return NextResponse.json({ error: "Impossible de charger les sites destinataires." }, { status: 503 });
    }
    return NextResponse.json({
      sites: (resultat.data ?? []).map((site) => {
        const tenant = Array.isArray(site.tenant) ? site.tenant[0] : site.tenant;
        return { id: site.id, name: site.name, url: site.url, tenant_name: tenant?.name ?? null };
      }),
      pagination: { page, taille: TAILLE_PAGE, total: count, pages },
    }, { headers: { "cache-control": "no-store, private" } });
  }

  const lignes = (data ?? []).map((site) => {
    const tenant = Array.isArray(site.tenant) ? site.tenant[0] : site.tenant;
    return { id: site.id, name: site.name, url: site.url, tenant_name: tenant?.name ?? null };
  });

  return NextResponse.json({
    sites: lignes,
    pagination: { page, taille: TAILLE_PAGE, total: count, pages },
  }, { headers: { "cache-control": "no-store, private" } });
}
