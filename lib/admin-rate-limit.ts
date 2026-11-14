import { createHmac } from "node:crypto";

import { NextResponse } from "next/server";

import { configurationServiceDisponible, getAdminClient } from "./supabase-admin";

/**
 * Limitation de debit des entrees dans le centre de controle.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI ELLE EST ICI, ET PAS SEULEMENT CHEZ SUPABASE
 * ---------------------------------------------------------------------------
 * Supabase Auth applique deja ses propres limites. Elles protegent le service,
 * pas la console : leur valeur appartient au prestataire, elle peut etre
 * relevee pour un autre client du meme projet, et elle ne couvre pas un chemin
 * d'appel ajoute plus tard. Un code personnel de huit caractères reste une
 * preuve courte : sans compteur d'essais, la seule barriere est le nombre de
 * combinaisons, pas le nombre de tentatives.
 *
 * Le compteur vit en base (`public.admin_auth_rate_limit_events`) pour compter
 * juste derriere plusieurs instances serverless. Les adresses n'y sont jamais
 * ecrites en clair : `empreinte()` les transforme en HMAC-SHA-256 avec la cle
 * de service comme secret, et la ligne expire au bout d'un jour.
 *
 * ---------------------------------------------------------------------------
 * SANS COMPTEUR, AUCUNE TENTATIVE N'EST AUTORISEE
 * ---------------------------------------------------------------------------
 * Si la table, la fonction ou la configuration manque, les routes refusent
 * temporairement la tentative avec un 503 : elles ne prétendent pas qu'une
 * limite a été appliquée. Ce refus est distinct du 429 qui signifie que la
 * fenêtre est pleine, et chaque incident est journalisé sans adresse.
 *
 * Le succes, lui, remet le compteur de l'adresse a zero. Les essais d'une
 * meme IP ne sont pas remis a zero : plusieurs personnes peuvent la partager,
 * et l'authentification d'une seule ne prouve rien pour les autres.
 */

export type ActionLimiteConnexion = "connexion" | "verification" | "session";
export type ResultatLimiteConnexion = "autorisee" | "limitee" | "indisponible";

/** Duree annoncee au client quand la fenetre est pleine (15 minutes). */
export const LIMITE_FENETRE_SECONDES = 15 * 60;

const ACTIONS: readonly ActionLimiteConnexion[] = ["connexion", "verification", "session"];

function estActionLimite(valeur: string): valeur is ActionLimiteConnexion {
  return (ACTIONS as readonly string[]).includes(valeur);
}

/**
 * Empreinte stable et non reversible d'une adresse ou d'une IP.
 *
 * `SUPABASE_SERVICE_ROLE_KEY` sert de secret HMAC. Ce n'est pas un usage
 * cryptographique detourne : la cle reste cote serveur, elle n'est jamais
 * exposee, et une empreinte sans elle ne permet pas de retrouver l'adresse par
 * dictionnaire. Le jour ou la cle tourne, les anciennes lignes ne sont plus
 * comparables — ce qui est acceptable, elles expirent en vingt-quatre heures.
 */
function empreinte(valeur: string): string | null {
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!cle) return null;
  return createHmac("sha256", cle)
    .update(valeur.trim().toLowerCase())
    .digest("hex");
}

/**
 * Adresse IP de l'appelant, telle que le proxy la presente.
 *
 * Vercel renseigne `x-vercel-forwarded-for`; les autres proxies utilisent
 * `x-forwarded-for`, puis `x-real-ip`. Une valeur absente donne une empreinte
 * commune a tous les appels sans IP : le compteur par IP devient alors plus
 * severe, jamais plus permissif. La premiere valeur d'une liste est la seule
 * qui designe le client reel.
 */
export function adresseIpRequete(request: Request): string {
  const entete = request.headers.get("x-vercel-forwarded-for")
    ?? request.headers.get("x-forwarded-for")
    ?? request.headers.get("x-real-ip")
    ?? "inconnue";
  return entete.split(",")[0]?.trim() || "inconnue";
}

/** Empreinte HMAC d'une IP pour les alertes, sans conserver l'adresse en clair. */
export function empreinteIpRequete(request: Request): string | null {
  return empreinte(adresseIpRequete(request));
}

/**
 * Renvoie si la tentative est admise, limitee ou impossible a verifier.
 *
 * @param action `connexion` pour l'envoi d'un lien, `session` pour son échange,
 *               `verification` pour la validation du code personnel.
 * @param email  adresse visee ; pour un flux sans adresse (PKCE), l'appelant
 *               passe une valeur unique afin que le compteur par IP reste
 *               seul juge.
 */
export async function consommerLimiteConnexion(
  action: ActionLimiteConnexion,
  request: Request,
  email: string,
): Promise<ResultatLimiteConnexion> {
  if (!estActionLimite(action)) return "indisponible";
  if (!configurationServiceDisponible()) {
    console.error("[mgs-admin] Limitation de connexion indisponible : configuration absente.");
    return "indisponible";
  }

  const emailHash = empreinte(email);
  const ipHash = empreinte(adresseIpRequete(request));
  if (!emailHash || !ipHash) {
    console.error("[mgs-admin] Limitation de connexion indisponible : empreinte impossible.");
    return "indisponible";
  }

  try {
    const { data, error } = await getAdminClient().rpc("consume_admin_auth_rate_limit", {
      p_action: action,
      p_email_hash: emailHash,
      p_ip_hash: ipHash,
    });
    if (error) {
      // La migration peut ne pas etre appliquee sur un deploiement ancien. Le
      // message de PostgREST ne contient aucune donnee personnelle.
      console.error("[mgs-admin] Limitation de connexion indisponible.", {
        code: typeof error.code === "string" ? error.code : undefined,
      });
      return "indisponible";
    }
    if (typeof data !== "boolean") {
      console.error("[mgs-admin] Limitation de connexion indisponible : réponse invalide.");
      return "indisponible";
    }
    return data ? "autorisee" : "limitee";
  } catch (erreur) {
    console.error("[mgs-admin] Limitation de connexion en erreur.", {
      nom: erreur instanceof Error ? erreur.name : undefined,
    });
    return "indisponible";
  }
}

/** Efface les essais d'une adresse apres une authentification reussie. */
export async function reinitialiserLimiteConnexion(
  action: ActionLimiteConnexion,
  email: string,
): Promise<void> {
  if (!configurationServiceDisponible()) return;
  const emailHash = empreinte(email);
  if (!emailHash) return;

  try {
    const { error } = await getAdminClient().rpc("reset_admin_auth_rate_limit", {
      p_action: action,
      p_email_hash: emailHash,
    });
    if (error) {
      console.error("[mgs-admin] Remise a zero de la limitation impossible.", {
        code: typeof error.code === "string" ? error.code : undefined,
      });
    }
  } catch (erreur) {
    console.error("[mgs-admin] Remise a zero de la limitation en erreur.", {
      nom: erreur instanceof Error ? erreur.name : undefined,
    });
  }
}

/**
 * Refus unique de la limitation : `429`, sans dire si l'adresse existe.
 *
 * `Retry-After` reprend la fenetre complete, pas le temps restant exact : le
 * serveur ne conserve pas l'horodatage du premier essai, et annoncer une valeur
 * trop courte ferait echouer une nouvelle tentative legitime.
 */
export function reponseLimiteConnexion(): NextResponse {
  return NextResponse.json(
    { error: "Trop de tentatives de connexion. Réessayez dans quinze minutes." },
    {
      status: 429,
      headers: {
        "Cache-Control": "no-store, private",
        "Retry-After": String(LIMITE_FENETRE_SECONDES),
      },
    },
  );
}

/** Refus temporaire quand le compteur ne peut pas garantir la limite. */
export function reponseLimiteConnexionIndisponible(): NextResponse {
  return NextResponse.json(
    { error: "La vérification anti-tentatives est temporairement indisponible. Réessayez dans un instant." },
    {
      status: 503,
      headers: {
        "Cache-Control": "no-store, private",
        "Retry-After": "60",
      },
    },
  );
}
