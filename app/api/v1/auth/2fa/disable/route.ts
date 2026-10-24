import { NextResponse } from "next/server";

import { authenticateSite } from "@/lib/site-auth";
import { desactiver2FA } from "@/lib/auth/two-factor";

/**
 * Désactive le 2FA pour l'utilisateur connecté.
 */
export async function POST(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { supabase, siteId } = auth;

  const { ok, erreur } = await desactiver2FA(supabase, siteId);
  if (!ok) {
    return NextResponse.json({ error: erreur ?? "Impossible de désactiver le 2FA." }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    message: "L'authentification à deux facteurs est désactivée.",
  });
}

/**
 * Retourne l'état actuel du 2FA (activé ou non).
 */
export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { supabase, siteId } = auth;

  const { data } = await supabase
    .from("users_2fa")
    .select("actif")
    .eq("utilisateur_id", siteId)
    .maybeSingle();

  return NextResponse.json({
    actif: data?.actif === true,
  });
}