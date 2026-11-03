"use client";

import { useState } from "react";

import styles from "./admin/reauthentification.module.css";

export function AdminLoginSecurityForm({
  onSuccess,
  setupRequired = false,
}: {
  onSuccess: () => void;
  setupRequired?: boolean;
}) {
  const [phrase, setPhrase] = useState("");
  const [confirmation, setConfirmation] = useState("");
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
        }),
      });
      const result = await response.json().catch(() => null) as { error?: unknown } | null;
      if (!response.ok) {
        const message = typeof result?.error === "string"
          ? result.error
          : "La vérification du code de sécurité a échoué.";
        setErreur(message);
        if (response.status === 423) setVerrouille(true);
        if (response.status === 403) setPhrase("");
        return;
      }
      onSuccess();
    } catch {
      setErreur("Vérification impossible. Vérifiez votre connexion puis réessayez.");
    } finally {
      setOccupe(false);
    }
  }

  return (
    <form className="stack auth-security-form" onSubmit={verifier}>
      <p className={styles.instruction}>
        Vérification e-mail confirmée. Entrez votre code personnel pour continuer.
      </p>
      <div className={styles.ecranSecurite}>
        <div className={styles.ecranEntete}>
          <span className={styles.terminalTitre}>
            <span className={styles.terminalLed} aria-hidden="true" />
            MGS · AUTHORIZATION TERMINAL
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
        <label className={styles.ecranCases}>
          {Array.from({ length: 8 }, (_, index) => (
            <span key={index} aria-hidden="true">
              {phrase[index] ? visible ? phrase[index] : "●" : "·"}
            </span>
          ))}
          <input
            className={styles.saisieTerminal}
            type={visible ? "text" : "password"}
            inputMode="text"
            pattern="[\x21-\x7e]{8}"
            autoComplete={setupRequired ? "new-password" : "off"}
            maxLength={8}
            aria-label="Saisissez votre code dans les huit cases du terminal"
            aria-describedby="login-security-hint login-security-status"
            required
            disabled={verrouille}
            autoFocus
            value={phrase}
            onChange={(event) => setPhrase(event.target.value.replace(/[^\x21-\x7e]/g, "").slice(0, 8))}
          />
        </label>
        <p className={styles.terminalAide} id="login-security-hint">
          Cliquez dans les cases ci-dessus et tapez votre code
        </p>
        <div className={styles.ecranPied} id="login-security-status" aria-live="polite">
          <span className={styles.indicateurSecurite} />
          <span>{phrase.length === 8 ? setupRequired ? "CODE PRÊT · CONFIRMATION REQUISE" : "CLÉ PRÊTE · VÉRIFICATION REQUISE" : "EN ATTENTE DE VOTRE CODE"}</span>
        </div>
      </div>
      {erreur && <p className="notice warning" role="alert">{erreur}</p>}
      {setupRequired && (
        <label className="stack">
          Confirmez votre code personnel
          <input
            type={visible ? "text" : "password"}
            inputMode="text"
            pattern="[\x21-\x7e]{8}"
            autoComplete="new-password"
            maxLength={8}
            required
            disabled={occupe || verrouille}
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value.replace(/[^\x21-\x7e]/g, "").slice(0, 8))}
          />
        </label>
      )}
      <p className={styles.noteSecurite}>
        {setupRequired
          ? "Choisissez un code personnel de 8 caractères et confirmez-le. Il sera demandé après le code e-mail à chaque connexion."
          : "Votre code personnel est obligatoire après le code e-mail à chaque connexion. Après 3 erreurs, le compte est verrouillé jusqu’au déblocage par un autre administrateur."}
      </p>
      <button
        className={styles.boutonAutoriser}
        type="submit"
        disabled={occupe || verrouille || phrase.length !== 8 || (setupRequired && confirmation !== phrase)}>
        <span className={styles.boutonLed} aria-hidden="true" />
        {occupe
          ? setupRequired ? "Enregistrement du code…" : "Vérification de l’accès…"
          : verrouille
            ? "Accès verrouillé"
            : setupRequired ? "Créer mon code et ouvrir MGS Center" : "Vérifier le code et ouvrir MGS Center"}
        {!occupe && !verrouille && <span aria-hidden="true">↗</span>}
      </button>
      {verrouille && <a className="text-button" href="/connexion">Retour à la connexion</a>}
    </form>
  );
}
