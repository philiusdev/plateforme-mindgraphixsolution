"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

// Imports directs, pas le barrel `components/ui` : la connexion ne charge
// que le bouton et l'etat de chargement, pas toutes les briques de la console.
import { Bouton } from "@/components/ui/bouton";
import { ChargementConsole } from "@/components/ui/chargement-console";

/** Codes courts produits par `/connexion/termine` vers des messages lisibles. */
const MESSAGES: Record<string, string> = {
  "lien-expire": "Ce lien a expiré ou a déjà été utilisé. Demande-en un nouveau.",
  "acces-refuse": "L’accès a été refusé pour ce lien.",
  "email-modifie": "L’adresse associée à ce lien a changé. Demande un nouveau lien.",
  "lien-invalide": "Ce lien n’est pas valide. Demande-en un nouveau.",
  "trop-de-tentatives": "Trop de tentatives. Patientez quelques instants avant de réessayer.",
  "echec-connexion": "La connexion n’a pas abouti. Demande un nouveau lien.",
  "compte-verrouille": "Ce compte est verrouillé après trois codes personnels incorrects. Un autre administrateur doit le débloquer pour confirmer les actions sensibles.",
  "second-facteur-requis": "Le code de vérification doit encore être saisi pour ouvrir la session. Demande un nouveau lien pour terminer la connexion.",
  "session-expiree": "Votre session a expiré. Demande un nouveau lien pour vous reconnecter.",
  "service-indisponible": "Le service de connexion est momentanément indisponible. Réessayez dans quelques instants.",
};

export function AdminLoginForm() {
  const [email, setEmail] = useState(() => {
    if (typeof window === "undefined") return "";
    try {
      return window.localStorage.getItem("mgs:dernier-email") ?? "";
    } catch {
      return "";
    }
  });
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoye, setEnvoye] = useState(false);
  const [indisponible, setIndisponible] = useState(false);
  const [occupe, setOccupe] = useState(false);

  useEffect(() => {
    try {
      if (email) window.localStorage.setItem("mgs:dernier-email", email);
    } catch {
      // idem
    }
  }, [email]);

  // Le lien renvoie vers `/connexion?erreur=…` quand il n'a pas pu être
  // utilisé. Sans cette lecture, la page se réafficherait sans rien dire.
  // L'erreur d'arrivee vit dans un seul etat : elle s'efface a la frappe et
  // a la soumission, sans jamais doubler l'erreur locale de la tentative.
  const codeErreur = useSearchParams().get("erreur");
  const [erreurArrivee, setErreurArrivee] = useState<string | null>(() =>
    codeErreur ? (MESSAGES[codeErreur] ?? MESSAGES["echec-connexion"]) : null,
  );

  function effacerErreurArrivee() {
    setErreurArrivee(null);
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has("erreur")) return;
    url.searchParams.delete("erreur");
    window.history.replaceState(null, "", url.toString());
  }

  // Focus initial seulement au pointeur fin (souris/trackpad) : sur mobile,
  // l'autoFocus leve le clavier et masque la carte des le chargement.
  const champEmail = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) champEmail.current?.focus();
  }, []);

  async function soumettre(evenement: React.FormEvent) {
    evenement.preventDefault();
    if (occupe) return;
    const adresse = email.trim();
    // Validation maison (le formulaire est en noValidate) : message en
    // français lie au champ plutot que la bulle native du navigateur.
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adresse)) {
      setErreur("Adresse e-mail invalide : vérifiez qu'elle contient un « @ » et un domaine (ex. nom@exemple.com).");
      champEmail.current?.focus();
      return;
    }
    setOccupe(true);
    setErreur(null);
    effacerErreurArrivee();

    try {
      const reponse = await fetch("/api/admin/connexion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: adresse }),
      });
      const resultat = (await reponse.json().catch(() => null)) as
        | { ok?: boolean; error?: string; code?: string }
        | null;

      if (!reponse.ok) {
        if (resultat?.code === "FOURNISSEUR_EMAIL_ABSENT") {
          setIndisponible(true);
          return;
        }
        // 429 : le message de GoTrue est déjà clair (« laissez passer N
        // secondes »), on l'affiche tel quel plutôt qu'un échec générique.
        setErreur(resultat?.error ?? "La connexion n'a pas abouti.");
        return;
      }
      if (resultat?.ok !== true) {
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
      <div className="auth-login-step auth-login-step--email-link">
        <div className="auth-login-email-header">
          <span className="auth-login-email-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
              <path d="m4.5 7 7.5 6 7.5-6" />
            </svg>
          </span>
          <span className="auth-login-header-copy">
            <span className="auth-login-code-kicker">ÉTAPE 1 · E-MAIL</span>
            <strong className="auth-login-step-title">Service momentanément indisponible</strong>
          </span>
        </div>
        <p className="auth-login-message" role="alert">
          Le service est momentanément indisponible : le lien de connexion ne peut pas être
          envoyé pour le moment. Réessayez dans quelques instants.
        </p>
        <Bouton
          variante="text"
          className="auth-login-restart"
          onClick={() => { setIndisponible(false); setErreur(null); }}>
          Réessayer ou utiliser une autre adresse
        </Bouton>
      </div>
    );
  }

  if (envoye) {
    return (
      <div className="auth-login-step auth-login-step--email-link auth-login-step--envoye">
        <div className="auth-login-email-header">
          <span className="auth-login-email-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
              <path d="m4.5 7 7.5 6 7.5-6" />
            </svg>
          </span>
          <span className="auth-login-header-copy">
            <span className="auth-login-code-kicker">ÉTAPE 1 · E-MAIL</span>
            <strong className="auth-login-step-title">Vérifiez votre messagerie</strong>
          </span>
          <span className="auth-login-step-progress" aria-label="Étape 1 sur 2">
            <i data-active="true" />
            <i />
          </span>
        </div>
        <p className="auth-login-message" role="status">
          Si cette adresse est autorisée, un lien vient d’être envoyé. Ouvrez-le pour continuer;
          vous saisirez ensuite le code de vérification.
        </p>
        {erreur && <p className="notice warning" role="alert">{erreur}</p>}
        <Bouton
          variante="text"
          className="auth-login-restart"
          onClick={() => { setEnvoye(false); setErreur(null); }}>
          Renvoyer le lien ou utiliser une autre adresse
        </Bouton>
      </div>
    );
  }

  return (
    <form className="stack auth-login-step auth-login-step--email" onSubmit={soumettre} noValidate>
      {erreurArrivee && <p className="notice error" role="alert">{erreurArrivee}</p>}

      <label>
        Adresse e-mail
        <input
          ref={champEmail}
          type="email"
          name="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            if (erreurArrivee) effacerErreurArrivee();
          }}
        />
      </label>

      {erreur && <p className="notice error" role="alert">{erreur}</p>}

      <button type="submit" disabled={occupe}>
        Recevoir mon lien de connexion
      </button>
    </form>
  );
}