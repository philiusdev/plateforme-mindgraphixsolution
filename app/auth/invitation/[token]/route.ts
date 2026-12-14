import { appelMgs } from "@/lib/mgs-api/server";
import { jetonInvitationBienForme } from "@/lib/client-invitation";

function echappe(valeur: string): string {
  return valeur
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function pageHtml(titre: string, message: string, status: number, complementHtml = ""): Response {
  return new Response(
    `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    <title>${echappe(titre)} — Mind Graphix Solution</title>
    <style>
      :root { color-scheme: light dark; }
      body { margin: 0; background: #fbf6ef; font-family: Georgia, serif; color: #15161b; }
      main { max-width: 480px; margin: 64px auto; padding: 32px; background: #fffdf9; border: 1px solid #e7ddd0; border-radius: 12px; }
      .kicker { margin: 0 0 20px; font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: #6b655a; }
      h1 { margin: 0 0 12px; font-size: 22px; }
      .message { margin: 0; line-height: 1.6; }
      button { margin-top: 20px; min-height: 44px; padding: 0 18px; border: 1px solid #ff6b00; border-radius: 999px; background: #ff6b00; color: #ffffff; font: 600 14px/1.3 system-ui, sans-serif; cursor: pointer; }
      button:hover { border-color: #e65c00; background: #e65c00; }
      button:focus-visible { outline: 2px solid #b33a00; outline-offset: 3px; }
      @media (prefers-color-scheme: dark) {
        body { background: #14161c; color: #ece4d6; }
        main { background: #1b1e26; border-color: #2c303d; }
        .kicker { color: #a9a498; }
        button { border-color: #ff8c42; background: #ff8c42; color: #14161c; }
        button:hover { border-color: #ffa25e; background: #ffa25e; }
        button:focus-visible { outline-color: #ff8c42; }
      }
    </style>
  </head>
  <body>
    <main>
      <p class="kicker">Mind Graphix Solution</p>
      <h1>${echappe(titre)}</h1>
      <p class="message">${echappe(message)}</p>
      ${complementHtml}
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
 * `POST /v1/invitations/accept` sur mgs.
 *
 * Le GET ne consomme rien : il affiche la page de confirmation. Un lien
 * ouvert par un scanner de courriel ne doit pas bruler le jeton avant la
 * personne invitee ; seule la confirmation explicite (POST du formulaire)
 * relaie l'acceptation. Aucune session n'est creee ici, et le registre des
 * administrateurs de la plateforme n'est jamais consulte ni modifie.
 */
async function accepterJeton(token: string): Promise<Response> {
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

export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  if (!jetonInvitationBienForme(token)) {
    return pageHtml("Lien invalide", "Ce lien d’invitation est invalide. Demandez à la personne qui vous a invité de vous envoyer un nouveau lien.", 400);
  }

  const formulaire = `<form method="post" action="/auth/invitation/${echappe(token)}"><button type="submit">Accepter l’invitation</button></form>`;
  return pageHtml(
    "Confirmer l’invitation",
    "Vous avez été invité à rejoindre un espace client. Confirmez l’acceptation pour ouvrir votre accès : un lien de connexion sera alors envoyé à votre adresse.",
    200,
    formulaire,
  );
}

export async function POST(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  if (!jetonInvitationBienForme(token)) {
    return pageHtml("Lien invalide", "Ce lien d’invitation est invalide. Demandez à la personne qui vous a invité de vous envoyer un nouveau lien.", 400);
  }

  return accepterJeton(token);
}
