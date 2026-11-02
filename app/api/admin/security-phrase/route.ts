import { NextResponse } from "next/server";
import { z } from "zod";

import { reauthentificationRecente } from "@/lib/admin-step-up";
import {
  ADMIN_PROPRIETAIRE_EMAIL,
  hacherPhraseSecurite,
  phraseSecuriteValide,
} from "@/lib/admin-security-phrase";
import { journaliserAction } from "@/lib/admin-journal";
import {
  exigerReauthentification,
  reponseReauthentificationRequise,
} from "@/lib/admin-step-up-http";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const schema = z.object({ phrase: z.string().max(512) });

function reponseErreur(error: string, status: number) {
  return NextResponse.json({ error }, {
    status,
    headers: { "cache-control": "no-store, private" },
  });
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  let admin: ReturnType<typeof getAdminClient>;
  try {
    admin = getAdminClient();
  } catch {
    return reponseErreur("Le stockage de sécurité n’est pas disponible.", 503);
  }
  const adresse = authorization.email.trim().toLowerCase();
  const emails = adresse === ADMIN_PROPRIETAIRE_EMAIL
    ? [adresse]
    : [adresse, ADMIN_PROPRIETAIRE_EMAIL];
  const { data, error } = await admin
    .from("admin_security_phrases")
    .select("admin_email,credential_version")
    .in("admin_email", emails)
    .eq("credential_version", 2);
  if (error) {
    console.error("[mgs-admin-step-up] Lecture du statut du code impossible.", error.code);
    return reponseErreur("Le statut du code de sécurité est indisponible.", 503);
  }
  const personnelConfigure = (data ?? []).some((ligne) => ligne.admin_email === adresse);
  const codeMaitreDisponible = (data ?? []).some((ligne) => ligne.admin_email === ADMIN_PROPRIETAIRE_EMAIL);
  return NextResponse.json({
    configured: personnelConfigure || codeMaitreDisponible,
    personalConfigured: personnelConfigure,
    masterAvailable: codeMaitreDisponible,
    ownerAccount: adresse === ADMIN_PROPRIETAIRE_EMAIL,
  }, {
    headers: { "cache-control": "no-store, private" },
  });
}

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;
  if (!reauthentificationRecente(request, authorization.email)) {
    return reponseReauthentificationRequise();
  }

  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success || !phraseSecuriteValide(body.data.phrase)) {
    return reponseErreur("Le code doit contenir exactement 8 caractères sans espace.", 400);
  }

  let empreinte: Awaited<ReturnType<typeof hacherPhraseSecurite>>;
  try {
    empreinte = await hacherPhraseSecurite(body.data.phrase);
  } catch (error) {
    console.error("[mgs-admin-step-up] Création de la phrase impossible.", error);
    return reponseErreur("Le code de sécurité n’a pas pu être enregistré.", 503);
  }

  let admin: ReturnType<typeof getAdminClient>;
  try {
    admin = getAdminClient();
  } catch {
    return reponseErreur("Le stockage de sécurité n’est pas disponible.", 503);
  }
  const valeursCode = {
    admin_email: authorization.email,
    salt: empreinte.salt,
    phrase_hash: empreinte.hash,
    credential_version: 2,
    failed_attempts: 0,
    failure_window_started_at: null,
    locked_until: null,
    updated_at: new Date().toISOString(),
  };
  const { data: ancienCode, error: erreurMiseAJour } = await admin
    .from("admin_security_phrases")
    .update(valeursCode)
    .eq("admin_email", authorization.email)
    .eq("credential_version", 1)
    .select("admin_email")
    .maybeSingle();
  if (erreurMiseAJour) {
    console.error("[mgs-admin-step-up] Remplacement du code impossible.", erreurMiseAJour.code);
    return reponseErreur("Le code de sécurité n’a pas pu être enregistré.", 503);
  }
  if (!ancienCode) {
    const { error } = await admin.from("admin_security_phrases").insert(valeursCode);
    if (error?.code === "23505") {
      return reponseErreur("Un code de sécurité est déjà enregistré pour ce compte.", 409);
    }
    if (error) {
      console.error("[mgs-admin-step-up] Enregistrement du code impossible.", error.code);
      return reponseErreur("Le code de sécurité n’a pas pu être enregistré.", 503);
    }
  }

  await journaliserAction(admin, authorization.email, {
    action: "phrase_securite_configuree",
    cible: "platform_admins",
    cible_id: authorization.email,
    apres: { code_securite_configure: true },
  });

  return NextResponse.json({ ok: true }, {
    status: 201,
    headers: { "cache-control": "no-store, private" },
  });
}

export async function PATCH(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success || !phraseSecuriteValide(body.data.phrase)) {
    return reponseErreur("Le code doit contenir exactement 8 caractères sans espace.", 400);
  }

  let empreinte: Awaited<ReturnType<typeof hacherPhraseSecurite>>;
  try {
    empreinte = await hacherPhraseSecurite(body.data.phrase);
  } catch (error) {
    console.error("[mgs-admin-step-up] Modification de la phrase impossible.", error);
    return reponseErreur("Le code de sécurité n’a pas pu être modifié.", 503);
  }

  let admin: ReturnType<typeof getAdminClient>;
  try {
    admin = getAdminClient();
  } catch {
    return reponseErreur("Le stockage de sécurité n’est pas disponible.", 503);
  }
  const { data, error } = await admin
    .from("admin_security_phrases")
    .update({
      salt: empreinte.salt,
      phrase_hash: empreinte.hash,
      credential_version: 2,
      failed_attempts: 0,
      failure_window_started_at: null,
      locked_until: null,
      updated_at: new Date().toISOString(),
    })
    .eq("admin_email", authorization.email)
    .select("admin_email")
    .maybeSingle();
  if (error) {
    console.error("[mgs-admin-step-up] Modification du code impossible.", error.code);
    return reponseErreur("Le code de sécurité n’a pas pu être modifié.", 503);
  }
  if (!data) return reponseErreur("Aucun code de sécurité n’est enregistré pour ce compte.", 404);

  await journaliserAction(admin, authorization.email, {
    action: "phrase_securite_modifiee",
    cible: "platform_admins",
    cible_id: authorization.email,
    apres: { code_securite_configure: true },
  });

  return NextResponse.json({ ok: true }, {
    headers: { "cache-control": "no-store, private" },
  });
}

export async function PUT(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;
  if (!reauthentificationRecente(request, authorization.email)) {
    return reponseReauthentificationRequise();
  }

  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success || !phraseSecuriteValide(body.data.phrase)) {
    return reponseErreur("Le code doit contenir exactement 8 caractères sans espace.", 400);
  }

  let empreinte: Awaited<ReturnType<typeof hacherPhraseSecurite>>;
  try {
    empreinte = await hacherPhraseSecurite(body.data.phrase);
  } catch (error) {
    console.error("[mgs-admin-step-up] Réinitialisation de la phrase impossible.", error);
    return reponseErreur("Le code de sécurité n’a pas pu être réinitialisé.", 503);
  }

  let admin: ReturnType<typeof getAdminClient>;
  try {
    admin = getAdminClient();
  } catch {
    return reponseErreur("Le stockage de sécurité n’est pas disponible.", 503);
  }

  const { data, error } = await admin
    .from("admin_security_phrases")
    .update({
      salt: empreinte.salt,
      phrase_hash: empreinte.hash,
      credential_version: 2,
      failed_attempts: 0,
      failure_window_started_at: null,
      locked_until: null,
      updated_at: new Date().toISOString(),
    })
    .eq("admin_email", authorization.email)
    .select("admin_email")
    .maybeSingle();
  if (error) {
    console.error("[mgs-admin-step-up] Réinitialisation du code impossible.", error.code);
    return reponseErreur("Le code de sécurité n’a pas pu être réinitialisé.", 503);
  }
  if (!data) return reponseErreur("Aucun code de sécurité n’est enregistré pour ce compte.", 404);

  await journaliserAction(admin, authorization.email, {
    action: "phrase_securite_reinitialisee",
    cible: "platform_admins",
    cible_id: authorization.email,
    apres: { code_securite_configure: true },
    detail: { verification: "code_email" },
  });

  return NextResponse.json({ ok: true }, {
    headers: { "cache-control": "no-store, private" },
  });
}
