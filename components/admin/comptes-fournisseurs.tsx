"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import dynamic from "next/dynamic";

import { Badge, Bouton, ChargementConsole, Confirmation, Drawer } from "@/components/ui";

import { compter } from "./affichage";
import { PanneauConsole } from "./console-ui";
import type { AdaptateurSource, EntreeSource } from "./edition-sources";

const EditeurSource = dynamic(
  () => import("./edition-sources").then((module) => module.EditeurSource),
  { ssr: false, loading: () => <p className="muted">Chargement de l’éditeur…</p> },
);
import { ExplorateurDepotGitHub, HistoriqueDeploiementsVercel, type ProjetVercel } from "./inventaire-fournisseurs";
import { estAnnulationStepUp, fetchAvecReauthentification } from "./reauthentification";
import styles from "./comptes-fournisseurs.module.css";

/**
 * Comptes GitHub et Vercel personnels, leurs depots et les projets locaux.
 *
 * Les libelles distinguent les origines de compte sans dependre de la couleur :
 * plateforme MGS, compte personnel, compte partage ou dossier local. Les jetons
 * ne transitent que du formulaire vers le serveur : aucune reponse ne les renvoie.
 */

type Fournisseur = "github" | "vercel";

type Compte = {
  id: string;
  admin_email: string;
  provider: Fournisseur;
  account_login: string;
  account_name: string | null;
  team_id: string | null;
  team_slug: string | null;
  token_apercu: string;
  shared: boolean;
  connected_at: string;
  verified_at: string | null;
  updated_at: string;
  mine: boolean;
  unique: boolean;
  desactive: boolean;
  sites_lies: number | null;
};

type ModeComptes = {
  mode: "individuel" | "unique";
  compte_github_id: string | null;
  compte_vercel_id: string | null;
  updated_by: string | null;
  updated_at: string | null;
};

type EtatComptes = {
  email: string;
  chiffrement_disponible: boolean;
  peut_connecter: boolean;
  peut_modifier_depots: boolean;
  peut_gerer_mode: boolean;
  mode: ModeComptes;
  comptes: Compte[];
};

type DepotCompte = {
  id: number;
  full_name: string;
  private: boolean;
  archived: boolean;
  default_branch: string | null;
  pushed_at: string | null;
  site_associe: boolean;
};

type ProjetLocal = {
  id: string;
  chemin: string;
  branche: string | null;
  depot_github: string | null;
  fichiers_modifies: number | null;
};

type EtatLocal =
  | { active: true; racine: string; peut_modifier: boolean; projets: ProjetLocal[] }
  | { active: false; message: string };

const NOM_FOURNISSEUR: Record<Fournisseur, string> = { github: "GitHub", vercel: "Vercel" };

function messageErreur(payload: unknown, fallback: string): string {
  return payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
    ? payload.error
    : fallback;
}

async function lire<T>(url: string, fallback: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(messageErreur(payload, fallback));
  return payload as T;
}

async function ecrire<T>(url: string, method: string, corps: unknown, fallback: string): Promise<T | null> {
  const response = await fetchAvecReauthentification(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  // Échap : le code n'a pas été saisi. `null` = rien à afficher.
  if (estAnnulationStepUp(response)) return null;
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(messageErreur(payload, fallback));
  return payload as T;
}

function dateCourte(valeur: string | null): string {
  if (!valeur) return "—";
  const date = new Date(valeur);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(date)
    : "—";
}

function libelleOrigine(compte: Compte): string {
  if (compte.unique) return `Compte unique de la plateforme (${compte.admin_email})`;
  return compte.mine ? "Mon compte" : `Partagé par ${compte.admin_email}`;
}

function BadgeOrigine({ compte }: { compte: Compte }) {
  return (
    <span className={compte.unique ? styles.badgeUnique : compte.mine ? styles.badgeMoi : styles.badgePartage}>
      {libelleOrigine(compte)}
    </span>
  );
}

/**
 * Reglage du proprietaire : comptes individuels, ou un compte GitHub et un
 * compte Vercel uniques pour toutes les operations sur les sites.
 */
function ReglageModePublication({ etat, onChange }: { etat: EtatComptes; onChange: () => void }) {
  const [mode, setMode] = useState(etat.mode.mode);
  const [github, setGithub] = useState(etat.mode.compte_github_id ?? "");
  const [vercel, setVercel] = useState(etat.mode.compte_vercel_id ?? "");
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [confirmationOuverte, setConfirmationOuverte] = useState(false);
  const comptes = (provider: Fournisseur) => etat.comptes.filter((compte) => compte.provider === provider);
  const nomCompte = (id: string | null, provider: Fournisseur) => {
    const compte = etat.comptes.find((ligne) => ligne.id === id);
    return compte
      ? `@${compte.team_slug ?? compte.account_login} (${compte.admin_email})`
      : provider === "github" ? "clé d’accès GitHub de la console" : "clé d’accès Vercel de la console";
  };

  const avertissementMode = mode === "unique"
    ? "Activer le compte unique fait de ce compte le compte de l’entreprise : il servira pour les nouvelles créations et pour les projets non rattachés à un compte personnel. Les autres administrateurs garderont l’usage de leurs comptes personnels pour leurs propres projets."
    : "Revenir aux comptes individuels fait que chaque administrateur publie uniquement avec son propre compte (ou les clés d’accès gardées dans la console).";

  function demanderEnregistrement(event: FormEvent) {
    event.preventDefault();
    setConfirmationOuverte(true);
  }

  async function enregistrer() {
    setOccupe(true);
    setErreur(null);
    try {
      // Annulation silencieuse : rien n'a changé côté serveur.
      await ecrire("/api/admin/development/comptes/mode", "PUT", {
        mode,
        compte_github_id: mode === "unique" && github ? github : null,
        compte_vercel_id: mode === "unique" && vercel ? vercel : null,
      }, "Le mode de publication n’a pas pu être enregistré.");
      onChange();
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "Le mode de publication n’a pas pu être enregistré.");
      document.getElementById("mode-unique")?.focus();
    } finally {
      setOccupe(false);
      setConfirmationOuverte(false);
    }
  }

  return (
    <div className={`${styles.mode} ${etat.mode.mode === "unique" ? styles.modeUnique : ""}`}>
      <p>
        <strong>{etat.mode.mode === "unique" ? "Compte unique activé." : "Comptes individuels."}</strong>{" "}
        {etat.mode.mode === "unique"
          ? `Nouvelles créations et projets non rattachés : GitHub ${nomCompte(etat.mode.compte_github_id, "github")} et Vercel ${nomCompte(etat.mode.compte_vercel_id, "vercel")}. Les comptes personnels des administrateurs restent utilisables pour leurs propres sites. Un site non accessible au compte unique affichera une erreur et ne basculera pas vers un compte individuel.`
          : "Chaque administrateur publie et déploie sur ses propres comptes connectés, ou sur ceux de la plateforme."}
      </p>
      {etat.peut_gerer_mode && (
        <form className={styles.formulaireMode} noValidate onSubmit={demanderEnregistrement}>
          <label className={styles.caseACocher}>
            <input id="mode-individuel" type="radio" name="mode-publication" checked={mode === "individuel"} onChange={() => setMode("individuel")} />
            Comptes individuels de chaque administrateur
          </label>
          <label className={styles.caseACocher}>
            <input id="mode-unique" type="radio" name="mode-publication" checked={mode === "unique"} onChange={() => setMode("unique")} />
            Un compte GitHub et Vercel unique pour tous les sites et opérations
          </label>
          {mode === "unique" && (
            <div className={styles.choixUniques}>
              <label htmlFor="mode-compte-github">
                Compte GitHub unique
                <select id="mode-compte-github" value={github} aria-invalid={erreur !== null} aria-describedby={erreur !== null ? "mode-erreur" : undefined} onChange={(event) => setGithub(event.target.value)}>
                  <option value="">Clé d’accès de la console (MGS_GITHUB_TOKEN)</option>
                  {comptes("github").map((compte) => (
                    <option key={compte.id} value={compte.id}>@{compte.account_login} · {compte.admin_email}</option>
                  ))}
                </select>
              </label>
              <label htmlFor="mode-compte-vercel">
                Compte Vercel unique
                <select id="mode-compte-vercel" value={vercel} aria-invalid={erreur !== null} aria-describedby={erreur !== null ? "mode-erreur" : undefined} onChange={(event) => setVercel(event.target.value)}>
                  <option value="">Clé d’accès de la console (MGS_VERCEL_TOKEN)</option>
                  {comptes("vercel").map((compte) => (
                    <option key={compte.id} value={compte.id}>{compte.team_slug ?? `@${compte.account_login}`} · {compte.admin_email}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {erreur && <p className="notice error" role="alert" id="mode-erreur">{erreur}</p>}
          <button type="submit" className="ui-bouton" disabled={occupe}>
            {occupe ? "Enregistrement…" : "Enregistrer le mode"}
          </button>
        </form>
      )}
      <Confirmation
        ouvert={confirmationOuverte}
        titre={mode === "unique" ? "Activer le compte unique de l’entreprise ?" : "Revenir aux comptes individuels ?"}
        description={avertissementMode}
        libelleConfirmer={mode === "unique" ? "Activer le compte unique" : "Revenir aux comptes individuels"}
        enCours={occupe}
        onConfirmer={() => void enregistrer()}
        onAnnuler={() => setConfirmationOuverte(false)}
      />
    </div>
  );
}

function CarteCompte({
  provider,
  compte,
  etat,
  onChange,
  onCompteEnregistre,
}: {
  provider: Fournisseur;
  compte: Compte | undefined;
  etat: EtatComptes;
  onChange: () => void;
  onCompteEnregistre: (compte: Compte) => void;
}) {
  const [token, setToken] = useState("");
  const [teamId, setTeamId] = useState("");
  const [partage, setPartage] = useState(true);
  const [formulaire, setFormulaire] = useState(false);
  const [confirmationDeconnexionOuverte, setConfirmationDeconnexionOuverte] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [avertissement, setAvertissement] = useState<string | null>(null);
  const [verification, setVerification] = useState<null | {
    enCours: boolean;
    ton: "succes" | "erreur";
    message: string;
  }>(null);

  function basculerFormulaire() {
    const ouvrir = !formulaire;
    if (ouvrir) setPartage(compte?.shared ?? true);
    setFormulaire(ouvrir);
  }

  async function connecter(event: FormEvent) {
    event.preventDefault();
    setOccupe(true);
    setErreur(null);
    setAvertissement(null);
    try {
      const resultat = await ecrire<{ compte: Compte; avertissement?: string | null }>("/api/admin/development/comptes", "POST", {
        provider,
        token: token.trim(),
        ...(provider === "vercel" && teamId.trim() ? { team_id: teamId.trim() } : {}),
        shared: partage,
      }, "La connexion du compte a échoué.");
      // Échap : le code n'a pas été saisi. Le formulaire garde ses valeurs, aucun message.
      if (!resultat) return;
      setToken("");
      setFormulaire(false);
      setAvertissement(typeof resultat.avertissement === "string" ? resultat.avertissement : null);
      onCompteEnregistre(resultat.compte);
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "La connexion du compte a échoué.");
    } finally {
      setOccupe(false);
    }
  }

  async function verifierMaintenant() {
    setVerification({ enCours: true, ton: "succes", message: "Vérification en cours auprès du fournisseur…" });
    try {
      const response = await fetch("/api/admin/development/comptes/verifier", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider }),
      });
      const payload = await response.json().catch(() => null) as {
        etat?: unknown;
        message?: unknown;
        compte?: Compte;
        error?: unknown;
      } | null;
      const etat = typeof payload?.etat === "string" ? payload.etat : null;
      if (response.ok && etat === "verifie" && payload?.compte) {
        setVerification({ enCours: false, ton: "succes", message: "Clé valide : le fournisseur confirme l’accès. La date de vérification a été mise à jour." });
        onCompteEnregistre(payload.compte);
        return;
      }
      if (etat === "invalide") {
        const message = typeof payload?.message === "string"
          ? payload.message
          : "Le fournisseur refuse cette clé. Remplacez-la par une clé valide.";
        setVerification({ enCours: false, ton: "erreur", message: `${message} Remplacez la clé pour rétablir l’accès.` });
        return;
      }
      const erreurPayload = typeof payload?.error === "string" ? payload.error : null;
      const message = typeof payload?.message === "string" && payload.message
        ? payload.message
        : erreurPayload
          ? erreurPayload
          : "La vérification est indisponible. Réessayez dans quelques instants.";
      setVerification({ enCours: false, ton: "erreur", message });
    } catch {
      setVerification({ enCours: false, ton: "erreur", message: "La vérification est indisponible. Réessayez dans quelques instants." });
    }
  }

  async function basculerPartage() {
    if (!compte) return;
    setOccupe(true);
    setErreur(null);
    try {
      await ecrire("/api/admin/development/comptes", "PATCH", { provider, shared: !compte.shared }, "Le partage n’a pas pu être modifié.");
      onChange();
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "Le partage n’a pas pu être modifié.");
    } finally {
      setOccupe(false);
    }
  }

  const avertissementDeconnexion = compte?.sites_lies
    ? ` ${compter(compte.sites_lies, "site est hébergé", "sites sont hébergés")} sur ce compte : le Centre ne pourra plus les lire ni les modifier tant qu’il n’est pas reconnecté.`
    : "";

  async function deconnecter() {
    if (!compte) return;
    setOccupe(true);
    setErreur(null);
    try {
      await ecrire(`/api/admin/development/comptes?provider=${provider}`, "DELETE", undefined, "La déconnexion a échoué.");
      onChange();
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "La déconnexion a échoué.");
    } finally {
      setOccupe(false);
      setConfirmationDeconnexionOuverte(false);
    }
  }

  const peutConnecter = etat.peut_connecter && etat.chiffrement_disponible;

  return (
    <article className={`${styles.carte} ${compte ? styles.carteConnectee : ""}`}>
      <header>
        <strong>{NOM_FOURNISSEUR[provider]}</strong>
        {compte?.unique
          ? <Badge ton="bleu">Compte unique</Badge>
          : compte?.desactive
            ? <Badge ton="orange">Désactivé (compte unique)</Badge>
            : compte ? <Badge ton="vert">Connecté</Badge> : <Badge>Non connecté</Badge>}
      </header>
      {compte ? (
        <dl className={styles.details}>
          <div><dt>Compte</dt><dd>@{compte.account_login}{compte.account_name ? ` · ${compte.account_name}` : ""}</dd></div>
          {provider === "vercel" && (
            <div><dt>Équipe</dt><dd>{compte.team_slug ?? "Compte personnel (sans équipe)"}</dd></div>
          )}
          <div><dt>Clé d’accès</dt><dd><code>{compte.token_apercu}</code> · gardée chiffrée côté serveur (jamais affichée)</dd></div>
          <div><dt>Enregistré le</dt><dd>{dateCourte(compte.connected_at)}</dd></div>
          <div><dt>Vérifié le</dt><dd>{compte.verified_at ? dateCourte(compte.verified_at) : "jamais"}</dd></div>
          <div><dt>Partage</dt><dd>{compte.shared ? "Visible et modifiable par les administrateurs autorisés" : "Privé"}</dd></div>
          {compte.sites_lies ? <div><dt>Sites hébergés</dt><dd>{compte.sites_lies}</dd></div> : null}
        </dl>
      ) : (
        <p className="muted">
          Aucune clé d’accès enregistrée. {provider === "github"
            ? "Reliez votre compte pour afficher vos dépôts et publier vos nouveaux projets chez vous."
            : "Reliez votre compte pour afficher vos projets et y déployer vos nouveaux sites."}
        </p>
      )}
      {avertissement && <p className="notice warning" role="alert">{avertissement}</p>}
      {verification && (
        <p className={verification.ton === "erreur" ? "notice error" : "notice"} role={verification.ton === "erreur" ? "alert" : "status"}>
          {verification.message}
        </p>
      )}
      {erreur && <p className="notice error" role="alert">{erreur}</p>}
      {etat.peut_gerer_mode && etat.mode?.mode === "unique" && (
        <p className="muted">Compte unique activé : il servira pour les nouvelles créations, les projets non rattachés utilisent les clés d’accès gardées dans la console.</p>
      )}
      {etat.peut_connecter && !etat.chiffrement_disponible && (
        <p className="notice warning">MGS_COMPTES_FOURNISSEURS_CLE manque côté serveur : la connexion est désactivée.</p>
      )}
      {peutConnecter && (
        <div className={styles.actionsCarte}>
          {compte && (
            <>
              <button type="button" className="ui-bouton-fantome" disabled={occupe || verification?.enCours} onClick={() => void verifierMaintenant()}>
                {verification?.enCours ? "Vérification…" : "Vérifier maintenant"}
              </button>
              <button type="button" className="ui-bouton-fantome" disabled={occupe} onClick={() => void basculerPartage()}>
                {compte.shared ? "Ne plus partager" : "Partager avec les administrateurs"}
              </button>
              <button type="button" className="ui-bouton-fantome" disabled={occupe} onClick={() => setConfirmationDeconnexionOuverte(true)}>
                Déconnecter
              </button>
            </>
          )}
          <button type="button" className="ui-bouton-fantome" disabled={occupe} onClick={basculerFormulaire}>
            {formulaire ? "Annuler" : compte ? "Remplacer la clé d’accès" : `Connecter ${NOM_FOURNISSEUR[provider]}`}
          </button>
        </div>
      )}
      {peutConnecter && formulaire && (
        <form className={styles.formulaire} onSubmit={(event) => void connecter(event)}>
          {compte && <small className="muted">Lors du remplacement, le réglage de partage actuel est conservé.</small>}
          <a
            className={styles.lienJeton}
            href={provider === "github"
              ? "https://github.com/settings/personal-access-tokens/new"
              : "https://vercel.com/account/tokens"}
            target="_blank"
            rel="noopener noreferrer"
          >
            Créer une clé d’accès {NOM_FOURNISSEUR[provider]} dans un nouvel onglet
          </a>
          <label>
            Clé d’accès personnelle {NOM_FOURNISSEUR[provider]}
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              required
              minLength={20}
              maxLength={400}
              value={token}
              onChange={(event) => setToken(event.target.value)}
            />
          </label>
          <small className="muted">
            {provider === "github"
              ? "Choisissez les dépôts concernés et les droits nécessaires : Metadata (lecture), Contents et Pull requests (lecture/écriture). Administration (écriture) permet aussi de créer un dépôt depuis un modèle et de supprimer un dépôt."
              : "Créez une clé d’accès dans Account Settings > Tokens. Laissez l’équipe vide pour un compte personnel ; renseignez team_… pour un compte d’équipe."}
          </small>
          <small className="muted">La clé est vérifiée puis gardée chiffrée côté serveur ; elle n’est jamais réaffichée.</small>
          {provider === "vercel" && (
            <label>
              Identifiant d’équipe Vercel (facultatif)
              <input value={teamId} maxLength={100} placeholder="team_…" onChange={(event) => setTeamId(event.target.value)} />
            </label>
          )}
          <label className={styles.caseACocher}>
            <input type="checkbox" checked={partage} onChange={(event) => setPartage(event.target.checked)} />
            Partager avec les administrateurs autorisés (consultation et modification via le Centre)
          </label>
          <button type="submit" className="ui-bouton" disabled={occupe || token.trim().length < 20}>
            {occupe ? "Vérification…" : "Vérifier et connecter"}
          </button>
        </form>
      )}
      <Confirmation
        ouvert={confirmationDeconnexionOuverte}
        titre={`Déconnecter votre compte ${NOM_FOURNISSEUR[provider]} ?`}
        description={avertissementDeconnexion.trim() || "La clé enregistrée sera supprimée côté serveur."}
        libelleConfirmer={`Déconnecter le compte ${NOM_FOURNISSEUR[provider]}`}
        ton="rouge"
        enCours={occupe}
        onConfirmer={() => void deconnecter()}
        onAnnuler={() => setConfirmationDeconnexionOuverte(false)}
      />
    </article>
  );
}

export function ParametresComptesPersonnels({
  afficherGithub,
  afficherVercel,
}: {
  afficherGithub: boolean;
  afficherVercel: boolean;
}) {
  const [etat, setEtat] = useState<EtatComptes | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  function recharger() {
    setEtat(null);
    setErreur(null);
    setRevision((valeur) => valeur + 1);
  }

  // Fusion locale apres une connexion ou une reverification : la carte n'est
  // pas redemarree, les alertes restent lisibles et `sites_lies` est conserve.
  function fusionnerCompte(compte: Compte) {
    setEtat((actuel) => {
      if (!actuel) return actuel;
      const precedent = actuel.comptes.find((ligne) => ligne.mine && ligne.provider === compte.provider);
      const fusionne: Compte = {
        ...compte,
        mine: true,
        unique: precedent?.unique ?? false,
        desactive: precedent?.desactive ?? false,
        sites_lies: precedent?.sites_lies ?? null,
      };
      return {
        ...actuel,
        comptes: [
          ...actuel.comptes.filter((ligne) => !(ligne.mine && ligne.provider === compte.provider)),
          fusionne,
        ],
      };
    });
  }

  useEffect(() => {
    let actif = true;
    void lire<EtatComptes>("/api/admin/development/comptes", "Les comptes personnels sont indisponibles.")
      .then((resultat) => {
        if (!actif) return;
        setEtat(resultat);
      })
      .catch((cause: unknown) => {
        if (actif) setErreur(cause instanceof Error ? cause.message : "Les comptes personnels sont indisponibles.");
      });
    return () => {
      actif = false;
    };
  }, [revision]);

  const fournisseurs = (["github", "vercel"] as const).filter((provider) =>
    provider === "github" ? afficherGithub : afficherVercel,
  );
  const resumeConnexions = !etat
    ? erreur ? "Connexions indisponibles" : "Chargement des connexions…"
    : fournisseurs.map((provider) => {
      const compte = etat.comptes.find((entree) => entree.mine && entree.provider === provider);
      return `${NOM_FOURNISSEUR[provider]} : ${compte ? `@${compte.account_login}` : "non connecté"}`;
    }).join(" · ");

  return (
    <details className={styles.configurationDetails}>
      <summary>
        <span>
          <strong>Connexions et paramètres</strong>
          <small>{resumeConnexions}</small>
        </span>
        <span className={styles.configurationAction}>Gérer les comptes</span>
      </summary>
      <PanneauConsole
        titre="Connexions personnelles"
        description="Reliez vos propres comptes GitHub et Vercel. Les clés restent chiffrées côté serveur et ne sont jamais réaffichées."
        actions={
          <button type="button" className="ui-bouton-fantome" onClick={recharger}>
            Actualiser
          </button>
        }>
        {erreur && (
          <div className="notice warning" role="alert">
            <p>{erreur}</p>
            <button type="button" className="ui-bouton-fantome" onClick={recharger}>
              Réessayer
            </button>
          </div>
        )}
        {!etat && !erreur && (
          <ChargementConsole variante="ligne" titre="Chargement des connexions personnelles" />
        )}
        {etat && (
          <div className={styles.cartes}>
            {fournisseurs.map((provider) => (
              <CarteCompte
                key={provider}
                provider={provider}
                etat={etat}
                compte={etat.comptes.find((compte) => compte.mine && compte.provider === provider)}
                onChange={recharger}
                onCompteEnregistre={fusionnerCompte}
              />
            ))}
            {fournisseurs.length === 0 && (
              <p className="muted">Votre rôle ne permet pas de gérer les connexions GitHub ou Vercel.</p>
            )}
          </div>
        )}
      </PanneauConsole>
    </details>
  );
}

export function ConfigurationPublication({
  relecture = 0,
}: {
  /** Compteur du bouton « Actualiser » global : en dependance, il relit la route comme `revision`. */
  relecture?: number;
} = {}) {
  const [etat, setEtat] = useState<EtatComptes | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  function recharger() {
    setEtat(null);
    setErreur(null);
    setRevision((valeur) => valeur + 1);
  }

  useEffect(() => {
    let actif = true;
    void lire<EtatComptes>("/api/admin/development/comptes", "La configuration des comptes est indisponible.")
      .then((resultat) => {
        if (!actif) return;
        setEtat(resultat);
      })
      .catch((cause: unknown) => {
        if (actif) setErreur(cause instanceof Error ? cause.message : "La configuration des comptes est indisponible.");
      });
    return () => {
      actif = false;
    };
  }, [revision, relecture]);

  return (
    <PanneauConsole
      titre="Publication et déploiement"
      description="Choisissez les comptes qui publieront les projets de la plateforme. Ce réglage global est réservé aux responsables de la plateforme."
      actions={
        <button type="button" className="ui-bouton-fantome" onClick={recharger}>
          Actualiser
        </button>
      }>
      {erreur && <p className="notice error" role="alert">{erreur}</p>}
      {!etat && !erreur && (
        <ChargementConsole variante="ligne" titre="Chargement des paramètres de publication" />
      )}
      {etat && <ReglageModePublication key={JSON.stringify(etat.mode)} etat={etat} onChange={recharger} />}
    </PanneauConsole>
  );
}

function adaptateurLocal(projet: string, peutModifier: boolean): AdaptateurSource {
  const base = `/api/admin/development/local?projet=${encodeURIComponent(projet)}`;
  return {
    async lister(chemin) {
      const resultat = await lire<{ entrees: { nom: string; chemin: string; type: "dossier" | "fichier" }[] }>(
        `${base}&chemin=${encodeURIComponent(chemin)}`,
        "Dossier local illisible.",
      );
      return resultat.entrees;
    },
    async lire(chemin) {
      const resultat = await lire<{ contenu: string; version: string }>(
        `${base}&fichier=${encodeURIComponent(chemin)}`,
        "Fichier local illisible.",
      );
      return { contenu: resultat.contenu, version: resultat.version };
    },
    ecrire: peutModifier
      ? async (chemin, contenu, version) => {
          const resultat = await ecrire<{ version: string }>(
            "/api/admin/development/local",
            "PUT",
            { projet, chemin, contenu, version },
            "Enregistrement local impossible.",
          );
          if (!resultat) return null; // Annulation silencieuse.
          return { version: resultat.version, info: "Enregistré dans le dossier local. Rien n’a été commité ni poussé." };
        }
      : undefined,
  };
}

function adaptateurDepot(
  compte: Compte,
  depot: string,
  branche: string,
  peutModifier: boolean,
): AdaptateurSource {
  const base = `/api/admin/development/comptes/fichiers?compte_id=${encodeURIComponent(compte.id)}&repository=${encodeURIComponent(depot)}`;
  // Lecture depuis la branche de collaboration si elle existe deja, sinon
  // depuis la branche par defaut : la branche sera creee a la premiere ecriture.
  async function lireRef<T extends { branch?: string | null }>(chemin: string): Promise<T> {
    try {
      return await lire<T>(`${base}&path=${encodeURIComponent(chemin)}&ref=${encodeURIComponent(branche)}`, "introuvable");
    } catch {
      return lire<T>(`${base}&path=${encodeURIComponent(chemin)}`, "Lecture du dépôt impossible.");
    }
  }
  return {
    async lister(chemin): Promise<EntreeSource[]> {
      const resultat = await lireRef<{ branch?: string | null; entries: { name: string; path: string; type: "dir" | "file" }[] }>(chemin);
      return (resultat.entries ?? []).map((entree) => ({
        nom: entree.name,
        chemin: entree.path,
        type: entree.type === "dir" ? "dossier" : "fichier",
      }));
    },
    async lire(chemin) {
      const resultat = await lireRef<{ branch?: string | null; content: string; sha: string | null; secrets_masked: number }>(chemin);
      return {
        contenu: resultat.content,
        version: resultat.sha,
        lectureSeule: resultat.secrets_masked > 0,
        avertissement: [
          resultat.branch ? `Lu sur la branche ${resultat.branch}.` : null,
          resultat.secrets_masked > 0 ? "Des valeurs ressemblant à des secrets sont masquées : ce fichier reste en lecture seule." : null,
        ].filter(Boolean).join(" ") || null,
      };
    },
    ecrire: peutModifier
      ? async (chemin, contenu, version, message) => {
          const resultat = await ecrire<{ sha: string | null; branch: string }>(
            "/api/admin/development/comptes/fichiers",
            "PUT",
            { compte_id: compte.id, repository: depot, branch: branche, path: chemin, content: contenu, sha: version, message },
            "Le commit n’a pas pu être créé.",
          );
          if (!resultat) return null; // Annulation silencieuse.
          return { version: resultat.sha, info: `Commité sur ${resultat.branch}. La branche par défaut n’a pas été modifiée.` };
        }
      : undefined,
  };
}

function brancheParDefaut(email: string): string {
  const auteur = email.split("@")[0].replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 40) || "admin";
  const jour = new Date().toISOString().slice(0, 10);
  return `mgs/collaboration/${auteur}-${jour}`;
}

function EditeurDepotCompte({
  compte,
  depot,
  email,
  peutModifier,
  onClose,
}: {
  compte: Compte;
  depot: string;
  email: string;
  peutModifier: boolean;
  onClose: () => void;
}) {
  const [branche, setBranche] = useState(() => brancheParDefaut(email));
  const [brancheValidee, setBrancheValidee] = useState(branche);
  const [erreurBranche, setErreurBranche] = useState<string | null>(null);
  const [pr, setPr] = useState<string | null>(null);
  const [cloneInfo, setCloneInfo] = useState<string | null>(null);
  const adaptateur = useMemo(
    () => adaptateurDepot(compte, depot, brancheValidee, peutModifier),
    [brancheValidee, compte, depot, peutModifier],
  );

  async function proposer() {
    setPr(null);
    try {
      const resultat = await ecrire<{ number: number | null }>(
        "/api/admin/development/comptes/fichiers",
        "POST",
        { compte_id: compte.id, repository: depot, branch: brancheValidee, title: `Modifications depuis le Centre (${brancheValidee})` },
        "La pull request n’a pas pu être créée.",
      );
      // Échap : le code n'a pas été saisi, aucune pull request n'est ouverte, aucun message.
      if (!resultat) return;
      setPr(`Pull request #${resultat.number ?? "?"} ouverte : ${compte.mine ? "vous la fusionnerez" : `${compte.admin_email} la fusionnera`} dans GitHub après relecture.`);
    } catch (cause) {
      setPr(cause instanceof Error ? cause.message : "La pull request n’a pas pu être créée.");
    }
  }

  return (
    <>
      <EditeurSource
        key={brancheValidee}
        titre={depot}
        sousTitre={`${libelleOrigine(compte)} · ${peutModifier ? `écriture sur ${brancheValidee}, jamais sur la branche par défaut` : "lecture seule"}`}
        adaptateur={adaptateur}
        demanderMessage
        onClose={onClose}
        actions={
          <>
            <a href={`https://github.com/${depot}`} target="_blank" rel="noopener noreferrer">Ouvrir sur GitHub</a>
            <button
              type="button"
              className="ui-bouton-fantome"
              onClick={() => {
                const commande = `gh repo clone ${depot}`;
                if (!navigator.clipboard?.writeText) {
                  setCloneInfo(`Copiez cette commande dans votre terminal local : ${commande}`);
                  return;
                }
                void navigator.clipboard.writeText(commande).then(
                  () => setCloneInfo("Commande copiée. Exécutez-la dans un terminal local connecté à GitHub CLI."),
                  () => setCloneInfo(`Copiez cette commande dans votre terminal local : ${commande}`),
                );
              }}>
              Cloner en local
            </button>
            {peutModifier ? (
              <form className={styles.branche} noValidate onSubmit={(event) => {
                  event.preventDefault();
                  if (!/^mgs\/collaboration\/[A-Za-z0-9._\-/]+$/.test(branche.trim())) {
                    setErreurBranche("La branche doit commencer par « mgs/collaboration/ » et ne contenir que des lettres, des chiffres, des points, des tirets, des soulignés et des barres obliques.");
                    document.getElementById("branche-collaboration")?.focus();
                    return;
                  }
                  setErreurBranche(null);
                  setBrancheValidee(branche.trim());
                }}>
                <input
                  id="branche-collaboration"
                  aria-label="Branche de collaboration"
                  value={branche}
                  maxLength={200}
                  pattern="mgs/collaboration/[A-Za-z0-9._\-/]+"
                  aria-invalid={erreurBranche !== null}
                  aria-describedby={erreurBranche !== null ? "branche-erreur" : undefined}
                  onChange={(event) => { setBranche(event.target.value); setErreurBranche(null); }}
                />
                <button type="submit" className="ui-bouton-fantome" disabled={branche.trim() === brancheValidee}>Changer</button>
                <button type="button" className="ui-bouton-fantome" onClick={() => void proposer()}>Proposer une pull request</button>
              </form>
            ) : null}
            {cloneInfo ? <span className="muted" role="status">{cloneInfo}</span> : null}
            {erreurBranche ? <span className="notice error" role="alert" id="branche-erreur">{erreurBranche}</span> : null}
          </>
        }
      />
      {pr && <p className="notice" role="status">{pr}</p>}
    </>
  );
}

function RessourcesCompte({
  compte,
  etat,
  projetsLocaux,
  onEditerLocal,
}: {
  compte: Compte;
  etat: EtatComptes;
  projetsLocaux: ProjetLocal[];
  onEditerLocal: (projet: string) => void;
}) {
  const [depots, setDepots] = useState<DepotCompte[]>([]);
  const [projets, setProjets] = useState<ProjetVercel[]>([]);
  const [suite, setSuite] = useState<number | string | null>(null);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [explore, setExplore] = useState<string | null>(null);
  const [edite, setEdite] = useState<string | null>(null);
  const [historique, setHistorique] = useState<ProjetVercel | null>(null);
  const [filtre, setFiltre] = useState("");

  const charger = useCallback(async (curseur: number | string | null) => {
    setChargement(true);
    setErreur(null);
    try {
      const params = new URLSearchParams({ provider: compte.provider, compte_id: compte.id });
      if (curseur !== null) params.set(compte.provider === "github" ? "github_page" : "vercel_from", String(curseur));
      const resultat = await lire<{
        github: { items: DepotCompte[]; next_page: number | null; error: string | null };
        vercel: { items: ProjetVercel[]; next: string | null; error: string | null };
      }>(`/api/admin/development/providers?${params}`, "Les ressources de ce compte sont indisponibles.");
      if (compte.provider === "github") {
        setDepots((actuels) => curseur === null ? resultat.github.items : [...actuels, ...resultat.github.items]);
        setSuite(resultat.github.next_page);
        setErreur(resultat.github.error);
      } else {
        setProjets((actuels) => curseur === null ? resultat.vercel.items : [...actuels, ...resultat.vercel.items]);
        setSuite(resultat.vercel.next);
        setErreur(resultat.vercel.error);
      }
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "Les ressources de ce compte sont indisponibles.");
    } finally {
      setChargement(false);
    }
  }, [compte.id, compte.provider]);

  useEffect(() => {
    // Changement de compte : premiere page, chargee depuis le serveur.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void charger(null);
  }, [charger]);

  const locaux = useMemo(
    () => new Map(projetsLocaux.flatMap((projet) => projet.depot_github ? [[projet.depot_github.toLowerCase(), projet.id] as const] : [])),
    [projetsLocaux],
  );
  const terme = filtre.trim().toLowerCase();
  const peutModifier = etat.peut_modifier_depots;
  const classeOrigine = compte.unique ? styles.origineUnique : compte.mine ? styles.origineMoi : styles.originePartage;

  return (
    <div className={styles.ressources}>
      <div className={styles.filtre}>
        <input
          type="search"
          aria-label="Filtrer les ressources de ce compte"
          placeholder={compte.provider === "github" ? "Filtrer les dépôts…" : "Filtrer les projets…"}
          value={filtre}
          maxLength={128}
          onChange={(event) => setFiltre(event.target.value)}
        />
        <span className="muted">
          {compte.provider === "github" ? compter(depots.length, "dépôt chargé", "dépôts chargés") : compter(projets.length, "projet chargé", "projets chargés")}
        </span>
      </div>
      {erreur && (
        <div className="notice warning" role="alert">
          <p>{erreur}</p>
          {depots.length > 0 || projets.length > 0
            ? <p>Les dernières ressources chargées restent affichées.</p>
            : null}
          <Bouton
            variante="secondary"
            chargement={chargement}
            onClick={() => void charger(suite)}>
            {chargement ? "Nouvelle tentative…" : "Réessayer les ressources"}
          </Bouton>
        </div>
      )}
      {chargement && (
        <ChargementConsole
          variante="ligne"
          titre={`Lecture du compte ${NOM_FOURNISSEUR[compte.provider]}`}
        />
      )}
      {compte.provider === "github" && depots.length > 0 && (
        <div className="table-wrap">
          <table>
            <caption className="visually-hidden">Dépôts GitHub disponibles pour ce compte</caption>
            <thead>
              <tr>
                <th scope="col">Dépôt</th>
                <th scope="col">Accès</th>
                <th scope="col">Branche</th>
                <th scope="col">Dernière activité</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {depots.filter((depot) => depot.full_name.toLowerCase().includes(terme)).map((depot) => {
                const local = locaux.get(depot.full_name.toLowerCase());
                return (
                  <tr key={depot.id}>
                    <td className={classeOrigine}>
                      <strong>{depot.full_name}</strong>
                      <span className={styles.badges}>
                        <BadgeOrigine compte={compte} />
                        {depot.site_associe && <Badge ton="bleu">Site MGS</Badge>}
                        {local && <span className={styles.badgeLocal}>Dossier local</span>}
                        {depot.archived && <Badge ton="orange">Archivé</Badge>}
                      </span>
                    </td>
                    <td>{depot.private ? "Privé" : "Public"}</td>
                    <td>{depot.default_branch ?? "—"}</td>
                    <td>{dateCourte(depot.pushed_at)}</td>
                    <td>
                      <div className={styles.actionsLigne}>
                        <button type="button" className="ui-bouton-fantome" onClick={() => { setExplore(null); setEdite(depot.full_name); }}>
                          Explorer le code
                        </button>
                        <button type="button" className="ui-bouton-fantome" onClick={() => { setEdite(null); setExplore(depot.full_name); }}>
                          Pull requests et activité
                        </button>
                        {local && (
                          <button type="button" className="ui-bouton-fantome" onClick={() => onEditerLocal(local)}>
                            Éditer en local
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {compte.provider === "vercel" && projets.length > 0 && (
        <div className="table-wrap">
          <table>
            <caption className="visually-hidden">Projets Vercel disponibles pour ce compte</caption>
            <thead>
              <tr>
                <th scope="col">Projet</th>
                <th scope="col">Framework</th>
                <th scope="col">Dépôt lié</th>
                <th scope="col">Mise à jour</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {projets.filter((projet) => `${projet.name} ${projet.github_repository ?? ""}`.toLowerCase().includes(terme)).map((projet) => (
                <tr key={projet.id}>
                  <td className={classeOrigine}>
                    <strong>{projet.name}</strong>
                    <span className={styles.badges}><BadgeOrigine compte={compte} /></span>
                  </td>
                  <td>{projet.framework ?? "—"}</td>
                  <td>{projet.github_repository ?? "—"}</td>
                  <td>{dateCourte(projet.updated_at)}</td>
                  <td>
                    <button type="button" className="ui-bouton-fantome" onClick={() => setHistorique(projet)}>
                      Déploiements
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!chargement && !erreur && depots.length === 0 && projets.length === 0 && (
        <p className="muted">
          {compte.provider === "github"
            ? suite !== null
              ? "Aucun dépôt lié sur cette page. Chargez la suite pour rechercher les dépôts associés."
              : "Aucun dépôt de ce compte n’est associé à un site. Ouvrez le site concerné, puis choisissez « Ajouter un dépôt » dans son éditeur de code."
            : "Aucun projet Vercel accessible avec ce compte."}
        </p>
      )}
      {!chargement && !erreur && compte.provider === "github" && depots.length > 0 &&
        depots.filter((depot) => depot.full_name.toLowerCase().includes(terme)).length === 0 && (
          <p className="muted">Aucun dépôt lié ne correspond à ce filtre.</p>
        )}
      {suite !== null && (
        <Bouton variante="secondary" chargement={chargement} onClick={() => void charger(suite)}>
          {chargement ? "Chargement…" : "Charger la suite"}
        </Bouton>
      )}
      {explore && (
        <Drawer
          open
          title={`Dépôt GitHub · ${explore}`}
          description="Pull requests, issues, branches et commits."
          onClose={() => setExplore(null)}
          size="wide">
          <ExplorateurDepotGitHub key={explore} repository={explore} compteId={compte.id} onClose={() => setExplore(null)} afficherEntete={false} />
        </Drawer>
      )}
      {edite && (
        <Drawer
          open
          title={`Code source · ${edite}`}
          description="Explorateur des fichiers du dépôt GitHub. Les modifications restent sur une branche de collaboration."
          onClose={() => setEdite(null)}
          size="full">
          <EditeurDepotCompte
            key={edite}
            compte={compte}
            depot={edite}
            email={etat.email}
            peutModifier={peutModifier && !depots.find((depot) => depot.full_name === edite)?.archived}
            onClose={() => setEdite(null)}
          />
        </Drawer>
      )}
      {historique && (
        <HistoriqueDeploiementsVercel
          key={historique.id}
          projet={historique}
          compteId={compte.id}
          onClose={() => setHistorique(null)}
        />
      )}
    </div>
  );
}

export function ComptesFournisseurs({
  afficherGithub = true,
  afficherVercel = true,
}: {
  afficherGithub?: boolean;
  afficherVercel?: boolean;
}) {
  const [etat, setEtat] = useState<EtatComptes | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [chargement, setChargement] = useState(true);
  const [compteChoisi, setCompteChoisi] = useState<string | null>(null);
  const [local, setLocal] = useState<EtatLocal | null>(null);
  const [projetLocal, setProjetLocal] = useState<string | null>(null);
  const [emplacementEditeurLocal, setEmplacementEditeurLocal] = useState<"comptes" | "projets-locaux">("projets-locaux");

  function recharger() {
    setErreur(null);
    setChargement(true);
    setRevision((value) => value + 1);
  }

  useEffect(() => {
    let actif = true;
    void lire<EtatComptes>("/api/admin/development/comptes", "Les comptes personnels sont indisponibles.")
      .then((resultat) => {
        if (!actif) return;
        setEtat(resultat);
        setErreur(null);
      })
      .catch((cause: unknown) => {
        if (actif) setErreur(cause instanceof Error ? cause.message : "Les comptes personnels sont indisponibles.");
      })
      .finally(() => {
        if (actif) setChargement(false);
      });
    void fetch("/api/admin/development/local", { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json().catch(() => null) as
          | { active?: boolean; racine?: string; peut_modifier?: boolean; projets?: ProjetLocal[]; error?: string }
          | null;
        if (!actif) return;
        setLocal(response.ok && payload?.active && Array.isArray(payload.projets)
          ? { active: true, racine: payload.racine ?? "", peut_modifier: payload.peut_modifier === true, projets: payload.projets }
          : { active: false, message: messageErreur(payload, "L’édition locale est indisponible.") });
      })
      .catch(() => {
        if (actif) setLocal({ active: false, message: "L’édition locale est indisponible." });
      });
    return () => {
      actif = false;
    };
  }, [revision]);

  const fournisseurs = (["github", "vercel"] as const).filter((provider) =>
    provider === "github" ? afficherGithub : afficherVercel,
  );
  const comptesVisibles = (etat?.comptes ?? []).filter((compte) =>
    fournisseurs.includes(compte.provider) && !compte.desactive,
  );
  const compteActif = comptesVisibles.find((compte) => compte.id === compteChoisi) ?? comptesVisibles[0] ?? null;
  const projetsLocaux = local?.active ? local.projets : [];
  // Memorise : un nouvel adaptateur a chaque rendu relancerait la lecture du
  // dossier en boucle dans l'editeur.
  const peutModifierLocal = local?.active ? local.peut_modifier : false;
  const adaptateurLocalActif = useMemo(
    () => projetLocal ? adaptateurLocal(projetLocal, peutModifierLocal) : null,
    [peutModifierLocal, projetLocal],
  );

  return (
    <section className={styles.comptes} aria-label="Comptes personnels des administrateurs">
      <PanneauConsole
        id="depots-administrateurs"
        titre="Dépôts et projets des administrateurs"
        description="Vos ressources personnelles et celles que d’autres administrateurs partagent. Les modifications partent sur une branche de collaboration, jamais sur la branche par défaut."
        actions={
          <Bouton variante="ghost" type="button" desactive={chargement} onClick={recharger}>
            {chargement ? "Actualisation…" : "Actualiser"}
          </Bouton>
        }>
        {erreur && (
          <div className="notice error" role="alert">
            <p>{erreur}</p>
            {etat ? <p>Les dernières ressources chargées restent affichées.</p> : null}
            <Bouton variante="secondary" type="button" desactive={chargement} onClick={recharger}>
              Réessayer les ressources
            </Bouton>
          </div>
        )}
        {chargement && !etat ? (
          <ChargementConsole variante="ligne" titre="Chargement des comptes et projets" />
        ) : null}
        <ul className={styles.legende} aria-label="Légende des origines">
          <li><span className={styles.pastillePlateforme} aria-hidden="true" />Plateforme MGS</li>
          <li><span className={styles.pastilleMoi} aria-hidden="true" />Mon compte</li>
          <li><span className={styles.pastilleUnique} aria-hidden="true" />Compte unique de la plateforme</li>
          <li><span className={styles.pastillePartage} aria-hidden="true" />Partagé par un administrateur</li>
          <li><span className={styles.pastilleLocal} aria-hidden="true" />Dossier local sur ce poste</li>
        </ul>
        {etat && comptesVisibles.length === 0 && (
          <p className="muted">Aucun compte personnel connecté ou partagé pour le moment.</p>
        )}
        {comptesVisibles.length > 0 && (
          <div className={styles.selecteur} role="group" aria-label="Comptes">
            {comptesVisibles.map((compte) => (
              <button
                key={compte.id}
                type="button"
                aria-pressed={compteActif?.id === compte.id}
                className={`${styles.ongletCompte} ${compte.unique ? styles.ongletUnique : compte.mine ? styles.ongletMoi : styles.ongletPartage} ${compteActif?.id === compte.id ? styles.ongletActif : ""}`}
                onClick={() => setCompteChoisi(compte.id)}>
                {NOM_FOURNISSEUR[compte.provider]} · @{compte.team_slug ?? compte.account_login}
                <small>{libelleOrigine(compte)}</small>
              </button>
            ))}
          </div>
        )}
        {etat && compteActif && (
          <RessourcesCompte
            key={compteActif.id}
            compte={compteActif}
            etat={etat}
            projetsLocaux={projetsLocaux}
            onEditerLocal={(projet) => {
              setProjetLocal(projet);
              setEmplacementEditeurLocal("comptes");
            }}
          />
        )}
        {emplacementEditeurLocal === "comptes" && projetLocal && adaptateurLocalActif && (
          <EditeurSource
            key={projetLocal}
            titre={`Dossier local · ${projetLocal}`}
            sousTitre={projetsLocaux.find((projet) => projet.id === projetLocal)?.chemin}
            adaptateur={adaptateurLocalActif}
            onClose={() => setProjetLocal(null)}
          />
        )}
      </PanneauConsole>

      {afficherGithub && (
        <PanneauConsole
          id="projets-locaux"
          titre="Projets locaux"
          description="Édition directe dans les dossiers existants du poste qui exécute le Centre, sans nouveau clonage. Rien n’est commité ni poussé automatiquement.">
          {!local && <p className="notice" role="status">Recherche des dossiers locaux…</p>}
          {local && !local.active && <p className="muted">{local.message}</p>}
          {local?.active && (
            <>
              <p className="muted">Racine : <code>{local.racine}</code></p>
              <div className="table-wrap">
                <table>
                  <caption className="visually-hidden">Projets locaux détectés sur ce poste</caption>
                  <thead>
                    <tr>
                      <th scope="col">Projet</th>
                      <th scope="col">Branche</th>
                      <th scope="col">Dépôt d’origine</th>
                      <th scope="col">Fichiers modifiés</th>
                      <th scope="col">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {local.projets.map((projet) => (
                      <tr key={projet.id}>
                        <td className={styles.origineLocal}>
                          <strong>{projet.id}</strong>
                          <small><code>{projet.chemin}</code></small>
                        </td>
                        <td>{projet.branche ?? "—"}</td>
                        <td>{projet.depot_github ?? "—"}</td>
                        <td>{projet.fichiers_modifies ?? "—"}</td>
                        <td>
                          <button type="button" className="ui-bouton-fantome" onClick={() => {
                            setProjetLocal(projet.id);
                            setEmplacementEditeurLocal("projets-locaux");
                          }}>
                            {local.peut_modifier ? "Éditer" : "Lire"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {emplacementEditeurLocal === "projets-locaux" && projetLocal && adaptateurLocalActif && (
                <EditeurSource
                  key={projetLocal}
                  titre={`Dossier local · ${projetLocal}`}
                  sousTitre={local.projets.find((projet) => projet.id === projetLocal)?.chemin}
                  adaptateur={adaptateurLocalActif}
                  onClose={() => setProjetLocal(null)}
                />
              )}
            </>
          )}
        </PanneauConsole>
      )}
    </section>
  );
}
