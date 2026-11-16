import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { journaliserAccesDonnees } from "@/lib/admin-journal";
import { serialiserLigneCsv } from "@/lib/admin-csv";
import { getAdminClient } from "@/lib/supabase-admin";

const filtres = z.object({
  tenant_id: z.string().uuid("Espace invalide."),
  recherche: z.string().max(128).default(""),
});

const resultatPage = z.object({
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

type PageMembres = z.infer<typeof resultatPage>;

const TAILLE_EXPORT = 500;
const ENTETES_CSV = ["E-mail", "Droit", "Compte activé", "Depuis le"];

function reponseErreur(message: string, status: number) {
  return NextResponse.json({ error: message }, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function lirePage(
  tenantId: string,
  recherche: string,
  page: number,
): Promise<{ resultat: PageMembres | null; erreur: string | null }> {
  const { data, error } = await getAdminClient().rpc("rechercher_membres_tenant_admin", {
    p_tenant_id: tenantId,
    p_recherche: recherche,
    p_page: page,
    p_taille: TAILLE_EXPORT,
  });
  if (error) {
    console.error("[mgs-admin] Lecture d’une page d’export des membres impossible.", error.message);
    return { resultat: null, erreur: "Impossible de préparer l’export des membres." };
  }
  const parsed = resultatPage.safeParse(data);
  if (!parsed.success) {
    console.error("[mgs-admin] Page d’export des membres invalide.", parsed.error.issues);
    return { resultat: null, erreur: "Réponse invalide lors de l’export des membres." };
  }
  return { resultat: parsed.data, erreur: null };
}

function ligneMembre(espace: string, membre: PageMembres["membres"][number]): string {
  const activation = membre.confirmed === null
    ? "Inconnu"
    : membre.confirmed
      ? "Oui"
      : "Non";
  return serialiserLigneCsv([
    espace,
    membre.email ?? "Adresse inconnue",
    membre.role === "owner"
      ? "Propriétaire de l’espace"
      : membre.role === "admin"
        ? "Administrateur de l’espace"
        : membre.role === "customer"
          ? "Client"
          : "Droit non lu",
    activation,
    membre.joined_at,
  ]);
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "clients.view");
  if ("response" in authorization) return authorization.response;

  const url = new URL(request.url);
  const parsed = filtres.safeParse({
    tenant_id: url.searchParams.get("tenant_id"),
    recherche: url.searchParams.get("recherche") ?? "",
  });
  if (!parsed.success) {
    return reponseErreur(parsed.error.issues[0]?.message ?? "Filtres invalides.", 400);
  }

  const { tenant_id: tenantId, recherche } = parsed.data;
  const admin = getAdminClient();
  // Export de donnees personnelles : trace minimale (qui / quoi / cible),
  // jamais le contenu ni les adresses exportees.
  await journaliserAccesDonnees(admin, authorization.email, {
    categorie: "membres",
    cible: "tenant_memberships",
    cibleId: tenantId,
    perimetre: "export",
  });
  const { data: tenant, error: erreurTenant } = await admin
    .from("tenants")
    .select("id,name")
    .eq("id", tenantId)
    .maybeSingle();
  if (erreurTenant) {
    console.error("[mgs-admin] Espace illisible avant export des membres.", erreurTenant.message);
    return reponseErreur("Impossible d’exporter les membres de cet espace.", 503);
  }
  if (!tenant) return reponseErreur("Cet espace n’existe plus.", 404);

  const premierePage = await lirePage(tenantId, recherche.trim(), 1);
  if (!premierePage.resultat) {
    return reponseErreur(premierePage.erreur ?? "Impossible d’exporter les membres de cet espace.", 503);
  }

  const encoder = new TextEncoder();
  const entete = `\uFEFF${serialiserLigneCsv(["Espace", ...ENTETES_CSV])}\r\n`;
  let pageCourante = premierePage.resultat;
  let indexMembre = 0;
  const corps = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(entete));
    },
    async pull(controller) {
      try {
        if (request.signal.aborted) {
          controller.close();
          return;
        }
        if (indexMembre >= pageCourante.membres.length) {
          if (pageCourante.pagination.page >= pageCourante.pagination.pages) {
            controller.close();
            return;
          }
          const suivante = await lirePage(tenantId, recherche.trim(), pageCourante.pagination.page + 1);
          if (!suivante.resultat) throw new Error(suivante.erreur ?? "Export interrompu.");
          pageCourante = suivante.resultat;
          indexMembre = 0;
          if (!pageCourante.membres.length) {
            controller.close();
            return;
          }
        }
        controller.enqueue(encoder.encode(`${ligneMembre(tenant.name, pageCourante.membres[indexMembre])}\r\n`));
        indexMembre += 1;
      } catch (error) {
        console.error("[mgs-admin] Export CSV des membres interrompu.", error);
        controller.error(error);
      }
    },
  });

  return new Response(corps, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="membres-espace.csv"',
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
