import { NextResponse } from "next/server";
import { z } from "zod";

import { reponseOrigineRefusee, verifierOrigineMutation } from "@/lib/admin-origines";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { appelMgs, entetesRelayes } from "@/lib/mgs-api/server";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Reinitialisation du second facteur d'un AUTRE administrateur.
 *
 * La console resout l'adresse en identifiant de compte, puis relaie a
 * `mgs-vps` qui tient les quatre verrous : permission `platform_admins.manage`,
 * refus de soi-meme, code personnel de l'acteur et journalisation. Le secret
 * TOTP et les codes de secours sont detruits, les sessions du compte revoquees.
 *
 * Aucun secret n'est lu ni renvoye par la console ; elle ne fait que traduire
 * l'adresse de l'ecran en identifiant d'API.
 */

const ENTETES = { "cache-control": "no-store, private" } as const;

const schema = z
  .object({
    email: z
      .string({ error: "Adresse invalide." })
      .trim()
      .toLowerCase()
      .email({ error: "Adresse e-mail invalide." })
      .max(254, "Adresse e-mail trop longue."),
    raison: z
      .string({ error: "La raison est requise." })
      .trim()
      .min(20, "La raison doit comporter au moins 20 caractères.")
      .max(500, "La raison doit comporter au plus 500 caractères."),
  })
  .strict();

function messageErreur(corps: unknown): string {
  if (corps && typeof corps === "object" && "error" in corps) {
    const erreur = (corps as { error?: unknown }).error;
    if (typeof erreur === "string" && erreur.trim()) return erreur;
    if (erreur && typeof erreur === "object") {
      const message = (erreur as { message?: unknown }).message;
      if (typeof message === "string" && message.trim()) return message;
    }
  }
  return "Le registre des administrateurs est momentanément indisponible.";
}

export async function POST(request: Request) {
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) return reponseOrigineRefusee(origine.motif);

  const authorization = await requirePlatformPermission(request, "platform_admins.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Demande invalide." },
      { status: 400, headers: ENTETES },
    );
  }

  let liste: Response;
  try {
    liste = await appelMgs("/v1/admin/platform-admins", {
      headers: entetesRelayes(request.headers),
    });
  } catch {
    return NextResponse.json(
      { error: "Le registre des administrateurs est momentanément indisponible." },
      { status: 503, headers: ENTETES },
    );
  }
  if (!liste.ok) {
    return NextResponse.json(
      { error: messageErreur(await liste.json().catch(() => null)) },
      { status: liste.status, headers: ENTETES },
    );
  }

  const lignes = await liste.json().catch(() => null);
  if (!Array.isArray(lignes)) {
    return NextResponse.json(
      { error: "Le registre des administrateurs a renvoyé une réponse illisible." },
      { status: 503, headers: ENTETES },
    );
  }

  const cible = lignes.find(
    (ligne) =>
      ligne &&
      typeof ligne === "object" &&
      typeof (ligne as { email?: unknown }).email === "string" &&
      ((ligne as { email: string }).email.trim().toLowerCase() === parsed.data.email),
  ) as { userId?: unknown; email?: unknown } | undefined;

  if (!cible || typeof cible.userId !== "string" || !cible.userId) {
    return NextResponse.json(
      { error: "Cette adresse n’est pas au registre." },
      { status: 404, headers: ENTETES },
    );
  }

  return proxyAdmin(request, {
    chemin: `/v1/admin/platform-admins/${encodeURIComponent(cible.userId)}/two-factor/reset`,
    method: "POST",
    body: JSON.stringify({ raison: parsed.data.raison }),
  });
}
