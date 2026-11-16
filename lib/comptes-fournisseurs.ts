import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { getAdminClient } from "./supabase-admin.ts";

/**
 * Comptes GitHub et Vercel personnels des administrateurs : la seule porte
 * qui dechiffre leurs jetons et decide qui peut s'en servir.
 *
 * ---------------------------------------------------------------------------
 * LE PROBLEME RESOLU
 * ---------------------------------------------------------------------------
 * Jusqu'ici, tout le Centre parlait a GitHub et Vercel avec deux jetons de
 * plateforme (MGS_GITHUB_TOKEN, MGS_VERCEL_TOKEN). Un administrateur peut
 * maintenant relier ses propres comptes : ses depots apparaissent dans le
 * Centre, ses nouveaux projets sont publies et deployes chez lui, et, s'il le
 * partage, les administrateurs autorises consultent et modifient ses depots.
 *
 * ---------------------------------------------------------------------------
 * CE QUE CE MODULE GARANTIT
 * ---------------------------------------------------------------------------
 *   1. Le jeton n'existe en clair qu'en memoire serveur. En base, il est
 *      chiffre en AES-256-GCM avec MGS_COMPTES_FOURNISSEURS_CLE ; une fuite de
 *      la table seule ne donne rien. Aucune fonction exportee ne renvoie le
 *      jeton avec les colonnes publiques.
 *   2. Un jeton ne sert qu'a son proprietaire, ou aux autres administrateurs
 *      quand le proprietaire a coche le partage (`shared`). Le controle de role
 *      (github.view, development.edit...) reste celui de la route appelante.
 *   3. Un site cree sur un compte personnel garde ce compte : si le compte est
 *      deconnecte ou illisible, le site n'est PAS rabattu sur les jetons de la
 *      plateforme, qui viseraient un autre proprietaire.
 */

export const FOURNISSEURS_COMPTE = ["github", "vercel"] as const;
export type FournisseurCompte = (typeof FOURNISSEURS_COMPTE)[number];

export const COLONNES_COMPTE_PUBLIC =
  "id,admin_email,provider,account_login,account_name,team_id,team_slug,token_apercu,shared,connected_at,verified_at,updated_at";

export type CompteFournisseurPublic = {
  id: string;
  admin_email: string;
  provider: FournisseurCompte;
  account_login: string;
  account_name: string | null;
  team_id: string | null;
  team_slug: string | null;
  token_apercu: string;
  shared: boolean;
  connected_at: string;
  verified_at: string;
  updated_at: string;
};

type CompteAvecJeton = CompteFournisseurPublic & { token_chiffre: string };

/**
 * Mode de publication de la plateforme (table `admin_provider_mode`).
 *
 * En mode `unique`, seuls les comptes designes ici (ou les jetons serveur de
 * la plateforme si aucun compte n'est designe) servent a toutes les operations,
 * y compris sur les sites existants. Un compte central sans acces a un ancien
 * projet echouera explicitement : le Centre ne retombera pas sur un compte
 * individuel.
 */
export type ModeComptes = {
  mode: "individuel" | "unique";
  compte_github_id: string | null;
  compte_vercel_id: string | null;
  updated_by: string | null;
  updated_at: string | null;
};

const MODE_PAR_DEFAUT: ModeComptes = {
  mode: "individuel",
  compte_github_id: null,
  compte_vercel_id: null,
  updated_by: null,
  updated_at: null,
};

export const MESSAGE_COMPTES_DESACTIVES =
  "Les comptes personnels sont désactivés : la plateforme publie avec un compte GitHub et Vercel unique.";

export async function lireModeComptes(): Promise<ModeComptes> {
  const { data, error } = await getAdminClient()
    .from("admin_provider_mode")
    .select("mode,compte_github_id,compte_vercel_id,updated_by,updated_at")
    .eq("id", true)
    .maybeSingle();
  // Avant la migration 202611070001 : comportement individuel, comme avant.
  if (error?.code === "42P01" || error?.code === "PGRST205") return MODE_PAR_DEFAUT;
  if (error) throw new Error("Le mode de publication de la plateforme est illisible.");
  if (!data) return MODE_PAR_DEFAUT;
  return {
    mode: data.mode === "unique" ? "unique" : "individuel",
    compte_github_id: typeof data.compte_github_id === "string" ? data.compte_github_id : null,
    compte_vercel_id: typeof data.compte_vercel_id === "string" ? data.compte_vercel_id : null,
    updated_by: typeof data.updated_by === "string" ? data.updated_by : null,
    updated_at: typeof data.updated_at === "string" ? data.updated_at : null,
  };
}

/** Le compte est celui que le mode unique designe pour la plateforme. */
export function estCompteUnique(mode: ModeComptes, id: string): boolean {
  return mode.mode === "unique" && (mode.compte_github_id === id || mode.compte_vercel_id === id);
}

const VERSION_CHIFFREMENT = "v1";
const DELAI_REQUETE_MS = 8_000;

function cleChiffrement(): Buffer | null {
  const brute = process.env.MGS_COMPTES_FOURNISSEURS_CLE?.trim();
  if (!brute) return null;
  const cle = /^[0-9a-f]{64}$/i.test(brute) ? Buffer.from(brute, "hex") : Buffer.from(brute, "base64");
  return cle.length === 32 ? cle : null;
}

/** Faux tant que la cle de chiffrement serveur est absente ou mal formee. */
export function chiffrementComptesDisponible(): boolean {
  return cleChiffrement() !== null;
}

export function chiffrerJeton(jeton: string): string {
  const cle = cleChiffrement();
  if (!cle) throw new Error("La clé de chiffrement des comptes n’est pas configurée côté serveur.");
  const iv = randomBytes(12);
  const chiffreur = createCipheriv("aes-256-gcm", cle, iv);
  const donnees = Buffer.concat([chiffreur.update(jeton, "utf8"), chiffreur.final()]);
  return [
    VERSION_CHIFFREMENT,
    iv.toString("base64url"),
    chiffreur.getAuthTag().toString("base64url"),
    donnees.toString("base64url"),
  ].join(":");
}

/** `null` si la cle a change ou si la valeur a ete alteree. */
export function dechiffrerJeton(valeur: string): string | null {
  const cle = cleChiffrement();
  const [version, iv, tag, donnees] = valeur.split(":");
  if (!cle || version !== VERSION_CHIFFREMENT || !iv || !tag || !donnees) return null;
  try {
    const dechiffreur = createDecipheriv("aes-256-gcm", cle, Buffer.from(iv, "base64url"));
    dechiffreur.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([
      dechiffreur.update(Buffer.from(donnees, "base64url")),
      dechiffreur.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}

export function apercuJeton(jeton: string): string {
  return `…${jeton.slice(-4)}`;
}

function comptePublic(ligne: CompteAvecJeton | CompteFournisseurPublic): CompteFournisseurPublic {
  return {
    id: ligne.id,
    admin_email: ligne.admin_email,
    provider: ligne.provider,
    account_login: ligne.account_login,
    account_name: ligne.account_name,
    team_id: ligne.team_id,
    team_slug: ligne.team_slug,
    token_apercu: ligne.token_apercu,
    shared: ligne.shared,
    connected_at: ligne.connected_at,
    verified_at: ligne.verified_at,
    updated_at: ligne.updated_at,
  };
}

export type CompteVisible = CompteFournisseurPublic & {
  /** Compte designe par le mode unique : utilisable par tous. */
  unique: boolean;
  /** Compte personnel desactive par le mode unique. */
  desactive: boolean;
};

/**
 * Mode individuel : les comptes de l'administrateur, puis ceux que les autres
 * partagent. Mode unique : les comptes designes, puis ceux de l'administrateur
 * marques desactives ; les comptes partages des autres disparaissent.
 */
export async function lireComptesVisibles(email: string, mode: ModeComptes): Promise<CompteVisible[]> {
  // Plusieurs lectures plutot qu'un filtre `or()` : l'adresse n'est jamais
  // interpolee dans la syntaxe PostgREST.
  const admin = getAdminClient();
  const idsUniques = [mode.compte_github_id, mode.compte_vercel_id].filter((id): id is string => Boolean(id));
  const [miens, autres] = await Promise.all([
    admin.from("admin_provider_accounts").select(COLONNES_COMPTE_PUBLIC).eq("admin_email", email),
    mode.mode === "unique"
      ? idsUniques.length
        ? admin.from("admin_provider_accounts").select(COLONNES_COMPTE_PUBLIC).in("id", idsUniques)
        : Promise.resolve({ data: [], error: null })
      : admin
          .from("admin_provider_accounts")
          .select(COLONNES_COMPTE_PUBLIC)
          .eq("shared", true)
          .neq("admin_email", email)
          .order("admin_email", { ascending: true })
          .limit(200),
  ]);
  if (miens.error || autres.error) {
    throw new Error("Les comptes GitHub et Vercel des administrateurs sont indisponibles.");
  }
  const marquer = (compte: CompteFournisseurPublic): CompteVisible => ({
    ...comptePublic(compte),
    unique: estCompteUnique(mode, compte.id),
    desactive: false,
  });
  const uniques = ((autres.data ?? []) as CompteFournisseurPublic[]).map(marquer);
  const personnels = ((miens.data ?? []) as CompteFournisseurPublic[])
    .filter((compte) => !uniques.some((unique) => unique.id === compte.id))
    .map(marquer);
  return mode.mode === "unique" ? [...uniques, ...personnels] : [...personnels, ...uniques];
}

export type JetonCompte =
  | { compte: CompteFournisseurPublic; token: string }
  | { erreur: string; status: number };

/**
 * Le jeton d'un compte, pour son proprietaire ou pour un administrateur quand
 * le compte est partage. Le role exige par l'action reste verifie par la route.
 */
export async function jetonCompte(
  compteId: string,
  demandeur: string,
  provider: FournisseurCompte,
): Promise<JetonCompte> {
  const { data, error } = await getAdminClient()
    .from("admin_provider_accounts")
    .select(`${COLONNES_COMPTE_PUBLIC},token_chiffre`)
    .eq("id", compteId)
    .eq("provider", provider)
    .maybeSingle();
  if (error) return { erreur: "Le compte demandé est momentanément indisponible.", status: 503 };
  const compte = data as CompteAvecJeton | null;
  let mode: ModeComptes;
  try {
    mode = await lireModeComptes();
  } catch {
    return { erreur: "Le mode de publication de la plateforme est illisible.", status: 503 };
  }
  if (!compte || (compte.admin_email !== demandeur && !compte.shared && !estCompteUnique(mode, compte.id))) {
    return { erreur: "Ce compte n’existe pas ou n’est pas partagé avec vous.", status: 404 };
  }
  const token = dechiffrerJeton(compte.token_chiffre);
  if (!token) {
    return {
      erreur: "Le jeton de ce compte ne peut plus être déchiffré. Son propriétaire doit le reconnecter.",
      status: 409,
    };
  }
  return { compte: comptePublic(compte), token };
}

export type JetonsSite = {
  githubToken: string | undefined;
  vercelToken: string | undefined;
  vercelTeamId: string | undefined;
  /** Compte personnel qui heberge le site, `null` : plateforme. */
  compteGithub: CompteFournisseurPublic | null;
  compteVercel: CompteFournisseurPublic | null;
  erreur: string | null;
};

function jetonsPlateforme(): JetonsSite {
  return {
    githubToken: process.env.MGS_GITHUB_TOKEN?.trim() || undefined,
    vercelToken: process.env.MGS_VERCEL_TOKEN?.trim() || undefined,
    vercelTeamId: process.env.MGS_VERCEL_TEAM_ID?.trim() || undefined,
    compteGithub: null,
    compteVercel: null,
    erreur: null,
  };
}


/**
 * Les jetons des comptes liés au site, s'il en existe. `null` quand le site
 * est créé sur la plateforme (aucun compte lié), ce qui fait remonter au
 * repli unique / plateforme.
 */
async function jetonsSiteLies(
  admin: ReturnType<typeof getAdminClient>,
  siteId: string,
): Promise<JetonsSite | null> {
  const { data: site, error } = await admin
    .from("sites")
    .select("compte_github_id,compte_vercel_id")
    .eq("id", siteId)
    .maybeSingle();
  if (error?.code === "42703") return null;
  if (error) {
    return { ...jetonsPlateforme(), githubToken: undefined, vercelToken: undefined, erreur: "Les comptes de ce site sont illisibles." };
  }
  const idGithub = typeof site?.compte_github_id === "string" ? site.compte_github_id : null;
  const idVercel = typeof site?.compte_vercel_id === "string" ? site.compte_vercel_id : null;
  if (!idGithub && !idVercel) return null;

  const { data: lignes, error: erreurComptes } = await admin
    .from("admin_provider_accounts")
    .select(`${COLONNES_COMPTE_PUBLIC},token_chiffre`)
    .in("id", [idGithub, idVercel].filter((id): id is string => Boolean(id)));
  if (erreurComptes) {
    return { ...jetonsPlateforme(), githubToken: undefined, vercelToken: undefined, erreur: "Les comptes de ce site sont illisibles." };
  }
  const comptes = (lignes ?? []) as CompteAvecJeton[];
  const plateforme = jetonsPlateforme();
  const resultat: JetonsSite = { ...plateforme, erreur: null };
  const erreurs: string[] = [];

  if (idGithub) {
    const compte = comptes.find((ligne) => ligne.id === idGithub && ligne.provider === "github");
    resultat.githubToken = compte ? dechiffrerJeton(compte.token_chiffre) ?? undefined : undefined;
    resultat.compteGithub = compte ? comptePublic(compte) : null;
    if (!resultat.githubToken) erreurs.push("Le compte GitHub personnel qui héberge ce site n’est plus disponible.");
  }
  if (idVercel) {
    const compte = comptes.find((ligne) => ligne.id === idVercel && ligne.provider === "vercel");
    resultat.vercelToken = compte ? dechiffrerJeton(compte.token_chiffre) ?? undefined : undefined;
    resultat.vercelTeamId = compte?.team_id ?? undefined;
    resultat.compteVercel = compte ? comptePublic(compte) : null;
    if (!resultat.vercelToken) erreurs.push("Le compte Vercel personnel qui héberge ce site n’est plus disponible.");
  }
  resultat.erreur = erreurs.length ? erreurs.join(" ") : null;
  return resultat;
}

/**
 * Les jetons a utiliser pour un site. En mode unique, les comptes centraux
 * choisis servent aussi aux sites existants. En mode individuel, on conserve
 * les comptes du site, puis les jetons serveur de la plateforme.
 *
 * Tant que la migration 202611070001 n'est pas appliquee, la colonne manque
 * (42703) : le site reste sur les jetons serveur de la plateforme.
 */
export async function jetonsSite(siteId: string): Promise<JetonsSite> {
  const admin = getAdminClient();
  let mode: ModeComptes;
  try {
    mode = await lireModeComptes();
  } catch {
    return {
      ...jetonsPlateforme(),
      githubToken: undefined,
      vercelToken: undefined,
      erreur: "Le mode de publication de la plateforme est illisible.",
    };
  }

  if (mode.mode === "unique") {
    // Précédence identique au mode individuel : comptes liés au site
    // d'abord (les sites restent chez leur propriétaire), puis le compte
    // unique de l'entreprise (nouvelles créations et projets non rattachés),
    // puis les jetons serveur de la plateforme.
    const sitePerso = await jetonsSiteLies(admin, siteId);
    if (sitePerso) return sitePerso;
    const resultat = jetonsPlateforme();
    const erreurs: string[] = [];

    // Les deux lectures sont independantes (une par fournisseur, meme table) :
    // elles partent ensemble plutot que l'une apres l'autre. `allSettled`,
    // jamais `all` — l'indisponibilite d'un compte ne doit pas emporter
    // l'autre. La resolution se fait ensuite dans l'ordre GitHub puis Vercel,
    // comme avant, donc les messages d'erreur gardent leur ordre.
    const [lectureGithub, lectureVercel] = await Promise.allSettled([
      mode.compte_github_id ? compteAvecJeton(mode.compte_github_id, "github") : Promise.resolve(null),
      mode.compte_vercel_id ? compteAvecJeton(mode.compte_vercel_id, "vercel") : Promise.resolve(null),
    ]);
    if (mode.compte_github_id) {
      if (lectureGithub.status === "fulfilled" && lectureGithub.value) {
        resultat.githubToken = lectureGithub.value.token;
        resultat.compteGithub = lectureGithub.value.compte;
      } else {
        resultat.githubToken = undefined;
        erreurs.push("Le compte GitHub unique de la plateforme n’est plus disponible. Reconnectez-le ou désignez-en un autre.");
      }
    }

    if (mode.compte_vercel_id) {
      if (lectureVercel.status === "fulfilled" && lectureVercel.value) {
        resultat.vercelToken = lectureVercel.value.token;
        resultat.vercelTeamId = lectureVercel.value.compte.team_id ?? undefined;
        resultat.compteVercel = lectureVercel.value.compte;
      } else {
        resultat.vercelToken = undefined;
        resultat.vercelTeamId = undefined;
        erreurs.push("Le compte Vercel unique de la plateforme n’est plus disponible. Reconnectez-le ou désignez-en un autre.");
      }
    }

    resultat.erreur = erreurs.length ? erreurs.join(" ") : null;
    return resultat;
  }

  const sitePerso = await jetonsSiteLies(admin, siteId);
  return sitePerso ?? jetonsPlateforme();
}

export type ConfigurationPersonnelle = {
  github: { compte: CompteFournisseurPublic; token: string };
  vercel: { compte: CompteFournisseurPublic; token: string } | null;
};

/**
 * Les comptes personnels utilisables pour publier un nouveau projet de cet
 * administrateur. `null` sans compte GitHub : la creation reste sur la
 * plateforme. Les comptes partages par d'autres ne servent jamais ici : on ne
 * publie pas chez quelqu'un d'autre.
 */
export async function configurationPersonnelle(email: string): Promise<ConfigurationPersonnelle | null> {
  const { data, error } = await getAdminClient()
    .from("admin_provider_accounts")
    .select(`${COLONNES_COMPTE_PUBLIC},token_chiffre`)
    .eq("admin_email", email);
  if (error?.code === "42P01") return null;
  if (error) throw new Error("Vos comptes GitHub et Vercel personnels ne peuvent pas être lus.");
  const comptes = (data ?? []) as CompteAvecJeton[];
  const lire = (provider: FournisseurCompte) => {
    const compte = comptes.find((ligne) => ligne.provider === provider);
    if (!compte) return null;
    const token = dechiffrerJeton(compte.token_chiffre);
    if (!token) {
      throw new Error(`Le jeton ${provider === "github" ? "GitHub" : "Vercel"} de votre compte ne peut plus être déchiffré. Reconnectez-le.`);
    }
    return { compte: comptePublic(compte), token };
  };
  const github = lire("github");
  if (!github) return null;
  return { github, vercel: lire("vercel") };
}

async function compteAvecJeton(id: string, provider: FournisseurCompte) {
  const { data, error } = await getAdminClient()
    .from("admin_provider_accounts")
    .select(`${COLONNES_COMPTE_PUBLIC},token_chiffre`)
    .eq("id", id)
    .eq("provider", provider)
    .maybeSingle();
  if (error) throw new Error("Le compte unique de la plateforme est illisible.");
  const compte = data as CompteAvecJeton | null;
  const token = compte ? dechiffrerJeton(compte.token_chiffre) : null;
  if (!compte || !token) {
    throw new Error(`Le compte ${provider === "github" ? "GitHub" : "Vercel"} unique de la plateforme n’est plus disponible. Le propriétaire doit le reconnecter ou en désigner un autre.`);
  }
  return { compte: comptePublic(compte), token };
}

/**
 * Les comptes avec lesquels publier un nouveau projet.
 *
 *   mode unique     : les comptes designes, pour tout administrateur ; `null`
 *                     sans compte GitHub designe (jetons de la plateforme).
 *                     Le choix « mes comptes » de l'administrateur est ignore.
 *   mode individuel : ses comptes personnels s'il les demande, sinon `null`.
 */
export async function configurationPublication(
  email: string,
  demandePersonnelle: boolean,
): Promise<{ mode: ModeComptes; personnelle: ConfigurationPersonnelle | null }> {
  const mode = await lireModeComptes();
  if (mode.mode === "unique") {
    if (!mode.compte_github_id) return { mode, personnelle: null };
    // Les deux lectures sont independantes : elles partent ensemble. En cas
    // d'echec, l'erreur GitHub est relayee en premier — comme avant — parce
    // que c'est elle qui borne la creation d'un site.
    const [resultatGithub, resultatVercel] = await Promise.allSettled([
      compteAvecJeton(mode.compte_github_id, "github"),
      mode.compte_vercel_id ? compteAvecJeton(mode.compte_vercel_id, "vercel") : Promise.resolve(null),
    ]);
    if (resultatGithub.status === "rejected") throw resultatGithub.reason;
    if (resultatVercel.status === "rejected") throw resultatVercel.reason;
    return {
      mode,
      personnelle: {
        github: resultatGithub.value,
        vercel: resultatVercel.value,
      },
    };
  }
  return { mode, personnelle: demandePersonnelle ? await configurationPersonnelle(email) : null };
}

/**
 * Les comptes personnels d'un site deja commence, pour reprendre sa creation
 * chez le meme proprietaire. `null` : le site vit sur la plateforme.
 */
export async function configurationPersonnelleSite(siteId: string): Promise<ConfigurationPersonnelle | null> {
  const jetons = await jetonsSite(siteId);
  if (!jetons.compteGithub && !jetons.compteVercel) return null;
  if (jetons.erreur || !jetons.compteGithub || !jetons.githubToken) {
    throw new Error(jetons.erreur ?? "Le compte GitHub personnel de ce site n’est plus disponible.");
  }
  return {
    github: { compte: jetons.compteGithub, token: jetons.githubToken },
    vercel: jetons.compteVercel && jetons.vercelToken
      ? { compte: jetons.compteVercel, token: jetons.vercelToken }
      : null,
  };
}

async function lireJson(response: Response): Promise<Record<string, unknown> | null> {
  const contenu = await response.json().catch(() => null) as unknown;
  return contenu && typeof contenu === "object" ? contenu as Record<string, unknown> : null;
}

export type IdentiteFournisseur =
  | { login: string; name: string | null; team_id: string | null; team_slug: string | null }
  | { erreur: string };

/** Le jeton est verifie chez le fournisseur avant d'etre chiffre et garde. */
export async function verifierJetonFournisseur(
  provider: FournisseurCompte,
  token: string,
  teamId: string | null,
): Promise<IdentiteFournisseur> {
  try {
    if (provider === "github") {
      const response = await fetch("https://api.github.com/user", {
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "X-GitHub-Api-Version": "2022-11-28",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(DELAI_REQUETE_MS),
      });
      const contenu = await lireJson(response);
      if (!response.ok || typeof contenu?.login !== "string") {
        return { erreur: "GitHub refuse ce jeton. Vérifiez qu’il est valide et non expiré." };
      }
      return {
        login: contenu.login.slice(0, 100),
        name: typeof contenu.name === "string" ? contenu.name.slice(0, 200) : null,
        team_id: null,
        team_slug: null,
      };
    }

    const response = await fetch("https://api.vercel.com/v2/user", {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(DELAI_REQUETE_MS),
    });
    const contenu = await lireJson(response);
    const utilisateur = contenu?.user as Record<string, unknown> | undefined;
    if (!response.ok || typeof utilisateur?.username !== "string") {
      return { erreur: "Vercel refuse ce jeton. Vérifiez qu’il est valide et non expiré." };
    }
    let teamSlug: string | null = null;
    if (teamId) {
      const equipe = await fetch(`https://api.vercel.com/v2/teams/${encodeURIComponent(teamId)}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(DELAI_REQUETE_MS),
      });
      const contenuEquipe = await lireJson(equipe);
      if (!equipe.ok || typeof contenuEquipe?.slug !== "string") {
        return { erreur: "Ce jeton Vercel n’a pas accès à l’équipe indiquée." };
      }
      teamSlug = contenuEquipe.slug.slice(0, 100);
    }
    return {
      login: utilisateur.username.slice(0, 100),
      name: typeof utilisateur.name === "string" ? utilisateur.name.slice(0, 200) : null,
      team_id: teamId,
      team_slug: teamSlug,
    };
  } catch {
    return { erreur: "Le fournisseur ne répond pas. Réessayez dans un instant." };
  }
}
