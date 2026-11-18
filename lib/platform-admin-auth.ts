import { createClient, type SupabaseClient } from "@supabase/supabase-js";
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
import { creerClientServeur } from "@/lib/supabase/server";
import { getAdminClient } from "@/lib/supabase-admin";
import {
  estPermissionAdministration,
  roleAutorisePermission,
  type PermissionAdministration,
} from "@/lib/permissions-administration";
import { roleDepuisRegistre } from "@/lib/roles-administration";
import { ADMIN_PROPRIETAIRE_EMAIL } from "@/lib/admin-security-phrase";
import { verifierLimiteAdmin, PROFIL_MODEREE } from "@/lib/rate-limit-admin-http";

/**
 * La porte unique de l'administration de la plateforme : qui a le droit
 * d'entrer dans la console, et a quel niveau.
 *
 * La source de verite est `public.platform_admins`, et non une variable
 * d'environnement : c'est le meme registre que celui que consultent les
 * politiques RLS de FasoMode et Royal Shop. Une seule adresse pilote donc
 * tous les espaces, et un administrateur ajoute une fois l'est partout.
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
 * Une adresse absente n'a aucun acces. Si le registre est illisible, l'erreur
 * remonte afin que la garde refuse l'acces plutot que d'accorder un secours.
 */
export async function estAdministrateurPlateforme(
  supabase: SupabaseClient,
  email: string | null | undefined,
): Promise<boolean> {
  return (await roleAdministrationPlateforme(supabase, email)) !== null;
}

/**
 * Role d'administration d'une adresse, ou `null` si elle n'est pas au registre.
 *
 * `supabase` doit etre un client dont les requetes partent avec le jeton de
 * l'utilisateur : la politique RLS du registre n'autorise `authenticated`, et
 * la cle anonyme seule ne verrait aucune ligne. C'est aussi pourquoi
 * `droits_administration()` n'est pas appelee ici : elle est reservee a la cle
 * `service_role`, et la garde n'a pas a la possessionner pour lire la seule
 * ligne que l'administrateur a le droit de lire.
 *
 * Le registre est la seule source de droits. Une adresse absente n'est jamais
 * autorisee par une variable d'environnement ou par un compte Supabase seul.
 *
 * Une valeur de role illisible — valeur hors liste ou schema inattendu — ne
 * donne aucun acces. Le defaut de la colonne ne s'applique qu'a la creation
 * d'une ligne, jamais a l'interpretation d'une ligne existante.
 *
 * Le role remonte tel quel : une route qui exige `admin` doit refuser un
 * compte `lecture`, et c'est la seule facon de le faire puisque la garde est
 * aussi la seule porte.
 */
export async function roleAdministrationPlateforme(
  supabase: SupabaseClient,
  email: string | null | undefined,
): Promise<NiveauAdministration | null> {
  const adresse = email?.trim().toLowerCase();
  if (!adresse) return null;

  try {
    const { data, error } = await supabase
      .from("platform_admins")
      .select("role")
      .eq("email", adresse)
      .maybeSingle();
    if (error) throw error;
    // Le registre a repondu et connait l'adresse : son role fait foi, meme
    // s'il vaut `lecture`.
    if (data) {
      const role = niveauLisible(data.role);
      if (!role) throw new Error("Rôle de registre illisible.");
      return role;
    }
  } catch (erreur) {
    console.error("[mgs-admin] Registre des administrateurs illisible.", {
      code: codeErreurJournal(erreur),
    });
    throw erreur;
  }

  return null;
}

/**
 * Verifie l'inscription d'une adresse avant d'envoyer un lien. Cette lecture
 * cote serveur rend le refus independant de l'existence d'un utilisateur
 * Supabase et interdit toute inscription implicite.
 */
export async function emailInscritAuRegistre(email: string | null | undefined): Promise<boolean> {
  const adresse = email?.trim().toLowerCase();
  if (!adresse) return false;

  const { data, error } = await getAdminClient()
    .from("platform_admins")
    .select("email")
    .eq("email", adresse)
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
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

/** Configuration Supabase du deploiement, ou `null` si elle manque. */
function configuration() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const cleAnonyme = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && cleAnonyme ? { url, cleAnonyme } : null;
}

/** Traduit la valeur de la colonne en un niveau du code, sans jamais l'inventer. */
function niveauLisible(valeur: unknown): NiveauAdministration | null {
  const role = roleDepuisRegistre(valeur);
  if (role) return role;
  console.warn("[mgs-admin] Rôle d’administration illisible au registre.");
  return null;
}

function codeErreurJournal(erreur: unknown): string | undefined {
  if (!erreur || typeof erreur !== "object" || !("code" in erreur)) return undefined;
  const code = (erreur as { code?: unknown }).code;
  return typeof code === "string" && /^[A-Z0-9_-]{1,32}$/.test(code) ? code : undefined;
}

/**
 * Retrouve la session de la personne connectee.
 *
 * Deux sources, dans cet ordre :
 *
 *  1. Le cookie `httpOnly` pose par `/api/admin/session`. C'est la source
 *     normale, celle du tableau de bord. Le cookie n'est pas lisible en
 *     JavaScript : une faille XSS ne peut pas voler la session.
 *  2. L'en-tete `Authorization: Bearer`, pour les appels d'API faits depuis un
 *     script ou un autre poste.
 *
 * Les deux ne doivent pas pouvoir diverger : c'etait precisement le probleme
 * quand la page lisait le cookie et l'API le seul en-tete Bearer — l'ecran
 * pouvait s'afficher alors que toutes les requetes etaient refusees.
 */
async function sessionDeLaRequete(request: Request): Promise<{
  supabase: SupabaseClient;
  email: string | null;
}> {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const config = configuration();
  if (!config) throw new Error("configuration absente");

  if (token) {
    const supabase = createClient(config.url, config.cleAnonyme, {
      auth: { autoRefreshToken: false, persistSession: false },
      // La cle anonyme ne suffit pas : sans cet en-tete, la lecture du registre
      // partirait en role `anon` et la politique RLS, reservee a
      // `authenticated`, renverrait zero ligne.
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data } = await supabase.auth.getUser(token);
    return { supabase, email: data.user?.email ?? null };
  }

  // Le client serveur lit les cookies de la requete et renvoie le jeton dans
  // l'en-tete de chaque appel : la RLS voit bien `authenticated`.
  const supabase = await creerClientServeur();
  const { data } = await supabase.auth.getUser();
  return { supabase, email: data.user?.email ?? null };
}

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
 * Efface les cookies de la session Supabase quand l'inactivite est constatee.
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

/** Efface aussi les preuves locales quand le compte est verrouillé. */
async function fermerSessionVerrouillee(): Promise<void> {
  try {
    const magasin = await cookies();
    for (const cookie of magasin.getAll()) {
      if (
        cookie.name.startsWith("sb-") ||
        cookie.name === NOM_COOKIE_ACTIVITE
      ) {
        magasin.delete(cookie.name);
      }
    }
  } catch {
    // Un rendu en lecture seule n'a pas de cookie à effacer sur sa réponse.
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
 * Refuse les sessions dont le compte administrateur est verrouillé.
 */
export async function verifierVerrouillageAdmin(email: string): Promise<NextResponse | null> {
  const emailConnecte = email.trim().toLowerCase();
  let verrouillage: { locked_at: string | null; locked_until: string | null } | null = null;
  try {
    const { data: etatSecurite, error: erreurSecurite } = await getAdminClient()
      .from("admin_security_attempts")
      .select("locked_at,locked_until")
      .eq("admin_email", emailConnecte)
      .maybeSingle();
    if (erreurSecurite) throw erreurSecurite;
    verrouillage = etatSecurite;
  } catch (erreur) {
    console.error("[mgs-admin] État de verrouillage illisible.", { code: codeErreurJournal(erreur) });
    return NextResponse.json(
      { error: "Vérification de sécurité temporairement indisponible." },
      { status: 503, headers: { "Cache-Control": "no-store, private" } },
    );
  }
  if (
    emailConnecte !== ADMIN_PROPRIETAIRE_EMAIL &&
    (verrouillage?.locked_at ||
      (typeof verrouillage?.locked_until === "string" && Date.parse(verrouillage.locked_until) > Date.now()))
  ) {
    await fermerSessionVerrouillee();
    return NextResponse.json(
      { error: "Compte administrateur verrouillé. Un autre administrateur doit le débloquer.", code: "COMPTE_ADMIN_VERROUILLE" },
      { status: 423, headers: { "Cache-Control": "no-store, private" } },
    );
  }

  return null;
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

  if (!configuration()) {
    return {
      response: NextResponse.json({ error: "L’accès administrateur n’est pas configuré." }, { status: 503 }),
    };
  }

  let session: { supabase: SupabaseClient; email: string | null };
  try {
    session = await sessionDeLaRequete(request);
  } catch (erreur) {
    console.error("[mgs-admin] Session illisible.", { code: codeErreurJournal(erreur) });
    return {
      response: NextResponse.json({ error: "Accès temporairement indisponible." }, { status: 503 }),
    };
  }

  if (!session.email) {
    return {
      response: NextResponse.json({ error: "Connexion requise." }, { status: 401 }),
    };
  }

  const emailConnecte = session.email.trim().toLowerCase();
  const reponseActivite = await verifierActiviteAdmin(request, emailConnecte);
  if (reponseActivite) return { response: reponseActivite };

  let role: NiveauAdministration | null;
  try {
    role = await roleAdministrationPlateforme(session.supabase, session.email);
  } catch (erreur) {
    console.error("[mgs-admin] Lecture du registre impossible.", { code: codeErreurJournal(erreur) });
    return {
      response: NextResponse.json({ error: "Accès temporairement indisponible." }, { status: 503 }),
    };
  }

  // Session valide, pas d'inscription : 403 et jamais 401. Un 401 dirait a
  // l'appelant « reconnecte-toi », alors que la session est la bonne — il
  // tournerait en boucle sur une connexion qui ne lui ouvrira rien.
  if (!role) {
    return {
      response: NextResponse.json({ error: "Ce compte n’est pas administrateur de la plateforme." }, { status: 403 }),
    };
  }

  // Un niveau inconnu doit fermer la porte, pas l'ouvrir : il se lit comme la
  // demande la plus forte, donc la requete est refusee. Une valeur aberrante
  // venue d'une route ne peut pas suffire a laisser passer un `lecture`.
  const roleDemande = estNiveauAdministration(niveau) ? niveau : "owner";
  if (!roleAutoriseNiveau(role, roleDemande)) {
    return {
      response: NextResponse.json(
        { error: `Droits insuffisants : cette action exige le rôle « ${roleDemande} », le compte est « ${role} ».` },
        { status: 403 },
      ),
    };
  }

  const reponseVerrouillage = await verifierVerrouillageAdmin(emailConnecte);
  if (reponseVerrouillage) return { response: reponseVerrouillage };

  // Limite moderee sur toute la console : les routes de connexion et de code
  // personnel portent la leur, plus stricte ; celle-ci absorbe les rafales
  // sur les ecrans et couvre toute route admin ajoutee demain sans avoir a
  // s'en souvenir. Le refus intervient apres les verifications d'acces : il
  // ne concerne que des requetes qui seraient autrement admises.
  const reponseDebit = verifierLimiteAdmin(PROFIL_MODEREE, "admin-console", request, emailConnecte);
  if (reponseDebit) return { response: reponseDebit };

  return { email: session.email.trim().toLowerCase(), role };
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
