"use client";

import { useCallback, useEffect, useState } from "react";

import { fetchAvecReauthentification } from "./reauthentification";
import { PanneauConsole } from "./console-ui";
import styles from "./inventaire-fournisseurs.module.css";

type Fournisseur = "github" | "vercel";
type Connexion = {
  provider: Fournisseur;
  account_name: string;
  admin_email: string;
  team_id: string | null;
};
type ConnexionPersonnelle = {
  provider: Fournisseur;
  account_name: string;
  team_id: string | null;
  created_at: string;
};
type EtatConnexions = {
  personal: ConnexionPersonnelle[];
  shared: Connexion[];
  permissions: { github: boolean; vercel: boolean };
  encryption_configured: boolean;
  deployment_mode: "individual" | "centralized";
  central_accounts: { github: string | null; vercel: string | null };
  can_manage_mode: boolean;
};

function messageErreur(payload: unknown, fallback: string): string {
  return payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
    ? payload.error
    : fallback;
}

export function ConnexionsFournisseurs() {
  const [etat, setEtat] = useState<EtatConnexions | null>(null);
  const [jetons, setJetons] = useState<Record<Fournisseur, string>>({ github: "", vercel: "" });
  const [equipes, setEquipes] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [chargement, setChargement] = useState(false);
  const [confirmation, setConfirmation] = useState<Fournisseur | null>(null);

  const actualiser = useCallback(async (signal?: AbortSignal): Promise<EtatConnexions> => {
    const response = await fetch("/api/admin/development/providers/connections", {
      cache: "no-store",
      signal,
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload || typeof payload !== "object" || !("personal" in payload) || !("shared" in payload)) {
      throw new Error(messageErreur(payload, "Les connexions fournisseurs sont indisponibles."));
    }
    return payload as EtatConnexions;
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void actualiser(controller.signal).then((connexions) => {
      if (!controller.signal.aborted) setEtat(connexions);
    }).catch((caught: unknown) => {
      if (!controller.signal.aborted) {
        setErreur(caught instanceof Error ? caught.message : "Les connexions fournisseurs sont indisponibles.");
      }
    });
    return () => controller.abort();
  }, [actualiser]);

  const enregistrer = async (provider: Fournisseur) => {
    setChargement(true);
    setErreur(null);
    setMessage(null);
    try {
      const response = await fetchAvecReauthentification("/api/admin/development/providers/connections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          token: jetons[provider],
          team_id: provider === "vercel" ? equipes : "",
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(messageErreur(payload, "La connexion fournisseur n’a pas pu être enregistrée."));
      setJetons((valeurs) => ({ ...valeurs, [provider]: "" }));
      setMessage(`${provider === "github" ? "GitHub" : "Vercel"} est connecté.`);
      setEtat(await actualiser());
    } catch (caught) {
      setErreur(caught instanceof Error ? caught.message : "La connexion fournisseur a échoué.");
    } finally {
      setChargement(false);
    }
  };

  const deconnecter = async (provider: Fournisseur) => {
    setChargement(true);
    setErreur(null);
    setMessage(null);
    try {
      const response = await fetchAvecReauthentification("/api/admin/development/providers/connections", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(messageErreur(payload, "La déconnexion n’a pas abouti."));
      setConfirmation(null);
      setMessage(`${provider === "github" ? "GitHub" : "Vercel"} a été déconnecté.`);
      setEtat(await actualiser());
    } catch (caught) {
      setErreur(caught instanceof Error ? caught.message : "La déconnexion a échoué.");
    } finally {
      setChargement(false);
    }
  };

  const changerMode = async (mode: EtatConnexions["deployment_mode"]) => {
    setChargement(true);
    setErreur(null);
    setMessage(null);
    try {
      const response = await fetchAvecReauthentification("/api/admin/development/providers/connections", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(messageErreur(payload, "Le mode des comptes n’a pas pu être modifié."));
      setEtat(await actualiser());
      setMessage(mode === "centralized"
        ? "Le compte central du propriétaire est activé pour les nouveaux projets."
        : "Les nouveaux projets utiliseront les comptes personnels de leurs créateurs.");
    } catch (caught) {
      setErreur(caught instanceof Error ? caught.message : "Le mode des comptes n’a pas pu être modifié.");
    } finally {
      setChargement(false);
    }
  };

  const personnelle = (provider: Fournisseur) => etat?.personal.find((connexion) => connexion.provider === provider);
  const libelleFournisseur = (provider: Fournisseur) => provider === "github" ? "GitHub" : "Vercel";
  const compteCentralPret = Boolean(personnelle("github") && personnelle("vercel"));

  return (
    <PanneauConsole
      titre="Comptes GitHub et Vercel"
      description="Les connexions sont chiffrées côté serveur. Les administrateurs autorisés peuvent consulter et modifier les projets du Centre.">
      {erreur && <p className="notice error" role="alert">{erreur}</p>}
      {message && <p className="notice success" role="status">{message}</p>}
      {etat && !etat.encryption_configured && (
        <p className="notice warning" role="status">
          Ajoutez MGS_PROVIDER_ENCRYPTION_KEY aux variables serveur avant de connecter un compte.
        </p>
      )}
      {!etat && !erreur && <p className="notice" role="status">Lecture des connexions…</p>}
      {etat && (
        <section className={styles.connexionFournisseur} aria-label="Mode de provisionnement">
          <div>
            <strong>Comptes utilisés pour les nouveaux projets</strong>
            <p className="muted">
              {etat.deployment_mode === "centralized"
                ? `Compte unique du propriétaire · GitHub ${etat.central_accounts.github ?? "indisponible"} · Vercel ${etat.central_accounts.vercel ?? "indisponible"}`
                : "Compte GitHub et Vercel personnel de l’administrateur qui crée le projet."}
            </p>
          </div>
          {etat.can_manage_mode ? (
            <div className={styles.actions}>
              <button
                type="button"
                className={etat.deployment_mode === "individual" ? "button-secondary" : "ui-bouton-fantome"}
                disabled={chargement || etat.deployment_mode === "individual"}
                onClick={() => void changerMode("individual")}>
                Comptes individuels
              </button>
              <button
                type="button"
                className={etat.deployment_mode === "centralized" ? "button-secondary" : "ui-bouton-fantome"}
                disabled={chargement || etat.deployment_mode === "centralized" || !compteCentralPret}
                onClick={() => void changerMode("centralized")}>
                Compte unique du propriétaire
              </button>
            </div>
          ) : (
            <p className="muted">
              Mode choisi par le propriétaire : {etat.deployment_mode === "centralized" ? "compte unique" : "comptes individuels"}.
            </p>
          )}
          {etat.deployment_mode === "centralized" && (
            <p className="notice">
              Les comptes individuels ne servent plus à créer de nouveaux projets. Les projets existants gardent leur compte d’origine pour l’édition et le déploiement.
            </p>
          )}
          {etat.can_manage_mode && etat.deployment_mode === "individual" && !compteCentralPret && (
            <small>Connectez d’abord vos comptes GitHub et Vercel pour activer le mode compte unique.</small>
          )}
        </section>
      )}
      <div className={styles.connexionsFournisseurs}>
        {(["github", "vercel"] as const).map((provider) => {
          const compte = personnelle(provider);
          const autorise = provider === "github" ? etat?.permissions.github : etat?.permissions.vercel;
          return (
            <form
              key={provider}
              className={styles.connexionFournisseur}
              onSubmit={(event) => {
                event.preventDefault();
                void enregistrer(provider);
              }}>
              <div>
                <strong>{libelleFournisseur(provider)}</strong>
                <p className="muted">
                  {compte
                    ? `Compte connecté : ${compte.account_name}${compte.team_id ? ` · équipe ${compte.team_id}` : ""}`
                    : "Aucun compte personnel connecté."}
                </p>
              </div>
              {autorise ? (
                <>
                  <label htmlFor={`jeton-${provider}`}>
                    {compte ? "Remplacer le jeton" : "Jeton d’accès personnel"}
                  </label>
                  <input
                    id={`jeton-${provider}`}
                    type="password"
                    autoComplete="new-password"
                    maxLength={2_048}
                    value={jetons[provider]}
                    onChange={(event) => setJetons((valeurs) => ({ ...valeurs, [provider]: event.target.value}))}
                    placeholder={`Jeton ${libelleFournisseur(provider)}`}
                    disabled={chargement || !etat?.encryption_configured}
                  />
                  {provider === "vercel" && (
                    <>
                      <label htmlFor="equipe-vercel">Identifiant d’équipe Vercel (facultatif)</label>
                      <input
                        id="equipe-vercel"
                        type="text"
                        autoComplete="off"
                        maxLength={200}
                        value={equipes}
                        onChange={(event) => setEquipes(event.target.value)}
                        placeholder="team_…"
                        disabled={chargement}
                      />
                    </>
                  )}
                  <div className={styles.actions}>
                    <button
                      type="submit"
                      className="button-secondary"
                      disabled={chargement || !etat?.encryption_configured || jetons[provider].trim().length < 20}>
                      {compte ? "Mettre à jour" : "Connecter"}
                    </button>
                    {compte && confirmation !== provider && (
                      <button
                        type="button"
                        className="ui-bouton-fantome"
                        disabled={chargement}
                        onClick={() => setConfirmation(provider)}>
                        Déconnecter
                      </button>
                    )}
                    {compte && confirmation === provider && (
                      <>
                        <button
                          type="button"
                          className="ui-bouton-fantome"
                          disabled={chargement}
                          onClick={() => void deconnecter(provider)}>
                          Confirmer la déconnexion
                        </button>
                        <button
                          type="button"
                          className="ui-bouton-fantome"
                          disabled={chargement}
                          onClick={() => setConfirmation(null)}>
                          Annuler
                        </button>
                      </>
                    )}
                  </div>
                  <small>Le jeton n’est jamais réaffiché. Utilisez un jeton GitHub limité aux dépôts nécessaires.</small>
                </>
              ) : (
                <p className="muted">Votre rôle ne permet pas de gérer cette connexion.</p>
              )}
            </form>
          );
        })}
      </div>
      {etat?.shared.length ? (
        <div>
          <strong>Comptes partagés dans le Centre</strong>
          <ul>
            {etat.shared.map((connexion) => (
              <li key={`${connexion.provider}:${connexion.admin_email}`}>
                {libelleFournisseur(connexion.provider)} · {connexion.account_name} · connecté par {connexion.admin_email}
                {connexion.team_id ? ` · équipe ${connexion.team_id}` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : etat ? (
        <p className="muted">Aucun compte fournisseur n’a encore été connecté.</p>
      ) : null}
    </PanneauConsole>
  );
}
