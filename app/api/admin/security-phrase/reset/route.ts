import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerCodePersonnel } from "@/lib/admin-step-up-http";
import {
  hacherPhraseSecurite,
  phraseSecuriteValide,
} from "@/lib/admin-security-phrase";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const schema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  phrase: z.string().max(512),
});

function reponseErreur(error: string, status: number) {
  return NextResponse.json({ error }, {
    status,
    headers: { "cache-control": "no-store, private" },
  });
}

export async function POST(request: Request) {
  const autorisation = await requirePlatformPermission(request, "platform_admins.manage");
  if ("response" in autorisation) return autorisation.response;

  const confirmation = await exigerCodePersonnel(request, autorisation.email);
  if (confirmation) return confirmation;

  const corps = schema.safeParse(await request.json().catch(() => null));
  if (!corps.success || !phraseSecuriteValide(corps.data.phrase)) {
    return reponseErreur("Le nouveau code doit contenir exactement 8 caractères sans espace.", 400);
  }
  if (corps.data.email === autorisation.email) {
    return reponseErreur("Un autre administrateur doit réinitialiser ce code.", 409);
  }

  let admin: ReturnType<typeof getAdminClient>;
  try {
    admin = getAdminClient();
  } catch {
    return reponseErreur("Le stockage de sécurité est indisponible.", 503);
  }

  const { data: cible, error: erreurCible } = await admin
    .from("platform_admins")
    .select("email")
    .eq("email", corps.data.email)
    .maybeSingle();
  if (erreurCible) {
    console.error("[mgs-admin-security] Lecture du compte cible impossible.", erreurCible.code);
    return reponseErreur("Le registre des administrateurs est indisponible.", 503);
  }
  if (!cible) return reponseErreur("Ce compte n’est pas inscrit au registre.", 404);

  // Réinitialiser le code personnel d'un autre administrateur n'est
  // autorisé que si son compte est actuellement bloqué par les essais
  // répétés (blocage automatique). Changer le code sans blocage revient
  // à contourner la protection ; c'est refusé ici.
  const { data: verrou, error: erreurVerrouLecture } = await admin
    .from("admin_security_phrases")
    .select("failed_attempts, locked_until")
    .eq("admin_email", corps.data.email)
    .maybeSingle();
  if (erreurVerrouLecture) {
    console.error("[mgs-admin-security] Lecture de l’état de blocage impossible.", erreurVerrouLecture.code);
    return reponseErreur("L’état de blocage du compte cible est indisponible.", 503);
  }
  // Bloqué si atteinte du seuil d'essais OU verrou actif.
  const estBloque = verrou !== null && (
    (typeof verrou.locked_until === "string" && Date.parse(verrou.locked_until) > Date.now())
    || (verrou.failed_attempts ?? 0) >= 5
  );
  if (!estBloque) {
    return reponseErreur(
      "Ce compte n’est pas bloqué par des essais répétés. Seul un administrateur bloqué par la limite d’essais peut faire remplacer son code par un autre administrateur.",
      403,
    );
  }

  let empreinte: Awaited<ReturnType<typeof hacherPhraseSecurite>>;
  try {
    empreinte = await hacherPhraseSecurite(corps.data.phrase);
  } catch (error) {
    console.error("[mgs-admin-security] Création du code de remplacement impossible.", error);
    return reponseErreur("Le nouveau code n’a pas pu être préparé.", 503);
  }

  const { error: erreurCode } = await admin
    .from("admin_security_phrases")
    .upsert({
      admin_email: corps.data.email,
      salt: empreinte.salt,
      phrase_hash: empreinte.hash,
      credential_version: 2,
      failed_attempts: 0,
      failure_window_started_at: null,
      locked_until: null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "admin_email" });
  if (erreurCode) {
    console.error("[mgs-admin-security] Enregistrement du code de remplacement impossible.", erreurCode.code);
    return reponseErreur("Le nouveau code n’a pas pu être enregistré.", 503);
  }

  const { data: debloque, error: erreurDeblocage } = await admin.rpc("deverrouiller_compte_admin", {
    p_email: corps.data.email,
    p_acteur_email: autorisation.email,
  });
  if (erreurDeblocage) {
    console.error("[mgs-admin-security] Le code a été enregistré, mais le déblocage doit être vérifié.", erreurDeblocage.code);
    return reponseErreur("Le code a été remplacé, mais le déblocage n’a pas pu être confirmé. Réessayez ou vérifiez le registre.", 503);
  }
  if (debloque !== true) {
    const { error: erreurTentatives } = await admin.rpc("reinitialiser_echecs_code_securite_admin", {
      p_email: corps.data.email,
    });
    if (erreurTentatives) {
      console.error("[mgs-admin-security] Réinitialisation des tentatives impossible.", erreurTentatives.code);
      return reponseErreur("Le code a été remplacé, mais l’état des tentatives doit être vérifié.", 503);
    }
  }

  await journaliserAction(admin, autorisation.email, {
    action: "phrase_securite_reinitialisee_par_administrateur",
    cible: "platform_admins",
    cible_id: corps.data.email,
    apres: { code_securite_configure: true, acces_deverrouille: debloque === true },
  });

  return NextResponse.json({ ok: true, unlocked: debloque === true }, {
    headers: { "cache-control": "no-store, private" },
  });
}
