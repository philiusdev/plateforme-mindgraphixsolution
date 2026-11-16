import { NextResponse } from "next/server";
import { z } from "zod";

import { verifierOrigineMutation, reponseOrigineRefusee } from "@/lib/admin-origines";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { journaliserAction } from "@/lib/admin-journal";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Reinitialisation du second facteur TOTP d'un AUTRE administrateur.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI UNE PORTE DEDIÉE POUR LE PROPRIETAIRE
 * ---------------------------------------------------------------------------
 * La perte du second facteur (cle serveur differente de celle de
 * l'enrolement, appareil egare) ne doit pas se conclure par une ecriture
 * SQL manuelle invisible. Cette route est le recours legitime, et elle tient
 * quatre verrous :
 *
 *   1. reservee au proprietaire : `platform_admins.manage` n'est detenue
 *      que par ce role, la garde la rejette donc pour tout autre role ;
 *   2. confirmation par le code personnel DU PROPRIETAIRE — jamais un TOTP,
 *      l'administrateur concerne l'a precisement perdu ;
 *   3. refus de se reinitialiser soi-meme : la sortie de secours du
 *      proprietaire, c'est un autre proprietaire, le SQL documente
 *      (docs/2FA-ADMIN.md), ou les codes de recuperation — jamais un appel
 *      a cette route ;
 *   4. journalisation systematique (`totp_reinitialise_par`) avec la raison
 *      fournie : aucun secret dans la trace, `avant`/`apres` decrivent
 *      l'etat de l'authentificateur uniquement.
 *
 * La suppression vise la ligne `admin_authenticators` du compte cible ET ses
 * codes de recuperation : une 2FA revoquee sans purger ses codes laisserait
 * une sortie de secours ouverte sur un facteur detruit. La cible doit etre
 * au registre des administrateurs — reinitialiser la 2FA d'un compte
 * inconnu n'a pas de sens.
 */

const ENTETES = { "Cache-Control": "no-store, private" };

const schema = z.object({
  email: z
    .string({ error: "Adresse invalide." })
    .trim()
    .toLowerCase()
    .email({ error: "Adresse e-mail invalide." })
    .max(320, "Adresse e-mail trop longue."),
  raison: z
    .string({ error: "La raison est requise." })
    .trim()
    .min(20, "La raison doit comporter au moins 20 caractères.")
    .max(500, "La raison doit comporter au plus 500 caractères."),
}).strict();

function reponse(message: string, status: number, code?: string) {
  return NextResponse.json(
    { error: message, ...(code ? { code } : {}) },
    { status, headers: ENTETES },
  );
}

export async function POST(request: Request) {
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) return reponseOrigineRefusee(origine.motif);

  // Reservee au proprietaire : platform_admins.manage n'est detenue par
  // aucun autre role (voir lib/permissions-administration.ts).
  const authorization = await requirePlatformPermission(request, "platform_admins.manage");
  if ("response" in authorization) return authorization.response;

  const brut = await request.text().catch(() => null);
  if (brut === null || brut.length > 8 * 1024) {
    return reponse("La requête est illisible.", 400);
  }
  let json: unknown;
  try {
    json = brut ? JSON.parse(brut) : null;
  } catch {
    return reponse("Le corps JSON est invalide.", 400);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    return reponse(parsed.error.issues[0]?.message ?? "Requête invalide.", 400);
  }
  const { email: cible, raison } = parsed.data;

  if (cible === authorization.email) {
    // Un proprietaire ne deconnecte pas sa propre porte sans recours :
    // il passe par ses codes de recuperation, ou par le protocole SQL
    // decrivant la procedure en base (docs/2FA-ADMIN.md).
    return reponse(
      "Vous ne pouvez pas réinitialiser votre propre double authentification ici. Utilisez vos codes de récupération, ou demandez l’intervention décrite dans docs/2FA-ADMIN.md.",
      403,
      "TOTP_REINITIALISATION_SOI_MEME",
    );
  }

  // Confirmation par le code personnel DU PROPRIETAIRE. Le second facteur
  // de l'administrateur concerne n'est jamais exige : il l'a perdu.
  const confirmation = await exigerReauthentification(request, authorization.email);
  if (confirmation) return confirmation;

  let admin: ReturnType<typeof getAdminClient>;
  try {
    admin = getAdminClient();
  } catch {
    return reponse("La réinitialisation est momentanément indisponible.", 503, "TOTP_REINITIALISATION_INDISPONIBLE");
  }

  const { data: cibleEnregistree, error: erreurCible } = await admin
    .from("platform_admins")
    .select("email")
    .eq("email", cible)
    .maybeSingle();
  if (erreurCible) {
    console.error("[mgs-admin-totp-reinit] Lecture du registre impossible.", erreurCible.code);
    return reponse("La réinitialisation est momentanément indisponible.", 503, "TOTP_REINITIALISATION_INDISPONIBLE");
  }
  if (!cibleEnregistree) {
    return reponse("Ce compte n’est pas administrateur de la plateforme.", 404, "TOTP_CIBLE_INCONNUE");
  }

  const { data: ligne, error: erreurLecture } = await admin
    .from("admin_authenticators")
    .select("verified,updated_at")
    .eq("admin_email", cible)
    .maybeSingle();
  if (erreurLecture) {
    console.error("[mgs-admin-totp-reinit] Lecture des authentificateurs impossible.", erreurLecture.code);
    await journaliserAction(admin, authorization.email, {
      action: "totp_reinitialise_par",
      cible: "admin_authenticators",
      cible_id: cible,
      avant: null,
      apres: null,
      detail: { raison, resultat: "echec", etape: "lecture" },
    });
    return reponse("La réinitialisation est momentanément indisponible.", 503, "TOTP_REINITIALISATION_INDISPONIBLE");
  }

  if (!ligne) {
    // Rien a reinitialiser : pas de suppression fictive, pas de succes invente.
    return reponse("Aucune double authentification enregistrée pour ce compte.", 404, "TOTP_INEXISTANT");
  }

  const { error: erreurSuppression } = await admin
    .from("admin_authenticators")
    .delete()
    .eq("admin_email", cible);
  if (erreurSuppression) {
    console.error("[mgs-admin-totp-reinit] Suppression des authentificateurs impossible.", erreurSuppression.code);
    await journaliserAction(admin, authorization.email, {
      action: "totp_reinitialise_par",
      cible: "admin_authenticators",
      cible_id: cible,
      avant: { verified: Boolean(ligne.verified) },
      apres: null,
      detail: { raison, resultat: "echec", etape: "suppression" },
    });
    return reponse("La réinitialisation est momentanément indisponible.", 503, "TOTP_REINITIALISATION_INDISPONIBLE");
  }

  // La 2FA detruite : ses codes de secours ne servent plus a rien. Si la
  // purge echoue, la suppression est faite quand meme et le journal le dit.
  let recuperationPurgee = true;
  try {
    const { error: erreurPurge } = await admin
      .from("admin_recovery_codes")
      .delete()
      .eq("admin_email", cible);
    if (erreurPurge) {
      console.error("[mgs-admin-totp-reinit] Purge des codes de recuperation impossible.", erreurPurge.code);
      recuperationPurgee = false;
    }
  } catch {
    console.error("[mgs-admin-totp-reinit] Purge des codes de recuperation impossible.");
    recuperationPurgee = false;
  }

  await journaliserAction(admin, authorization.email, {
    action: "totp_reinitialise_par",
    cible: "admin_authenticators",
    cible_id: cible,
    avant: { verified: Boolean(ligne.verified) },
    apres: null,
    detail: { raison, resultat: "succes", recuperation_purge: recuperationPurgee },
  });

  return NextResponse.json(
    { reinitialise: true, cible, recuperation_purge: recuperationPurgee },
    { headers: ENTETES },
  );
}
