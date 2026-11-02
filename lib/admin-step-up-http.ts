import { NextResponse } from "next/server";

import {
  CODE_PHRASE_SECURITE_A_CONFIGURER,
  CODE_PHRASE_SECURITE_INCORRECTE,
  CODE_PHRASE_SECURITE_REQUISE,
  CODE_REAUTHENTIFICATION_REQUISE,
  MESSAGE_REAUTHENTIFICATION_REQUISE,
} from "./admin-step-up-partage.ts";
import { reauthentificationRecente } from "./admin-step-up.ts";
import { phraseSecuriteValide, verifierPhraseSecurite } from "./admin-security-phrase.ts";
import { getAdminClient } from "./supabase-admin.ts";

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
export async function exigerReauthentification(request: Request, email: string): Promise<NextResponse | null> {
  if (!reauthentificationRecente(request, email)) return reponseReauthentificationRequise();

  let admin: ReturnType<typeof getAdminClient>;
  try {
    admin = getAdminClient();
  } catch {
    return NextResponse.json(
      { error: "La vérification de sécurité est indisponible." },
      { status: 503, headers: { "cache-control": "no-store, private" } },
    );
  }

  const { data: phraseEnregistree, error } = await admin
    .from("admin_security_phrases")
    .select("salt,phrase_hash,locked_until,credential_version")
    .eq("admin_email", email.trim().toLowerCase())
    .maybeSingle();
  if (error) {
    console.error("[mgs-admin-step-up] Lecture de la phrase de sécurité impossible.", error.code);
    return NextResponse.json(
      { error: "La vérification de sécurité est indisponible." },
      { status: 503, headers: { "cache-control": "no-store, private" } },
    );
  }
  if (!phraseEnregistree || phraseEnregistree.credential_version !== 2) {
    return NextResponse.json(
      { error: "Choisissez votre code de sécurité personnel à 8 chiffres pour continuer.", code: CODE_PHRASE_SECURITE_A_CONFIGURER },
      { status: 428, headers: { "cache-control": "no-store, private" } },
    );
  }

  const verrouJusqua = phraseEnregistree.locked_until;
  if (typeof verrouJusqua === "string" && Date.parse(verrouJusqua) > Date.now()) {
    return NextResponse.json(
      { error: "Trop de tentatives. Réessayez dans 15 minutes.", code: "PHRASE_SECURITE_TEMPORAIREMENT_BLOQUEE" },
      { status: 429, headers: { "cache-control": "no-store, private" } },
    );
  }

  const phraseEncodee = request.headers.get("x-admin-security-phrase")?.trim() ?? "";
  if (!phraseEncodee) {
    return NextResponse.json(
      { error: "Saisissez votre code de sécurité personnel à 8 chiffres.", code: CODE_PHRASE_SECURITE_REQUISE },
      { status: 428, headers: { "cache-control": "no-store, private" } },
    );
  }

  let phrase: string;
  try {
    if (!/^[A-Za-z0-9_-]{1,684}$/.test(phraseEncodee)) throw new Error("Encodage invalide");
    const bytes = Buffer.from(phraseEncodee, "base64url");
    if (bytes.toString("base64url") !== phraseEncodee || bytes.length > 512) {
      throw new Error("Encodage invalide");
    }
    phrase = bytes.toString("utf8");
    if (!Buffer.from(phrase, "utf8").equals(bytes)) throw new Error("UTF-8 invalide");
  } catch {
    phrase = "";
  }
  if (!phraseSecuriteValide(phrase) || !(await verifierPhraseSecurite(
    phrase,
    phraseEnregistree.salt,
    phraseEnregistree.phrase_hash,
  ))) {
    const { data: verrouCree, error: erreurTentatives } = await admin.rpc("noter_echec_phrase_securite_admin", {
      p_email: email.trim().toLowerCase(),
    });
    if (erreurTentatives) {
      console.error("[mgs-admin-step-up] Mise à jour des tentatives impossible.", erreurTentatives.code);
      return NextResponse.json(
        { error: "La vérification de sécurité est indisponible." },
        { status: 503, headers: { "cache-control": "no-store, private" } },
      );
    }
    if (typeof verrouCree === "string" && Date.parse(verrouCree) > Date.now()) {
      return NextResponse.json(
        { error: "Trop de tentatives. Réessayez dans 15 minutes.", code: "PHRASE_SECURITE_TEMPORAIREMENT_BLOQUEE" },
        { status: 429, headers: { "cache-control": "no-store, private" } },
      );
    }
    return NextResponse.json(
      { error: "Code de sécurité incorrect.", code: CODE_PHRASE_SECURITE_INCORRECTE },
      { status: 403, headers: { "cache-control": "no-store, private" } },
    );
  }

  const { error: erreurReinitialisation } = await admin.rpc("reinitialiser_echecs_phrase_securite_admin", {
    p_email: email.trim().toLowerCase(),
  });
  if (erreurReinitialisation) {
    console.error("[mgs-admin-step-up] Réinitialisation des tentatives impossible.", erreurReinitialisation.code);
    return NextResponse.json(
      { error: "La vérification de sécurité est indisponible." },
      { status: 503, headers: { "cache-control": "no-store, private" } },
    );
  }
  return null;
}
