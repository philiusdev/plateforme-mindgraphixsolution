"use client";

import { useEffect, useRef, useState } from "react";

import { ChargementConsole, Drawer } from "@/components/ui";

import dynamic from "next/dynamic";

import styles from "./menu-compte.module.css";

/**
 * Parametres personnels en chargement a la demande.
 *
 * Le panneau ne s'affiche que dans le tiroir « Profil et comptes connectes »,
 * que le Drawer ne rend que s'il est ouvert : le module des comptes
 * fournisseurs (plus de mille lignes) n'a donc pas a arriver avec l'en-tete,
 * qui est monte sur chaque page de la console.
 */
const ParametresComptesPersonnels = dynamic(
  () => import("./comptes-fournisseurs").then((module) => module.ParametresComptesPersonnels),
  { ssr: false, loading: () => <p className="muted" role="status">Chargement…</p> },
);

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
  peutVoirConnexions,
  afficherGithub,
  afficherVercel,
  occupe,
}: {
  email: string;
  onDeconnexion: () => void | Promise<void>;
  onConfigurerCode: () => void | Promise<void>;
  onModifierPhrase: () => void | Promise<void>;
  peutVoirConnexions: boolean;
  afficherGithub: boolean;
  afficherVercel: boolean;
  occupe: boolean;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [profilOuvert, setProfilOuvert] = useState(false);
  const [etatCode, setEtatCode] = useState<
    "chargement" | "personnel" | "a_configurer" | "erreur"
  >("chargement");
  const [erreurCode, setErreurCode] = useState<string | null>(null);
  const [tentativeCode, setTentativeCode] = useState(0);
  const zone = useRef<HTMLDivElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);
  const panneau = useRef<HTMLDivElement>(null);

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
  }, [ouvert, tentativeCode]);

  useEffect(() => {
    if (!ouvert) return;
    const premiereAction = panneau.current?.querySelector<HTMLButtonElement>("button:not(:disabled)");
    (premiereAction ?? panneau.current)?.focus();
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
          error?: unknown;
        } | null;
        if (!response.ok || typeof resultat?.configured !== "boolean") {
          throw new Error(typeof resultat?.error === "string" ? resultat.error : "Le statut du code est indisponible.");
        }
        setEtatCode(resultat.personalConfigured === true ? "personnel" : "a_configurer");
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setErreurCode(cause instanceof Error ? cause.message : "Le statut du code est indisponible.");
        setEtatCode("erreur");
      }
    })();
    return () => controleur.abort();
  }, [ouvert, tentativeCode]);

  return (
    <div className={styles.zone} ref={zone}>
      <button
        ref={bouton}
        className={styles.bouton}
        type="button"
        aria-label={`Compte de ${email}`}
        aria-haspopup="dialog"
        aria-controls="compte-console"
        aria-expanded={ouvert}
        title={email}
        onClick={() => setOuvert((valeur) => !valeur)}>
        <span className={styles.avatar} aria-hidden="true">{initiales(email)}</span>
      </button>

      {ouvert && (
        <div
          ref={panneau}
          id="compte-console"
          className={styles.panneau}
          role="dialog"
          aria-label="Compte"
          tabIndex={-1}>
          <p className={styles.identite}>
            <small>Connecté en tant que</small>
            <span>{email}</span>
          </p>

          <div className={styles.groupe} role="group" aria-label="Compte et profil">
            <span className={styles.groupeLibelle}>Profil</span>
            {peutVoirConnexions ? (
              <button
                className={styles.actionCompte}
                type="button"
                onClick={() => {
                  setOuvert(false);
                  setProfilOuvert(true);
                }}>
                Profil et comptes connectés
              </button>
            ) : null}
          </div>

          <div className={styles.groupe} role="group" aria-label="Sécurité du compte">
            <span className={styles.groupeLibelle}>Sécurité</span>
            {etatCode === "chargement" ? (
              <ChargementConsole variante="mini" titre="Vérification du code de sécurité" />
            ) : (
              <p className={styles.etatCode} aria-live="polite">
                {etatCode === "personnel"
                  ? "Votre code personnel confirme les actions sensibles"
                  : etatCode === "a_configurer"
                    ? "Code personnel à configurer pour les actions sensibles"
                    : erreurCode}
              </p>
            )}
            {etatCode === "erreur" ? (
              <button
                className={styles.actionCompte}
                type="button"
                onClick={() => setTentativeCode((valeur) => valeur + 1)}
              >
                Réessayer
              </button>
            ) : etatCode === "chargement" ? null : etatCode === "a_configurer" ? (
              <button
                className={styles.actionCompte}
                type="button"
                disabled={occupe}
                onClick={() => {
                  setOuvert(false);
                  void onConfigurerCode();
                }}>
                Configurer mon code personnel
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
                <p className={styles.etatCode}>
                  Code oublié ? Demandez à un autre administrateur de le remplacer dans le registre.
                </p>
              </>
            )}
          </div>

          <div className={styles.session} role="group" aria-label="Session">
            <span className={styles.groupeLibelle}>Session</span>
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
        </div>
      )}
      <Drawer
        open={profilOuvert}
        title="Profil et comptes connectés"
        description={`Paramètres personnels de ${email}. Les réglages globaux de publication restent dans Paramètres plateforme.`}
        onClose={() => setProfilOuvert(false)}
        size="wide">
        <ParametresComptesPersonnels afficherGithub={afficherGithub} afficherVercel={afficherVercel} />
      </Drawer>
    </div>
  );
}
