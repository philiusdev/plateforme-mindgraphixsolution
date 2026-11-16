import { NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";
import { verifierLimiteAdmin, PROFIL_STRICT } from "@/lib/rate-limit-admin-http";
import { verifierEtActiver2FA } from "@/lib/auth/two-factor";

const schema = z.object({
  code: z.string().length(6, "Le code doit faire 6 chiffres.").regex(/^\d{6}$/, "Code invalide."),
});

/**
 * Vérifie un code TOTP et active définitivement le 2FA.
 *
 * Body: { code: "123456" }
 */
export async function POST(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { supabase, siteId } = auth;
  // Un code TOTP fait six chiffres : sans compteur d'essais, un client
  // bavard couvre l'espace des codes. Limite stricte avec blocage
  // progressif, par site et par IP.
  const limite = verifierLimiteAdmin(PROFIL_STRICT, "v1-2fa-verification", request, `site:${siteId}`);
  if (limite) return limite;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Code invalide.", champs: parsed.error.issues }, { status: 400 });
  }

  const { valide, erreur } = await verifierEtActiver2FA(supabase, siteId, parsed.data.code);

  if (!valide) {
    return NextResponse.json({ error: erreur ?? "Échec de la vérification." }, { status: 400 });
  }

  return NextResponse.json({
    ok: true,
    message: "L'authentification à deux facteurs est activée.",
  });
}