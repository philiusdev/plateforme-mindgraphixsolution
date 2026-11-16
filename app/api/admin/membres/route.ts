import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { journaliserAccesDonnees } from "@/lib/admin-journal";
import { resoudreIdentites } from "@/lib/admin-membres-cache";
import { getAdminClient } from "@/lib/supabase-admin";

const filtres = z.object({
  tenant_id: z.string().uuid("Espace invalide."),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  taille: z.coerce.number().int().min(1).max(100).default(20),
  recherche: z.string().max(128).default(""),
});

const resultatRecherche = z.object({
  membres: z.array(z.object({
    tenant_id: z.string().uuid(),
    user_id: z.string().uuid(),
    email: z.string().nullable(),
    role: z.string().nullable(),
    confirmed: z.boolean().nullable(),
    joined_at: z.string().nullable(),
    identite: z.enum(["connue", "inconnue", "non_resolue"]),
  })),
  pagination: z.object({
    page: z.number().int().positive(),
    taille: z.number().int().positive(),
    total: z.number().int().nonnegative(),
    pages: z.number().int().positive(),
  }),
});

type LigneMembre = {
  tenant_id: string;
  user_id: string;
  role: string | null;
  created_at: string | null;
};

function reponsePrivee(corps: unknown, status = 200) {
  return NextResponse.json(corps, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "clients.view");
  if ("response" in authorization) return authorization.response;

  const url = new URL(request.url);
  const parsed = filtres.safeParse({
    tenant_id: url.searchParams.get("tenant_id"),
    page: url.searchParams.get("page") ?? undefined,
    taille: url.searchParams.get("taille") ?? undefined,
    recherche: url.searchParams.get("recherche") ?? "",
  });
  if (!parsed.success) {
    return reponsePrivee({ error: parsed.error.issues[0]?.message ?? "Filtres invalides." }, 400);
  }

  const { tenant_id, page: pageDemandee, taille, recherche } = parsed.data;
  const supabase = getAdminClient();
  // Lecture de donnees personnelles : qui / quoi / quelle cible, sans contenu.
  await journaliserAccesDonnees(supabase, authorization.email, {
    categorie: "membres",
    cible: "tenant_memberships",
    cibleId: tenant_id,
    perimetre: recherche.trim() ? "recherche" : "liste",
  });
  const { data: tenant, error: erreurTenant } = await supabase
    .from("tenants")
    .select("id")
    .eq("id", tenant_id)
    .maybeSingle();
  if (erreurTenant) {
    console.error("[mgs-admin] Espace illisible avant lecture des membres.", erreurTenant.message);
    return reponsePrivee({ error: "Impossible de charger les membres de cet espace." }, 503);
  }
  if (!tenant) return reponsePrivee({ error: "Cet espace n’existe plus." }, 404);

  if (recherche.trim()) {
    const { data, error } = await supabase.rpc("rechercher_membres_tenant_admin", {
      p_tenant_id: tenant_id,
      p_recherche: recherche.trim(),
      p_page: pageDemandee,
      p_taille: taille,
    });
    if (error) {
      console.error("[mgs-admin] Recherche globale des membres impossible.", error.message);
      return reponsePrivee({ error: "Impossible de rechercher les membres de cet espace." }, 503);
    }
    const resultat = resultatRecherche.safeParse(data);
    if (!resultat.success) {
      console.error("[mgs-admin] Résultat de recherche des membres invalide.", resultat.error.issues);
      return reponsePrivee({ error: "Réponse invalide lors de la recherche des membres." }, 503);
    }
    return reponsePrivee(resultat.data);
  }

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
    return reponsePrivee({ error: "Impossible de charger les membres de cet espace." }, 503);
  }
  if (count === null) {
    console.error("[mgs-admin] Comptage des membres impossible.");
    return reponsePrivee({ error: "Impossible de compter les membres de cet espace." }, 503);
  }

  const pages = Math.max(1, Math.ceil(count / taille));
  const page = Math.min(pageDemandee, pages);
  if (page !== pageDemandee) {
    const resultatPageValide = await lirePage(page);
    if (resultatPageValide.error) {
      console.error("[mgs-admin] Membres illisibles sur la dernière page disponible.", resultatPageValide.error.message);
      return reponsePrivee({ error: "Impossible de charger les membres de cet espace." }, 503);
    }
    data = resultatPageValide.data;
  }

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

  return reponsePrivee({
    membres,
    pagination: { page, taille, total: count, pages },
  });
}
