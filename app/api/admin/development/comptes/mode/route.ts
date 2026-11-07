import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { lireJsonRequeteLimite, verifierLimiteFournisseur } from "@/lib/admin-provider-rate-limit";
import { lireModeComptes } from "@/lib/comptes-fournisseurs";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Mode de publication de la plateforme : comptes individuels des
 * administrateurs, ou un compte GitHub et un compte Vercel uniques pour toutes
 * les publications et tous les deploiements (voir `lireModeComptes()`).
 *
 * Changer de mode desactive ou reactive les comptes de tous les autres
 * administrateurs : la decision est reservee a `platform_admins.manage`, avec
 * confirmation renforcee. Un compte designe doit exister et etre du bon
 * fournisseur ; sans compte designe, ce sont les jetons serveur de la
 * plateforme (MGS_GITHUB_TOKEN, MGS_VERCEL_TOKEN).
 */

const ENTETES = { "Cache-Control": "no-store, private" };
const TAILLE_CORPS_MAX = 8 * 1024;

const modeSchema = z.object({
  mode: z.enum(["individuel", "unique"]),
  compte_github_id: z.string().uuid().nullable().optional(),
  compte_vercel_id: z.string().uuid().nullable().optional(),
}).strict();

export async function PUT(request: Request) {
  const authorization = await requirePlatformPermission(request, "platform_admins.manage");
  if ("response" in authorization) return authorization.response;
  const corps = await lireJsonRequeteLimite(request, TAILLE_CORPS_MAX);
  if (corps.tropVolumineux) {
    return NextResponse.json({ error: "La requête dépasse la taille maximale autorisée." }, { status: 413, headers: ENTETES });
  }
  const parsed = modeSchema.safeParse(corps.data);
  if (!parsed.success) {
    return NextResponse.json({ error: "Mode de publication invalide." }, { status: 400, headers: ENTETES });
  }
  const unique = parsed.data.mode === "unique";
  const githubId = unique ? parsed.data.compte_github_id ?? null : null;
  const vercelId = unique ? parsed.data.compte_vercel_id ?? null : null;
  if (vercelId && !githubId) {
    return NextResponse.json(
      { error: "Désignez aussi un compte GitHub : un projet Vercel personnel ne voit pas les dépôts de la plateforme." },
      { status: 400, headers: ENTETES },
    );
  }
  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;
  const limite = await verifierLimiteFournisseur(
    "provider_account_mutation",
    request,
    authorization.email,
  );
  if (limite) return limite;

  const admin = getAdminClient();
  const ids = [githubId, vercelId].filter((id): id is string => Boolean(id));
  if (ids.length) {
    const { data, error } = await admin.from("admin_provider_accounts").select("id,provider").in("id", ids);
    if (error) {
      return NextResponse.json({ error: "Les comptes désignés ne peuvent pas être vérifiés." }, { status: 503, headers: ENTETES });
    }
    const fournisseur = (id: string | null) => data?.find((ligne) => ligne.id === id)?.provider;
    if ((githubId && fournisseur(githubId) !== "github") || (vercelId && fournisseur(vercelId) !== "vercel")) {
      return NextResponse.json({ error: "Un compte désigné est introuvable ou du mauvais fournisseur." }, { status: 400, headers: ENTETES });
    }
  }

  let avant;
  try {
    avant = await lireModeComptes();
  } catch {
    return NextResponse.json({ error: "Le mode actuel est illisible." }, { status: 503, headers: ENTETES });
  }
  const { data: apres, error } = await admin
    .from("admin_provider_mode")
    .upsert({
      id: true,
      mode: parsed.data.mode,
      compte_github_id: githubId,
      compte_vercel_id: vercelId,
      updated_by: authorization.email,
      updated_at: new Date().toISOString(),
    }, { onConflict: "id" })
    .select("mode,compte_github_id,compte_vercel_id,updated_by,updated_at")
    .single();
  if (error || !apres) {
    console.error("[mgs-comptes-mode] Enregistrement impossible.", error?.code);
    return NextResponse.json(
      { error: error?.code === "42P01" ? "La migration 202611070001 n’est pas encore appliquée." : "Le mode n’a pas pu être enregistré." },
      { status: 503, headers: ENTETES },
    );
  }
  await journaliserAction(admin, authorization.email, {
    action: unique ? "mode_compte_unique_active" : "mode_comptes_individuels_active",
    cible: "admin_provider_mode",
    cible_id: null,
    avant,
    apres,
  });
  return NextResponse.json({ mode: apres }, { headers: ENTETES });
}
