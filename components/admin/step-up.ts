/**
 * Logique du step-up par code personnel, sans React.
 *
 * Le dialogue (`reauthentification.tsx`) monte la boîte et s’enregistre ici
 * comme demandeur ; les appelants sensibles (`fetchAvecReauthentification`)
 * et les helpers vivent dans ce module pour rester chargeables par les
 * tests Node et par les modules purs (`liaison-site.ts`), qui ne peuvent pas
 * importer un `.tsx`.
 */

import {
  CODE_PHRASE_SECURITE_A_CONFIGURER,
  CODE_PHRASE_SECURITE_REQUISE,
} from "../../lib/admin-step-up-partage.ts";

export type ModePhrase = "saisir" | "creer" | "modifier";
export type ResultatPhrase =
  | string
  | { anciennePhrase: string; nouvellePhrase: string }
  | null;
export type ResolveurPhrase = (valeur: ResultatPhrase) => void;

/**
 * Demandeur monte par le dialogue.
 *
 * Le message initial optionnel n'existe que pour rouvrir la boite apres un
 * refus deja connu de l'appelant (verification immediate de l'editeur) : les
 * autres appelants continuent d'appeler sans second argument et voient la
 * boite ordinaire, sans message.
 */
export type DemandeurPhrase = (
  mode: ModePhrase,
  messageInitial?: string,
) => Promise<ResultatPhrase>;

const HEADER_ANNULATION_STEP_UP = "x-admin-step-up-annule";

/**
 * Phrase unique d'une session expiree, celle de l'ecran Securite.
 *
 * Les appelants directs de `fetchAvecReauthentification` (hors `ecrire()` du
 * tableau de bord, qui bascule deja tout l'ecran) recevaient le corps serveur
 * brut sur un 401 : la reponse est traduite ici, au centre, pour qu'ils
 * affichent cette phrase via leur propre lecture de `error`. Les lectures par
 * `fetch` direct gardent leur branche 401 locale vers la meme constante.
 */
export const MESSAGE_SESSION_EXPIREE = "Votre session doit être reconfirmée. Reconnectez-vous puis réessayez.";

/**
 * Lien de reconnexion d'un bandeau, pour la phrase centrale exacte.
 *
 * Le primitif `FileMessages` ne connait pas la session : il porte un lien
 * optionnel generique. La decision « ce texte est la session expiree » vit
 * ici, au centre, en comparaison stricte — un texte prefixe ou un refus
 * ordinaire ne recoivent aucun lien.
 */
export function lienSiSessionExpiree(
  texte: string,
): { libelle: string; href: string } | undefined {
  return texte === MESSAGE_SESSION_EXPIREE
    ? { libelle: "Se reconnecter", href: "/connexion" }
    : undefined;
}

/**
 * Reponse renvoyee quand le dialogue du code personnel est ferme sans code
 * (Échap, clic sur le voile, ou code non saisi).
 *
 * Le statut 428 est conserve : un appelant pas encore adapte se comporte
 * comme avant l'annulation, sans qu'aucune ecriture n'ait lieu et sans
 * toucher au compteur d'echecs. L'en-tete permet aux appelants adaptes de
 * ne rien afficher du tout.
 */
function reponseAnnulationStepUp(): Response {
  return new Response(
    JSON.stringify({ error: "Action annulée.", code: "STEP_UP_ANNULE" }),
    {
      status: 428,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store, private",
        [HEADER_ANNULATION_STEP_UP]: "1",
      },
    },
  );
}

/**
 * Vrai quand le dialogue du code personnel a ete ferme sans code saisi —
 * ni succes, ni echec : l'utilisateur n'a pas confirme, rien ne s'est passe.
 */
export function estAnnulationStepUp(reponse: Response): boolean {
  return reponse.headers.get(HEADER_ANNULATION_STEP_UP) === "1";
}

let demandeurPhraseActif: DemandeurPhrase | null = null;

export function enregistrerDemandeurPhraseSecurite(fn: DemandeurPhrase | null): void {
  demandeurPhraseActif = fn;
}

export function retirerDemandeurPhraseSecurite(fn: DemandeurPhrase): void {
  if (demandeurPhraseActif === fn) demandeurPhraseActif = null;
}

export async function demanderModificationPhraseSecurite(): Promise<ResultatPhrase> {
  return demandeurPhraseActif ? demandeurPhraseActif("modifier") : null;
}

export async function demanderCreationCodeSecurite(): Promise<string | null> {
  const resultat = demandeurPhraseActif ? await demandeurPhraseActif("creer") : null;
  return typeof resultat === "string" ? resultat : null;
}

export async function demanderPhraseSecurite(messageInitial?: string): Promise<string | null> {
  const resultat = demandeurPhraseActif
    ? await demandeurPhraseActif("saisir", messageInitial)
    : null;
  return typeof resultat === "string" ? resultat : null;
}

export function encoderPhraseSecurite(phrase: string): string {
  const octets = new TextEncoder().encode(phrase);
  const binaire = String.fromCharCode(...octets);
  return btoa(binaire).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function lireCodeReponse(reponse: Response): Promise<string | null> {
  const corps = (await reponse.clone().json().catch(() => null)) as { code?: unknown } | null;
  return typeof corps?.code === "string" ? corps.code : null;
}

/**
 * Rejoue une requete sensible apres confirmation du code.
 *
 * Fermeture du dialogue sans code (Échap, clic sur le voile) : une reponse
 * 428 marquee est renvoyee (voir `estAnnulationStepUp`) — l'appelant peut
 * alors ne rien afficher. Aucun echec n'est journalise cote serveur.
 *
 * Ne s'applique qu'aux appels construits avec une URL et un `init` dont le
 * corps est une chaine : le corps peut alors etre renvoye tel quel. Un `Request`
 * deja consomme ne serait pas rejouable, et aucun appel actuel n'en utilise.
 */
export async function fetchAvecReauthentification(
  entree: string | URL,
  init?: RequestInit,
): Promise<Response> {
  const headers = new Headers(init?.headers);
  let reponse: Response | null = null;

  for (let tentative = 0; tentative < 4; tentative += 1) {
    reponse = await fetch(entree, { ...init, headers });
    if (
      reponse.status === 423 &&
      await lireCodeReponse(reponse) === "COMPTE_ADMIN_VERROUILLE" &&
      typeof window !== "undefined"
    ) {
      window.location.replace("/connexion?erreur=compte-verrouille");
      return reponse;
    }
    if (reponse.status === 401) {
      // Session expiree : le statut reste, le corps devient la phrase FR que
      // les appelants savent deja afficher (leur lecture de `error`).
      return new Response(JSON.stringify({ error: MESSAGE_SESSION_EXPIREE }), {
        status: 401,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store, private",
        },
      });
    }
    if (reponse.status === 403 && await lireCodeReponse(reponse) === "SESSION_NON_FRAICHE") {
      // La fraîcheur est perdue : aucune nouvelle demande de code ne doit relancer l’action.
      return new Response(JSON.stringify({ error: MESSAGE_SESSION_EXPIREE, code: "SESSION_NON_FRAICHE" }), {
        status: 403,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store, private",
        },
      });
    }
    if (reponse.status !== 428) return reponse;

    const code = await lireCodeReponse(reponse);
    if (code === CODE_PHRASE_SECURITE_REQUISE || code === CODE_PHRASE_SECURITE_A_CONFIGURER) {
      const mode: ModePhrase = code === CODE_PHRASE_SECURITE_A_CONFIGURER ? "creer" : "saisir";
      const phrase = await (demandeurPhraseActif ? demandeurPhraseActif(mode) : Promise.resolve(null));
      if (typeof phrase !== "string") return reponseAnnulationStepUp();

      if (mode === "creer") {
        const inscription = await fetch("/api/admin/security-phrase", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phrase }),
        });
        if (!inscription.ok) return inscription;
      }

      headers.set("x-admin-security-phrase", encoderPhraseSecurite(phrase));
      continue;
    }

    return reponse;
  }

  return reponse ?? fetch(entree, { ...init, headers });
}
