import { appelMgs } from "@/lib/mgs-api/server";
import { jetonInvitationBienForme } from "@/lib/client-invitation";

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
    <title>${echappe(titre)} — Mind Graphix Solution</title>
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

type ReponseAcceptation = {
  ok?: boolean;
  espace?: string;
  invitation_envoyee?: boolean;
  avertissement?: string | null;
  error?: { code?: string; message?: string };
};

/**
 * Acceptation d'une invitation a rejoindre un espace client.
 *
 * Le jeton ne vit que dans mgs : l'invitation est creee par
 * `POST /v1/admin/membres/inviter`, qui envoie ce lien, et la consommation
 * (atomique), la creation du compte au besoin, l'appartenance a l'espace
 * et l'envoi du lien de connexion sont faits par
 * `POST /v1/invitations/accept` sur mgs. Cette route ne fait que relayer
 * le clic et rendre la page lue par la personne invitee : aucune session
 * n'est creee ici, et le registre des administrateurs de la plateforme
 * n'est jamais consulte ni modifie.
 */
export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  if (!jetonInvitationBienForme(token)) {
    return pageHtml("Lien invalide", "Ce lien d’invitation est invalide. Demandez à la personne qui vous a invité de vous envoyer un nouveau lien.", 400);
  }

  let reponse: Response;
  try {
    reponse = await appelMgs("/v1/invitations/accept", {
      method: "POST",
      headers: new Headers({ "content-type": "application/json" }),
      body: JSON.stringify({ token }),
    });
  } catch {
    return pageHtml("Service indisponible", "L’invitation ne peut pas être vérifiée pour le moment. Réessayez dans quelques minutes.", 503);
  }

  const corps = (await reponse.json().catch(() => null)) as ReponseAcceptation | null;

  if (reponse.ok && corps?.ok) {
    const message = corps.avertissement
      ? `Votre accès à l’espace${corps.espace ? ` « ${corps.espace} »` : ""} a été attribué. ${corps.avertissement}`
      : `Votre accès à l’espace${corps.espace ? ` « ${corps.espace} »` : ""} a été attribué. Un lien de connexion vient d’être envoyé à votre adresse : cliquez dessus pour ouvrir votre session sur le site de l’espace.`;
    return pageHtml("Invitation acceptée", message, 200);
  }

  if (reponse.status === 410 || reponse.status === 400) {
    return pageHtml(
      "Lien invalide",
      "Ce lien d’invitation est invalide ou a expiré. Demandez à la personne qui vous a invité de vous envoyer un nouveau lien.",
      410,
    );
  }
  if (reponse.status === 409) {
    return pageHtml(
      "Espace indisponible",
      corps?.error?.message ?? "Cet espace est momentanément indisponible. Réessayez dans quelques minutes.",
      409,
    );
  }
  return pageHtml("Service indisponible", "L’invitation n’a pas pu être acceptée pour le moment. Réessayez dans quelques minutes ou contactez la personne qui vous a invité.", 503);
}
