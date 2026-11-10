import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import { exigerCodePersonnel } from "@/lib/admin-step-up-http";
import {
  cookieReauthentificationDureeSecondes,
  cookieReauthentificationNom,
  valeurCookieReauthentification,
} from "@/lib/admin-step-up";
import {
  consommerLimiteConnexion,
  reinitialiserLimiteConnexion,
  reponseLimiteConnexion,
  reponseLimiteConnexionIndisponible,
} from "@/lib/admin-rate-limit";
import { journaliserAction } from "@/lib/admin-journal";
import { genererSecretTOTP, genererURITOTP, verifierCodeTOTP } from "@/lib/auth/totp";
import { chiffrerSecretTOTP, dechiffrerSecretTOTP } from "@/lib/admin-totp";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("enroll") }),
  z.object({
    action: z.literal("verify"),
    code: z.string().regex(/^\d{6}$/, "Saisissez les six chiffres de l’application."),
  }),
]);

function reponsePrivee(corps: unknown, status = 200) {
  return NextResponse.json(corps, {
    status,
    headers: { "Cache-Control": "no-store, private" },
  });
}

async function lireIdentite(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return { response: authorization.response } as const;
  return { authorization } as const;
}

export async function GET(request: Request) {
  const identite = await lireIdentite(request);
  if ("response" in identite) return identite.response;

  let admin: ReturnType<typeof getAdminClient>;
  try {
    admin = getAdminClient();
  } catch {
    return reponsePrivee({ error: "Le stockage de sécurité est indisponible." }, 503);
  }
  const { data, error } = await admin
    .from("admin_authenticators")
    .select("verified")
    .eq("admin_email", identite.authorization.email.trim().toLowerCase())
    .maybeSingle();
  if (error) {
    console.error("[mgs-admin-totp] Lecture du statut impossible.", error.code);
    return reponsePrivee({ error: "Le statut de l’authentificateur est indisponible." }, 503);
  }
  return reponsePrivee({
    configured: data?.verified === true,
    pending: Boolean(data && !data.verified),
  });
}

export async function POST(request: Request) {
  const identite = await lireIdentite(request);
  if ("response" in identite) return identite.response;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return reponsePrivee({ error: parsed.error.issues[0]?.message ?? "Demande invalide." }, 400);
  }

  const email = identite.authorization.email.trim().toLowerCase();
  let admin: ReturnType<typeof getAdminClient>;
  try {
    admin = getAdminClient();
  } catch {
    return reponsePrivee({ error: "Le stockage de sécurité est indisponible." }, 503);
  }
  const { data: existant, error: erreurLecture } = await admin
    .from("admin_authenticators")
    .select("secret_ciphertext,secret_iv,secret_tag,verified")
    .eq("admin_email", email)
    .maybeSingle();
  if (erreurLecture) {
    console.error("[mgs-admin-totp] Lecture du facteur impossible.", erreurLecture.code);
    return reponsePrivee({ error: "La configuration de sécurité est indisponible." }, 503);
  }

  if (parsed.data.action === "enroll") {
    const codePersonnel = await exigerCodePersonnel(request, email);
    if (codePersonnel) return codePersonnel;
    if (existant?.verified) {
      return reponsePrivee({ error: "Un authentificateur est déjà configuré pour ce compte." }, 409);
    }

    const secret = genererSecretTOTP();
    const chiffre = chiffrerSecretTOTP(secret);
    if (!chiffre) {
      return reponsePrivee({ error: "Le stockage chiffré de l’authentificateur est indisponible." }, 503);
    }

    const valeurs = {
      admin_email: email,
      secret_ciphertext: chiffre.ciphertext,
      secret_iv: chiffre.iv,
      secret_tag: chiffre.tag,
      verified: false,
      updated_at: new Date().toISOString(),
    };
    const mutation = existant
      ? await admin
          .from("admin_authenticators")
          .update(valeurs)
          .eq("admin_email", email)
          .eq("verified", false)
          .select("admin_email")
          .maybeSingle()
      : await admin
          .from("admin_authenticators")
          .insert(valeurs)
          .select("admin_email")
          .maybeSingle();
    if (mutation.error || !mutation.data) {
      console.error("[mgs-admin-totp] Enregistrement de la configuration impossible.", mutation.error?.code);
      return reponsePrivee({ error: "L’authentificateur n’a pas pu être préparé. Réessayez." }, 503);
    }

    return reponsePrivee({
      secret,
      uri: genererURITOTP(secret, email, "MindGraphix Solution"),
    }, 201);
  }

  const limite = await consommerLimiteConnexion("verification", request, email);
  if (limite === "indisponible") return reponseLimiteConnexionIndisponible();
  if (limite === "limitee") return reponseLimiteConnexion();

  if (!existant) {
    return reponsePrivee({ error: "Aucun authentificateur n’est en attente de vérification." }, 404);
  }
  const secret = dechiffrerSecretTOTP({
    ciphertext: existant.secret_ciphertext,
    iv: existant.secret_iv,
    tag: existant.secret_tag,
  });
  if (!secret) {
    console.error("[mgs-admin-totp] Déchiffrement du facteur impossible.");
    return reponsePrivee({ error: "La configuration de sécurité est illisible." }, 503);
  }
  if (!verifierCodeTOTP(secret, parsed.data.code)) {
    return reponsePrivee({ error: "Code d’authentification incorrect ou expiré." }, 403);
  }

  if (!existant.verified) {
    const { data: active, error } = await admin
      .from("admin_authenticators")
      .update({ verified: true, updated_at: new Date().toISOString() })
      .eq("admin_email", email)
      .eq("verified", false)
      .select("admin_email")
      .maybeSingle();
    if (error || !active) {
      console.error("[mgs-admin-totp] Activation du facteur impossible.", error?.code);
      return reponsePrivee({ error: "L’authentificateur n’a pas pu être activé." }, 503);
    }
    await journaliserAction(admin, email, {
      action: "authentificateur_totp_active",
      cible: "platform_admins",
      cible_id: email,
      apres: { authentificateur_configure: true },
    });
  }

  const valeurCookie = valeurCookieReauthentification(email);
  if (!valeurCookie) {
    return reponsePrivee({ error: "La confirmation sécurisée est indisponible." }, 503);
  }
  await reinitialiserLimiteConnexion("verification", email);

  const reponse = reponsePrivee({ ok: true, configured: true });
  reponse.cookies.set(cookieReauthentificationNom(), valeurCookie, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: cookieReauthentificationDureeSecondes(),
  });
  return reponse;
}
