/**
 * Liaison d'un site existant : adresse publique, depot GitHub, projet Vercel.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE MODULE
 * ---------------------------------------------------------------------------
 * La liste des sites et la fiche partagent les memes regles : une adresse en
 * `.invalid` ou illisible n'est pas une adresse, un depot se lit
 * `proprietaire/depot`, un projet Vercel commence par `prj_`. Les ecrire deux
 * fois (une boite de dialogue dans le tableau, un formulaire dans la fiche)
 * ferait diverger les controles au premier changement du contrat mgs
 * (`PATCH /v1/admin/sites/:siteId`). Ce module porte donc la seule copie de
 * ces regles, la priorite des propositions par ligne, et l'appel de liaison.
 *
 * La priorite est fixe et totale, du plus bloquant au moins bloquant :
 *
 *   1. adresse invalide   — rien d'autre n'a de sens sans adresse reelle ;
 *   2. pas de projet Vercel (avec une vraie adresse) — deployer, ou lier ;
 *   3. pas de depot GitHub — lier le depot existant ;
 *   4. ne repond pas avec un projet lie — redeployer depuis la fiche.
 *
 * Une seule action primaire par ligne : la premiere de cette liste que le
 * role de l'operateur autorise. Les suivantes restent dans le menu Options.
 */

import type { Site } from "./contrat";

/** Une adresse HTTPS reelle, normalisee en son origine — ou `null` si illisible. */
export function normaliserAdressePublique(valeur: string): string | null {
  try {
    const url = new URL(valeur.trim());
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (!url.hostname.includes(".") || url.hostname.endsWith(".invalid")) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * Vrai quand l'adresse en base ne permet aucune action utile : absente,
 * illisible, non HTTPS, sans domaine reel (`.invalid` compris). C'est le
 * meme controle que celui de mgs a l'ecriture de la liaison.
 */
export function adressePubliqueInvalide(valeur: string | null | undefined): boolean {
  if (!valeur?.trim()) return true;
  return normaliserAdressePublique(valeur) === null;
}

/** Une facade du meme verdict, pour les libelles : l'adresse est-elle reelle ? */
export function adressePubliqueReelle(valeur: string | null | undefined): boolean {
  return !adressePubliqueInvalide(valeur);
}

/** Le depot au format `proprietaire/depot`, exactement comme mgs le relit. */
export function depotValide(valeur: string): boolean {
  return /^[\w.-]+\/[\w.-]+$/.test(valeur.trim());
}

/** L'identifiant de projet Vercel, exactement comme mgs le relit. */
export function projetVercelValide(valeur: string): boolean {
  return /^prj_[A-Za-z0-9]+$/.test(valeur.trim());
}

/**
 * Le mot d'une liaison absente. « Absent » ne se dit que lorsqu'il est exact :
 * sans adresse publique reelle, rien n'attend d'etre lie. Des qu'une vraie
 * adresse existe, le projet ou le depot est « non lie » — il peut etre
 * rattache, il n'a jamais existe sous ce nom.
 */
export function libelleLiaison(existe: boolean, aUneAdresseReelle: boolean): string {
  if (existe) return "lié";
  return aUneAdresseReelle ? "non lié" : "absent";
}

export type PropositionKind = "adresse" | "vercel" | "vercel-lier" | "depot" | "redeployer";

export type PropositionSite = { kind: PropositionKind; libelle: string };

const LIBELLES_PROPOSITIONS: Record<PropositionKind, string> = {
  adresse: "Corriger l’adresse",
  vercel: "Déployer sur Vercel",
  "vercel-lier": "Lier un projet existant",
  depot: "Lier un dépôt",
  redeployer: "Redéployer",
};

/**
 * Toutes les actions correctives qu'une ligne propose, dans l'ordre de
 * priorite. Aucun appel reseau : tout se decide sur les donnees deja
 * chargees de la liste. Un site archive ne propose rien — sa seule action
 * est la reactivation, deja rendue par la ligne.
 */
export function propositionsSite(site: Site): PropositionSite[] {
  if (site.archived_at) return [];
  const propositions: PropositionSite[] = [];
  const urlReelle = adressePubliqueReelle(site.url);
  const aProjetVercel = Boolean(site.deploiement?.vercel_project_id);
  const aDepot = Boolean(site.deploiement?.github_repository);

  if (!urlReelle) {
    propositions.push({ kind: "adresse", libelle: LIBELLES_PROPOSITIONS.adresse });
  }
  if (!aProjetVercel && urlReelle) {
    propositions.push({ kind: "vercel", libelle: LIBELLES_PROPOSITIONS.vercel });
    propositions.push({ kind: "vercel-lier", libelle: LIBELLES_PROPOSITIONS["vercel-lier"] });
  }
  if (!aDepot) {
    propositions.push({ kind: "depot", libelle: LIBELLES_PROPOSITIONS.depot });
  }
  if (site.joignable === "injoignable" && aProjetVercel) {
    propositions.push({ kind: "redeployer", libelle: LIBELLES_PROPOSITIONS.redeployer });
  }
  return propositions;
}

/** La proposition prioritaire d'une ligne, ou `null` quand tout est lie et joignable. */
export function propositionPrioritaire(site: Site): PropositionSite | null {
  return propositionsSite(site)[0] ?? null;
}

/* ========================================================================= *
 * LES CORPS DE LA LIAISON — les cles exactes du contrat mgs, rien d'autre.  *
 * ========================================================================= */

export function corpsLiaisonAdresse(valeur: string): { url_publique: string } | null {
  const normalisee = normaliserAdressePublique(valeur);
  return normalisee ? { url_publique: normalisee } : null;
}

export function corpsLiaisonDepot(valeur: string): { github_repository: string } | null {
  const texte = valeur.trim();
  return depotValide(texte) ? { github_repository: texte } : null;
}

export function corpsLiaisonProjet(valeur: string): { vercel_project_id: string } | null {
  const texte = valeur.trim();
  return projetVercelValide(texte) ? { vercel_project_id: texte } : null;
}

export type ReponseLiaison = {
  id: string;
  slug: string;
  url_publique: string | null;
  github_repository: string | null;
  vercel_project_id: string | null;
};

/**
 * `PATCH /api/admin/sites/{siteId}` tel que la console le relaie vers
 * `PATCH /v1/admin/sites/{siteId}` de mgs. Le refus de l'API (URL invalide,
 * depot introuvable ou deja lie, projet inconnu ou deja lie, fournisseur
 * sans jeton) est leve avec son message, tel quel : aucun faux succes.
 */
export async function patchLiaisonSite(
  siteId: string,
  corps: Record<string, string>,
): Promise<ReponseLiaison> {
  const reponse = await fetch(`/api/admin/sites/${encodeURIComponent(siteId)}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corps),
  });
  const payload = (await reponse.json().catch(() => null)) as
    | { error?: unknown; id?: unknown; slug?: unknown; url_publique?: unknown; github_repository?: unknown; vercel_project_id?: unknown }
    | null;
  if (!reponse.ok) {
    throw new Error(
      typeof payload?.error === "string" && payload.error.trim()
        ? payload.error
        : "La liaison du site a été refusée.",
    );
  }
  return {
    id: typeof payload?.id === "string" ? payload.id : siteId,
    slug: typeof payload?.slug === "string" ? payload.slug : "",
    url_publique: typeof payload?.url_publique === "string" ? payload.url_publique : null,
    github_repository: typeof payload?.github_repository === "string" ? payload.github_repository : null,
    vercel_project_id: typeof payload?.vercel_project_id === "string" ? payload.vercel_project_id : null,
  };
}
