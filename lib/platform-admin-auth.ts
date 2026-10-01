import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

import { reponseOrigineRefusee, verifierOrigineMutation } from "@/lib/admin-origines";
import {
  NIVEAUX_ADMINISTRATION,
  RANG_DES_NIVEAUX,
  estNiveauAdministration,
  type NiveauAdministration,
} from "@/lib/niveaux-administration";
import { creerClientServeur } from "@/lib/supabase/server";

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
 * Trois niveaux, dans un ordre strict — `lecture` < `admin` < `superadmin` —
 * que les migrations decrivent et que `requirePlatformAdmin` applique. Les
 * valeurs sont celles de la colonne `platform_admins.role` : le niveau et le
 * role sont volontairement le meme mot, pour qu'aucune chaine ne puisse les
 * separer.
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
  /** Les niveaux, du plus faible au plus fort. Un role inconnu n'en fait pas partie. */
  NIVEAUX_ADMINISTRATION,
  /**
   * Rang de chaque niveau. La comparaison se fait par ce rang, jamais par
   * comparaison de chaines : l'ordre des niveaux est une regle du code, il ne
   * doit pas dependre de l'ordre d'ecriture du tableau.
   */
  RANG_DES_NIVEAUX,
  type NiveauAdministration,
};

/**
 * Niveau exige par une route qui n'en demande pas.
 *
 * C'est `admin` et non `lecture` : toutes les routes qui appellent la garde
 * sans second argument espere deja au moins le droit d'agir, et le choix par
 * defaut doit etre le plus exigeant pour qu'une route oubliee ne passe pas en
 * lecture par accident.
 */
export const NIVEAU_ADMIN_PAR_DEFAUT: NiveauAdministration = "admin";

/** Role accorde par `MGS_ADMIN_EMAIL`, seule voie qui ne passe pas par le registre. */
const NIVEAU_DU_FILET_SECOURS: NiveauAdministration = "superadmin";

/**
 * Resultat de la garde : `{ email, role }` quand la personne a le niveau
 * demande, `{ response }` sinon, response etant deja prete a etre renvoyee.
 * Les deux formes restent discriminées par `"response" in resultat`, comme
 * avant : les appelants existants n'ont pas change.
 */
export type ResultatGarde =
  | { readonly email: string; readonly role: NiveauAdministration }
  | { readonly response: NextResponse };

/** Un compte est administrateur de la plateforme s'il a un role, quel qu'il soit.
 *
 * Elle leve quand le registre est illisible ET que l'adresse n'est pas
 * `MGS_ADMIN_EMAIL` : les deux appelants qui l'utilisent — la garde de la page
 * d'accueil et la resolution d'agent de `lib/agency-requests.ts` — respondaient
 * 503 dans ce cas, et une absence d'inscription qu'on n'a pas reussi a verifier
 * n'a pas a leur etre servie comme un droit refuse.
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
 * L'ordre est deliberement inverse de celui de la migration 202609290007 : le
 * registre passe en premier, y compris quand il ne connait pas l'adresse. Le
 * filet de secours sert quand la base est muette ou vide, pas pour corriger
 * une reponse du registre — sinon un registre a jour n'aurait aucun effet, et
 * retirer une adresse du registre serait sans consequence.
 *
 * Une valeur de role illisible — colonne absente, valeur hors liste — ne vaut
 * pas superadmin : elle retombe sur le defaut de la colonne, `admin`, qui est
 * le role d'une inscription nouvelle. Refuser serait plus strict mais
 * verrouillerait une personne dont la ligne est incomplete.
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
    // s'il vaut `lecture`. Le filet ne doit jamais rehausser un compte, sinon
    // une inscription restreinte au registre serait sans effet.
    if (data) return niveauLisible(data.role);
  } catch (erreur) {
    // Choix explicite : la base muette ne doit pas fermer la console a
    // l'administrateur en service. On tente le filet ; si l'adresse n'y est
    // pas, l'erreur est remontee pour que l'appelant reponde 503 «
    // temporairement indisponible » plutot que 403, qui affirmerait au demandeur
    // une absence d'inscription qu'on n'a pas reussi a verifier. C'est aussi le
    // comportement d'avant cette refonte, donc aucun appelant ne change de
    // comportement sur une panne.
    console.warn("[mgs-admin] Registre des administrateurs illisible :", erreur);
    if (!estAdresseDuFilet(adresse)) throw erreur;
  }

  if (!estAdresseDuFilet(adresse)) return null;
  console.warn(
    "[mgs-admin] MGS_ADMIN_EMAIL accorde un role sans ligne au registre :",
    NIVEAU_DU_FILET_SECOURS,
  );
  return NIVEAU_DU_FILET_SECOURS;
}

/** Configuration Supabase du deploiement, ou `null` si elle manque. */
function configuration() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const cleAnonyme = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && cleAnonyme ? { url, cleAnonyme } : null;
}

/** `MGS_ADMIN_EMAIL` existe pour qu'un registre vide ou muet ne bloque personne. */
function estAdresseDuFilet(adresse: string): boolean {
  return adresse === process.env.MGS_ADMIN_EMAIL?.trim().toLowerCase();
}

/** Traduit la valeur de la colonne en un niveau du code, sans jamais l'inventer. */
function niveauLisible(valeur: unknown): NiveauAdministration {
  if (estNiveauAdministration(valeur)) return valeur;
  console.warn("[mgs-admin] Role d'administration illisible au registre :", valeur);
  return "admin";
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
 * Garde d'acces administrateur de la plateforme, a trois niveaux.
 *
 * `niveau` designe le minimum exige par la route ; sans second argument la
 * garde exige `admin`, ce qui est le niveau de tous les appels existants. Les
 * refus sont distincts et le restent : 401 quand il n'y a pas de session — le
 * client doit se connecter —, 403 quand la session existe mais ne donne pas le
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
    console.error("[mgs-admin] Session illisible.", erreur);
    return {
      response: NextResponse.json({ error: "Accès temporairement indisponible." }, { status: 503 }),
    };
  }

  if (!session.email) {
    return {
      response: NextResponse.json({ error: "Connexion requise." }, { status: 401 }),
    };
  }

  let role: NiveauAdministration | null;
  try {
    role = await roleAdministrationPlateforme(session.supabase, session.email);
  } catch (erreur) {
    console.error("[mgs-admin] Lecture du registre impossible.", erreur);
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
  const rangExige = estNiveauAdministration(niveau) ? RANG_DES_NIVEAUX[niveau] : RANG_DES_NIVEAUX.superadmin;

  if (RANG_DES_NIVEAUX[role] < rangExige) {
    return {
      response: NextResponse.json(
        { error: `Droits insuffisants : cette action exige le rôle « ${niveau} », le compte est « ${role} ».` },
        { status: 403 },
      ),
    };
  }

  return { email: session.email.trim().toLowerCase(), role };
}
