import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { verifierOrigineMutation } from "@/lib/admin-origines";
import { getAdminClient } from "@/lib/supabase-admin";
import {
  ecrireMoyensPaiementJsonb,
  ecrireMoyensPaiementTable,
  lireMoyensPaiement,
  type LecteurPaiements,
} from "@/lib/site-paiements";
import { journaliserAction } from "@/lib/admin-journal";

export const maxDuration = 30;

const ENTETES = { "cache-control": "no-store, private" };

const methodeTableSchema = z.object({
  id: z.string().uuid().nullable().optional(),
  nom: z.string().trim().min(1, "Le nom est requis.").max(120),
  numero: z.string().trim().max(40).nullable(),
  instructions: z.string().trim().max(500).nullable(),
  ordre: z.number().int().min(0).max(9999),
  active: z.boolean(),
});

const corpsTableSchema = z.object({
  editeur: z.literal("table"),
  methodes: z.array(methodeTableSchema).max(20),
});

const corpsJsonbSchema = z.object({
  editeur: z.literal("jsonb_settings"),
  methodes: z.object({
    ORANGE_MONEY: z.boolean(),
    WAVE: z.boolean(),
    MOOV: z.boolean(),
  }),
  wallets: z.object({
    ORANGE_MONEY: z.string().trim().max(40).optional(),
    MOOV: z.string().trim().max(40).optional(),
    WAVE: z.string().trim().max(40).optional(),
  }),
});

async function identifierTenant(admin: ReturnType<typeof getAdminClient>, identifiant: string) {
  const estUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(identifiant);
  const requete = admin
    .from("tenants")
    .select("id, slug, name");
  const { data, error } = estUuid
    ? await requete.eq("id", identifiant).maybeSingle()
    : await requete.eq("slug", identifiant).maybeSingle();
  if (error) throw new Error(`Espace illisible : ${error.message}`);
  if (!data) throw new Error("Espace client inconnu.");
  return data as { id: string; slug: string; name: string };
}

function formaterLecteur(lecteur: LecteurPaiements) {
  if (!lecteur.support) {
    return { editeur: null, schema: null, methodes: [], support_detail: lecteur.message };
  }
  if (lecteur.editeur === "table") {
    return {
      editeur: "table" as const,
      schema: lecteur.schema,
      methodes: lecteur.lignes,
    };
  }
  return {
    editeur: "jsonb_settings" as const,
    schema: lecteur.schema,
    methodes: (["ORANGE_MONEY", "MOOV", "WAVE"] as const)
      .filter((provider) => lecteur.methodes[provider])
      .map((provider) => ({
        id: null,
        nom: provider,
        numero: lecteur.wallets[provider] ?? null,
        instructions: null,
        active: true,
        ordre: provider === "ORANGE_MONEY" ? 0 : provider === "WAVE" ? 1 : 2,
      })),
    secrets: {
      moov: lecteur.wallets.MOOV ?? null,
      wave: lecteur.wallets.WAVE ?? null,
      orange: lecteur.wallets.ORANGE_MONEY ?? null,
    },
  };
}

export async function GET(request: Request, { params }: { params: Promise<{ siteId: string }> }) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) {
    authorization.response.headers.set("cache-control", "no-store, private");
    return authorization.response;
  }
  const { siteId } = await params;
  if (!siteId) {
    return NextResponse.json({ error: "Magasin requis." }, { status: 400, headers: ENTETES });
  }
  const admin = getAdminClient();
  try {
    const tenant = await identifierTenant(admin, siteId);
    const lecteur = await lireMoyensPaiement(admin, tenant.id);
    return NextResponse.json({
      tenant,
      config: formaterLecteur(lecteur),
    }, { headers: ENTETES });
  } catch (err) {
    console.error("[mgs-paiements] Lecture impossible.", err);
    return NextResponse.json({ error: "Les moyens de paiement sont momentanément indisponibles." }, { status: 503, headers: ENTETES });
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ siteId: string }> }) {
  const refus = verifierOrigineMutation(request);
  if (refus) {
    return NextResponse.json({ error: "Origine refusée." }, { status: 403, headers: ENTETES });
  }
  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) {
    authorization.response.headers.set("cache-control", "no-store, private");
    return authorization.response;
  }
  const { siteId } = await params;
  if (!siteId) {
    return NextResponse.json({ error: "Magasin requis." }, { status: 400, headers: ENTETES });
  }
  const admin = getAdminClient();
  try {
    const tenant = await identifierTenant(admin, siteId);
    const brut = await request.json().catch(() => null);
    const parsedTable = corpsTableSchema.safeParse(brut);
    const parsedJsonb = corpsJsonbSchema.safeParse(brut);

    if (parsedTable.success) {
      methodeUnique(parsedTable.data);
      await ecrireMoyensPaiementTable(admin, tenant.id, parsedTable.data.methodes);
      await journaliserAction(admin, authorization.email, {
        action: "site_paiements_mis_a_jour",
        cible: "tenant_paiements",
        cible_id: tenant.id,
        detail: { editeur: "table", nb_methodes: parsedTable.data.methodes.length },
      });
      const lecteur = await lireMoyensPaiement(admin, tenant.id);
      return NextResponse.json({ tenant, config: formaterLecteur(lecteur) }, { headers: ENTETES });
    }

    if (parsedJsonb.success) {
      await ecrireMoyensPaiementJsonb(
        admin,
        tenant.id,
        parsedJsonb.data.methodes,
        parsedJsonb.data.wallets,
      );
      await journaliserAction(admin, authorization.email, {
        action: "site_paiements_mis_a_jour",
        cible: "tenant_paiements",
        cible_id: tenant.id,
        detail: { editeur: "jsonb_settings" },
      });
      const lecteur = await lireMoyensPaiement(admin, tenant.id);
      return NextResponse.json({ tenant, config: formaterLecteur(lecteur) }, { headers: ENTETES });
    }

    return NextResponse.json({ error: "Corps de requête invalide (table ou jsonb_settings)." }, { status: 400, headers: ENTETES });
  } catch (err: unknown) {
    if (err instanceof Error && err.message.startsWith("Doublon")) {
      return NextResponse.json({ error: err.message }, { status: 400, headers: ENTETES });
    }
    console.error("[mgs-paiements] Écriture impossible.", err);
    return NextResponse.json({ error: "Les moyens de paiement n’ont pas pu être enregistrés." }, { status: 503, headers: ENTETES });
  }
}

function methodeUnique(data: z.infer<typeof corpsTableSchema>) {
  const seen = new Set<string>();
  for (const m of data.methodes) {
    const key = m.nom.trim().toLowerCase();
    if (seen.has(key)) {
      throw new Error(`Doublon: un moyen « ${m.nom} » est défini deux fois.`);
    }
    seen.add(key);
  }
}
