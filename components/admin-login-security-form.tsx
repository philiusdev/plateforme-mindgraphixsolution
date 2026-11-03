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
    <form className="stack" onSubmit={verifier}>
      <p className="muted">
        La vérification par e-mail est réussie. Saisissez maintenant votre code personnel
        ou le code maître du propriétaire pour ouvrir la console.
      </p>
      <div className={styles.ecranSecurite}>
        <div className={styles.ecranEntete}>
          <span>MGS · AUTHORIZATION TERMINAL</span>
          <span>{phrase.length}/8</span>
          <button
            type="button"
            className={styles.boutonTerminal}
            aria-pressed={visible}
            onClick={() => setVisible((value) => !value)}>
            {visible ? "Masquer" : "Afficher"}
          </button>
        </div>
        <div className={styles.ecranCases}>
          {Array.from({ length: 8 }, (_, index) => (
            <span key={index} aria-hidden="true">
              {phrase[index] ? visible ? phrase[index] : "•" : "·"}
            </span>
          ))}
          <input
            className={styles.saisieTerminal}
            type="password"
            inputMode="text"
            pattern="[\x21-\x7e]{8}"
            autoComplete="off"
            maxLength={8}
            aria-label="Code de sécurité, 8 caractères"
            aria-describedby="login-security-status"
            required
            disabled={verrouille}
            autoFocus
            value={phrase}
            onChange={(event) => setPhrase(event.target.value.replace(/[^\x21-\x7e]/g, "").slice(0, 8))}
          />
        </div>
        <div className={styles.ecranPied} id="login-security-status" aria-live="polite">
          <span className={styles.indicateurSecurite} />
          {phrase.length === 8 ? "CLÉ PRÊTE · VÉRIFICATION REQUISE" : "SAISIE SÉCURISÉE EN COURS"}
        </div>
      </div>
      {erreur && <p className="notice warning" role="alert">{erreur}</p>}
      <p className="muted">
        Trois codes incorrects verrouillent le compte. Un autre administrateur devra le débloquer.
      </p>
      <button type="submit" disabled={occupe || verrouille || phrase.length !== 8}>
        {occupe ? "Vérification…" : "Vérifier et ouvrir la console"}
      </button>
      {verrouille && <a className="text-button" href="/connexion">Revenir à la connexion</a>}
    </form>
  );
}
