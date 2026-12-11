"use client";

import { useState, type FormEvent } from "react";

import { Bouton, ChargementConsole } from "@/components/ui";

/**
 * Acces « Espace client » depuis la page de connexion de la console.
 *
 * Le formulaire appelle `POST /api/espace-client/connexion`, qui relaie
 * `POST /v1/auth/lien` en mode connexion avec un retour sur
 * `/connexion/termine`. Le message d'envoi s'affiche des que l'API
 * repond succes — adresse connue ou non, mgs repond de la meme facon —
 * pour ne pas transformer ce formulaire en annuaire des comptes client.
 * Seuls un fournisseur absent et une indisponibilite se distinguent,
 * comme sur le formulaire administrateur.
 */
export function ConnexionEspaceClient() {
  const [email, setEmail] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoye, setEnvoye] = useState(false);
  const [indisponible, setIndisponible] = useState(false);
  const [occupe, setOccupe] = useState(false);

  async function soumettre(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (occupe) return;
    setOccupe(true);
    setErreur(null);
    try {
      const reponse = await fetch("/api/espace-client/connexion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const corps = (await reponse.json().catch(() => null)) as
        | { ok?: boolean; envoye?: boolean; error?: string; code?: string }
        | null;
      if (!reponse.ok) {
        if (corps?.code === "FOURNISSEUR_EMAIL_ABSENT") {
          setIndisponible(true);
          return;
        }
        setErreur(corps?.error ?? "La connexion n’a pas abouti.");
        return;
      }
      if (corps?.envoye !== true && corps?.ok !== true) {
        throw new Error("Le service de connexion a renvoyé une réponse inattendue.");
      }
      setEnvoye(true);
    } catch {
      setErreur("Connexion impossible. Vérifiez votre internet et réessayez.");
    } finally {
      setOccupe(false);
    }
  }

  if (occupe) {
    return (
      <ChargementConsole
        variante="compact"
        titre="Connexion en cours"
        description="Envoi du lien de connexion à votre adresse…"
      />
    );
  }

  if (indisponible) {
    return (
      <div>
        <p className="notice warning" role="alert">
          Ce déploiement n’a pas encore de fournisseur d’e-mails : le lien de connexion ne
          peut pas être envoyé. Réessayez plus tard ou contactez l’équipe qui vous accompagne.
        </p>
        <Bouton
          variante="text"
          onClick={() => {
            setIndisponible(false);
            setErreur(null);
          }}>
          Réessayer avec une autre adresse
        </Bouton>
      </div>
    );
  }

  if (envoye) {
    return (
      <div>
        <p className="notice success" role="status">
          Si un compte existe pour <strong>{email}</strong>, un lien sécurisé vient de lui
          être envoyé. Ouvrez-le pour accéder à votre espace.
        </p>
        <Bouton
          variante="text"
          onClick={() => {
            setEnvoye(false);
            setErreur(null);
          }}>
          Utiliser une autre adresse
        </Bouton>
      </div>
    );
  }

  return (
    <form className="stack" onSubmit={(event) => void soumettre(event)}>
      <p className="muted">
        Vous avez un compte client MGS (créé sur FasoMode, Royal Shop ou la vitrine) ?
        Recevez un lien pour ouvrir votre espace ici, dans le centre de contrôle.
      </p>
      <label>
        Adresse e-mail
        <input
          type="email"
          name="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </label>
      {erreur ? (
        <p className="notice error" role="alert">{erreur}</p>
      ) : null}
      <button type="submit" disabled={occupe}>
        Recevoir mon lien d’espace client
      </button>
    </form>
  );
}
