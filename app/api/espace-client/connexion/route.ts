import { NextResponse } from "next/server";
import { z } from "zod";

import { reponseOrigineRefusee, verifierOrigineMutation } from "@/lib/admin-origines";
import { appelMgs, entetesRelayes } from "@/lib/mgs-api/server";

const schema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
});

/**
 * Demande d'un lien de connexion pour un compte client de la famille MGS.
 *
 * Relais de `POST /v1/auth/lien` de mgs-vps en mode « connexion » (aucun
 * compte cree), avec un retour sur l'origine de cette console :
 * `/connexion/termine`. Une adresse inconnue recoit la meme reponse
 * qu'une adresse connue cote mgs, et l'ecran affiche le meme message
 * d'envoi dans les deux cas : le formulaire ne devient pas un annuaire
 * des comptes. Les statuts mgs (503 fournisseur absent, 429, 502) sont
 * conserves tels quels.
 */
export async function POST(request: Request) {
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) return reponseOrigineRefusee(origine.motif);

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Adresse email invalide." },
      { status: 400, headers: { "Cache-Control": "no-store, private" } },
    );
  }

  const callbackURL = `${new URL(request.url).origin}/connexion/termine`;

  let reponse: Response;
  try {
    const entetes = entetesRelayes(request.headers);
    entetes.set("content-type", "application/json");
    reponse = await appelMgs("/v1/auth/lien", {
      method: "POST",
      headers: entetes,
      body: JSON.stringify({
        email: parsed.data.email,
        mode: "connexion",
        callbackURL,
      }),
    });
  } catch {
    return NextResponse.json(
      { error: "La connexion n’est pas disponible pour le moment. Réessayez dans un instant." },
      { status: 503, headers: { "Cache-Control": "no-store, private" } },
    );
  }

  const corps = (await reponse.json().catch(() => null)) as
    | { envoye?: unknown; error?: { code?: unknown; message?: unknown } }
    | null;

  if (!reponse.ok) {
    const message =
      typeof corps?.error?.message === "string" && corps.error.message.trim()
        ? corps.error.message
        : "Le lien de connexion n’a pas pu être envoyé.";
    const code = typeof corps?.error?.code === "string" ? corps.error.code : undefined;
    return NextResponse.json(
      { error: message, ...(code ? { code } : {}) },
      { status: reponse.status, headers: { "Cache-Control": "no-store, private" } },
    );
  }

  return NextResponse.json(
    { ok: true, envoye: true },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}
