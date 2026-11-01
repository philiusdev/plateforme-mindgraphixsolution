import { NextResponse } from "next/server";

import {
  CODE_REAUTHENTIFICATION_REQUISE,
  MESSAGE_REAUTHENTIFICATION_REQUISE,
} from "./admin-step-up-partage.ts";
import { reauthentificationRecente } from "./admin-step-up.ts";

/**
 * Le refus commun des routes qui exigent une confirmation recente.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI UN SEUL POINT D'ECRITURE
 * ---------------------------------------------------------------------------
 * `reauthentificationRecente()` repond a une question binaire ; la route doit
 * ensuite construire un refus que le navigateur sait reconnaitre. Ce refus est
 * un contrat : statut `428`, code `AUTH_RECENTE_REQUISE`, aucun cache. Le
 * client s'en sert pour ouvrir la demande de code et rejouer la requete. Une
 * route qui recopierait ce JSON pourrait oublier le code ou le `no-store`, et
 * le parcours echouerait silencieusement — l'administrateur verrait « action
 * non effectuee » sans savoir qu'un code suffisait.
 *
 * Le module est volontairement separe de `admin-step-up.ts` : la signature du
 * cookie et sa verification restent pures, importables par les tests Node, alors
 * que ce fichier depend de `next/server`.
 */

/** Refus `428 Precondition Required` qui declenche la confirmation cote client. */
export function reponseReauthentificationRequise(): NextResponse {
  return NextResponse.json(
    {
      error: MESSAGE_REAUTHENTIFICATION_REQUISE,
      code: CODE_REAUTHENTIFICATION_REQUISE,
    },
    { status: 428, headers: { "cache-control": "no-store, private" } },
  );
}

/**
 * Garde de reauthentification : `null` si le cookie est valide, sinon la
 * reponse prete a renvoyer.
 *
 * L'appel se place APRES `requirePlatformPermission`, jamais avant : le refus
 * doit dire « confirme ton identite » a quelqu'un dont la session est deja
 * reconnue, et un visiteur sans session doit continuer a recevoir `401`.
 */
export function exigerReauthentification(request: Request, email: string): NextResponse | null {
  return reauthentificationRecente(request, email) ? null : reponseReauthentificationRequise();
}
