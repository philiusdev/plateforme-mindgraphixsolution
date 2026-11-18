import { NextResponse } from "next/server";

import { journaliserAction } from "@/lib/admin-journal";
import { chercherSiteAvecUrlHttps } from "@/lib/site-invitation";
import { getAdminClient } from "@/lib/supabase-admin";
import {
  etatInvitationClient,
  hacherJetonInvitation,
  jetonInvitationBienForme,
} from "@/lib/client-invitation";

const URL_PLATEFORME = "https://plateforme-mindgraphixsolution.vercel.app";

function pageHtml(titre: string, message: string, status: number): Response {
  const echappe = (valeur: string) =>
    valeur.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  return new Response(
    `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    <title>${echappe(titre)} — MindGraphixSolution</title>
  </head>
  <body style="margin:0;background:#f4f4f2;font-family:Georgia,serif;color:#1a1a1a;">
    <main style="max-width:480px;margin:64px auto;padding:32px;background:#ffffff;border-radius:12px;">
      <p style="margin:0 0 20px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#666;">Mind Graphix Solution</p>
      <h1 style="margin:0 0 12px;font-size:22px;">${echappe(titre)}</h1>
      <p style="margin:0;line-height:1.6;">${echappe(message)}</p>
    </main>
  </body>
</html>`,
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store, private",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}

function refusLigne(titre: string, message: string, status = 410): Response {
  return pageHtml(titre, message, status);
}

/**
 * Acceptation d'une invitation a rejoindre un espace client.
 *
 * Reutilise le mecanisme de connexion existant des espaces clients : la
 * session n'est pas creee ici, le navigateur repart vers `/auth/site-callback`
 * (puis vers le site client) avec un `token_hash` magiclink emis par Supabase.
 * L'appartenance `tenant_memberships` est posee avant la redirection ;
 * le registre des administrateurs de la plateforme n'est jamais consulte
 * ni modifie. Le jeton d'invitation
 * est consomme par un update atomique, en toute fin de parcours utile, juste
 * avant la redirection : un echec avant ce point laisse le lien utilisable.
 */
export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  if (!jetonInvitationBienForme(token)) {
    return refusLigne("Lien invalide", "Ce lien d’invitation est invalide. Demandez à la personne qui vous a invité de vous envoyer un nouveau lien.", 400);
  }
  const tokenHash = hacherJetonInvitation(token);

  const admin = getAdminClient();
  const { data: invitation, error: erreurInvitation } = await admin
    .from("client_invitations")
    .select("id,tenant_id,email,role,expire_le,utilise_le")
    .eq("token_hash", tokenHash)
    .maybeSingle();
  if (erreurInvitation) {
    console.error("[mgs-invitation] Invitation illisible.", erreurInvitation.message);
    return refusLigne("Service indisponible", "L’invitation ne peut pas être vérifiée pour le moment. Réessayez dans quelques minutes.", 503);
  }
  if (!invitation) {
    return refusLigne("Lien invalide", "Ce lien d’invitation est invalide. Demandez un nouveau lien à la personne qui vous a invité.");
  }

  const etat = etatInvitationClient(invitation);
  if (etat === "utilisee") {
    return refusLigne("Lien déjà utilisé", "Ce lien d’invitation a déjà été utilisé. Si vous n’êtes pas à l’origine de cette acceptation, contactez la personne qui vous a invité.");
  }
  if (etat === "expiree") {
    return refusLigne("Lien expiré", "Ce lien d’invitation a expiré. Demandez à la personne qui vous a invité de vous envoyer un nouveau lien.");
  }

  const { data: espace, error: erreurEspace } = await admin
    .from("tenants")
    .select("id,name,status")
    .eq("id", invitation.tenant_id)
    .maybeSingle();
  if (erreurEspace) {
    console.error("[mgs-invitation] Espace illisible.", erreurEspace.message);
    return refusLigne("Service indisponible", "L’espace ne peut pas être vérifié pour le moment. Réessayez dans quelques minutes.", 503);
  }
  if (!espace) {
    return refusLigne("Espace introuvable", "Cet espace n’existe plus. Contactez la personne qui vous a invité.", 404);
  }

  let site: { id: string; url: string | null } | null;
  try {
    site = await chercherSiteAvecUrlHttps(async (debut, taille) => {
      const { data, error } = await admin
        .from("sites")
        .select("id,url")
        .eq("tenant_id", invitation.tenant_id)
        .not("url", "is", null)
        .order("id", { ascending: true })
        .range(debut, debut + taille - 1);
      return { sites: data, erreur: error };
    });
  } catch (error) {
    console.error(
      "[mgs-invitation] Adresse du site client illisible.",
      error instanceof Error ? error.message : "Erreur inconnue.",
    );
    return refusLigne("Service indisponible", "Le site de l’espace ne peut pas être vérifié pour le moment. Réessayez dans quelques minutes.", 503);
  }
  if (!site) {
    return refusLigne(
      "Site indisponible",
      "Aucun site avec une adresse HTTPS n’est enregistré pour cet espace. Contactez la personne qui vous a invité : votre lien reste valable jusqu’à son expiration.",
      409,
    );
  }

  const { data: utilisateurExistant, error: erreurRecherche } = await admin.rpc("user_id_par_email", {
    p_email: invitation.email,
  });
  if (erreurRecherche) {
    console.error("[mgs-invitation] Recherche du compte impossible.", erreurRecherche.message);
    return refusLigne("Service indisponible", "Le compte ne peut pas être vérifié pour le moment. Réessayez dans quelques minutes.", 503);
  }

  let userId: string | null = typeof utilisateurExistant === "string" ? utilisateurExistant : null;
  if (!userId) {
    // Le clic sur le lien prouve le controle de la boite : le compte est cree
    // comme confirme, car c'est ce lien qui fait office de verification.
    const { data: cree, error: erreurCreation } = await admin.auth.admin.createUser({
      email: invitation.email,
      email_confirm: true,
    });
    if (erreurCreation || !cree.user) {
      console.error("[mgs-invitation] Création du compte impossible.", erreurCreation?.message);
      return refusLigne("Compte non créé", "Votre compte n’a pas pu être créé. Réessayez dans quelques minutes ou contactez la personne qui vous a invité.", 503);
    }
    userId = cree.user.id;
  }

  const { data: mutation, error: erreurRattachement } = await admin.rpc("modifier_membre_tenant", {
    p_tenant_id: invitation.tenant_id,
    p_user_id: userId,
    p_operation: "upsert",
    p_role: invitation.role,
  });
  if (erreurRattachement) {
    console.error("[mgs-invitation] Rattachement à l’espace impossible.", erreurRattachement.message);
    return refusLigne("Accès non attribué", "L’accès à l’espace n’a pas pu être attribué. Réessayez dans quelques minutes ou contactez la personne qui vous a invité.", 503);
  }
  const resultatMutation = mutation as { outcome?: string } | null;
  if (resultatMutation?.outcome === "last_admin") {
    return refusLigne(
      "Invitation non applicable",
      "Cette invitation rétrograderait le dernier administrateur de l’espace. Le lien n’a pas été utilisé ; contactez la personne qui vous a invité.",
      409,
    );
  }
  if (resultatMutation?.outcome !== "upserted") {
    console.error("[mgs-invitation] Rattachement refusé par la base.", resultatMutation?.outcome);
    return refusLigne("Accès non attribué", "L’accès à l’espace n’a pas pu être attribué. Contactez la personne qui vous a invité.", 503);
  }

  // Consommation atomique, en toute fin de parcours utile : si une etape
  // echoue avant ce point, le lien reste utilisable. Un lien deja consomme
  // ne re-attribue rien : la mise a jour ne touche que les lignes dont
  // `utilise_le` est encore NULL.
  const { data: consomme, error: erreurConsommation } = await admin
    .from("client_invitations")
    .update({ utilise_le: new Date().toISOString() })
    .eq("token_hash", tokenHash)
    .is("utilise_le", null)
    .select("id");
  if (erreurConsommation) {
    console.error("[mgs-invitation] Consommation du lien impossible.", erreurConsommation.message);
    return refusLigne("Service indisponible", "Le lien n’a pas pu être finalisé. Réessayez dans quelques minutes ; votre accès a bien été attribué.", 503);
  }
  if (!consomme || consomme.length === 0) {
    return refusLigne("Lien déjà utilisé", "Ce lien d’invitation a déjà été utilisé. Contactez la personne qui vous a invité.");
  }

  // Le mecanisme de connexion existant prend le relais : Supabase emet un
  // jeton magiclink, `/auth/site-callback` le relaie au site client, et le
  // site ouvre la session dans le navigateur de la personne.
  const { data: lienMagique, error: erreurLien } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: invitation.email,
  });
  const hashedToken = lienMagique?.properties?.hashed_token;
  if (erreurLien || !hashedToken) {
    console.error("[mgs-invitation] Lien de connexion non préparé.", erreurLien?.message);
    return refusLigne(
      "Accès attribué, connexion à finaliser",
      "Votre accès à l’espace a bien été attribué, mais le lien de connexion n’a pas pu être préparé. Contactez la personne qui vous a invité, ou utilisez « Se connecter » sur le site de l’espace.",
      503,
    );
  }

  await journaliserAction(admin, invitation.email, {
    action: "invitation_client_acceptee",
    cible: "client_invitations",
    cible_id: invitation.id,
    avant: null,
    apres: { tenant_id: invitation.tenant_id, role: invitation.role, utilise_le: new Date().toISOString() },
    detail: { tenant_id: invitation.tenant_id, email: invitation.email, role: invitation.role },
  });

  const destination = new URL("/auth/site-callback", URL_PLATEFORME);
  destination.searchParams.set("site_id", site.id);
  destination.searchParams.set("token_hash", hashedToken);
  destination.searchParams.set("type", "magiclink");

  return NextResponse.redirect(destination, {
    status: 307,
    headers: {
      "Cache-Control": "no-store, private",
      "Referrer-Policy": "no-referrer",
    },
  });
}
