"use client";

import { useState } from "react";

import styles from "./admin/reauthentification.module.css";

export function AdminLoginSecurityForm({ onSuccess }: { onSuccess: () => void }) {
  const [phrase, setPhrase] = useState("");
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
        body: JSON.stringify({ phrase }),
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
        Vérification e-mail confirmée. Entrez votre code personnel ou le code maître pour continuer.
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
            type="password"
            inputMode="text"
            pattern="[\x21-\x7e]{8}"
            autoComplete="off"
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
          <span>{phrase.length === 8 ? "CLÉ PRÊTE · VÉRIFICATION REQUISE" : "EN ATTENTE DE VOTRE CODE"}</span>
          <span className={styles.curseur} aria-hidden="true" />
        </div>
      </div>
      {erreur && <p className="notice warning" role="alert">{erreur}</p>}
      <p className={styles.noteSecurite}>
        Les autres comptes sont verrouillés après 3 échecs. Le compte propriétaire reste soumis à une limite temporaire anti-rafale.
      </p>
      <button className={styles.boutonAutoriser} type="submit" disabled={occupe || verrouille || phrase.length !== 8}>
        <span className={styles.boutonLed} aria-hidden="true" />
        {occupe ? "Vérification de l’accès…" : verrouille ? "Accès verrouillé" : "Vérifier le code et ouvrir MGS Center"}
        {!occupe && !verrouille && <span aria-hidden="true">↗</span>}
      </button>
      {verrouille && <a className="text-button" href="/connexion">Retour à la connexion</a>}
    </form>
  );
}
