"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

/** Codes courts produits par `/connexion/termine` vers des messages lisibles. */
const MESSAGES: Record<string, string> = {
  "lien-expire": "Ce lien a expiré ou a déjà été utilisé. Demande-en un nouveau.",
  "acces-refuse": "L’accès a été refusé pour ce lien.",
  "email-modifie": "L’adresse associée à ce lien a changé. Demande un nouveau lien.",
  "lien-invalide": "Ce lien n’est pas valide. Demande-en un nouveau.",
  "trop-de-tentatives": "Trop de tentatives. Patientez quelques instants avant de réessayer.",
  "echec-connexion": "La connexion n’a pas abouti. Demande un nouveau lien.",
};

type Mode = "lien" | "mot-de-passe";

export function AdminLoginForm() {
  const [mode, setMode] = useState<Mode>("lien");
  const [email, setEmail] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoye, setEnvoye] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const router = useRouter();

  // Le lien renvoie vers `/connexion?erreur=…` quand il n'a pas pu etre
  // utilise. Sans cette lecture, la page se reafficherait sans rien dire, et le
  // clic semblerait encore sans effet.
  const codeErreur = useSearchParams().get("erreur");
  const erreurInitiale = codeErreur ? (MESSAGES[codeErreur] ?? MESSAGES["echec-connexion"]) : null;

  async function soumettre(evenement: React.FormEvent) {
    evenement.preventDefault();
    if (occupe) return;
    setOccupe(true);
    setErreur(null);

    try {
      const parMotDePasse = mode === "mot-de-passe";
      const reponse = await fetch(
        parMotDePasse ? "/api/admin/connexion/mot-de-passe" : "/api/admin/connexion",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            parMotDePasse ? { email, password: motDePasse } : { email },
          ),
        },
      );
      const resultat = (await reponse.json().catch(() => null)) as { error?: string } | null;

      if (!reponse.ok) {
        // 429 : le message de GoTrue est déjà clair (« laissez passer N
        // secondes »), on l'affiche tel quel plutôt qu'un échec générique.
        setErreur(resultat?.error ?? "La connexion n'a pas abouti.");
        return;
      }

      if (parMotDePasse) {
        // La session est posee en cookie par la route, et la racine se lit
        // cote serveur : il faut donc refaire relire cette page pour que la
        // garde voicla session. `replace` puis `refresh` : le premier va a la
        // racine, le second vide le cache de routage pour que la garde ne
        // republie pas le rendu d'avant la connexion, qui la renverrait ici.
        router.replace("/");
        router.refresh();
        return;
      }

      setEnvoye(true);
    } catch {
      setErreur("Connexion impossible. Vérifiez votre internet et réessayez.");
    } finally {
      setOccupe(false);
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

      {mode === "mot-de-passe" ? (
        <label>
          Mot de passe
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            required
            value={motDePasse}
            onChange={(event) => setMotDePasse(event.target.value)}
          />
        </label>
      ) : null}

      {erreur && <p className="notice" role="alert">{erreur}</p>}

      <button type="submit" disabled={occupe}>
        {occupe
          ? "Envoi…"
          : mode === "mot-de-passe"
            ? "Se connecter"
            : "Recevoir mon lien de connexion"}
      </button>

      {/*
        Le repli n'est pas propose par defaut : le lien reste le chemin le plus
        sur, et une personne qui a perdu son mot de passe ne doit pas decouvrir
        l'ecran en echouant. Il est donc deroulable, et n'est propose qu'a
        ceux qui l'ouvrent volontairement.
      */}
      {mode === "lien" ? (
        <p className="muted" style={{ marginBottom: 0 }}>
          Connexion par e-mail uniquement : vous recevez un code OTP ou un lien à usage unique par e-mail.{" "}
          <button
            type="button"
            className="ui-lien"
            onClick={() => {
              setMode("mot-de-passe");
              setErreur(null);
            }}
          >
            Utiliser un mot de passe
          </button>
        </p>
      ) : (
        <p className="muted" style={{ marginBottom: 0 }}>
          Connexion par e-mail disponible.{" "}
          <button
            type="button"
            className="ui-lien"
            onClick={() => {
              setMode("lien");
              setErreur(null);
              setMotDePasse("");
            }}
          >
            Recevoir un lien ou un OTP par e-mail
          </button>
        </p>
      )}
    </form>
  );
}