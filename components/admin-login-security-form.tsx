"use client";

import { useState } from "react";

import styles from "./admin/reauthentification.module.css";
import { CodeSegmente } from "./admin/code-segmente";
import { Bouton, ChargementConsole } from "@/components/ui";

export function AdminLoginSecurityForm({
  onSuccess,
  setupRequired = false,
  modeConnexion = false,
}: {
  onSuccess: () => void;
  setupRequired?: boolean;
  modeConnexion?: boolean;
}) {
  const [phrase, setPhrase] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [totpRequis, setTotpRequis] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [utiliserRecuperation, setUtiliserRecuperation] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState("");
  const [visible, setVisible] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [verrouille, setVerrouille] = useState(false);

  async function verifier(event: React.FormEvent) {
    event.preventDefault();
    if (occupe || verrouille) return;
    setOccupe(true);
    setErreur(null);
    try {
      const response = await fetch("/api/admin/security-phrase/verify-login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          phrase,
          ...(setupRequired ? { confirmation } : {}),
          ...(utiliserRecuperation
            ? recoveryCode.trim() ? { recovery_code: recoveryCode.trim() } : {}
            : totpCode ? { totp_code: totpCode } : {}),
        }),
      });
      const result = await response.json().catch(() => null) as
        | { error?: unknown; code?: unknown; requires_totp?: unknown }
        | null;
      if (!response.ok) {
        const message = typeof result?.error === "string"
          ? result.error
          : "La vérification du code de sécurité a échoué.";
        setErreur(message);
        if (response.status === 423) setVerrouille(true);
        if (response.status === 403) {
          if (result?.code === "TOTP_CODE_INCORRECT") setTotpCode("");
          else if (result?.code === "RECUPERATION_CODE_INCORRECT") setRecoveryCode("");
          else setPhrase("");
        }
        return;
      }
      if (result?.requires_totp === true) {
        // Le code personnel est accepte ; la 2FA est exigee avant l'ouverture.
        setTotpRequis(true);
        setErreur(null);
        return;
      }
      onSuccess();
    } catch {
      setErreur("Vérification impossible. Vérifiez votre connexion puis réessayez.");
    } finally {
      setOccupe(false);
    }
  }

  const statutTerminal = modeConnexion
    ? phrase.length === 8 ? "CODE PRÊT" : "EN ATTENTE"
    : phrase.length === 8
      ? setupRequired ? "CODE PRÊT · CONFIRMATION REQUISE" : "CLÉ PRÊTE · VÉRIFICATION REQUISE"
      : "EN ATTENTE DE VOTRE CODE";
  const noteSecurite = modeConnexion
    ? setupRequired
      ? "Choisissez et confirmez un code de 8 caractères."
      : "Code requis à chaque connexion · 3 erreurs verrouillent l’accès."
    : setupRequired
      ? "Choisissez un code personnel de 8 caractères et confirmez-le. Il sera demandé après le lien de connexion à chaque connexion."
      : "Votre code personnel est obligatoire après le lien de connexion à chaque connexion. Après 3 erreurs, le compte est verrouillé jusqu’au déblocage par un autre administrateur.";
  const libelleAction = modeConnexion
    ? setupRequired ? "Enregistrer et continuer" : "Continuer"
    : setupRequired ? "Créer mon code et ouvrir MGS Center" : "Vérifier le code et ouvrir MGS Center";

  if (occupe) {
    return (
      <div className="auth-security-form">
        <ChargementConsole
          variante="compact"
          titre={setupRequired ? "Enregistrement de votre code" : "Vérification de votre accès"}
          description={
            modeConnexion
              ? "Un instant…"
              : setupRequired
              ? "Le code personnel est enregistré, puis le centre de contrôle s’ouvre…"
              : "Le terminal confirme votre identité avant d’ouvrir le centre de contrôle…"
          }
        />
      </div>
    );
  }

  return (
    <form
      className={`stack auth-security-form${modeConnexion ? " auth-login-step auth-login-step--security" : ""}`}
      onSubmit={verifier}>
      {!modeConnexion && (
        <p className={styles.instruction}>
          Lien de connexion confirmé. Entrez votre code personnel pour continuer.
        </p>
      )}
      {modeConnexion && (
        <div className="auth-login-step-header auth-login-step-header--security">
          <span className="auth-login-email-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <rect x="5" y="10" width="14" height="11" rx="2" />
              <path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" />
            </svg>
          </span>
          <span className="auth-login-header-copy">
            <span className="auth-login-code-kicker">ÉTAPE 2 · CODE PERSONNEL</span>
            <strong className="auth-login-step-title">Code personnel</strong>
          </span>
          <span className="auth-login-step-progress" aria-label="Étape 2 sur 2">
            <i />
            <i data-active="true" />
          </span>
        </div>
      )}
      <div className={`${styles.ecranSecurite}${modeConnexion ? " auth-login-terminal" : ""}`}>
        <div className={styles.ecranEntete}>
          <span className={styles.terminalTitre}>
            <span className={styles.terminalLed} aria-hidden="true" />
            {modeConnexion ? "MGS · CODE CONFIDENTIEL" : "MGS · AUTHORIZATION TERMINAL"}
          </span>
          <span className={styles.compteur}>{phrase.length}<span>/8</span></span>
          <button
            type="button"
            className={styles.boutonTerminal}
            aria-pressed={visible}
            onClick={() => setVisible((value) => !value)}>
            {visible ? "Masquer" : "Afficher"}
          </button>
        </div>
        <CodeSegmente
          variante={modeConnexion ? "matrix" : "standard"}
          valeur={phrase}
          onChange={(valeur) => {
            setPhrase(valeur);
            if (erreur) setErreur(null);
          }}
          label="Saisissez votre code personnel dans les huit cases du terminal"
          aideId={modeConnexion ? undefined : "login-security-hint"}
          autoComplete={setupRequired ? "new-password" : "off"}
          autoFocus
          desactive={verrouille}
          masque={!visible}
        />
        {!modeConnexion && (
          <p className={styles.terminalAide} id="login-security-hint">
            Cliquez dans les cases ci-dessus et tapez votre code
          </p>
        )}
        <div className={styles.ecranPied} id="login-security-status" aria-live="polite">
          <span className={styles.indicateurSecurite} />
          <span>{statutTerminal}</span>
        </div>
      </div>
      {erreur && <p className="notice warning" role="alert">{erreur}</p>}
      {setupRequired && (
        <CodeSegmente
          variante={modeConnexion ? "matrix" : "standard"}
          legende="Confirmez votre code personnel"
          label="Confirmation du code personnel"
          valeur={confirmation}
          onChange={setConfirmation}
          autoComplete="new-password"
          desactive={occupe || verrouille}
          masque={!visible}
        />
      )}
      {totpRequis && !utiliserRecuperation && (
        <CodeSegmente
          variante={modeConnexion ? "matrix" : "standard"}
          longueur={6}
          numerique
          valeur={totpCode}
          onChange={(valeur) => {
            setTotpCode(valeur);
            if (erreur) setErreur(null);
          }}
          legende="Code de l’application d’authentification"
          label="Saisissez le code à 6 chiffres de votre application d’authentification"
          autoComplete="one-time-code"
          autoFocus
          desactive={occupe || verrouille}
        />
      )}
      {totpRequis && utiliserRecuperation && (
        <label className={styles.champ}>
          Code de récupération (XXXX-XXXX-XXXX-XXXX)
          <input
            className={styles.codeRecuperation}
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            inputMode="text"
            maxLength={19}
            placeholder="XXXX-XXXX-XXXX-XXXX"
            autoFocus
            disabled={occupe || verrouille}
            value={recoveryCode}
            onChange={(evenement) => {
              setRecoveryCode(evenement.target.value.toUpperCase().replace(/[^0-9A-F-]/g, "").slice(0, 19));
              if (erreur) setErreur(null);
            }}
          />
        </label>
      )}
      {totpRequis && (
        <button
          type="button"
          className="ui-bouton-fantome"
          disabled={occupe || verrouille}
          onClick={() => {
            setUtiliserRecuperation((valeur) => !valeur);
            setTotpCode("");
            setRecoveryCode("");
            if (erreur) setErreur(null);
          }}>
          {utiliserRecuperation
            ? "Utiliser le code de l’application d’authentification"
            : "Appareil perdu ? Utiliser un code de récupération"}
        </button>
      )}
      <p className={`${styles.noteSecurite}${modeConnexion ? " auth-login-note" : ""}`}>{noteSecurite}</p>
      <button
        className={`${styles.boutonAutoriser}${modeConnexion ? " auth-login-submit" : ""}`}
        type="submit"
        disabled={occupe || verrouille || phrase.length !== 8 || (setupRequired && confirmation !== phrase)
          || (totpRequis && (utiliserRecuperation
            ? recoveryCode.replace(/[-\s]/g, "").length !== 16
            : totpCode.length !== 6))}>
        <span className={styles.boutonLed} aria-hidden="true" />
        {verrouille ? "Accès verrouillé" : libelleAction}
        {!verrouille && <span aria-hidden="true">↗</span>}
      </button>
      {verrouille && <Bouton variante="text" href="/connexion">Retour à la connexion</Bouton>}
    </form>
  );
}
