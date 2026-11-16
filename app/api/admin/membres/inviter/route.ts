import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { journaliserAction } from "@/lib/admin-journal";
import { chercherSiteAvecUrlHttps } from "@/lib/site-invitation";
import { getAdminClient } from "@/lib/supabase-admin";
import {
  ROLES_INVITABLES_CLIENT,
  expirationInvitation,
  genererJetonInvitation,
  normaliserEmailInvitation,
} from "@/lib/client-invitation";

const URL_PLATEFORME = "https://plateforme-mindgraphixsolution.vercel.app";

const entree = z.object({
  tenant_id: z.string().uuid("Espace invalide."),
  email: z.string().trim().min(3, "Adresse e-mail invalide.").max(254, "Adresse e-mail invalide.")
    .email("Adresse e-mail invalide."),
  role: z.enum(ROLES_INVITABLES_CLIENT, { error: "Ce droit n'est pas invitable sur un espace client." }),
});

function reponsePrivee(corps: unknown, status = 200) {
  return NextResponse.json(corps, {
    status,
    headers: { "Cache-Control": "no-store, private" },
  });
}

function corpsHtml(espace: string, lien: string, expiration: Date): string {
  const dateLimite = expiration.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const echappe = (valeur: string) =>
    valeur.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  return `<!doctype html>
<html lang="fr">
  <body style="margin:0;background:#f4f4f2;font-family:Georgia,serif;color:#1a1a1a;">
    <div style="max-width:520px;margin:40px auto;padding:32px;background:#ffffff;border-radius:12px;">
      <p style="margin:0 0 24px;font-size:13px;letter-spacing:0.08em;text-transform:uppercase;color:#666;">Mind Graphix Solution</p>
      <h1 style="margin:0 0 16px;font-size:22px;">Invitation à rejoindre l’espace « ${echappe(espace)} »</h1>
      <p>Vous êtes invité(e) à rejoindre l’espace client « ${echappe(espace)} ». Cliquez sur le bouton ci-dessous pour accepter.</p>
      <p style="margin:28px 0;"><a href="${echappe(lien)}" style="display:inline-block;padding:12px 24px;background:#1a1a1a;color:#ffffff;text-decoration:none;border-radius:8px;">Accepter l’invitation</a></p>
      <p style="font-size:13px;color:#555;">Ce lien est à usage unique et expire le ${echappe(dateLimite)}. Si vous n’êtes pas à l’origine de cette demande, ignorez ce message : aucun accès ne sera créé sans votre clic.</p>
    </div>
  </body>
</html>`;
}

function corpsTexte(espace: string, lien: string, expiration: Date): string {
  const dateLimite = expiration.toISOString().slice(0, 10);
  return [
    `Vous êtes invité(e) à rejoindre l'espace client « ${espace} ».`,
    "",
    `Acceptez l'invitation : ${lien}`,
    "",
    `Ce lien est à usage unique et expire le ${dateLimite}.`,
    "Si vous n'êtes pas à l'origine de cette demande, ignorez ce message : aucun accès ne sera créé sans votre clic.",
  ].join("\n");
}

/**
 * Inviter une personne sur un espace client.
 *
 * Cree la ligne d'invitation puis envoie reellement l'e-mail via Resend. Si
 * la cle Resend n'est pas configuree, l'endpoint rend 503 et aucune
 * invitation n'est laissee en attente : jamais de « envoye » mensonger.
 * Si l'envoi echoue, la ligne est supprimee et le journal garde la trace de
 * l'echec, sans le jeton.
 */
export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "clients.manage");
  if ("response" in authorization) return authorization.response;

  const parsed = entree.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return reponsePrivee({ error: parsed.error.issues[0]?.message ?? "Invitation invalide." }, 400);
  }
  const email = normaliserEmailInvitation(parsed.data.email);
  const { tenant_id, role } = parsed.data;

  const admin = getAdminClient();
  const { data: tenant, error: erreurTenant } = await admin
    .from("tenants")
    .select("id,name")
    .eq("id", tenant_id)
    .maybeSingle();
  if (erreurTenant) {
    console.error("[mgs-admin-invitation] Espace illisible avant invitation.", erreurTenant.message);
    return reponsePrivee({ error: "Impossible de charger cet espace." }, 503);
  }
  if (!tenant) return reponsePrivee({ error: "Cet espace n’existe plus." }, 404);

  let site: { id: string; url: string | null } | null;
  try {
    site = await chercherSiteAvecUrlHttps(async (debut, taille) => {
      const { data, error } = await admin
        .from("sites")
        .select("id,url")
        .eq("tenant_id", tenant_id)
        .not("url", "is", null)
        .order("id", { ascending: true })
        .range(debut, debut + taille - 1);
      return { sites: data, erreur: error };
    });
  } catch (error) {
    console.error(
      "[mgs-admin-invitation] Adresse du site client illisible.",
      error instanceof Error ? error.message : "Erreur inconnue.",
    );
    return reponsePrivee({ error: "L’adresse du site client ne peut pas être vérifiée." }, 503);
  }
  if (!site) {
    return reponsePrivee({
      error: "Enregistrez d’abord une adresse HTTPS pour ce client afin de lui envoyer son lien d’accès.",
    }, 409);
  }

  // La cle est verifiee AVANT toute ecriture : sans elle, aucune ligne ne
  // reste en attente et la reponse ne pretend rien.
  const resendApiKey = process.env.RESEND_API_KEY;
  if (!resendApiKey) {
    return reponsePrivee({
      error: "Le service d’envoi d’e-mails n’est pas configuré sur la plateforme. Aucune invitation n’a été envoyée.",
    }, 503);
  }

  const expireLe = expirationInvitation();
  const { jeton, tokenHash } = genererJetonInvitation();

  // Une invitation non consommee pour la meme adresse est remplacee : deux
  // liens valides pour la meme personne ne doivent pas coexister.
  const { error: erreurRemplacement } = await admin
    .from("client_invitations")
    .delete()
    .eq("tenant_id", tenant_id)
    .eq("email", email)
    .is("utilise_le", null);
  if (erreurRemplacement) {
    console.error("[mgs-admin-invitation] Anciennes invitations non purgées.", erreurRemplacement.message);
    return reponsePrivee({ error: "Impossible de préparer l’invitation." }, 503);
  }

  const { data: invitation, error: erreurInsertion } = await admin
    .from("client_invitations")
    .insert({
      tenant_id,
      email,
      role,
      token_hash: tokenHash,
      expire_le: expireLe.toISOString(),
      cree_par: authorization.email,
    })
    .select("id")
    .single();
  if (erreurInsertion || !invitation) {
    console.error("[mgs-admin-invitation] Invitation non enregistrée.", erreurInsertion?.message);
    return reponsePrivee({ error: "L’invitation n’a pas pu être enregistrée." }, 503);
  }

  const lien = `${URL_PLATEFORME}/auth/invitation/${jeton}`;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.MGS_EMAIL_FROM || "MindGraphixSolution <noreply@mgs>",
        to: email,
        subject: `Invitation à rejoindre l’espace « ${tenant.name} »`,
        text: corpsTexte(tenant.name, lien, expireLe),
        html: corpsHtml(tenant.name, lien, expireLe),
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => null);
      console.error("[mgs-admin-invitation] Resend a refusé l’envoi.", response.status, detail);
      throw new Error(`Resend ${response.status}`);
    }
  } catch (error) {
    // Rien ne doit rester en attente : la ligne n'aurait pas de lien valide
    // pour la personne, et une nouvelle invitation repartira de zero.
    const { error: erreurPurge } = await admin
      .from("client_invitations")
      .delete()
      .eq("id", invitation.id);
    if (erreurPurge) console.error("[mgs-admin-invitation] Invitation orpheline non supprimée.", erreurPurge.message);
    await journaliserAction(admin, authorization.email, {
      action: "invitation_client_echouee",
      cible: "client_invitations",
      cible_id: invitation.id,
      avant: null,
      apres: null,
      detail: { email, role, tenant_id, motif: "envoi_email_echoue" },
    });
    return reponsePrivee({
      error: "L’invitation n’a pas pu être envoyée. Aucune invitation n’est enregistrée ; réessayez.",
    }, 502);
  }

  await journaliserAction(admin, authorization.email, {
    action: "invitation_client_envoyee",
    cible: "client_invitations",
    cible_id: invitation.id,
    avant: null,
    apres: { tenant_id, email, role, expire_le: expireLe.toISOString() },
    detail: { email, role, tenant_id, expire_le: expireLe.toISOString() },
  });

  return reponsePrivee({ ok: true, expire_le: expireLe.toISOString() }, 201);
}
