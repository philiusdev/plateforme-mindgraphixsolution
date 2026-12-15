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
 *   1. adresse invalide sans projet — deployer : la reprise cree la vraie
 *      adresse (mgs refuse `Corriger l'adresse` en `.invalid` inventee, et
 *      le deploiement donne son URL reelle au site) ;
 *   2. pas de projet Vercel — deployer (reprise), ou lier le projet detecte ;
 *   3. pas de depot GitHub — lier le depot detecte, sinon la fiche ;
 *   4. ne repond pas, ou dernier deploiement en erreur, avec un projet lie —
 *      redeployer directement.
 *
 * Une seule action primaire par ligne : la premiere de cette liste que le
 * role de l'operateur autorise, rendue executable (`propositionsExecutables`
 * ci-dessous). Les suivantes restent dans le menu Options, toujours
 * executables aussi : le manuel n'est qu'un repli (« saisir un autre »),
 * jamais le geste principal quand une correction directe existe.
 */

import type { Site } from "./contrat";
import type { DemandeConfirmation } from "./etats";
import { estAnnulationStepUp, fetchAvecReauthentification, MESSAGE_SESSION_EXPIREE } from "./step-up.ts";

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
 * Le mot d'une liaison manquante. Toujours « non lié » quand le projet ou
 * le dépôt n'est pas rattaché en base : le mot seul ne suffit pas, la
 * proposition corrective de la ligne (déployer, lier le détecté,
 * redéployer) dit quoi faire. L'ancien « absent » ne disait ni le
 * problème ni la solution — il a disparu.
 */
export function libelleLiaison(existe: boolean, _aUneAdresseReelle: boolean): string {
  void _aUneAdresseReelle;
  return existe ? "lié" : "non lié";
}

/**
 * Titre du repli honnete quand le payload charge ne prouve ni une connexion
 * fournisseur recente, ni un echec explicite : le site est rattache en base,
 * mais rien dans cette liste ne dit que le fournisseur a repondu.
 */
export const TITRE_LIAISON_NON_VERIFIEE_DEPUIS_LISTE =
  "Connexion fournisseur non vérifiée depuis cette liste";

/** L'etat d'une liaison fournisseur, du rattachement seul a la connexion prouvee. */
export type EtatLiaisonFournisseur = "absent" | "lie" | "lie-connecte" | "lie-a-verifier";

/** Le ton de la pastille associee a `etat` : vert seulement sur preuve, orange sur cause explicite. */
export type TonLiaisonFournisseur = "neutre" | "vert" | "orange";

export type DecisionLiaisonFournisseur = {
  etat: EtatLiaisonFournisseur;
  libelle: string;
  ton: TonLiaisonFournisseur;
  titre: string;
  causeCourte: string | null;
  /** Vrai seulement sur la cause explicite du jeton Vercel invalide deja relue. */
  lienConnexionsFournisseurs: boolean;
};

/**
 * Decide comment nommer un fournisseur rattache a un site, en distinguant
 * toujours le rattachement en base de la connexion fournisseur prouvee.
 *
 * Priorite stricte, sans aucun statut invente :
 *
 *   1. identifiant absent → « non lié », quoi d'autre soit passe ;
 *   2. cause explicite deja relue dans un payload (jeton invalide, refus
 *      fournisseur, etat non synchronise apres sondage) → « lié · connexion
 *      à vérifier », la cause courte au survol, le lien vers les Connexions
 *      fournisseurs seulement pour le jeton Vercel invalide ;
 *   3. preuve d'une reponse fournisseur recente avec succes, elle aussi deja
 *      chargee par l'appelant (`preuveVerifiee`) → « lié · connecté » ;
 *   4. sinon, rattachement seul → « lié » avec le titre de non-verification
 *      fourni par l'appelant (`titreLieNonVerifie`).
 *
 * Une cause explicite prime toujours sur une preuve passee en meme temps :
 * un fournisseur qui vient d'echouer ne se dit pas connecte. Cette fonction
 * ne fait aucun appel reseau et ne connait que les faits que l'appelant a
 * deja lus.
 */
export function decisionLiaisonFournisseur(entree: {
  present: boolean;
  preuveVerifiee?: boolean;
  causeCourte?: string | null;
  jetonVercelInvalide?: boolean;
  titreAbsent: string;
  titreLieNonVerifie: string;
  titreConnecte?: string;
}): DecisionLiaisonFournisseur {
  if (!entree.present) {
    return {
      etat: "absent",
      libelle: libelleLiaison(false, false),
      ton: "neutre",
      titre: entree.titreAbsent,
      causeCourte: null,
      lienConnexionsFournisseurs: false,
    };
  }
  const causeCourte = entree.causeCourte?.trim() ? entree.causeCourte.trim() : null;
  if (causeCourte) {
    return {
      etat: "lie-a-verifier",
      libelle: "lié · connexion à vérifier",
      ton: "orange",
      titre: causeCourte,
      causeCourte,
      lienConnexionsFournisseurs: entree.jetonVercelInvalide === true,
    };
  }
  if (entree.preuveVerifiee === true) {
    return {
      etat: "lie-connecte",
      libelle: "lié · connecté",
      ton: "vert",
      titre: entree.titreConnecte ?? "Connexion fournisseur vérifiée avec succès",
      causeCourte: null,
      lienConnexionsFournisseurs: false,
    };
  }
  return {
    etat: "lie",
    libelle: libelleLiaison(true, false),
    ton: "neutre",
    titre: entree.titreLieNonVerifie,
    causeCourte: null,
    lienConnexionsFournisseurs: false,
  };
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

  if (!aProjetVercel) {
    // Sans projet, le deploiement est la correction de l'adresse fictive
    // autant que du projet absent : la reprise accepte `.invalid` et mgs
    // rend la vraie URL Vercel creee. « Corriger l'adresse » en repli
    // manuel vient ensuite, puis le depot.
    propositions.push({ kind: "vercel", libelle: LIBELLES_PROPOSITIONS.vercel });
    propositions.push({ kind: "vercel-lier", libelle: LIBELLES_PROPOSITIONS["vercel-lier"] });
    if (!urlReelle) {
      propositions.push({ kind: "adresse", libelle: LIBELLES_PROPOSITIONS.adresse });
    }
  } else if (!urlReelle) {
    // Projet lie mais adresse fictive : deployer n'a plus de sens (un projet
    // existe deja), seule la correction manuelle de l'adresse reste.
    propositions.push({ kind: "adresse", libelle: LIBELLES_PROPOSITIONS.adresse });
  }
  if (!aDepot) {
    propositions.push({ kind: "depot", libelle: LIBELLES_PROPOSITIONS.depot });
  }
  if ((site.joignable === "injoignable" || site.deploiement?.statut === "error") && aProjetVercel) {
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
  const reponse = await fetchAvecReauthentification(`/api/admin/sites/${encodeURIComponent(siteId)}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corps),
  });
  if (estAnnulationStepUp(reponse)) {
    throw new Error("Action annulée — aucun changement enregistré.");
  }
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

/* ========================================================================= *
 * SUGGESTIONS DETECTEES PAR MGS — jamais affichees quand elles n'existent.  *
 * ========================================================================= */

/** Le projet Vercel detecte par mgs (`GET /v1/admin/sites/{siteId}/suggestions`). */
export type SuggestionVercel = { id: string; nom: string; domaines: string[] };

/** Le depot GitHub detecte par mgs, par nom de depot. */
export type SuggestionGithub = {
  full_name: string;
  url: string | null;
  description: string | null;
};

export type SuggestionsSite = {
  vercel: SuggestionVercel | null;
  github: SuggestionGithub | null;
  avertissements: string[];
};

function chaineNettoyee(valeur: unknown): string | null {
  return typeof valeur === "string" && valeur.trim() ? valeur.trim() : null;
}

/**
 * Relit la reponse de detection sans rien inventer : un candidat illisible
 * ou hors format (projet sans `prj_`, depot sans `proprietaire/depot`) vaut
 * `null`, exactement comme « aucun candidat » ou « candidat ambigu » cote
 * mgs. Seules les valeurs relues ici peuvent etre proposees a la liaison.
 */
export function analyserSuggestionsSite(corps: unknown): SuggestionsSite | null {
  if (!corps || typeof corps !== "object") return null;
  const source = corps as Record<string, unknown>;

  let vercel: SuggestionVercel | null = null;
  const vercelBrut = source.vercel;
  if (vercelBrut && typeof vercelBrut === "object") {
    const candidat = vercelBrut as Record<string, unknown>;
    const id = chaineNettoyee(candidat.id);
    if (id && projetVercelValide(id)) {
      vercel = {
        id,
        nom: chaineNettoyee(candidat.nom) ?? id,
        domaines: Array.isArray(candidat.domaines)
          ? candidat.domaines.filter((domaine): domaine is string => typeof domaine === "string" && domaine.trim().length > 0)
          : [],
      };
    }
  }

  let github: SuggestionGithub | null = null;
  const githubBrut = source.github;
  if (githubBrut && typeof githubBrut === "object") {
    const candidat = githubBrut as Record<string, unknown>;
    const fullName = chaineNettoyee(candidat.full_name);
    if (fullName && depotValide(fullName)) {
      github = {
        full_name: fullName,
        url: chaineNettoyee(candidat.url),
        description: chaineNettoyee(candidat.description),
      };
    }
  }

  return {
    vercel,
    github,
    avertissements: Array.isArray(source.avertissements)
      ? source.avertissements.filter(
          (avertissement): avertissement is string =>
            typeof avertissement === "string" && avertissement.trim().length > 0,
        )
      : [],
  };
}

/**
 * `GET /api/admin/sites/{siteId}/suggestions` (relais `sites.manage` vers
 * mgs). Le refus est leve avec son message, tel quel : l'appelant affiche
 * l'erreur au lieu d'une suggestion inventee ou d'un succes silencieux.
 */
export async function chargerSuggestionsSite(siteId: string): Promise<SuggestionsSite> {
  const reponse = await fetch(`/api/admin/sites/${encodeURIComponent(siteId)}/suggestions`, {
    cache: "no-store",
  });
  const payload = (await reponse.json().catch(() => null)) as { error?: unknown } | null;
  if (!reponse.ok) {
    throw new Error(
      reponse.status === 401
        ? MESSAGE_SESSION_EXPIREE
        : typeof payload?.error === "string" && payload.error.trim()
          ? payload.error
          : "La détection du projet Vercel et du dépôt GitHub a échoué.",
    );
  }
  const suggestions = analyserSuggestionsSite(payload);
  if (!suggestions) {
    throw new Error("La détection du projet Vercel et du dépôt GitHub a échoué.");
  }
  return suggestions;
}

/** Le corps exact de la liaison d'un projet Vercel detecte : son `id` relu. */
export function corpsLiaisonSuggestionVercel(
  suggestion: SuggestionVercel,
): { vercel_project_id: string } | null {
  return corpsLiaisonProjet(suggestion.id);
}

/** Le corps exact de la liaison d'un depot detecte : son `full_name` relu. */
export function corpsLiaisonSuggestionGithub(
  suggestion: SuggestionGithub,
): { github_repository: string } | null {
  return corpsLiaisonDepot(suggestion.full_name);
}

/* ========================================================================= *
 * PROPOSITIONS EXECUTABLES — une correction, pas un formulaire.              *
 * ========================================================================= */

export type ModePropositionExecutable =
  | "deployer"
  | "lier-detecte"
  | "manuel"
  | "fiche"
  | "resoudre"
  | "redeployer";

export type PropositionExecutable = {
  kind: PropositionKind;
  mode: ModePropositionExecutable;
  libelle: string;
  suggestionVercel?: SuggestionVercel;
  suggestionGithub?: SuggestionGithub;
};

export type DroitsCorrectionsSite = {
  /** `sites.provision` + `secrets.manage` : les deux droits de la reprise. */
  peutProvisionner: boolean;
  /** `sites.manage` : liaison (detectee ou manuelle) et correction d'adresse. */
  peutModifier: boolean;
  /** `vercel.deploy` : redéploiement de production. */
  peutDeployer: boolean;
  /**
   * Cause Vercel explicite deja relue pour cette ligne (sondage de statut en
   * echec) : les ecritures Vercel ne sont pas proposees, avant tout clic et
   * tout code personnel. Absent ou `false` : comportement inchange.
   */
  vercelIndisponible?: boolean;
};

/**
 * Les corrections executables d'une ligne, dans l'ordre de priorite de
 * `propositionsSite`, filtrees par les droits reels de l'operateur — aucun
 * bouton n'est donc rendu sans le droit que sa route exige.
 *
 * - `deployer` et `redeployer` s'executent depuis la liste (confirmation +
 *   code personnel dans les demandeurs d'`operations-site.tsx`) ;
 * - `lier-detecte` appelle le PATCH de liaison avec la valeur detectee,
 *   sans champ a taper (`demanderLiaisonDetectee` ci-dessous) ;
 * - `resoudre` (suggestions pas encore chargees) charge la detection au
 *   clic, puis lie le candidat ou renvoie a la fiche — la detection n'est
 *   jamais lancee pour toutes les lignes au chargement de la liste ;
 * - `fiche` (detection chargee, aucun candidat) renvoie a la section
 *   Developpement de la fiche, libelle honnetement ;
 * - `manuel` (« saisir un autre ») garde la boite d'edition existante, en
 *   repli seulement.
 */
export function propositionsExecutables(
  site: Site,
  droits: DroitsCorrectionsSite,
  suggestionsChargees: boolean,
  suggestions: SuggestionsSite | null,
): PropositionExecutable[] {
  const executables: PropositionExecutable[] = [];
  for (const proposition of propositionsSite(site)) {
    switch (proposition.kind) {
      case "vercel":
        if (droits.peutProvisionner && !droits.vercelIndisponible) {
          executables.push({ kind: "vercel", mode: "deployer", libelle: LIBELLES_PROPOSITIONS.vercel });
        }
        break;
      case "vercel-lier": {
        if (!droits.peutModifier || droits.vercelIndisponible) break;
        if (suggestions?.vercel) {
          executables.push({
            kind: "vercel-lier",
            mode: "lier-detecte",
            libelle: `Lier le projet détecté : ${suggestions.vercel.nom}`,
            suggestionVercel: suggestions.vercel,
          });
        } else if (suggestionsChargees) {
          executables.push({
            kind: "vercel-lier",
            mode: "fiche",
            libelle: "Lier le projet depuis la fiche",
          });
        } else {
          executables.push({
            kind: "vercel-lier",
            mode: "resoudre",
            libelle: LIBELLES_PROPOSITIONS["vercel-lier"],
          });
        }
        executables.push({
          kind: "vercel-lier",
          mode: "manuel",
          libelle: "Saisir un autre projet",
        });
        break;
      }
      case "adresse":
        if (droits.peutModifier) {
          executables.push({ kind: "adresse", mode: "manuel", libelle: LIBELLES_PROPOSITIONS.adresse });
        }
        break;
      case "depot": {
        if (!droits.peutModifier) break;
        if (suggestions?.github) {
          executables.push({
            kind: "depot",
            mode: "lier-detecte",
            libelle: `Lier ${suggestions.github.full_name}`,
            suggestionGithub: suggestions.github,
          });
        } else if (suggestionsChargees) {
          executables.push({
            kind: "depot",
            mode: "fiche",
            libelle: "Lier le dépôt depuis la fiche",
          });
        } else {
          executables.push({
            kind: "depot",
            mode: "resoudre",
            libelle: LIBELLES_PROPOSITIONS.depot,
          });
        }
        executables.push({
          kind: "depot",
          mode: "manuel",
          libelle: "Saisir un autre dépôt",
        });
        break;
      }
      case "redeployer":
        if (droits.peutDeployer && !droits.vercelIndisponible) {
          executables.push({ kind: "redeployer", mode: "redeployer", libelle: LIBELLES_PROPOSITIONS.redeployer });
        }
        break;
    }
  }
  return executables;
}

/**
 * Lie directement la reference detectee, apres confirmation. Le PATCH de
 * liaison n'exige pas de code personnel (la route console ne l'impose pas,
 * contrairement au deploiement) : la confirmation nomme la valeur qui sera
 * verifiee par mgs aupres du fournisseur. Le succes rend la reponse de mgs
 * telle quelle ; le refus remonte tel quel, aucun faux succes.
 */
export function demanderLiaisonDetectee(args: {
  site: { id: string; name: string };
  confirmer: (demande: DemandeConfirmation) => void;
  libelleDetecte: string;
  nature: string;
  description?: string;
  corps: Record<string, string>;
  onEnCours?: (enCours: boolean) => void;
  onSucces?: (reponse: ReponseLiaison) => void;
  onErreur?: (message: string) => void;
}) {
  args.confirmer({
    titre: `Lier ${args.libelleDetecte} à « ${args.site.name} » ?`,
    description:
      args.description ??
      `${args.nature} détectée par la plateforme sera vérifiée auprès de son fournisseur à l’enregistrement, puis reliée à ce site. Aucun identifiant n’est à saisir.`,
    libelleConfirmer: "Lier",
    action: async () => {
      args.onEnCours?.(true);
      try {
        const reponse = await patchLiaisonSite(args.site.id, args.corps);
        args.onSucces?.(reponse);
      } catch (cause) {
        args.onErreur?.(cause instanceof Error ? cause.message : "La liaison n’a pas été enregistrée.");
      } finally {
        args.onEnCours?.(false);
      }
    },
  });
}
