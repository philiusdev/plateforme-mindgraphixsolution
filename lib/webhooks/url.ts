/**
 * Validation des URL de webhook sortants.
 *
 * Refuse les adresses internes et n'accepte que HTTPS, y compris localhost,
 * link-local, reseaux prives et adresses de metadata cloud — les regles
 * communes vivent dans `lib/url-securite.ts`. `fetchWebhookSecurise` complete
 * cette validation en epinglant le socket a l'adresse DNS verifiee et en ne
 * suivant aucune redirection.
 */

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { requeteWebhookIpEpinglee, type AdresseWebhook } from "./request.ts";
import { validerUrlSortante } from "../url-securite.ts";
import { adresseEstPublique } from "../public-network.ts";

/**
 * Retourne un message d'erreur, ou null si l'URL est acceptable.
 *
 * HTTPS uniquement, comme le validateur commun `lib/url-securite.ts` :
 * un webhook en clair expose la signature et le contenu au premier relais.
 * Aucune redirection n'est suivie : `fetchWebhookSecurise` epingle le socket
 * sur l'adresse resolue et refuse tout nouveau hote.
 */
export function verifierUrlWebhook(url: string): string | null {
  const validation = validerUrlSortante(url);
  if (validation.ok) return null;
  return `L'URL du webhook est refusée : ${validation.erreur}`;
}

type ResolutionDestination =
  | { adresse: AdresseWebhook; erreur: null }
  | { adresse: null; erreur: string };

/**
 * Valide la destination et retourne une adresse publique à épingler à la
 * connexion. La même adresse sera utilisée pour éviter une seconde résolution
 * DNS au moment de l'ouverture du socket.
 *
 * Une URL peut passer le controle litteral tout en pointant vers `127.0.0.1`
 * via un nom de domaine. Si l'hote ne se resout pas ou retourne une adresse
 * privée, l'envoi échoue.
 */
async function resoudreDestination(url: string): Promise<ResolutionDestination> {
  const erreur = verifierUrlWebhook(url);
  if (erreur) return { adresse: null, erreur };

  const hostname = new URL(url).hostname.replace(/^\[|\]$/g, "");
  const familleLitterale = isIP(hostname);
  if (familleLitterale !== 0) {
    if (!adresseEstPublique(hostname)) {
      return { adresse: null, erreur: "L'URL du webhook ne peut pas pointer vers une adresse interne." };
    }
    return {
      adresse: { address: hostname, family: familleLitterale === 4 ? 4 : 6 },
      erreur: null,
    };
  }

  const adresses = await lookup(hostname, { all: true, verbatim: true }).catch(
    () => null,
  );
  if (!adresses || adresses.length === 0) {
    return { adresse: null, erreur: "Impossible de resoudre le domaine du webhook." };
  }
  if (adresses.some(({ address }) => !adresseEstPublique(address))) {
    return { adresse: null, erreur: "L'URL du webhook ne peut pas pointer vers une adresse interne." };
  }

  const adresse = adresses[0];
  return {
    adresse: { address: adresse.address, family: adresse.family === 4 ? 4 : 6 },
    erreur: null,
  };
}

/** Retourne un message d'erreur, ou null si l'URL et sa résolution sont acceptables. */
export async function verifierDestinationWebhook(url: string): Promise<string | null> {
  return (await resoudreDestination(url)).erreur;
}

/**
 * Effectue une requête webhook sans redirection automatique et en épinglant
 * le socket sur l'adresse IP qui vient d'être validée.
 */
export async function fetchWebhookSecurise(
  url: string,
  options: {
    method: string;
    headers: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
): ReturnType<typeof requeteWebhookIpEpinglee> {
  const resolution = await resoudreDestination(url);
  if (resolution.erreur || !resolution.adresse) {
    throw new Error(resolution.erreur ?? "Destination webhook invalide.");
  }

  return requeteWebhookIpEpinglee(url, resolution.adresse, options);
}
