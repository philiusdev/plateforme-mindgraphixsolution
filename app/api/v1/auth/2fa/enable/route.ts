import { NextResponse } from "next/server";

import { authenticateSite } from "@/lib/site-auth";
import { preparerActivation2FA } from "@/lib/auth/two-factor";

/**
 * Active la préparation du 2FA pour l'utilisateur connecté.
 *
 * Génère un secret TOTP et retourne l'URI QR code à scanner.
 * Le 2FA n'est pas encore activé : l'utilisateur doit appeler `/verify`
 * avec un code valide pour l'activer définitivement.
 */
export async function POST(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { supabase, siteId } = auth;

  // Récupérer l'email de l'utilisateur depuis la session/profil
  const { data: profil } = await supabase
    .from("profiles")
    .select("email")
    .eq("id", siteId)
    .maybeSingle();

  const email = profil?.email || `site-${siteId}@mgs.local`;

  const { secret, qrCodeUri, erreur } = await preparerActivation2FA(supabase, siteId, email);

  if (erreur) {
    return NextResponse.json({ error: erreur }, { status: 500 });
  }

  // Ne jamais renvoyer le secret en clair dans la réponse finale,
  // seul le QR code URI doit être affiché à l'utilisateur.
  return NextResponse.json({
    qrCodeUri,
    message: "Scannez le QR code avec votre application d'authentification, puis vérifiez avec un code.",
  });
}