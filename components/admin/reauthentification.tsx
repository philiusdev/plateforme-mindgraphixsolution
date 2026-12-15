"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import styles from "./reauthentification.module.css";
import {
  enregistrerDemandeurPhraseSecurite,
  retirerDemandeurPhraseSecurite,
  type ModePhrase,
  type ResolveurPhrase,
  type ResultatPhrase,
} from "./step-up";

export {
  demanderCreationCodeSecurite,
  demanderModificationPhraseSecurite,
  demanderPhraseSecurite,
  encoderPhraseSecurite,
  estAnnulationStepUp,
  fetchAvecReauthentification,
  lienSiSessionExpiree,
  MESSAGE_SESSION_EXPIREE,
} from "./step-up";
import { CodeSegmente } from "./code-segmente";

/**
 * Code personnel pour confirmer les actions sensibles.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI UN DEMANDEUR DE MODULE, ET NON UN CONTEXTE REACT
 * ---------------------------------------------------------------------------
 * Les appels sensibles ne partent pas tous du meme endroit : `ecrire()` du
 * tableau de bord, le registre des administrateurs, l'editeur de code. Les
 * envelopper dans un contexte demanderait de deplacer la frontiere des
 * composants pour une seule boite. Le module expose donc une fonction que les
 * appelants peuvent invoquer sans connaitre l'arbre React ; un seul dialogue
 * est monte, et il repond a tous.
 *
 * Aucun jeton de session n'est lu ni stocke par le navigateur.
 */

const suivreHydratation = () => () => {};
const hydratationCoteClient = () => true;
const hydratationCoteServeur = () => false;
let origineFocusDialogue: HTMLElement | null = null;

const SELECTEUR_FOCUS = [
  "a[href]",
  "button:not(:disabled)",
  "input:not(:disabled)",
  "select:not(:disabled)",
  "textarea:not(:disabled)",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

function elementsFocusables(dialogue: HTMLElement): HTMLElement[] {
  return Array.from(dialogue.querySelectorAll<HTMLElement>(SELECTEUR_FOCUS)).filter(
    (element) => element.tabIndex >= 0
      && !element.closest('[aria-hidden="true"]')
      && element.getClientRects().length > 0,
  );
}

function capturerFocusDeclencheur() {
  if (typeof document === "undefined") return;
  const actif = document.activeElement;
  if (
    !(actif instanceof HTMLElement)
    || actif === document.body
    || actif.closest("[data-admin-step-up-dialog]")
  ) {
    return;
  }
  origineFocusDialogue = actif;
}

function restituerFocusDeclencheur() {
  if (typeof window === "undefined") return;
  window.requestAnimationFrame(() => {
    if (document.querySelector("[data-admin-step-up-dialog]")) return;
    const origine = origineFocusDialogue;
    origineFocusDialogue = null;
    if (origine?.isConnected) origine.focus();
  });
}

function piegerTabulation(dialogue: HTMLElement, evenement: KeyboardEvent) {
  if (evenement.key !== "Tab") return;
  const elements = elementsFocusables(dialogue);
  if (elements.length === 0) {
    evenement.preventDefault();
    dialogue.focus();
    return;
  }
  const premier = elements[0];
  const dernier = elements[elements.length - 1];
  const actif = document.activeElement;
  if (!dialogue.contains(actif)) {
    evenement.preventDefault();
    (evenement.shiftKey ? dernier : premier).focus();
  } else if (evenement.shiftKey && actif === premier) {
    evenement.preventDefault();
    dernier.focus();
  } else if (!evenement.shiftKey && actif === dernier) {
    evenement.preventDefault();
    premier.focus();
  }
}

/** Phrase personnelle demandee apres le code e-mail, ou a la premiere action protegee. */
export function DialoguePhraseSecurite({ ownerAccount = false }: { ownerAccount?: boolean }) {
  const portailDisponible = useSyncExternalStore(
    suivreHydratation,
    hydratationCoteClient,
    hydratationCoteServeur,
  );
  const [mode, setMode] = useState<ModePhrase | null>(null);
  const [phrase, setPhrase] = useState("");
  const [anciennePhrase, setAnciennePhrase] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [codeVisible, setCodeVisible] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const resolveur = useRef<ResolveurPhrase | null>(null);
  const dialogueRef = useRef<HTMLDivElement>(null);
  const champPrincipal = useRef<HTMLInputElement>(null);
  const champCodeActuel = useRef<HTMLInputElement>(null);

  const fermer = useCallback((resultat: ResultatPhrase) => {
    setMode(null);
    setPhrase("");
    setAnciennePhrase("");
    setConfirmation("");
    setCodeVisible(false);
    setErreur(null);
    restituerFocusDeclencheur();
    const resoudre = resolveur.current;
    resolveur.current = null;
    resoudre?.(resultat);
  }, []);

  const demander = useCallback((nouveauMode: ModePhrase, messageInitial?: string) => {
    resolveur.current?.(null);
    return new Promise<ResultatPhrase>((resoudre) => {
      capturerFocusDeclencheur();
      resolveur.current = resoudre;
      setPhrase("");
      setAnciennePhrase("");
      setConfirmation("");
      setCodeVisible(false);
      // Message initial seulement quand l'appelant rouvre apres un refus :
      // la boite repart vide, mais l'erreur reste affichee dedans.
      setErreur(messageInitial ?? null);
      setMode(nouveauMode);
    });
  }, []);

  useEffect(() => {
    enregistrerDemandeurPhraseSecurite(demander);
    return () => retirerDemandeurPhraseSecurite(demander);
  }, [demander]);

  useEffect(() => () => {
    resolveur.current?.(null);
    resolveur.current = null;
  }, []);

  useEffect(() => {
    if (!mode) return;
    const cible = mode === "modifier" ? champCodeActuel.current : champPrincipal.current;
    cible?.focus();
  }, [mode]);

  useEffect(() => {
    if (!mode) return;
    const dialogue = dialogueRef.current;
    if (!dialogue) return;
    const elements = elementsFocusables(dialogue);
    // En modification, le parcours commence par l’étape 1 : le code actuel.
    const cible = mode === "modifier"
      ? (champCodeActuel.current ?? champPrincipal.current ?? elements[0] ?? dialogue)
      : (champPrincipal.current ?? elements[0] ?? dialogue);
    cible.focus();
    const surTabulation = (evenement: KeyboardEvent) => piegerTabulation(dialogue, evenement);
    document.addEventListener("keydown", surTabulation);
    return () => document.removeEventListener("keydown", surTabulation);
  }, [mode]);

  useEffect(() => {
    if (!mode) return;
    const surTouche = (evenement: KeyboardEvent) => {
      if (evenement.key === "Escape") {
        evenement.preventDefault();
        fermer(null);
      }
    };
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, [mode, fermer]);

  if (!mode || !portailDisponible) return null;

  const modifier = mode === "modifier";
  const creer = mode === "creer" || modifier;
  const phraseNormalisee = phrase.normalize("NFKC").trim();
  const ancienneValide = /^[\x21-\x7e]{8}$/.test(anciennePhrase);
  const nouveauValide = /^[\x21-\x7e]{8}$/.test(phraseNormalisee);
  const confirmationCorrespond = nouveauValide && phrase === confirmation;
  const peutSoumettre = mode === "saisir"
    ? phrase.length === 8
    : modifier
      ? ancienneValide && confirmationCorrespond
      : nouveauValide && confirmationCorrespond;

  return createPortal(
    <div
      ref={dialogueRef}
      className={styles.overlay}
      data-admin-step-up-dialog
      data-mode={mode}
      role="dialog"
      aria-modal="true"
      aria-labelledby="phrase-securite-titre"
      tabIndex={-1}
      onMouseDown={(evenement) => {
        // Un appui sur le voile, pas sur la boite : l'annulation est silencieuse.
        if (evenement.target === evenement.currentTarget) fermer(null);
      }}>
      <form
        noValidate
        className={`${styles.boite}${mode === "saisir" ? " auth-login-step auth-login-step--security auth-login-dialog" : ""}`}
        data-mode={mode}
        onSubmit={(evenement) => {
          evenement.preventDefault();
          if (mode === "saisir") {
            if (!/^[\x21-\x7e]{8}$/.test(phrase)) {
              setErreur("Saisissez les 8 caractères de votre code personnel.");
              champPrincipal.current?.focus();
              return;
            }
            fermer(phrase);
            return;
          }
          if (modifier && !ancienneValide) {
            setErreur(anciennePhrase.length === 0
              ? "Saisissez votre code actuel de 8 caractères."
              : "Le code actuel doit contenir exactement 8 caractères sans espace.");
            champCodeActuel.current?.focus();
            return;
          }
          if (!nouveauValide) {
            setErreur("Le code doit contenir exactement 8 caractères sans espace.");
            champPrincipal.current?.focus();
            return;
          }
          if (phrase !== confirmation) {
            setErreur("Les deux codes ne correspondent pas.");
            champPrincipal.current?.focus();
            return;
          }
          fermer(modifier ? { anciennePhrase, nouvellePhrase: phrase } : phrase);
        }}>
        {mode === "saisir" ? (
          <div className="auth-login-step-header auth-login-step-header--security">
            <span className="auth-login-email-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <rect x="5" y="10" width="14" height="11" rx="2" />
                <path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" />
              </svg>
            </span>
            <span className="auth-login-header-copy">
              <span className="auth-login-code-kicker">ÉTAPE 2 · CODE PERSONNEL</span>
              <h2 id="phrase-securite-titre" className="auth-login-step-title">Code personnel</h2>
            </span>
            <span className="auth-login-step-progress" aria-label="Étape 2 sur 2">
              <i />
              <i data-active="true" />
            </span>
          </div>
        ) : (
          <h2 id="phrase-securite-titre">
            {modifier
              ? "Modifier mon code de sécurité"
              : mode === "creer"
                  ? "Créer mon code personnel"
                  : "Code de sécurité"}
          </h2>
        )}
        {mode !== "saisir" && <p className={styles.texte}>
          {modifier
            ? "Renseignez d’abord votre code actuel, puis votre nouveau code de 8 caractères, et confirmez-le. Mélangez lettres, chiffres et symboles pour le rendre plus difficile à deviner."
            : mode === "creer"
              ? ownerAccount
                ? "Ce code personnel de 8 caractères protège les actions sensibles de votre compte. Mélangez lettres, chiffres et symboles. Seule une preuve vérifiable est conservée : le code lui-même n’est pas gardé et ne peut pas être retrouvé."
                : "Ce code personnel de 8 caractères protège les actions sensibles. Mélangez lettres, chiffres et symboles. Seule une preuve vérifiable est conservée : le code lui-même n’est pas gardé et ne peut pas être retrouvé."
              : "Saisissez votre code personnel de 8 caractères pour confirmer les actions courantes."}
        </p>}
        {modifier && (
          <>
            <CodeSegmente
              legende="Code actuel"
              label="Code actuel de huit caractères"
              valeur={anciennePhrase}
              onChange={setAnciennePhrase}
              autoComplete="off"
              masque={!codeVisible}
              aideId="code-actuel-hint"
              inputRef={champCodeActuel}
            />
            <p className={styles.terminalAide} id="code-actuel-hint">
              Le code utilisé aujourd’hui — il autorise la modification
            </p>
          </>
        )}
        <div className={`${styles.ecranSecurite}${mode === "saisir" ? " auth-login-terminal" : ""}`}>
          <div className={styles.ecranEntete}>
            <span className={styles.terminalTitre}>
              <span className={styles.terminalLed} aria-hidden="true" />
              {mode === "saisir" ? "MGS · CODE CONFIDENTIEL" : "MGS · CODE PERSONNEL"}
            </span>
            <span className={styles.compteur}>{phrase.length}<span>/8</span></span>
            <button
              type="button"
              className={styles.boutonTerminal}
              aria-pressed={codeVisible}
              onClick={() => setCodeVisible((visible) => !visible)}>
              {codeVisible ? "Masquer" : "Afficher"}
            </button>
          </div>
          <CodeSegmente
            variante={mode === "saisir" ? "matrix" : "standard"}
            valeur={phrase}
            onChange={setPhrase}
            label="Saisissez votre code personnel dans les huit cases du terminal"
            legende={modifier ? "Nouveau code" : undefined}
            aideId="phrase-securite-hint"
            autoComplete="off"
            inputRef={champPrincipal}
            masque={mode === "saisir" || !codeVisible}
          />
          {mode !== "saisir" && <p className={styles.terminalAide} id="phrase-securite-hint">
            {modifier
              ? "Le nouveau code à utiliser pour les actions sensibles"
              : creer
                ? "Cliquez dans les cases et composez votre code, puis confirmez-le"
                : "Cliquez dans les cases ci-dessus et tapez votre code"}
          </p>}
          <div className={styles.ecranPied} aria-live="polite">
            <span className={styles.indicateurSecurite} />
            <span>{mode === "saisir"
              ? phrase.length === 8 ? "CODE PRÊT" : "EN ATTENTE"
              : phrase.length === 8 ? "CLÉ PRÊTE · VÉRIFICATION REQUISE" : "EN ATTENTE DE VOTRE CODE"}</span>
          </div>
        </div>
        {creer && (
          <>
            <CodeSegmente
              legende={modifier ? "Confirmer le nouveau code" : "Confirmer le code (8 caractères)"}
              label={modifier ? "Confirmation du nouveau code de huit caractères" : "Confirmation du code personnel"}
              valeur={confirmation}
              onChange={setConfirmation}
              autoComplete="off"
              masque={!codeVisible}
              aideId={modifier ? "phrase-confirmation-hint" : undefined}
            />
            {modifier && (
              <p className={styles.terminalAide} id="phrase-confirmation-hint" aria-live="polite">
                {confirmation.length > 0 && confirmation !== phrase
                  ? "Les deux codes ne correspondent pas"
                  : "Retapez le nouveau code à l’identique"}
              </p>
            )}
          </>
        )}
        {erreur && <p className="notice warning" role="alert" id="reauth-erreur">{erreur}</p>}
        {mode === "saisir" && (
          <p className={`${styles.noteSecurite} auth-login-note`}>
            Ce code personnel confirme les actions sensibles de l’administration.
          </p>
        )}
        <div className={styles.actions}>
          <button type="button" className="button-secondary" onClick={() => fermer(null)}>
            Annuler
          </button>
          <button
            type="submit"
            className={mode === "saisir" ? "auth-login-submit" : styles.boutonAutoriser}
            disabled={!peutSoumettre}>
            {modifier
              ? "Modifier"
              : mode === "creer"
                ? "Enregistrer mon code"
                : "Continuer"}
          </button>
        </div>
        {!modifier && creer && (
          <p className={styles.note}>
            Utilisez 8 caractères sans espace (lettres, chiffres et symboles). Ne le partagez pas.
            {ownerAccount
              ? " Les tentatives sont limitées automatiquement."
              : " Après trois codes incorrects, le compte est verrouillé jusqu’à son déblocage par un autre administrateur."}
          </p>
        )}
      </form>
    </div>,
    document.body,
  );
}
