import { NextResponse } from "next/server";
import { z } from "zod";

import {
  choisirFichiersCandidats,
  construirePeigne,
  extraireEmails,
  trouverProjetVercelPeigne,
} from "@/lib/depot-analyse";
import {
  cheminPackageJsonPrioritaire,
  detecterTypeSite,
  type TypeSiteAnalyse,
} from "@/lib/depot-analyse-type";
import { jetonCompte } from "@/lib/comptes-fournisseurs";
import { getAdminClient } from "@/lib/supabase-admin";
import { verifierLimiteFournisseur } from "@/lib/admin-provider-rate-limit";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

const parametres = z.object({
  repository: z.string().trim().min(3).max(201).regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/),
  compte_id: z.string().uuid().optional(),
});

const LIMITE_REPONSE = 1_048_576; // 1 Mo : fiche du dépôt et fichiers candidats
const LIMITE_ARBRE = 4 * 1_048_576; // 4 Mo : arbre GitHub récursif (spec « peigne »)
const DELAI_REQUETE_MS = 8_000;
const MAX_PAGES_VERCEL = 5;
const PAR_PAGE_VERCEL = 100;
const MAX_EMAILS = 10;
const MAX_URLS = 50;
const REGEX_URL_CONTENU = /https?:\/\/[^\s"'<>)\]]+/g;

type GitHubRepository = {
  full_name?: unknown;
  default_branch?: unknown;
  archived?: unknown;
  pushed_at?: unknown;
  html_url?: unknown;
};

type ArbreGitHub = {
  chemins: string[];
  tronque: boolean;
  disponible: boolean;
};

/**
 * Lecture limitée et tolérante aux pannes. Copie minimale des helpers de
 * github/repository/route.ts : ici, chaque lecture qui échoue doit dégrader
 * un check sans casser la requête, pas remonter d'erreur.
 */
async function lireJsonLimite(
  response: Response,
  limite: number,
): Promise<unknown | null> {
  const annonce = Number(response.headers.get("content-length"));
  if (Number.isFinite(annonce) && annonce > limite) {
    await response.body?.cancel();
    return null;
  }
  const lecteur = response.body?.getReader();
  if (!lecteur) return null;
  const morceaux: Uint8Array[] = [];
  let taille = 0;
  try {
    while (true) {
      const { done, value } = await lecteur.read();
      if (done) break;
      taille += value.byteLength;
      if (taille > limite) {
        await lecteur.cancel();
        return null;
      }
      morceaux.push(value);
    }
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        Buffer.concat(morceaux.map((morceau) => Buffer.from(morceau))),
      ),
    ) as unknown;
  } catch {
    await lecteur.cancel().catch(() => undefined);
    return null;
  }
}

/**
 * GitHub répond 404 a `/repos/<owner>/<repo>/` pour la fiche : pas de barre
 * finale ici non plus.
 */
function urlApiGitHub(owner: string, repo: string, endpoint: string): URL {
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  return new URL(endpoint ? `${base}/${endpoint}` : base);
}

async function demanderGitHub(url: URL, token: string): Promise<Response> {
  return fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: "Bearer " + token,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_REQUETE_MS),
  });
}

function texte(valeur: unknown, maximum: number): string | null {
  return typeof valeur === "string" ? valeur.slice(0, maximum) : null;
}

function dateIso(valeur: unknown): string | null {
  if (typeof valeur !== "string" || !Number.isFinite(Date.parse(valeur))) return null;
  return new Date(valeur).toISOString();
}

/** Arbre récursif du dépôt. Indisponible ou tronqué != échec : on note. */
async function lireArbreGitHub(
  owner: string,
  repo: string,
  branch: string,
  token: string,
): Promise<ArbreGitHub> {
  const indisponible: ArbreGitHub = { chemins: [], tronque: false, disponible: false };
  try {
    const url = urlApiGitHub(owner, repo, `git/trees/${encodeURIComponent(branch)}`);
    url.searchParams.set("recursive", "1");
    const response = await demanderGitHub(url, token);
    if (!response.ok) {
      await response.body?.cancel();
      return indisponible;
    }
    const typeContenu = response.headers.get("content-type") ?? "";
    if (!typeContenu.toLowerCase().includes("json")) {
      await response.body?.cancel();
      return indisponible;
    }
    const payload = await lireJsonLimite(response, LIMITE_ARBRE);
    if (!payload || typeof payload !== "object") return indisponible;
    const bruts = (payload as { tree?: unknown }).tree;
    const tronque = (payload as { truncated?: unknown }).truncated === true;
    const chemins = Array.isArray(bruts)
      ? bruts.flatMap((entree) => {
          if (!entree || typeof entree !== "object") return [];
          const { path, type } = entree as { path?: unknown; type?: unknown };
          return typeof path === "string" && type === "blob" ? [path] : [];
        }).slice(0, 100_000)
      : [];
    return { chemins, tronque, disponible: true };
  } catch (error) {
    console.error("[mgs-development-github-analyser] Arbre GitHub illisible.", error);
    return indisponible;
  }
}

/** Fichier candidat en base64. Toute panne rend `null`, jamais d'exception. */
async function lireFichierCandidat(
  owner: string,
  repo: string,
  chemin: string,
  token: string,
): Promise<string | null> {
  try {
    const endpoint = `contents/${chemin.split("/").map(encodeURIComponent).join("/")}`;
    const response = await demanderGitHub(urlApiGitHub(owner, repo, endpoint), token);
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    const payload = await lireJsonLimite(response, LIMITE_REPONSE);
    if (!payload || typeof payload !== "object") return null;
    const { encoding, content } = payload as { encoding?: unknown; content?: unknown };
    if (encoding !== "base64" || typeof content !== "string") return null;
    return Buffer.from(content, "base64").toString("utf8");
  } catch (error) {
    console.error("[mgs-development-github-analyser] Fichier candidat illisible.", {
      chemin,
      nom: error instanceof Error ? error.name : undefined,
    });
    return null;
  }
}

function extraireUrls(contenu: string): string[] {
  const trouvees: string[] = [];
  for (const correspondance of contenu.matchAll(REGEX_URL_CONTENU)) {
    trouvees.push(correspondance[0]);
    if (trouvees.length >= MAX_URLS) break;
  }
  return trouvees;
}

type ProjetVercelBrut = {
  id: string;
  name: string;
  link?: unknown;
  url: string | null;
};

type ProjetVercelLie = {
  id: string;
  name: string;
  url: string | null;
};

type ResultatVercel =
  | { statut: "lie"; projet: ProjetVercelLie }
  | { statut: "absent"; scannes: number }
  | { statut: "non_verifie"; raison: string; accesRefuse?: boolean };

/** URL publique du projet Vercel : alias de production si connu, sinon null. */
function urlProjetVercel(projet: Record<string, unknown>): string | null {
  const cibles = projet.targets;
  if (!cibles || typeof cibles !== "object") return null;
  const production = (cibles as { production?: unknown }).production;
  if (!production || typeof production !== "object") return null;
  const alias = (production as { alias?: unknown }).alias;
  const hote = Array.isArray(alias)
    ? alias.find((entree): entree is string => typeof entree === "string" && entree.trim().length > 0)
    : undefined;
  if (!hote) return null;
  const nettoye = hote.trim();
  return /^https?:\/\//i.test(nettoye) ? nettoye : `https://${nettoye}`;
}

/**
 * Liste les projets du compte (au plus MAX_PAGES_VERCEL pages de 100) et
 * cherche celui dont `link.repo` == fullName. Toute panne place l'analyse
 * en « non_verifie » : l'absence ne se déduit pas d'une liste illisible.
 */
async function chercherProjetVercel(
  fullName: string,
  token: string,
): Promise<ResultatVercel> {
  const projets: ProjetVercelBrut[] = [];
  let from: string | number | undefined;
  for (let page = 0; page < MAX_PAGES_VERCEL; page += 1) {
    const url = new URL("https://api.vercel.com/v9/projects");
    url.searchParams.set("limit", String(PAR_PAGE_VERCEL));
    if (from !== undefined) url.searchParams.set("from", String(from));
    let response: Response;
    try {
      response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(DELAI_REQUETE_MS),
      });
    } catch (error) {
      console.error("[mgs-development-github-analyser] Vercel injoignable.", error);
      return { statut: "non_verifie", raison: "Vercel ne répond pas. La liaison du projet n’a pas pu être vérifiée." };
    }
    if (!response.ok) {
      await response.body?.cancel();
      const accesRefuse = response.status === 401 || response.status === 403 || response.status === 404;
      const message = accesRefuse
        ? "Vercel refuse le jeton configuré. La liaison du projet n’a pas pu être vérifiée."
        : `Vercel a répondu HTTP ${response.status}. La liaison du projet n’a pas pu être vérifiée.`;
      return { statut: "non_verifie", raison: message, accesRefuse };
    }
    const payload = await lireJsonLimite(response, LIMITE_REPONSE);
    const bruts = payload && typeof payload === "object"
      ? (payload as { projects?: unknown }).projects
      : undefined;
    if (!Array.isArray(bruts)) {
      return { statut: "non_verifie", raison: "La liste des projets Vercel est illisible. La liaison n’a pas pu être vérifiée." };
    }
    for (const brut of bruts) {
      if (!brut || typeof brut !== "object") continue;
      const enregistrement = brut as { id?: unknown; name?: unknown; link?: unknown };
      if (typeof enregistrement.id !== "string" || typeof enregistrement.name !== "string") continue;
      projets.push({
        id: enregistrement.id,
        name: enregistrement.name,
        link: enregistrement.link,
        url: urlProjetVercel(brut as Record<string, unknown>),
      });
    }
    const suivant = payload && typeof payload === "object"
      ? (payload as { pagination?: { next?: unknown } }).pagination?.next
      : undefined;
    if (suivant === null || suivant === undefined || suivant === "" || suivant === 0) break;
    from = typeof suivant === "string" || typeof suivant === "number" ? suivant : undefined;
    if (from === undefined) break;
  }
  const projet = trouverProjetVercelPeigne(projets, fullName);
  if (projet) {
    const brut = projets.find((candidat) => candidat.id === projet.id);
    return {
      statut: "lie",
      projet: {
        id: projet.id,
        name: projet.name,
        url: brut?.url ?? null,
      },
    };
  }
  return { statut: "absent", scannes: projets.length };
}

type JetonVercelPersonnel = { token: string } | { raison: string };

/**
 * Repli quand le jeton plateforme ne donne pas accès (401/403/404) ou est
 * absent : le jeton personnel Vercel de l’appelant, c’est-à-dire le compte
 * connecté avec le même email, résolu via le même helper que les autres
 * jetons personnels (`jetonCompte`). `raison` est précise quand aucun jeton
 * personnel n’est configurable (compte absent, illisible ou déchiffrable).
 */
async function jetonVercelPersonnel(email: string): Promise<JetonVercelPersonnel> {
  let personnelId: string | null = null;
  try {
    const { data, error } = await getAdminClient()
      .from("admin_provider_accounts")
      .select("id")
      .eq("admin_email", email)
      .eq("provider", "vercel")
      .maybeSingle();
    if (error) return { raison: "les comptes fournisseurs des administrateurs sont illisibles" };
    personnelId = typeof data?.id === "string" ? data.id : null;
  } catch {
    return { raison: "les comptes fournisseurs des administrateurs sont illisibles" };
  }
  if (!personnelId) return { raison: "aucun jeton personnel Vercel configuré" };
  const jeton = await jetonCompte(personnelId, email, "vercel");
  if ("erreur" in jeton) return { raison: `jeton personnel Vercel inutilisable : ${jeton.erreur}` };
  return { token: jeton.token };
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "github.view")) {
    return NextResponse.json({ error: "Accès aux dépôts GitHub refusé." }, { status: 403 });
  }

  const recherche = new URL(request.url).searchParams;
  const parsed = parametres.safeParse({
    repository: recherche.get("repository"),
    compte_id: recherche.get("compte_id") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Identifiant de dépôt GitHub invalide." }, { status: 400 });
  }
  const limite = await verifierLimiteFournisseur(
    "provider_repository",
    request,
    authorization.email,
  );
  if (limite) return limite;

  // Sans compte : jeton de la plateforme. Avec compte : jeton personnel de
  // son proprietaire, servi uniquement a lui ou s'il l'a partage.
  let token = process.env.MGS_GITHUB_TOKEN?.trim();
  if (parsed.data.compte_id) {
    const compte = await jetonCompte(parsed.data.compte_id, authorization.email, "github");
    if ("erreur" in compte) return NextResponse.json({ error: compte.erreur }, { status: compte.status });
    token = compte.token;
  }
  if (!token) {
    return NextResponse.json({ error: "Le jeton GitHub n’est pas configuré côté serveur." }, { status: 503 });
  }
  const [owner, repo] = parsed.data.repository.split("/");

  // Seul le depot lui-meme est bloquant : toute autre lecture en echec se
  // traduit en check degrade et la reponse reste 200 avec ce qui est connu.
  let repository: GitHubRepository | null;
  try {
    const repositoryResponse = await demanderGitHub(urlApiGitHub(owner, repo, ""), token);
    if (repositoryResponse.status === 404) {
      await repositoryResponse.body?.cancel();
      return NextResponse.json({ error: "Dépôt introuvable ou inaccessible." }, { status: 404 });
    }
    if (!repositoryResponse.ok) {
      await repositoryResponse.body?.cancel();
      console.error("[mgs-development-github-analyser] GitHub refuse le dépôt.", repositoryResponse.status);
      return NextResponse.json({ error: "Le dépôt GitHub ne peut pas être vérifié." }, { status: 503 });
    }
    repository = await lireJsonLimite(repositoryResponse, LIMITE_REPONSE) as GitHubRepository | null;
  } catch (error) {
    console.error("[mgs-development-github-analyser] GitHub est momentanément indisponible.", error);
    return NextResponse.json({ error: "Le dépôt GitHub ne peut pas être lu." }, { status: 503 });
  }
  if (
    typeof repository?.full_name !== "string"
    || repository.full_name.toLowerCase() !== parsed.data.repository.toLowerCase()
  ) {
    return NextResponse.json({ error: "GitHub a renvoyé un dépôt différent de celui demandé." }, { status: 502 });
  }

  const fullName = repository.full_name;
  const defaultBranch = texte(repository.default_branch, 255);
  const branchePourArbre = defaultBranch?.trim() ? defaultBranch : null;
  const archivedConnu = typeof repository.archived === "boolean" ? repository.archived : null;
  const pushedAt = dateIso(repository.pushed_at);
  const htmlUrl = texte(repository.html_url, 2_048);

  const arbre = branchePourArbre
    ? await lireArbreGitHub(owner, repo, branchePourArbre, token)
    : { chemins: [], tronque: false, disponible: false };

  // Type de site probable : lu depuis le package.json le plus proche de la
  // racine (jamais plus d'un fichier supplementaire) et l'arbre deja
  // recupere. Arbre indisponible => valeur null, raison explicite.
  let typeSite: TypeSiteAnalyse;
  if (!arbre.disponible) {
    typeSite = { valeur: null, raison: "Arbre du dépôt indisponible : type de site non déterminé." };
  } else {
    const cheminPackageJson = cheminPackageJsonPrioritaire(arbre.chemins);
    const packageJson = cheminPackageJson
      ? await lireFichierCandidat(owner, repo, cheminPackageJson, token)
      : null;
    typeSite = detecterTypeSite({ chemins: arbre.chemins, packageJson });
  }

  const candidats = choisirFichiersCandidats(arbre.chemins);
  const emailsVus = new Set<string>();
  const sources: string[] = [];
  const urls: string[] = htmlUrl ? [htmlUrl] : [];
  // `candidats` compte au plus MAX_FICHIERS_CANDIDATS (4) chemins. Leurs
  // lectures partent ensemble ; l'agregation reste dans l'ordre des chemins,
  // donc `sources`, `emailsVus` et `urls` sont alimentes comme par la boucle
  // sequentielle.
  const contenus = await Promise.all(
    candidats.map((chemin) => lireFichierCandidat(owner, repo, chemin, token)),
  );
  for (let index = 0; index < candidats.length; index += 1) {
    const chemin = candidats[index];
    const contenu = contenus[index];
    if (!contenu) continue;
    const emails = extraireEmails(contenu);
    if (emails.length > 0) sources.push(chemin);
    for (const email of emails) {
      emailsVus.add(email);
      if (emailsVus.size >= MAX_EMAILS) break;
    }
    for (const url of extraireUrls(contenu)) {
      if (urls.length >= MAX_URLS) break;
      urls.push(url);
    }
  }
  const emails = Array.from(emailsVus).slice(0, MAX_EMAILS);

  // Le jeton de la plateforme (MGS_VERCEL_TOKEN) est toujours essayé en
  // premier. S’il est absent ou refusé par Vercel (401/403/404), on retombe
  // sur le jeton personnel Vercel de l’appelant (même email), via jetonCompte.
  const jetonPlateforme = process.env.MGS_VERCEL_TOKEN?.trim();
  let resultat: ResultatVercel | null = null;
  const echecs: string[] = [];
  if (jetonPlateforme) {
    const essai = await chercherProjetVercel(fullName, jetonPlateforme);
    if (essai.statut === "non_verifie" && essai.accesRefuse) {
      echecs.push("MGS_VERCEL_TOKEN: accès refusé");
    } else {
      resultat = essai;
    }
  } else {
    echecs.push("MGS_VERCEL_TOKEN est absent côté serveur");
  }
  if (resultat === null) {
    const personnel = await jetonVercelPersonnel(authorization.email);
    if ("token" in personnel) {
      const essai = await chercherProjetVercel(fullName, personnel.token);
      if (essai.statut === "non_verifie") {
        echecs.push(`le jeton personnel Vercel échoue aussi : ${essai.raison}`);
      } else {
        resultat = essai;
      }
    } else {
      echecs.push(personnel.raison);
    }
  }

  let vercel: {
    statut: "lie" | "absent" | "non_verifie";
    projet: { id: string; nom: string; url: string | null } | null;
    raison: string | null;
  };
  if (resultat === null) {
    vercel = {
      statut: "non_verifie",
      projet: null,
      raison: `${echecs.join(" ; ")}.`,
    };
  } else if (resultat.statut === "lie") {
    vercel = {
      statut: "lie",
      projet: { id: resultat.projet.id, nom: resultat.projet.name, url: resultat.projet.url },
      raison: null,
    };
    if (resultat.projet.url && urls.length < MAX_URLS) urls.push(resultat.projet.url);
  } else if (resultat.statut === "absent") {
    vercel = {
      statut: "absent",
      projet: null,
      raison: `Aucun projet Vercel ne référence ${fullName} (${resultat.scannes} projet(s) scanné(s)).`,
    };
  } else {
    vercel = { statut: "non_verifie", projet: null, raison: resultat.raison };
  }

  const checks = construirePeigne({
    defaultBranch,
    archived: archivedConnu,
    pushedAt,
    chemins: arbre.chemins,
    urls,
    arbre: !arbre.disponible ? "indisponible" : arbre.tronque ? "tronque" : "complet",
  });

  return NextResponse.json(
    {
      repository: {
        full_name: fullName,
        default_branch: defaultBranch,
        archived: archivedConnu === true,
        pushed_at: pushedAt,
      },
      checks,
      administrateur: {
        emails,
        source: sources.length > 0 ? sources.join(", ").slice(0, 500) : null,
      },
      vercel,
      type_site: typeSite,
    },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}
