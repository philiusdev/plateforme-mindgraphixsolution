import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { sitePossedeEspace } from "@/lib/site-archive-policy";
import {
  blocageSuppressionEspace,
  blocageSuppressionSite,
  confirmationSuppressionValide,
  type DependancesEspace,
  type DependancesSite,
} from "@/lib/site-deletion-policy";
import { getAdminClient } from "@/lib/supabase-admin";

const schema = z.discriminatedUnion("cible", [
  z.object({
    cible: z.literal("site"),
    id: z.string().uuid(),
    confirmation: z.string().trim().min(1).max(200),
  }),
  z.object({
    cible: z.literal("tenant"),
    id: z.string().uuid(),
    confirmation: z.string().trim().min(1).max(200),
  }),
]);

/**
 * Compte une dependance avant suppression.
 *
 * Une table absente vaut zero : la migration qui la cree n'est pas encore
 * appliquee, et il n'y a donc rien a compter. Une erreur de lecture, elle, ne
 * vaut jamais zero : pour un compteur bloquant, la route doit refuser la
 * suppression plutot que de laisser passer des factures ou des sites par
 * accident.
 */
async function compter(
  admin: SupabaseClient<any, any, any>,
  table: string,
  colonne: string,
  id: string,
  bloquant = false,
): Promise<number> {
  const { count, error } = await admin
    .from(table)
    .select("id", { count: "exact", head: true })
    .eq(colonne, id);
  if (error) {
    if (["42P01", "42703", "PGRST204"].includes(error.code ?? "")) return 0;
    console.error("[mgs-admin-sites] Dépendance illisible avant suppression.", {
      table,
      colonne,
      message: error.message,
    });
    if (bloquant) {
      throw new Error(`La vérification de « ${table} » a échoué.`);
    }
    return 0;
  }
  return count ?? 0;
}

async function dependancesSite(
  admin: SupabaseClient<any, any, any>,
  siteId: string,
): Promise<DependancesSite> {
  const [factures, tickets, identifiants, deploiements, webhooks, jobs] = await Promise.all([
    compter(admin, "factures", "site_id", siteId, true),
    compter(admin, "tickets", "site_id", siteId),
    compter(admin, "site_credentials", "site_id", siteId),
    compter(admin, "vercel_deployment_events", "site_id", siteId),
    compter(admin, "webhooks_config", "site_id", siteId),
    compter(admin, "jobs", "site_id", siteId),
  ]);
  return { factures, tickets, identifiants, deploiements, webhooks, jobs };
}

async function dependancesEspace(
  admin: SupabaseClient<any, any, any>,
  tenantId: string,
): Promise<DependancesEspace> {
  const [sites, membres, abonnements, factures] = await Promise.all([
    compter(admin, "sites", "tenant_id", tenantId, true),
    compter(admin, "tenant_memberships", "tenant_id", tenantId),
    compter(admin, "billing_subscriptions", "tenant_id", tenantId, true),
    compter(admin, "billing_invoices", "tenant_id", tenantId, true),
  ]);
  return { sites, membres, abonnements, factures };
}

/**
 * Supprime definitivement un site ou un espace client.
 *
 * L'archivage reste la voie normale : il desactive sans perdre l'historique.
 * Cette route existe pour les cas ou l'effacement est demande explicitement,
 * et elle refuse tout ce qui emporterait des pieces comptables. Le nom exact
 * de la cible doit etre recopie : l'ecran le demande en deux etapes avant
 * d'appeler cette route.
 *
 * Les ressources GitHub et Vercel ne sont jamais supprimees ici. La base ne
 * peut pas les detruire de facon fiable, et les laisser en place rend la
 * disparition du site explicable.
 */
export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Cible de suppression invalide." }, { status: 400 });
  }

  const admin = getAdminClient();

  if (parsed.data.cible === "site") {
    const { data: site, error: lectureErreur } = await admin
      .from("sites")
      .select("id,tenant_id,name,url,archived_at,github_repository,vercel_project_id,tenant:tenants!inner(id,name)")
      .eq("id", parsed.data.id)
      .maybeSingle();

    if (lectureErreur) {
      console.error("[mgs-admin-sites] Lecture du site à supprimer impossible.", lectureErreur.message);
      return NextResponse.json({ error: "Le site ne peut pas être vérifié." }, { status: 503 });
    }

    const tenantJoint = Array.isArray(site?.tenant) ? site.tenant[0] : site?.tenant;
    const tenantId = typeof site?.tenant_id === "string" ? site.tenant_id : null;
    const tenantJointId = typeof tenantJoint?.id === "string" ? tenantJoint.id : null;
    if (!site || !sitePossedeEspace(tenantId, tenantJointId)) {
      return NextResponse.json({ error: "Site introuvable ou sans espace client valide." }, { status: 404 });
    }

    if (!confirmationSuppressionValide(site.name, parsed.data.confirmation)) {
      return NextResponse.json(
        { error: "Recopiez le nom exact du site pour confirmer sa suppression." },
        { status: 400 },
      );
    }

    let dependances: DependancesSite;
    try {
      dependances = await dependancesSite(admin, site.id);
    } catch (cause) {
      console.error("[mgs-admin-sites] Dépendances du site illisibles.", cause);
      return NextResponse.json(
        { error: "Les dépendances du site n’ont pas pu être vérifiées. Aucune suppression n’a été effectuée." },
        { status: 503 },
      );
    }

    const blocage = blocageSuppressionSite(dependances);
    if (blocage) {
      return NextResponse.json({ error: blocage.message, code: blocage.code }, { status: 409 });
    }

    const { data: supprime, error: suppressionErreur } = await admin
      .from("sites")
      .delete()
      .eq("id", site.id)
      .eq("tenant_id", tenantId)
      .select("id,name")
      .maybeSingle();

    if (suppressionErreur) {
      console.error("[mgs-admin-sites] Suppression du site impossible.", suppressionErreur.message);
      return NextResponse.json({ error: "Le site n’a pas pu être supprimé." }, { status: 503 });
    }
    if (!supprime) {
      return NextResponse.json(
        { error: "Le site a changé entre la vérification et la suppression. Actualisez la liste puis réessayez." },
        { status: 409 },
      );
    }

    await journaliserAction(admin, authorization.email, {
      action: "site_supprime",
      cible: "sites",
      cible_id: site.id,
      avant: {
        id: site.id,
        name: site.name,
        url: site.url ?? null,
        archived_at: site.archived_at ?? null,
        github_repository: site.github_repository ?? null,
        vercel_project_id: site.vercel_project_id ?? null,
      },
      apres: null,
      detail: {
        tenant_id: tenantId,
        dependances_supprimees: dependances,
        ressources_externes_supprimees: false,
      },
    });

    return NextResponse.json({ ok: true });
  }

  if (!roleAutorisePermission(authorization.role, "clients.manage")) {
    return NextResponse.json(
      { error: "La suppression d’un espace client exige la permission clients.manage." },
      { status: 403 },
    );
  }

  const { data: espace, error: lectureErreur } = await admin
    .from("tenants")
    .select("id,slug,name,status,created_at")
    .eq("id", parsed.data.id)
    .maybeSingle();

  if (lectureErreur) {
    console.error("[mgs-admin-sites] Lecture de l’espace à supprimer impossible.", lectureErreur.message);
    return NextResponse.json({ error: "L’espace client ne peut pas être vérifié." }, { status: 503 });
  }
  if (!espace) {
    return NextResponse.json({ error: "Espace client introuvable." }, { status: 404 });
  }

  if (!confirmationSuppressionValide(espace.name, parsed.data.confirmation)) {
    return NextResponse.json(
      { error: "Recopiez le nom exact de l’espace client pour confirmer sa suppression." },
      { status: 400 },
    );
  }

  let dependances: DependancesEspace;
  try {
    dependances = await dependancesEspace(admin, espace.id);
  } catch (cause) {
    console.error("[mgs-admin-sites] Dépendances de l’espace illisibles.", cause);
    return NextResponse.json(
      { error: "Les dépendances de l’espace n’ont pas pu être vérifiées. Aucune suppression n’a été effectuée." },
      { status: 503 },
    );
  }

  const blocage = blocageSuppressionEspace(dependances);
  if (blocage) {
    return NextResponse.json({ error: blocage.message, code: blocage.code }, { status: 409 });
  }

  const { data: supprime, error: suppressionErreur } = await admin
    .from("tenants")
    .delete()
    .eq("id", espace.id)
    .select("id,name")
    .maybeSingle();

  if (suppressionErreur) {
    console.error("[mgs-admin-sites] Suppression de l’espace impossible.", suppressionErreur.message);
    return NextResponse.json({ error: "L’espace client n’a pas pu être supprimé." }, { status: 503 });
  }
  if (!supprime) {
    return NextResponse.json(
      { error: "L’espace a changé entre la vérification et la suppression. Actualisez la liste puis réessayez." },
      { status: 409 },
    );
  }

  await journaliserAction(admin, authorization.email, {
    action: "espace_supprime",
    cible: "tenants",
    cible_id: espace.id,
    avant: {
      id: espace.id,
      slug: espace.slug,
      name: espace.name,
      status: espace.status,
      created_at: espace.created_at,
    },
    apres: null,
    detail: {
      membres_supprimes: dependances.membres,
      sites_supprimes: 0,
      abonnements_supprimes: 0,
      factures_supprimees: 0,
    },
  });

  return NextResponse.json({ ok: true });
}
