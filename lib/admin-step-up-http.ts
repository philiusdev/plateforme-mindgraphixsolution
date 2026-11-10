import { NextResponse } from "next/server";

import {
  CODE_PHRASE_SECURITE_A_CONFIGURER,
  CODE_PHRASE_SECURITE_INCORRECTE,
  CODE_PHRASE_SECURITE_REQUISE,
  CODE_REAUTHENTIFICATION_REQUISE,
  MESSAGE_REAUTHENTIFICATION_REQUISE,
} from "./admin-step-up-partage.ts";
import { reauthentificationRecente } from "./admin-step-up.ts";
import {
  ADMIN_PROPRIETAIRE_EMAIL,
  phraseSecuriteValide,
  verifierPhraseSecurite,
} from "./admin-security-phrase.ts";
import {
  consommerLimiteConnexion,
  empreinteIpRequete,
  reinitialiserLimiteConnexion,
  reponseLimiteConnexionIndisponible,
  reponseLimiteConnexion,
} from "./admin-rate-limit.ts";
import { journaliserAction } from "./admin-journal.ts";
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
async function exigerCodeSecurite(
  request: Request,
  email: string,
): Promise<NextResponse | null> {
  let admin: ReturnType<typeof getAdminClient>;
  try {
    admin = getAdminClient();
  } catch {
    return NextResponse.json(
      { error: "La vérification de sécurité est indisponible." },
      { status: 503, headers: { "cache-control": "no-store, private" } },
    );
  }

  const adresse = email.trim().toLowerCase();
  const proprietaire = adresse === ADMIN_PROPRIETAIRE_EMAIL;
  const [{ data: codes, error }, { data: tentatives, error: erreurTentativesLecture }] = await Promise.all([
    admin
      .from("admin_security_phrases")
      .select("admin_email,salt,phrase_hash,credential_version")
      .eq("admin_email", adresse),
    admin
      .from("admin_security_attempts")
      .select("locked_until,locked_at")
      .eq("admin_email", adresse)
      .maybeSingle(),
  ]);
  if (error || erreurTentativesLecture) {
    console.error("[mgs-admin-step-up] Lecture des codes ou tentatives impossible.", error?.code ?? erreurTentativesLecture?.code);
    return NextResponse.json(
      { error: "La vérification de sécurité est indisponible." },
      { status: 503, headers: { "cache-control": "no-store, private" } },
    );
  }
  const codesValides = (codes ?? []).filter((code) => code.credential_version === 2);
  const codePersonnel = codesValides.find((code) => code.admin_email === adresse);
  if (!codePersonnel) {
    return NextResponse.json(
      { error: "Choisissez votre code de sécurité personnel de 8 caractères pour continuer.", code: CODE_PHRASE_SECURITE_A_CONFIGURER },
      { status: 428, headers: { "cache-control": "no-store, private" } },
    );
  }

  const verrouJusqua = tentatives?.locked_until;
  if (
    !proprietaire &&
    (tentatives?.locked_at ||
      (typeof verrouJusqua === "string" && Date.parse(verrouJusqua) > Date.now()))
  ) {
    return NextResponse.json(
      { error: "Compte verrouillé après trois codes incorrects. Un autre administrateur doit le débloquer.", code: "COMPTE_ADMIN_VERROUILLE" },
      { status: 423, headers: { "cache-control": "no-store, private" } },
    );
  }

  const phraseEncodee = request.headers.get("x-admin-security-phrase")?.trim() ?? "";
  if (!phraseEncodee) {
    return NextResponse.json(
      { error: "Saisissez votre code personnel (8 caractères).", code: CODE_PHRASE_SECURITE_REQUISE },
      { status: 428, headers: { "cache-control": "no-store, private" } },
    );
  }

  if (proprietaire) {
    const limite = await consommerLimiteConnexion("verification", request, adresse);
    if (limite === "indisponible") return reponseLimiteConnexionIndisponible();
    if (limite === "limitee") return reponseLimiteConnexion();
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
  const codeValide = async (code: typeof codePersonnel) =>
    Boolean(code && phraseSecuriteValide(phrase) &&
      await verifierPhraseSecurite(phrase, code.salt, code.phrase_hash));
  const codePersonnelValide = await codeValide(codePersonnel);
  if (!codePersonnelValide) {
    const { data: verrouCree, error: erreurTentatives } = await admin.rpc("noter_echec_code_securite_admin", {
      p_email: adresse,
      p_ip_hash: empreinteIpRequete(request),
      p_user_agent: request.headers.get("user-agent")?.slice(0, 512) ?? null,
    });
    if (erreurTentatives) {
      console.error("[mgs-admin-step-up] Mise à jour des tentatives impossible.", erreurTentatives.code);
      return NextResponse.json(
        { error: "La vérification de sécurité est indisponible." },
        { status: 503, headers: { "cache-control": "no-store, private" } },
      );
    }
    const { data: etatApresEchec, error: erreurEtat } = await admin
      .from("admin_security_attempts")
      .select("failed_attempts,locked_at")
      .eq("admin_email", adresse)
      .maybeSingle();
    if (erreurEtat || !etatApresEchec) {
      console.error("[mgs-admin-step-up] État après échec illisible.", erreurEtat?.code);
      return NextResponse.json(
        { error: "Le verrouillage de sécurité est temporairement indisponible." },
        { status: 503, headers: { "cache-control": "no-store, private" } },
      );
    }
    if (
      (!proprietaire && (typeof verrouCree === "string" ||
        etatApresEchec.locked_at ||
        etatApresEchec.failed_attempts >= 3))
    ) {
      await journaliserAction(admin, adresse, {
        action: "compte_administrateur_verrouille",
        cible: "platform_admins",
        cible_id: adresse,
        avant: { acces_verrouille: false },
        apres: { acces_verrouille: true },
        detail: { motif: "trois_codes_personnels_incorrects" },
      });
      return NextResponse.json(
        { error: "Compte verrouillé après trois codes incorrects. Un autre administrateur doit le débloquer.", code: "COMPTE_ADMIN_VERROUILLE" },
        { status: 423, headers: { "cache-control": "no-store, private" } },
      );
    }
    return NextResponse.json(
      { error: "Code de sécurité incorrect.", code: CODE_PHRASE_SECURITE_INCORRECTE },
      { status: 403, headers: { "cache-control": "no-store, private" } },
    );
  }

  const { data: reinitialise, error: erreurReinitialisation } = await admin.rpc("reinitialiser_echecs_code_securite_admin", {
    p_email: adresse,
  });
  if (erreurReinitialisation) {
    console.error("[mgs-admin-step-up] Réinitialisation des tentatives impossible.", erreurReinitialisation.code);
    return NextResponse.json(
      { error: "La vérification de sécurité est indisponible." },
      { status: 503, headers: { "cache-control": "no-store, private" } },
    );
  }
  if (reinitialise !== true && !proprietaire) {
    return NextResponse.json(
      { error: "Compte verrouillé après trois codes incorrects. Un autre administrateur doit le débloquer.", code: "COMPTE_ADMIN_VERROUILLE" },
      { status: 423, headers: { "cache-control": "no-store, private" } },
    );
  }
  if (proprietaire) await reinitialiserLimiteConnexion("verification", adresse);
  return null;
}

/** Une action courante exige le code de sécurité, sans renvoyer un code e-mail. */
export function exigerCodePersonnel(request: Request, email: string): Promise<NextResponse | null> {
  return exigerCodeSecurite(request, email);
}

/** Une action critique exige une validation TOTP récente. */
export async function exigerReauthentification(request: Request, email: string): Promise<NextResponse | null> {
  let admin: ReturnType<typeof getAdminClient>;
  try {
    admin = getAdminClient();
  } catch {
    return NextResponse.json(
      { error: "La vérification de sécurité est indisponible." },
      { status: 503, headers: { "cache-control": "no-store, private" } },
    );
  }
  const { data, error } = await admin
    .from("admin_authenticators")
    .select("verified")
    .eq("admin_email", email.trim().toLowerCase())
    .maybeSingle();
  if (error) {
    console.error("[mgs-admin-step-up] Lecture du facteur TOTP impossible.", error.code);
    return NextResponse.json(
      { error: "La vérification de sécurité est indisponible." },
      { status: 503, headers: { "cache-control": "no-store, private" } },
    );
  }
  if (data?.verified !== true) {
    return NextResponse.json(
      {
        error: "Configurez votre application d’authentification dans le menu Compte avant d’effectuer cette action.",
        code: "AUTHENTIFICATEUR_A_CONFIGURER",
      },
      { status: 428, headers: { "cache-control": "no-store, private" } },
    );
  }
  if (!reauthentificationRecente(request, email)) {
    return reponseReauthentificationRequise();
  }
  return null;
}
