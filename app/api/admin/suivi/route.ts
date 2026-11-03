import { NextResponse } from "next/server";
import { z } from "zod";

import { exigerCodePersonnel } from "@/lib/admin-step-up-http";
import { journaliserAction } from "@/lib/admin-journal";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const TYPES_DOSSIER = [
  "lead", "ticket", "site", "tenant", "member", "announcement",
  "agency_request", "quote", "contract", "agency_invoice",
  "billing_invoice", "subscription", "offer",
] as const;
const statutSchema = z.enum(["a_faire", "en_cours", "termine"]);
const cleSchema = z.string().trim().min(1).max(180);

const lectureSchema = z.object({
  type: z.enum(TYPES_DOSSIER),
  ids: z.array(cleSchema).min(1).max(100),
});

const ecritureSchema = z.object({
  type: z.enum(TYPES_DOSSIER),
  id: cleSchema,
  statut: statutSchema,
});

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "dossier_tracking.view");
  if ("response" in authorization) return authorization.response;

  const url = new URL(request.url);
  const parsed = lectureSchema.safeParse({
    type: url.searchParams.get("type"),
    ids: url.searchParams.getAll("id"),
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Liste de dossiers invalide." }, { status: 400 });
  }

  const { data, error } = await getAdminClient()
    .from("admin_dossier_suivi")
    .select("cle_dossier,statut")
    .eq("type_dossier", parsed.data.type)
    .in("cle_dossier", [...new Set(parsed.data.ids)]);
  if (error) {
    console.error("[mgs-admin] États de suivi illisibles.", error.message);
    return NextResponse.json({ error: "Les états de suivi sont momentanément indisponibles." }, { status: 503 });
  }

  return NextResponse.json({ etats: data ?? [] });
}

export async function PUT(request: Request) {
  const authorization = await requirePlatformPermission(request, "dossier_tracking.manage");
  if ("response" in authorization) return authorization.response;

  const confirmation = await exigerCodePersonnel(request, authorization.email);
  if (confirmation) return confirmation;

  const parsed = ecritureSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "État de suivi invalide." }, { status: 400 });
  }

  const { type, id, statut } = parsed.data;
  const supabase = getAdminClient();
  const { data: avant, error: erreurLecture } = await supabase
    .from("admin_dossier_suivi")
    .select("statut")
    .eq("type_dossier", type)
    .eq("cle_dossier", id)
    .maybeSingle();
  if (erreurLecture) {
    console.error("[mgs-admin] État de suivi illisible avant modification.", erreurLecture.message);
    return NextResponse.json({ error: "L’état de suivi n’a pas pu être vérifié." }, { status: 503 });
  }

  const { data, error } = await supabase
    .from("admin_dossier_suivi")
    .upsert({
      type_dossier: type,
      cle_dossier: id,
      statut,
      modifie_par: authorization.email,
      updated_at: new Date().toISOString(),
    }, { onConflict: "type_dossier,cle_dossier" })
    .select("cle_dossier,statut")
    .single();
  if (error || !data) {
    console.error("[mgs-admin] État de suivi non enregistré.", error?.message ?? "Réponse vide.");
    return NextResponse.json({ error: "L’état de suivi n’a pas été enregistré." }, { status: 503 });
  }

  if (avant?.statut !== statut) {
    await journaliserAction(supabase, authorization.email, {
      action: "etat_suivi_modifie",
      cible: type,
      cible_id: id,
      avant: { statut: avant?.statut ?? null },
      apres: { statut },
      detail: null,
    });
  }

  return NextResponse.json({ etat: data });
}
