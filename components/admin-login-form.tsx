"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";

/** Codes courts produits par `/connexion/termine` vers des messages lisibles. */
const MESSAGES: Record<string, string> = {
  "lien-expire": "Ce lien a expiré ou a déjà été utilisé. Demande-en un nouveau.",
  "acces-refuse": "L’accès a été refusé pour ce lien.",
  "email-modifie": "L’adresse associée à ce lien a changé. Demande un nouveau lien.",
  "lien-invalide": "Ce lien n’est pas valide. Demande-en un nouveau.",
  "trop-de-tentatives": "Trop de tentatives. Patientez quelques instants avant de réessayer.",
  "echec-connexion": "La connexion n’a pas abouti. Demande un nouveau lien.",
};

export function AdminLoginForm() {
  const [email, setEmail] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoye, setEnvoye] = useState(false);
  const [occupé, setOccupé] = useState(false);

  // Le lien renvoie vers `/connexion?erreur=…` quand il n'a pas pu etre
  // utilise. Sans cette lecture, la page se réafficherait sans rien dire, et le
  // clic semblerait encore sans effet.
  const codeErreur = useSearchParams().get("erreur");
  const erreurInitiale = codeErreur ? (MESSAGES[codeErreur] ?? MESSAGES["echec-connexion"]) : null;

  async function soumettre(evenement: React.FormEvent) {
    evenement.preventDefault();
    if (occupé) return;
    setOccupé(true);
    setErreur(null);

    try {
      const reponse = await fetch("/api/admin/connexion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const resultat = await reponse.json().catch(() => null) as { error?: string } | null;

      if (!reponse.ok) {
        // 429 : le message de GoTrue est déjà clair (« laissez passer N
        // secondes »), on l'affiche tel quel plutôt qu'un échec générique.
        setErreur(resultat?.error ?? "Le lien n’a pas pu être envoyé.");
        return;
      }
      setEnvoye(true);
    } catch {
      setErreur("Connexion impossible. Vérifiez votre internet et réessayez.");
    } finally {
      setOccupé(false);
    }
  }

  if (envoye) {
    return (
      <div className="notice">
        <p style={{ margin: 0 }}>
          Si cette adresse est celle d’un administrateur MGS, un lien de connexion vient d’être envoyé.
          Ouvrez-le dans ce navigateur pour accéder au tableau de bord.
        </p>
        <p className="muted" style={{ marginBottom: 0 }}>
          Le lien est à usage unique et expire rapidement. Rien ne s’est affiché si l’adresse n’est pas
          enregistrée : c’est volontairement identique, pour ne pas révéler quels administrateurs existent.
        </p>
      </div>
    );
  }

  return (
    <form className="stack" onSubmit={soumettre}>
      {erreurInitiale && <p className="notice" role="alert">{erreurInitiale}</p>}
      <label>
        Adresse e-mail
        <input
          type="email"
          name="email"
          autoComplete="username"
          required
          autoFocus
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </label>
      {erreur && <p className="notice" role="alert">{erreur}</p>}
      <button type="submit" disabled={occupé}>
        {occupé ? "Envoi…" : "Recevoir mon lien de connexion"}
      </button>
      <p className="muted" style={{ marginBottom: 0 }}>
        Aucun mot de passe à retenir : vous recevez un lien à usage unique qui expire en quelques minutes.
      </p>
    </form>
  );
}
