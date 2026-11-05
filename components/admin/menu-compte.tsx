"use client";

import { useEffect, useRef, useState } from "react";

import { ChargementConsole } from "@/components/ui";

import styles from "./menu-compte.module.css";

/**
 * L'adresse et la sortie de session derriere un seul bouton.
 *
 * La deconnexion n'est pas une action frequente : un bouton encadre dans
 * l'en-tete la mettait au meme niveau que la navigation. Ici elle apparait au
 * clic sur l'adresse, qui est deja l'identite de la session.
 */
function initiales(email: string): string {
  const local = email.split("@")[0] ?? "";
  const morceaux = local.split(/[._-]+/).filter(Boolean);
  if (morceaux.length > 1) return `${morceaux[0][0]}${morceaux[1][0]}`.toUpperCase();
  return (local.slice(0, 2) || "?").toUpperCase();
}

export function MenuCompte({
  email,
  onDeconnexion,
  onConfigurerCode,
  onModifierPhrase,
  onReinitialiserPhrase,
  occupe,
}: {
  email: string;
  onDeconnexion: () => void | Promise<void>;
  onConfigurerCode: () => void | Promise<void>;
  onModifierPhrase: () => void | Promise<void>;
  onReinitialiserPhrase: () => void | Promise<void>;
  occupe: boolean;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [etatCode, setEtatCode] = useState<
    "chargement" | "personnel" | "personnel_maitre" | "maitre" | "a_configurer" | "erreur"
  >("chargement");
  const [erreurCode, setErreurCode] = useState<string | null>(null);
  const zone = useRef<HTMLDivElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);

  // Meme fermeture que tout menu : clic a l'exterieur ou Echap, avec retour du
  // focus sur le bouton pour ne pas perdre le clavier.
  useEffect(() => {
    if (!ouvert) return;
    function surClic(evenement: MouseEvent) {
      if (zone.current && !zone.current.contains(evenement.target as Node)) setOuvert(false);
    }
    function surTouche(evenement: KeyboardEvent) {
      if (evenement.key === "Escape") {
        setOuvert(false);
        bouton.current?.focus();
      }
    }
    document.addEventListener("mousedown", surClic);
    document.addEventListener("keydown", surTouche);
    return () => {
      document.removeEventListener("mousedown", surClic);
      document.removeEventListener("keydown", surTouche);
    };
  }, [ouvert]);

  useEffect(() => {
    if (!ouvert) return;
    const controleur = new AbortController();
    void (async () => {
      setEtatCode("chargement");
      setErreurCode(null);
      try {
        const response = await fetch("/api/admin/security-phrase", {
          cache: "no-store",
          credentials: "same-origin",
          signal: controleur.signal,
        });
        const resultat = await response.json().catch(() => null) as {
          configured?: unknown;
          personalConfigured?: unknown;
          masterAvailable?: unknown;
          ownerAccount?: unknown;
          error?: unknown;
        } | null;
        if (!response.ok || typeof resultat?.configured !== "boolean") {
          throw new Error(typeof resultat?.error === "string" ? resultat.error : "Le statut du code est indisponible.");
        }
        setEtatCode(resultat.personalConfigured === true
          ? resultat.masterAvailable === true ? "personnel_maitre" : "personnel"
          : resultat.masterAvailable === true
            ? "maitre"
            : "a_configurer");
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setErreurCode(cause instanceof Error ? cause.message : "Le statut du code est indisponible.");
        setEtatCode("erreur");
      }
    })();
    return () => controleur.abort();
  }, [ouvert]);

  return (
    <div className={styles.zone} ref={zone}>
      <button
        ref={bouton}
        className={styles.bouton}
        type="button"
        aria-label={`Compte de ${email}`}
        aria-haspopup="dialog"
        aria-expanded={ouvert}
        title={email}
        onClick={() => setOuvert((valeur) => !valeur)}>
        <span className={styles.avatar} aria-hidden="true">{initiales(email)}</span>
      </button>

      {ouvert && (
        <div className={styles.panneau} role="dialog" aria-label="Compte">
          <p className={styles.identite}>
            <small>Connecté en tant que</small>
            <span>{email}</span>
          </p>
          {etatCode === "chargement" ? (
            <ChargementConsole variante="mini" titre="Vérification du code de sécurité" />
          ) : (
            <p className={styles.etatCode} aria-live="polite">
              {etatCode === "personnel"
                ? "Votre code personnel est configuré"
                : etatCode === "personnel_maitre"
                  ? "Votre code personnel et le code maître de Philippe sont acceptés"
                : etatCode === "maitre"
                  ? "Le code maître de Philippe est valable pour les actions sensibles"
                : etatCode === "a_configurer"
                  ? "Code de sécurité personnel à configurer"
                  : erreurCode}
            </p>
          )}
          {etatCode === "erreur" ? (
            <button className={styles.actionCompte} type="button" onClick={() => setOuvert(false)}>
              Fermer et réessayer
            </button>
          ) : etatCode === "chargement" ? null : etatCode === "a_configurer" || etatCode === "maitre" ? (
            <button
              className={styles.actionCompte}
              type="button"
              disabled={occupe}
              onClick={() => {
                setOuvert(false);
                void onConfigurerCode();
              }}>
              {etatCode === "maitre" ? "Créer mon code personnel (facultatif)" : "Configurer mon code à 8 caractères"}
            </button>
          ) : (
            <>
              <button
                className={styles.actionCompte}
                type="button"
                disabled={occupe}
                onClick={() => {
                  setOuvert(false);
                  void onModifierPhrase();
                }}>
                Modifier mon code de sécurité
              </button>
              <button
                className={styles.actionCompte}
                type="button"
                disabled={occupe}
                onClick={() => {
                  setOuvert(false);
                  void onReinitialiserPhrase();
                }}>
                Code oublié ? Réinitialiser
              </button>
            </>
          )}
          <button
            className={styles.deconnexion}
            type="button"
            disabled={occupe}
            onClick={() => {
              setOuvert(false);
              void onDeconnexion();
            }}>
            {occupe ? "Déconnexion…" : "Se déconnecter"}
          </button>
        </div>
      )}
    </div>
  );
}
