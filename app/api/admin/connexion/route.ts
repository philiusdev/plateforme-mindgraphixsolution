import { NextResponse } from "next/server";
import { z } from "zod";

import { reponseOrigineRefusee, verifierOrigineMutation } from "@/lib/admin-origines";
import { appelMgs, entetesRelayes } from "@/lib/mgs-api/server";

const schema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
});

/**
 * Demande d'un lien magique a usage unique pour l'administrateur.
 *
 * La route ne parle plus a Supabase : elle relaie la demande a `mgs-vps`, qui
 * verifie l'appartenance au registre `platform_admins` et envoie le lien.
 * Une adresse inconnue recoit la meme reponse qu'une adresse connue, et aucun
 * compte n'est cree.
 */
export async function POST(request: Request) {
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) return reponseOrigineRefusee(origine.motif);

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Adresse email invalide." }, { status: 400 });
  }

  let reponse: Response;
  try {
    const entetes = entetesRelayes(request.headers);
    entetes.set("content-type", "application/json");
    reponse = await appelMgs("/v1/admin/connexion", {
      method: "POST",
      headers: entetes,
      body: JSON.stringify(parsed.data),
    });
  } catch {
    console.error("[mgs-admin] API de connexion indisponible.");
    return NextResponse.json(
      { error: "La connexion administrateur n’est pas disponible sur ce déploiement." },
      { status: 503 },
    );
  }

  const corps = (await reponse.json().catch(() => null)) as
    | { ok?: unknown; error?: { code?: unknown; message?: unknown } }
    | null;

  if (!reponse.ok) {
    const message = typeof corps?.error?.message === "string" && corps.error.message.trim()
      ? corps.error.message
      : "Le lien de connexion n’a pas pu être envoyé.";
    const code = typeof corps?.error?.code === "string" ? corps.error.code : undefined;
    return NextResponse.json(
      { error: message, ...(code ? { code } : {}) },
      { status: reponse.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (corps?.ok !== true) {
    return NextResponse.json(
      { error: "Le service de connexion a renvoyé une réponse inattendue." },
      { status: 503 },
    );
  }

  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
