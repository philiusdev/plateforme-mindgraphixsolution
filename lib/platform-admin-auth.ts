import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { reponseOrigineRefusee, verifierOrigineMutation } from "@/lib/admin-origines";
import {
  NOM_COOKIE_ACTIVITE,
  activiteRecente,
  optionsCookieActivite,
  sessionDebutDepuisValeur,
  valeurActivite,
  valeurCookie,
} from "@/lib/admin-session-idle";
import {
  NIVEAUX_ADMINISTRATION,
  RANG_DES_NIVEAUX,
  estNiveauAdministration,
  roleAutoriseNiveau,
  type NiveauAdministration,
} from "@/lib/niveaux-administration";
import { verifierSessionAdministrateur } from "@/lib/mgs-api/admin-auth";
import {
  estPermissionAdministration,
  roleAutorisePermission,
  type PermissionAdministration,
} from "@/lib/permissions-administration";
import { verifierLimiteAdmin, PROFIL_MODEREE } from "@/lib/rate-limit-admin-http";

/**
 * La porte unique de l'administration de la plateforme : qui a le droit
 * d'entrer dans la console, et a quel niveau.
 *
 * La source de verite est le registre tenu par `mgs-vps` (Better Auth + TOTP),
 * interroge par `verifierSessionAdministrateur()` a chaque requete gardee :
 * la console ne lit plus aucun registre en direct et ne duplique aucune de
 * ses regles. Les anciennes lectures par client base de donnees injecte sont
 * retirees ci-dessous et refusent explicitement.
 *
 * ---------------------------------------------------------------------------
 * LA REGLE DES NIVEAUX N'EST PAS ICI
 * ---------------------------------------------------------------------------
 * Les roles du registre sont partages avec les boutiques clientes. Les roles
 * specialises restent limites aux permissions MGS definies ci-dessous.
 *
 * Mais leur DEFINITION est dans `lib/niveaux-administration.ts`, qui n'a aucune
 * dependance : la console doit pouvoir comparer deux niveaux pour decide quels
 * onglets montrer, et importer cette regle depuis ici l'entrainerait dans le
 * bundle client avec `next/headers`. Elle est donc reexportee ci-dessous —
 * meme chemin d'import qu'avant pour les appelants, une seule definition
 * reellement. Ne pas la redefinir ici : deux listes divergeraient au premier
 * changement de migration.
 */
export {
  /** Les roles acceptes par la base. Une valeur inconnue ferme l'acces. */
  NIVEAUX_ADMINISTRATION,
  RANG_DES_NIVEAUX,
  type NiveauAdministration,
};

/**
 * Niveau exige par une route qui n'en demande pas.
 *
 * C'est `administrator` et non `read_only` : toutes les routes qui appellent la garde
 * sans second argument espere deja au moins le droit d'agir, et le choix par
 * defaut doit etre le plus exigeant pour qu'une route oubliee ne passe pas en
 * lecture par accident.
 */
export const NIVEAU_ADMIN_PAR_DEFAUT: NiveauAdministration = "administrator";

/**
 * Resultat de la garde : `{ email, role }` quand la personne a le niveau
 * demande, `{ response }` sinon, response etant deja prete a etre renvoyee.
 * Les deux formes restent discriminees par `"response" in resultat`, comme
 * avant : les appelants existants n'ont pas change.
 */
export type ResultatGarde =
  | { readonly email: string; readonly role: NiveauAdministration }
  | { readonly response: NextResponse };

/**
 * Verifie qu'une adresse authentifiee a un role dans le registre.
 *
 * Lecture historique par client injecte : retiree. Le registre est lu par
 * `mgs-vps` via `verifierSessionAdministrateur(entetes)`, qui exige les
 * en-tetes de la requete (cookie ou jeton) : sans eux, la console ne peut
 * rien affirmer sur l'adresse. Plutot qu'un faux role, refus explicite :
 * `false`, jamais un acces accorde sur une lecture absente. Les pages qui
 * appellent encore cette fonction doivent passer par
 * `verifierSessionAdministrateur`, comme `app/page.tsx`.
 */
export async function estAdministrateurPlateforme(
  _clientIgnore: unknown,
  email: string | null | undefined,
): Promise<boolean> {
  return (await roleAdministrationPlateforme(_clientIgnore, email)) !== null;
}

/**
 * Role d'administration d'une adresse, ou `null` si elle n'est pas au registre.
 *
 * Meme retrait que ci-dessus : le premier parametre (ancien client de base)
 * est ignore et aucun role n'est deduit d'une adresse seule. Le role fait foi
 * uniquement dans la reponse de session de `mgs-vps`, relue par
 * `requirePlatformAdmin`.
 */
export async function roleAdministrationPlateforme(
  _clientIgnore: unknown,
  _email: string | null | undefined,
): Promise<NiveauAdministration | null> {
  return null;
}

/**
 * Verifie l'inscription d'une adresse avant d'envoyer un lien.
 *
 * Retiree avec la lecture directe du registre : `POST /v1/admin/connexion`
 * cote `mgs-vps` est la seule porte, avec la meme reponse pour une adresse
 * connue et inconnue (anti-enumeration). Sans requete a relayer, la console
 * ne peut donc rien confirmer : `false`, jamais une inscription supposee.
 */
export async function emailInscritAuRegistre(
  _email: string | null | undefined,
): Promise<boolean> {
  return false;
}

/**
 * Reponse unique renvoyee quand le registre ne connait pas l'adresse.
 *
 * Elle ne dit ni que le registre existe, ni qu'une inscription y est
 * possible : un refus d'acces qui explique la regle invite a la contourner.
 * Le constat precis reste dans les journaux serveur.
 */
export const MESSAGE_ACCES_REFUSE =
  "Accès refusé. Contactez un administrateur si vous pensez que vos accès devraient être actifs.";

/**
 * Refus d'une session devenue inactive.
 *
 * `401` et non `403` : le client sait deja interpreter ce statut comme « la
 * session a expire, reconnecte-toi ». Le message ne dit pas si l'adresse est
 * encore administrateur — elle n'a simplement plus servi depuis trop longtemps.
 */
function reponseSessionInactive(): NextResponse {
  return NextResponse.json(
    { error: "Session inactive. Reconnectez-vous pour continuer." },
    { status: 401, headers: { "Cache-Control": "no-store, private" } },
  );
}

/**
 * Efface le cookie d'activite (et les anciens cookies `sb-*` historiques) quand l'inactivite est constatee.
 *
 * Sans cette suppression, le jeton resterait dans le navigateur : la garde le
 * refuserait a chaque appel, mais un autre onglet pourrait le presenter a une
 * route non gardee, et l'utilisateur croirait sa session encore ouverte. Le
 * cookie d'activite part avec les autres ; la prochaine entree exigera une
 * preuve d'identite complete.
 */
async function fermerSessionInactive(): Promise<void> {
  try {
    const magasin = await cookies();
    for (const cookie of magasin.getAll()) {
      if (cookie.name.startsWith("sb-") || cookie.name === NOM_COOKIE_ACTIVITE) {
        magasin.delete(cookie.name);
      }
    }
  } catch {
    // Rendu en lecture seule (Server Component) : la reponse 401 suffit, le
    // navigateur sera redirige vers la connexion.
    /* volontaire : best-effort */
    console.debug("[platform-admin-auth] Effacement des cookies impossible en lecture seule ; la reponse 401 suffit.");
  }
}

/**
 * Repousse l'echeance d'inactivite apres un appel autorise.
 *
 * Le cookie est ecrit ici, dans un Route Handler, et non dans `proxy.ts` : le
 * proxy ne sait pas qui est connecte et rafraichirait l'echeance d'une session
 * deja rejetee. Le rafraichissement suit donc la decision d'acces, pas le
 * simple passage d'une requete.
 */
async function rafraichirActivite(email: string, valeurExistante: string | null | undefined): Promise<void> {
  const sessionDebut = sessionDebutDepuisValeur(valeurExistante) ?? Date.now();
  const valeur = valeurActivite(email, Date.now(), sessionDebut);
  if (!valeur) return;

  try {
    const magasin = await cookies();
    magasin.set(NOM_COOKIE_ACTIVITE, valeur, optionsCookieActivite());
  } catch {
    // Meme raison : un rendu ne peut pas ecrire de cookie. L'echeance reste
    // celle posee par la derniere route, ce qui ne fait qu'avancer la
    // reconnexion, jamais la reculer.
  }
}

/**
 * Applique le contrôle d'activité à toute session administrateur, y compris
 * les routes d'administration d'un espace.
 */
export async function verifierActiviteAdmin(
  request: Request,
  email: string,
): Promise<NextResponse | null> {
  const emailConnecte = email.trim().toLowerCase();
  const preuveActivite = valeurCookie(request, NOM_COOKIE_ACTIVITE);
  if (!activiteRecente(preuveActivite, emailConnecte)) {
    await fermerSessionInactive();
    return reponseSessionInactive();
  }

  await rafraichirActivite(emailConnecte, preuveActivite);

  return null;
}

/**
 * Refuse les sessions dont le compte administrateur est verrouille.
 *
 * Lecture historique directe de la table des tentatives : retiree. Le
 * verrouillage est desormais applique par `mgs-vps` sur les actions sensibles
 * (code personnel, reinitialisation TOTP) et expose pour la gestion dans
 * `/v1/admin/platform-admins` ; la reponse de session ne le porte pas. Plutot
 * qu'accorder l'acces sur un etat inconnu, tout appelant historique recoit un
 * refus explicite `503`. La garde vivante `requirePlatformAdmin` ne depend
 * pas de cette lecture : elle est portee par la session verifiee cote API.
 */
export async function verifierVerrouillageAdmin(
  _email: string,
): Promise<NextResponse | null> {
  return NextResponse.json(
    {
      error: "Vérification de sécurité temporairement indisponible.",
      code: "VERROUILLAGE_ADMIN_NON_PORTE",
    },
    { status: 503, headers: { "Cache-Control": "no-store, private" } },
  );
}

/**
 * Garde d'acces administrateur de la plateforme, a trois niveaux.
 *
 * `niveau` designe le minimum exige par la route ; sans second argument la
 * garde exige `admin`, ce qui est le niveau de tous les appels existants. Les
 * refus sont distincts et le restent : 401 quand il n'y a pas de session ou
 * quand elle n'a pas servi depuis trop longtemps — le client doit se
 * connecter —, 403 quand la session existe mais ne donne pas le
 * droit, lui-meme divise en « pas administrateur » et « administrateur sans le
 * niveau demande ». Un tiers ne peut pas les distinguer sans jeton, mais la
 * personne qui vient se heurter a un 403, elle, doit comprendre ce qui lui
 * manque : « vous n'etes pas administrateur » et « vous n'avez pas les droits »
 * n'appellent pas la meme correction.
 */
export async function requirePlatformAdmin(
  request: Request,
  niveau: NiveauAdministration = NIVEAU_ADMIN_PAR_DEFAUT,
): Promise<ResultatGarde> {
  // Avant toute lecture de cookie ou de base : une requete dont l'origine n'est
  // pas la notre ne doit rien divulguer ni atteindre la base.
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) return { response: reponseOrigineRefusee(origine.motif) };

  // L'authentification de la console est faite par `mgs-vps` (Better Auth +
  // TOTP). L'API verifie la signature de la session, la marque du second
  // facteur et le role du registre ; la console ne duplique aucune de ces
  // regles.
  const entetes = new Headers();
  const cookie = request.headers.get("cookie");
  if (cookie) entetes.set("cookie", cookie);
  const authorization = request.headers.get("authorization");
  if (authorization) entetes.set("authorization", authorization);

  const session = await verifierSessionAdministrateur(entetes);
  if (!session.ok) {
    return {
      response: NextResponse.json(
        { error: session.message, code: session.code },
        { status: session.status, headers: { "Cache-Control": "no-store, private" } },
      ),
    };
  }

  // La session Better Auth peut vivre 30 jours ; la console garde sa propre
  // fenetre d'inactivite de 12 heures et sa limite absolue de 12 heures. La
  // preuve est signee et liee a l'adresse, donc un cookie vole ne la prolonge
  // pas.
  const reponseActivite = await verifierActiviteAdmin(request, session.email);
  if (reponseActivite) return { response: reponseActivite };

  const roleDemande = estNiveauAdministration(niveau) ? niveau : "owner";
  if (!roleAutoriseNiveau(session.role, roleDemande)) {
    return {
      response: NextResponse.json(
        {
          error: `Droits insuffisants : cette action exige le rôle « ${roleDemande} », le compte est « ${session.role} ».`,
        },
        { status: 403 },
      ),
    };
  }

  const reponseDebit = verifierLimiteAdmin(
    PROFIL_MODEREE,
    "admin-console",
    request,
    session.email,
  );
  if (reponseDebit) return { response: reponseDebit };

  return { email: session.email, role: session.role };
}

/**
 * Garde par ressource et action. Les permissions sont explicites dans le code
 * et resolues par role, sans supposer une hierarchie entre metiers.
 */
export async function requirePlatformPermission(
  request: Request,
  permission: PermissionAdministration,
): Promise<ResultatGarde> {
  if (!estPermissionAdministration(permission)) {
    return {
      response: NextResponse.json({ error: "Permission inconnue." }, { status: 403 }),
    };
  }
  const autorisation = await requirePlatformAdmin(request, "read_only");
  if ("response" in autorisation) return autorisation;
  if (!roleAutorisePermission(autorisation.role, permission)) {
    return {
      response: NextResponse.json(
        { error: `Droits insuffisants : le rôle « ${autorisation.role} » n’autorise pas cette action.` },
        { status: 403 },
      ),
    };
  }
  return autorisation;
}
