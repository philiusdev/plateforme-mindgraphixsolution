"use client";

import { useCallback, useState } from "react";
import { libelleCible, libelleTypeVariable, statutLisible } from "./integrations";

import { Badge, BoutonCopie } from "@/components/ui";
import { urlHttpExterne } from "@/lib/http-url";

import { CauseFournisseur } from "./cause-fournisseur";

import type { DemandeConfirmation } from "./etats";
import { estAnnulationStepUp, fetchAvecReauthentification } from "./reauthentification";
import styles from "./operations-site.module.css";

/**
 * Operations d'hebergement d'un site, depuis sa fiche.
 *
 * Quatre gestes qui vivent aujourd'hui uniquement dans le tableau de bord
 * Vercel, transposes ici avec les memes garde-fous que le reste de la
 * console. Le premier est le deploiement initial (reprise) quand aucun
 * projet Vercel n'est encore relie au site ; les trois autres supposent ce
 * projet :
 *
 *   0. Premier deploiement — reprise quand aucun projet Vercel n'est relie :
 *      depot, projet, variables de connexion et premier build production.
 *   1. Redeploiement de production — reconstruit le dernier deploiement
 *      READY tel quel. Le code n'est jamais touche depuis la console.
 *   2. Variables d'environnement — les valeurs ne sont JAMAIS affichees ;
 *      elles transitent une seule fois vers Vercel, chiffrees au repos.
 *   3. Domaines personnalises — ajout (avec challenge TXT affiche),
 *      verification et retrait. Le DNS n'est jamais modifie par MGS.
 *
 * Les ecritures sensibles passent par fetchAvecReauthentification : le code
 * personnel est demande la premiere fois, puis renvoye silencieusement comme
 * pour l'editeur de code.
 */

export type PermissionsOperations = {
  vercelDeploy: boolean;
  sitesManage: boolean;
  secretsManage: boolean;
  /** `sites.provision` + `secrets.manage` : les deux droits que la route deploy exige. */
  sitesProvision: boolean;
};

/**
 * Resultat utile d'un premier deploiement (reprise) : le lien public renvoye
 * par mgs (`website_url`), son etat et l'avertissement eventuel. Les
 * identifiants renouveles que la reprise renvoie aussi ne sont jamais lus
 * ici : mgs les pose directement sur le projet Vercel cree.
 */
export type PremierDeploiement = {
  website_url: string | null;
  deployment_status: string | null;
  already_configured: boolean;
  avertissement: string | null;
};

type VariableEnvironnement = {
  id: string;
  key: string;
  target: string[];
  type: string | null;
  createdAt: number | null;
  updatedAt: number | null;
};

type DomaineProjet = {
  name: string;
  apexName: string | null;
  verified: boolean;
  gitBranch: string | null;
  createdAt: number | null;
  updatedAt: number | null;
};

type DefiDomaine = { type: string | null; domain: string | null; value: string | null; reason: string | null };

/**
 * Le parent monte ce composant avec `key={site.id}` : changer de site remonte
 * l’arbre et reinitialise naturellement les listes (aucune fuite d’une fiche a
 * l’autre).
 */
type Props = {
  site: { id: string; name: string };
  vercelProjectId: string | null;
  /**
   * Erreur du fournisseur Vercel deja lue par la fiche (`integrations.vercel.error`) :
   * quand elle existe, les ecritures sont desactivees avant tout step-up, avec
   * renvoi aux Connexions fournisseurs, plutot que refusees apres le code personnel.
   */
  erreurVercel?: string | null;
  /**
   * Ouvre les Connexions fournisseurs (vue Systeme) en un clic depuis le
   * bandeau « Fournisseur Vercel indisponible ». Absent : aucun lien rendu,
   * meme patron que la fiche (CauseFournisseur).
   */
  onVoirConnexionsFournisseurs?: () => void;
  permissions: PermissionsOperations;
  confirmer: (demande: DemandeConfirmation) => void;
  onOperationsChange?: () => void;
  /**
   * Resultat du premier deploiement, porte par la fiche : le rechargement de
   * la fiche qui suit le deploiement demonterait ce panneau, et le lien
   * affiche doit survivre a ce rechargement.
   */
  premierDeploiement?: PremierDeploiement | null;
  onPremierDeploiementChange?: (resultat: PremierDeploiement | null) => void;
};

const FORMAT_DATE = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });
const CIBLES = ["production", "preview", "development"] as const;
type Cible = (typeof CIBLES)[number];

function horodatage(ms: number | null): string {
  if (ms === null || Number.isNaN(ms)) return "—";
  return FORMAT_DATE.format(new Date(ms));
}

async function lireErreur(reponse: Response, defaut: string): Promise<string> {
  const corps = (await reponse.json().catch(() => null)) as { error?: unknown } | null;
  return corps && typeof corps.error === "string" ? corps.error : defaut;
}

/** Resultat utile d'un redeploiement demarre, tel que mgs le rend. */
export type RedeploiementDemarre = {
  id: string | null;
  readyState: string | null;
  message: string;
};

/**
 * Premier deploiement (reprise) demande depuis la fiche OU la liste des
 * sites : un seul demandeur partage, pour que les deux ecrans aient la
 * meme confirmation (renouvellement des identifiants annonce), le meme
 * code personnel (`fetchAvecReauthentification`) et le meme payload
 * `{ site_id, reprise: true }`. L'annulation du code personnel est
 * silencieuse ; tout refus de mgs remonte tel quel via `onErreur`.
 */
export function demanderPremierDeploiement(args: {
  site: { id: string; name: string };
  confirmer: (demande: DemandeConfirmation) => void;
  onDebut?: () => void;
  onEnCours?: (enCours: boolean) => void;
  onErreur?: (message: string) => void;
  onResultat?: (resultat: PremierDeploiement) => void;
  onSucces?: () => void;
}) {
  args.confirmer({
    titre: `Déployer « ${args.site.name} » sur Vercel ?`,
    description:
      "Ce site n’a pas encore de projet Vercel. Les identifiants techniques du site seront renouvelés (l’ancien secret cessera de fonctionner), le dépôt GitHub et le projet Vercel seront créés, les variables de connexion y seront posées et un premier déploiement production démarrera.",
    libelleConfirmer: "Déployer sur Vercel",
    ton: "rouge",
    action: async () => {
      args.onDebut?.();
      args.onEnCours?.(true);
      try {
        const reponse = await fetchAvecReauthentification("/api/admin/sites/deploy", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ site_id: args.site.id, reprise: true }),
        });
        // Échap : aucun code saisi, rien n'est fait et rien n'est dit.
        if (estAnnulationStepUp(reponse)) return;
        const corps = (await reponse.json().catch(() => null)) as
          | {
              website_url?: unknown;
              deployment_status?: unknown;
              already_configured?: unknown;
              avertissement?: unknown;
              error?: unknown;
            }
          | null;
        if (!reponse.ok) {
          throw new Error(typeof corps?.error === "string" ? corps.error : "Le premier déploiement a échoué.");
        }
        // Seuls le lien, l'etat et l'avertissement sont exploites : la reponse
        // de reprise contient aussi les identifiants renouveles, qui ne sont
        // ni lus ni affiches ici (mgs les a deja poses sur Vercel).
        args.onResultat?.({
          website_url: typeof corps?.website_url === "string" ? corps.website_url : null,
          deployment_status: typeof corps?.deployment_status === "string" ? corps.deployment_status : null,
          already_configured: corps?.already_configured === true,
          avertissement: typeof corps?.avertissement === "string" ? corps.avertissement : null,
        });
        args.onSucces?.();
      } catch (cause) {
        args.onErreur?.(cause instanceof Error ? cause.message : "Le premier déploiement a échoué.");
      } finally {
        args.onEnCours?.(false);
      }
    },
  });
}

/**
 * Redeploiement de production demande depuis la fiche OU la liste : meme
 * demandeur partage que ci-dessus (confirmation + code personnel + route
 * `POST /api/admin/sites/{id}/redeploy`), jamais duplique par ecran.
 */
export function demanderRedeploiement(args: {
  site: { id: string; name: string };
  confirmer: (demande: DemandeConfirmation) => void;
  onDebut?: () => void;
  onEnCours?: (enCours: boolean) => void;
  onErreur?: (message: string) => void;
  onResultat?: (resultat: RedeploiementDemarre) => void;
  onSucces?: () => void;
}) {
  args.confirmer({
    titre: `Redéployer « ${args.site.name} » en production ?`,
    description:
      "Vercel reconstruira le dernier déploiement de production réussi, sans modifier le code, avec la configuration actuelle du projet (variables, build). Le redéploiement démarre dès confirmation ; comptez quelques minutes avant que la vitrine ne serve la nouvelle version.",
    libelleConfirmer: "Redéployer en production",
    ton: "rouge",
    action: async () => {
      args.onDebut?.();
      args.onEnCours?.(true);
      try {
        const reponse = await fetchAvecReauthentification(`/api/admin/sites/${encodeURIComponent(args.site.id)}/redeploy`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        });
        // Échap : aucun code saisi, rien n'est fait et rien n'est dit.
        if (estAnnulationStepUp(reponse)) return;
        const corps = (await reponse.json().catch(() => null)) as
          | { deployment?: { id?: unknown; readyState?: unknown }; error?: unknown }
          | null;
        if (!reponse.ok) {
          throw new Error(typeof corps?.error === "string" ? corps.error : "Le redéploiement a échoué.");
        }
        const deployment = corps?.deployment;
        const id = deployment && typeof deployment.id === "string" ? deployment.id : null;
        args.onResultat?.({
          id,
          readyState:
            deployment && typeof deployment.readyState === "string" ? deployment.readyState : null,
          message: id
            ? `Redéploiement démarré (${id}). Le statut apparaîtra dans la fiche et dans les intégrations.`
            : "Redéploiement démarré.",
        });
        args.onSucces?.();
      } catch (cause) {
        args.onErreur?.(cause instanceof Error ? cause.message : "Le redéploiement a échoué.");
      } finally {
        args.onEnCours?.(false);
      }
    },
  });
}

export function OperationsSite({ site, vercelProjectId, erreurVercel = null, onVoirConnexionsFournisseurs, permissions, confirmer, onOperationsChange, premierDeploiement = null, onPremierDeploiementChange }: Props) {
  const vercelIndisponible = Boolean(erreurVercel);
  const motifVercelIndisponible = "Vercel indisponible : vérifiez les Connexions fournisseurs.";
  const [erreur, setErreur] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  /* ---------------- Redeploiement ---------------- */
  const [redeploiementEnCours, setRedeploiementEnCours] = useState(false);
  const [dernierRedeploiement, setDernierRedeploiement] = useState<{ id: string; readyState: string | null } | null>(null);

  const lancerRedeploiement = () => {
    demanderRedeploiement({
      site,
      confirmer,
      onDebut: () => {
        setErreur(null);
        setInfo(null);
      },
      onEnCours: setRedeploiementEnCours,
      onErreur: (message) => setErreur(message),
      onResultat: (resultat) => {
        if (resultat.id) {
          setDernierRedeploiement({ id: resultat.id, readyState: resultat.readyState });
        }
        setInfo(resultat.message);
      },
      onSucces: onOperationsChange,
    });
  };

  /* ---------------- Premier deploiement (aucun projet Vercel) ---------------- */
  const [premierDeploiementEnCours, setPremierDeploiementEnCours] = useState(false);

  const lancerPremierDeploiement = () => {
    demanderPremierDeploiement({
      site,
      confirmer,
      onDebut: () => {
        setErreur(null);
        setInfo(null);
        onPremierDeploiementChange?.(null);
      },
      onEnCours: setPremierDeploiementEnCours,
      onErreur: (message) => setErreur(message),
      onResultat: (resultat) =>
        onPremierDeploiementChange?.({
          website_url: resultat.website_url,
          deployment_status: resultat.deployment_status,
          already_configured: resultat.already_configured,
          avertissement: resultat.avertissement,
        }),
      onSucces: onOperationsChange,
    });
  };

  /* ---------------- Variables d'environnement ---------------- */
  const [chargementEnv, setChargementEnv] = useState(false);
  const [erreurEnv, setErreurEnv] = useState<string | null>(null);
  const [envChargees, setEnvChargees] = useState(false);
  const [variables, setVariables] = useState<VariableEnvironnement[]>([]);
  const [nouvelleCle, setNouvelleCle] = useState("");
  const [nouvelleValeur, setNouvelleValeur] = useState("");
  const [ciblesNouvelle, setCiblesNouvelle] = useState<Set<Cible>>(new Set(["production"]));
  const [ajoutEnCours, setAjoutEnCours] = useState(false);
  const [remplacement, setRemplacement] = useState<{ id: string; key: string; valeur: string } | null>(null);
  const [remplacementEnCours, setRemplacementEnCours] = useState(false);

  const lireVariables = useCallback(async () => {
    setChargementEnv(true);
    setErreurEnv(null);
    try {
      const reponse = await fetch(`/api/admin/sites/${encodeURIComponent(site.id)}/env`, {
        headers: { accept: "application/json" },
        cache: "no-store",
      });
      const corps = (await reponse.json().catch(() => null)) as { variables?: unknown; error?: unknown } | null;
      if (!reponse.ok) {
        throw new Error(typeof corps?.error === "string" ? corps.error : "La lecture des variables a échoué.");
      }
      setVariables(Array.isArray(corps?.variables) ? (corps.variables as VariableEnvironnement[]) : []);
      setEnvChargees(true);
    } catch (cause) {
      setErreurEnv(cause instanceof Error ? cause.message : "La lecture des variables a échoué.");
    } finally {
      setChargementEnv(false);
    }
  }, [site.id]);

  const ajouterVariable = async () => {
    setErreurEnv(null);
    const key = nouvelleCle.trim();
    if (!/^[A-Za-z_][A-Za-z0-9_.-]{0,199}$/.test(key)) {
      setErreurEnv("Clé invalide (lettres, chiffres, _ . - ; commence par une lettre ou _).");
      document.getElementById("env-cle")?.focus();
      return;
    }
    if (!nouvelleValeur) {
      setErreurEnv("La valeur ne peut pas être vide.");
      document.getElementById("env-valeur")?.focus();
      return;
    }
    if (ciblesNouvelle.size === 0) {
      setErreurEnv("Choisissez au moins une cible (production, preview ou development).");
      document.getElementById("env-cle")?.focus();
      return;
    }
    setAjoutEnCours(true);
    try {
      const reponse = await fetchAvecReauthentification(`/api/admin/sites/${encodeURIComponent(site.id)}/env`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key, value: nouvelleValeur, target: [...ciblesNouvelle] }),
      });
      // Échap : aucun code saisi, la variable n'est pas créée.
      if (estAnnulationStepUp(reponse)) return;
      if (!reponse.ok) {
        throw new Error(await lireErreur(reponse, "La création de la variable a échoué."));
      }
      setNouvelleCle("");
      setNouvelleValeur("");
      setCiblesNouvelle(new Set(["production"]));
      setInfo(`Variable « ${key} » créée, chiffrée au repos chez Vercel.`);
      await lireVariables();
    } catch (cause) {
      setErreurEnv(cause instanceof Error ? cause.message : "La création de la variable a échoué.");
      document.getElementById("env-cle")?.focus();
    } finally {
      setAjoutEnCours(false);
    }
  };

  const remplacerVariable = async () => {
    if (!remplacement || !remplacement.valeur) return;
    setRemplacementEnCours(true);
    setErreurEnv(null);
    try {
      const reponse = await fetchAvecReauthentification(
        `/api/admin/sites/${encodeURIComponent(site.id)}/env/${encodeURIComponent(remplacement.id)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ value: remplacement.valeur }),
        },
      );
      // Échap : aucun code saisi, la valeur n'est pas remplacée.
      if (estAnnulationStepUp(reponse)) return;
      if (!reponse.ok) {
        throw new Error(await lireErreur(reponse, "Le remplacement a échoué."));
      }
      setInfo(`Valeur de « ${remplacement.key} » remplacée.`);
      setRemplacement(null);
      await lireVariables();
    } catch (cause) {
      setErreurEnv(cause instanceof Error ? cause.message : "Le remplacement a échoué.");
      document.getElementById("env-remplacement")?.focus();
    } finally {
      setRemplacementEnCours(false);
    }
  };

  const supprimerVariable = (variable: VariableEnvironnement) => {
    confirmer({
      titre: `Supprimer la variable « ${variable.key} » ?`,
      description:
        "La variable est retirée du projet Vercel définitivement. Le site peut perdre une capacité si la variable lui était nécessaire — un redéploiement sera requis pour que l’absence prenne effet.",
      libelleConfirmer: "Supprimer la variable",
      ton: "rouge",
      saisieRequise: {
        libelle: `Saisissez la clé exacte : ${variable.key}`,
        valeur: variable.key,
      },
      action: async () => {
        setErreurEnv(null);
        try {
          const reponse = await fetchAvecReauthentification(
            `/api/admin/sites/${encodeURIComponent(site.id)}/env/${encodeURIComponent(variable.id)}`,
            { method: "DELETE", headers: { "content-type": "application/json" }, body: "{}" },
          );
          // Échap : aucun code saisi, la variable n'est pas supprimée.
          if (estAnnulationStepUp(reponse)) return;
          if (!reponse.ok) {
            throw new Error(await lireErreur(reponse, "La suppression a échoué."));
          }
          setInfo(`Variable « ${variable.key} » supprimée.`);
          await lireVariables();
        } catch (cause) {
          setErreurEnv(cause instanceof Error ? cause.message : "La suppression a échoué.");
        }
      },
    });
  };

  const basculerCible = (cible: Cible) => {
    setCiblesNouvelle((courantes) => {
      const prochaines = new Set(courantes);
      if (prochaines.has(cible)) prochaines.delete(cible);
      else prochaines.add(cible);
      return prochaines;
    });
  };

  /* ---------------- Domaines ---------------- */
  const [chargementDomaines, setChargementDomaines] = useState(false);
  const [erreurDomaines, setErreurDomaines] = useState<string | null>(null);
  const [domainesCharges, setDomainesCharges] = useState(false);
  const [domaines, setDomaines] = useState<DomaineProjet[]>([]);
  const [nouveauDomaine, setNouveauDomaine] = useState("");
  const [ajoutDomaineEnCours, setAjoutDomaineEnCours] = useState(false);
  const [defis, setDefis] = useState<DefiDomaine[]>([]);
  const [verificationEnCours, setVerificationEnCours] = useState<string | null>(null);

  const lireDomaines = useCallback(async () => {
    setChargementDomaines(true);
    setErreurDomaines(null);
    try {
      const reponse = await fetch(`/api/admin/sites/${encodeURIComponent(site.id)}/domaines`, {
        headers: { accept: "application/json" },
        cache: "no-store",
      });
      const corps = (await reponse.json().catch(() => null)) as { domaines?: unknown; error?: unknown } | null;
      if (!reponse.ok) {
        throw new Error(typeof corps?.error === "string" ? corps.error : "La lecture des domaines a échoué.");
      }
      setDomaines(Array.isArray(corps?.domaines) ? (corps.domaines as DomaineProjet[]) : []);
      setDomainesCharges(true);
    } catch (cause) {
      setErreurDomaines(cause instanceof Error ? cause.message : "La lecture des domaines a échoué.");
    } finally {
      setChargementDomaines(false);
    }
  }, [site.id]);

  const ajouterDomaine = async () => {
    const name = nouveauDomaine.trim().toLowerCase();
    if (!/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(name)) {
      setErreurDomaines("Nom de domaine invalide (ex. : www.client.com).");
      document.getElementById("nouveau-domaine")?.focus();
      return;
    }
    setAjoutDomaineEnCours(true);
    setErreurDomaines(null);
    setDefis([]);
    try {
      const reponse = await fetchAvecReauthentification(`/api/admin/sites/${encodeURIComponent(site.id)}/domaines`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name }),
      });
      // Échap : aucun code saisi, le domaine n'est pas ajouté.
      if (estAnnulationStepUp(reponse)) return;
      const corps = (await reponse.json().catch(() => null)) as
        | { domaine?: unknown; verification?: unknown; error?: unknown }
        | null;
      if (!reponse.ok) {
        throw new Error(typeof corps?.error === "string" ? corps.error : "L’ajout du domaine a échoué.");
      }
      setDefis(Array.isArray(corps?.verification) ? (corps.verification as DefiDomaine[]) : []);
      setInfo(`Domaine « ${name} » attaché au projet. ${Array.isArray(corps?.verification) && corps.verification.length ? "Créez les enregistrements demandés puis cliquez sur Vérifier." : ""}`);
      setNouveauDomaine("");
      await lireDomaines();
    } catch (cause) {
      setErreurDomaines(cause instanceof Error ? cause.message : "L’ajout du domaine a échoué.");
      document.getElementById("nouveau-domaine")?.focus();
    } finally {
      setAjoutDomaineEnCours(false);
    }
  };

  const verifierDomaine = async (domaine: DomaineProjet) => {
    setVerificationEnCours(domaine.name);
    setErreurDomaines(null);
    try {
      const reponse = await fetch(
        `/api/admin/sites/${encodeURIComponent(site.id)}/domaines/${encodeURIComponent(domaine.name)}/verification`,
        { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
      );
      const corps = (await reponse.json().catch(() => null)) as
        | { verified?: unknown; verification?: unknown; error?: unknown }
        | null;
      if (!reponse.ok) {
        throw new Error(typeof corps?.error === "string" ? corps.error : "La vérification a échoué.");
      }
      setDefis(Array.isArray(corps?.verification) ? (corps.verification as DefiDomaine[]) : []);
      setInfo(
        corps?.verified === true
          ? `Domaine « ${domaine.name} » vérifié par Vercel.`
          : `Vercel ne voit pas encore les enregistrements. Attendez la propagation DNS puis réessayez.`,
      );
      await lireDomaines();
    } catch (cause) {
      setErreurDomaines(cause instanceof Error ? cause.message : "La vérification a échoué.");
    } finally {
      setVerificationEnCours(null);
    }
  };

  const retirerDomaine = (domaine: DomaineProjet) => {
    confirmer({
      titre: `Retirer le domaine « ${domaine.name} » ?`,
      description:
        "Le domaine cesse de pointer vers ce projet Vercel ; le DNS n’est pas modifié. Le site redevient accessible uniquement sur l’URL du projet tant que le domaine n’est pas réattaché.",
      libelleConfirmer: "Retirer le domaine",
      ton: "rouge",
      saisieRequise: {
        libelle: `Saisissez le domaine exact : ${domaine.name}`,
        valeur: domaine.name,
      },
      action: async () => {
        setErreurDomaines(null);
        try {
          const reponse = await fetchAvecReauthentification(
            `/api/admin/sites/${encodeURIComponent(site.id)}/domaines/${encodeURIComponent(domaine.name)}`,
            { method: "DELETE", headers: { "content-type": "application/json" }, body: "{}" },
          );
          // Échap : aucun code saisi, le domaine n'est pas retiré.
          if (estAnnulationStepUp(reponse)) return;
          if (!reponse.ok) {
            throw new Error(await lireErreur(reponse, "Le retrait du domaine a échoué."));
          }
          setInfo(`Domaine « ${domaine.name} » retiré du projet.`);
          await lireDomaines();
        } catch (cause) {
          setErreurDomaines(cause instanceof Error ? cause.message : "Le retrait du domaine a échoué.");
        }
      },
    });
  };

  const lienPremierDeploiement = premierDeploiement ? urlHttpExterne(premierDeploiement.website_url) : null;
  const blocPremierDeploiement = premierDeploiement ? (
    <div className="notice success" role="status">
      <p>
        {premierDeploiement.already_configured
          ? `Projet déjà configuré pour « ${site.name} ».`
          : `Premier déploiement lancé pour « ${site.name} » sur Vercel.`}
        {premierDeploiement.deployment_status
          ? ` État : ${statutLisible(premierDeploiement.deployment_status)}.`
          : ""}
      </p>
      {lienPremierDeploiement ? (
        <p>
          Nouveau lien :{" "}
          <a className={styles.lienDeploiement} href={lienPremierDeploiement} target="_blank" rel="noreferrer noopener">
            {lienPremierDeploiement}
          </a>
        </p>
      ) : null}
      {premierDeploiement.avertissement ? <p>{premierDeploiement.avertissement}</p> : null}
    </div>
  ) : null;

  if (!vercelProjectId) {
    return (
      <div className={styles.conteneur}>
        <section className={styles.bloc} aria-labelledby="ops-premier-deploiement">
          <h4 id="ops-premier-deploiement" className={styles.titreBloc}>
            Ce site n’est pas encore déployé sur Vercel
          </h4>
          <p className={styles.noteBloc}>
            Créez le dépôt GitHub et le projet Vercel, posez les variables de connexion et lancez un premier
            déploiement production, sans quitter cette fiche. Les identifiants techniques du site seront renouvelés :
            l’ancien secret cessera de fonctionner. Les variables d’environnement et les domaines personnalisés
            deviennent disponibles une fois le projet créé.
          </p>
          {erreur ? <p className="notice error" role="alert">{erreur}</p> : null}
          {vercelIndisponible ? (
            <p className="notice warning" role="status">
              Fournisseur Vercel indisponible{erreurVercel ? ` : ${erreurVercel}` : ""} L’écriture ci-dessous est
              désactivée tant que la connexion n’est pas rétablie — vérifiez les Connexions fournisseurs.
            </p>
          ) : null}
          {blocPremierDeploiement}
          <button
            type="button"
            className={`ui-bouton ${styles.actionPrimaire}`}
            disabled={!permissions.sitesProvision || premierDeploiementEnCours || vercelIndisponible}
            title={
              vercelIndisponible
                ? motifVercelIndisponible
                : permissions.sitesProvision
                  ? undefined
                  : "Réservé aux rôles autorisés à créer des sites et gérer les secrets."
            }
            onClick={lancerPremierDeploiement}>
            {premierDeploiementEnCours ? "Déploiement…" : "Déployer sur Vercel"}
          </button>
          {!permissions.sitesProvision ? (
            <p className={styles.roleRequis}>
              Premier déploiement réservé au propriétaire de la plateforme (création de sites et gestion des secrets).
            </p>
          ) : null}
        </section>
      </div>
    );
  }

  return (
    <div className={styles.conteneur}>
      {erreur ? <p className="notice error" role="alert">{erreur}</p> : null}
      {info ? <p className="notice success" role="status">{info}</p> : null}
      {blocPremierDeploiement}
      {vercelIndisponible ? (
        <p className="notice warning" role="status">
          Fournisseur Vercel indisponible
          {erreurVercel ? (
            <>
              {" : "}
              <CauseFournisseur
                cause={{ code: null, message: erreurVercel }}
                onVoirConnexions={onVoirConnexionsFournisseurs}
              />
            </>
          ) : null}{" "}
          Les écritures ci-dessous sont désactivées tant que la connexion n’est pas rétablie — vérifiez les
          Connexions fournisseurs.
        </p>
      ) : null}

      {/* ------------ Redeploiement ------------ */}
      <section className={styles.bloc} aria-labelledby="ops-redeploiement">
        <h4 id="ops-redeploiement" className={styles.titreBloc}>Redéployer en production</h4>
        <p className={styles.noteBloc}>
          Reconstruit le dernier déploiement de production réussi avec la configuration actuelle du projet.
          Le code n’est pas modifié. Utile après un changement de variable d’environnement ou un incident de build.
        </p>
        {dernierRedeploiement ? (
          <p className={styles.noteBloc}>
            Dernier redéploiement : <strong>{dernierRedeploiement.id}</strong>
            {dernierRedeploiement.readyState ? ` · état ${dernierRedeploiement.readyState}` : ""}
          </p>
        ) : null}
        <button
          type="button"
          className={styles.actionRouge}
          disabled={!permissions.vercelDeploy || redeploiementEnCours || vercelIndisponible}
          title={
            vercelIndisponible
              ? motifVercelIndisponible
              : permissions.vercelDeploy
                ? undefined
                : "Réservé aux rôles autorisés à déployer sur Vercel."
          }
          onClick={lancerRedeploiement}>
          {redeploiementEnCours ? "Redéploiement…" : "Redéployer en production"}
        </button>
        {!permissions.vercelDeploy ? <p className={styles.roleRequis}>Déploiement Vercel réservé à votre niveau d’accès.</p> : null}
      </section>

      {/* ------------ Variables ------------ */}
      <section className={styles.bloc} aria-labelledby="ops-env">
        <div className={styles.enteteBloc}>
          <div>
            <h4 id="ops-env" className={styles.titreBloc}>Variables d’environnement</h4>
            <p className={styles.noteBloc}>Valeurs jamais affichées ; transmission unique chiffrée vers Vercel.</p>
          </div>
          <button
            type="button"
            className={styles.actionSecondaire}
            disabled={chargementEnv}
            onClick={() => void lireVariables()}>
            {chargementEnv ? "Lecture…" : envChargees ? "Actualiser" : "Afficher les variables"}
          </button>
        </div>

        {erreurEnv ? <p className="notice error" role="alert" id="env-erreur">{erreurEnv}</p> : null}

        {envChargees && (
          <>
            {variables.length === 0 ? (
              <p className="muted">Aucune variable déclarée sur ce projet.</p>
            ) : (
              <table className={styles.tableau}>
                <thead>
                  <tr>
                    <th scope="col">Clé</th>
                    <th scope="col">Cibles</th>
                    <th scope="col">Type</th>
                    <th scope="col">Mise à jour</th>
                    <th scope="col"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {variables.map((variable) => (
                    <tr key={variable.id}>
                      <td><code>{variable.key}</code></td>
                      <td>
                        <div className={styles.cibles}>
                          {variable.target.map((cible) => <Badge key={cible} ton="neutre">{libelleCible(cible)}</Badge>)}
                        </div>
                      </td>
                      <td>{libelleTypeVariable(variable.type)}</td>
                      <td>{horodatage(variable.updatedAt)}</td>
                      <td>
                        <div className={styles.actionsLigne}>
                          {permissions.secretsManage && (
                            <>
                              <button type="button" className={styles.actionSecondaire} disabled={vercelIndisponible} title={vercelIndisponible ? motifVercelIndisponible : undefined} onClick={() => setRemplacement({ id: variable.id, key: variable.key, valeur: "" })}>
                                Remplacer
                              </button>
                              <button type="button" className={styles.actionDanger} disabled={vercelIndisponible} title={vercelIndisponible ? motifVercelIndisponible : undefined} onClick={() => supprimerVariable(variable)}>
                                Supprimer
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {remplacement && (
              <form className={styles.formulaire} noValidate onSubmit={(evenement) => { evenement.preventDefault(); void remplacerVariable(); }}>
                <p className={styles.noteBloc}>Remplacement de <code>{remplacement.key}</code> — la valeur sera chiffrée chez Vercel.</p>
                <div className={styles.ligneFormulaire}>
                  <label className={styles.label} htmlFor="env-remplacement">Nouvelle valeur</label>
                  <input
                    id="env-remplacement"
                    type="password"
                    autoComplete="off"
                    aria-invalid={erreurEnv !== null}
                    aria-describedby={erreurEnv !== null ? "env-erreur" : undefined}
                    className={styles.saisie}
                    value={remplacement.valeur}
                    onChange={(evenement) => setRemplacement((courant) => courant ? { ...courant, valeur: evenement.target.value } : courant)}
                    placeholder="Valeur secrète"
                    autoFocus
                  />
                  <button type="submit" className={styles.actionSecondaire} disabled={remplacementEnCours || !remplacement.valeur || vercelIndisponible} title={vercelIndisponible ? motifVercelIndisponible : undefined}>
                    {remplacementEnCours ? "Remplacement…" : "Remplacer"}
                  </button>
                  <button type="button" className={styles.actionFantome} onClick={() => setRemplacement(null)}>
                    Annuler
                  </button>
                </div>
              </form>
            )}

            {permissions.secretsManage ? (
              <form className={styles.formulaire} noValidate onSubmit={(evenement) => { evenement.preventDefault(); void ajouterVariable(); }}>
                <p className={styles.noteBloc}>Ajouter une variable (chiffrée, type « encrypted »)</p>
                <div className={styles.ligneFormulaire}>
                  <label className={styles.label} htmlFor="env-cle">Clé</label>
                  <input
                    id="env-cle"
                    className={styles.saisie}
                    aria-invalid={erreurEnv !== null && !/^[A-Za-z_][A-Za-z0-9_.-]{0,199}$/.test(nouvelleCle.trim())}
                    aria-describedby={erreurEnv !== null && !/^[A-Za-z_][A-Za-z0-9_.-]{0,199}$/.test(nouvelleCle.trim()) ? "env-erreur" : undefined}
                    value={nouvelleCle}
                    onChange={(evenement) => setNouvelleCle(evenement.target.value)}
                    placeholder="EXEMPLE_CLE"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <label className={styles.label} htmlFor="env-valeur">Valeur</label>
                  <input
                    id="env-valeur"
                    type="password"
                    className={styles.saisie}
                    aria-invalid={erreurEnv !== null && !nouvelleValeur}
                    aria-describedby={erreurEnv !== null && !nouvelleValeur ? "env-erreur" : undefined}
                    value={nouvelleValeur}
                    onChange={(evenement) => setNouvelleValeur(evenement.target.value)}
                    placeholder="Valeur secrète"
                    autoComplete="off"
                  />
                  <button type="submit" className={styles.actionSecondaire} disabled={ajoutEnCours || vercelIndisponible} title={vercelIndisponible ? motifVercelIndisponible : undefined}>
                    {ajoutEnCours ? "Création…" : "Ajouter"}
                  </button>
                </div>
                <div className={styles.cibles} role="group" aria-label="Cibles de la variable">
                  {CIBLES.map((cible) => (
                    <label key={cible} className={styles.cibleLabel}>
                      <input type="checkbox" checked={ciblesNouvelle.has(cible)} onChange={() => basculerCible(cible)} />
                      {libelleCible(cible)}
                    </label>
                  ))}
                </div>
              </form>
            ) : (
              <p className={styles.roleRequis}>L’écriture des variables est réservée au propriétaire de la plateforme (double contrôle « credentials + secrets »).</p>
            )}
          </>
        )}
      </section>

      {/* ------------ Domaines ------------ */}
      <section className={styles.bloc} aria-labelledby="ops-domaines">
        <div className={styles.enteteBloc}>
          <div>
            <h4 id="ops-domaines" className={styles.titreBloc}>Domaines personnalisés</h4>
            <p className={styles.noteBloc}>Attache un domaine au projet Vercel ; le DNS reste sous votre contrôle.</p>
          </div>
          <button
            type="button"
            className={styles.actionSecondaire}
            disabled={chargementDomaines}
            onClick={() => void lireDomaines()}>
            {chargementDomaines ? "Lecture…" : domainesCharges ? "Actualiser" : "Afficher les domaines"}
          </button>
        </div>

        {erreurDomaines ? <p className="notice error" role="alert" id="domaines-erreur">{erreurDomaines}</p> : null}

        {domainesCharges && (
          <>
            {domaines.length === 0 ? (
              <p className="muted">Aucun domaine personnalisé. Le site répond sur l’URL du projet Vercel.</p>
            ) : (
              <table className={styles.tableau}>
                <thead>
                  <tr>
                    <th scope="col">Domaine</th>
                    <th scope="col">Vérification</th>
                    <th scope="col">Ajouté</th>
                    <th scope="col"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {domaines.map((domaine) => (
                    <tr key={domaine.name}>
                      <td><code>{domaine.name}</code></td>
                      <td>
                        {domaine.verified
                          ? <Badge ton="vert">Vérifié</Badge>
                          : <Badge ton="orange">En attente DNS</Badge>}
                      </td>
                      <td>{horodatage(domaine.createdAt)}</td>
                      <td>
                        <div className={styles.actionsLigne}>
                          {!domaine.verified && (
                            <button type="button" className={styles.actionSecondaire} disabled={verificationEnCours === domaine.name || vercelIndisponible} title={vercelIndisponible ? motifVercelIndisponible : undefined} onClick={() => void verifierDomaine(domaine)}>
                              {verificationEnCours === domaine.name ? "Vérification…" : "Vérifier"}
                            </button>
                          )}
                          {permissions.sitesManage && (
                            <button type="button" className={styles.actionDanger} disabled={vercelIndisponible} title={vercelIndisponible ? motifVercelIndisponible : undefined} onClick={() => retirerDomaine(domaine)}>
                              Retirer
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {defis.length > 0 && (
              <div className={styles.defis} role="status">
                <p className={styles.noteBloc}>Enregistrements attendus par Vercel — créez-les chez votre registrar puis cliquez sur Vérifier :</p>
                <ul>
                  {defis.map((defi, index) => (
                    <li key={`${defi.domain ?? "defi"}-${index}`}>
                      <code>{defi.type} {defi.domain} → {defi.value}</code>
                      {defi.value ? <BoutonCopie texte={defi.value} libelle="Copier la valeur" /> : null}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {permissions.sitesManage ? (
              <form className={styles.formulaire} noValidate onSubmit={(evenement) => { evenement.preventDefault(); void ajouterDomaine(); }}>
                <p className={styles.noteBloc}>Ajouter un domaine</p>
                <div className={styles.ligneFormulaire}>
                  <label className={styles.label} htmlFor="nouveau-domaine">Domaine</label>
                  <input
                    id="nouveau-domaine"
                    type="url"
                    className={styles.saisie}
                    aria-invalid={erreurDomaines !== null && !/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(nouveauDomaine.trim())}
                    aria-describedby={erreurDomaines !== null && !/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(nouveauDomaine.trim()) ? "domaines-erreur" : undefined}
                    value={nouveauDomaine}
                    onChange={(evenement) => setNouveauDomaine(evenement.target.value)}
                    placeholder="www.client.com"
                    autoComplete="off"
                    spellCheck={false}
                    inputMode="url"
                  />
                  <button type="submit" className={styles.actionSecondaire} disabled={ajoutDomaineEnCours || vercelIndisponible} title={vercelIndisponible ? motifVercelIndisponible : undefined}>
                    {ajoutDomaineEnCours ? "Ajout…" : "Ajouter"}
                  </button>
                </div>
              </form>
            ) : (
              <p className={styles.roleRequis}>L’ajout et le retrait de domaines sont réservés aux rôles autorisés sur les sites.</p>
            )}
          </>
        )}
      </section>
    </div>
  );
}
