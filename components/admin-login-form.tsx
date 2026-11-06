"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { ChargementConsole } from "@/components/ui/chargement-console";

import { AdminLoginSecurityForm } from "./admin-login-security-form";
import { CodeSegmente } from "./admin/code-segmente";

/** Codes courts produits par `/connexion/termine` vers des messages lisibles. */
const MESSAGES: Record<string, string> = {
  "lien-expire": "Ce lien a expiré ou a déjà été utilisé. Demande-en un nouveau.",
  "acces-refuse": "L’accès a été refusé pour ce lien.",
  "email-modifie": "L’adresse associée à ce lien a changé. Demande un nouveau lien.",
  "lien-invalide": "Ce lien n’est pas valide. Demande-en un nouveau.",
  "trop-de-tentatives": "Trop de tentatives. Patientez quelques instants avant de réessayer.",
  "echec-connexion": "La connexion n’a pas abouti. Demande un nouveau lien.",
  "compte-verrouille": "Ce compte est verrouillé. Un autre administrateur doit le débloquer avant toute nouvelle connexion.",
};

export function AdminLoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState(() => {
    if (typeof window === "undefined") return "";
    try {
      return window.localStorage.getItem("mgs:dernier-email") ?? "";
    } catch {
      return "";
    }
  });
  const [code, setCode] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoye, setEnvoye] = useState(false);
  const [phraseRequise, setPhraseRequise] = useState(false);
  const [codePersonnelAConfigurer, setCodePersonnelAConfigurer] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const [ouvertureCentre, setOuvertureCentre] = useState(false);

  useEffect(() => {
    try {
      if (email) window.localStorage.setItem("mgs:dernier-email", email);
    } catch {
      // idem
    }
  }, [email]);

  // Le lien renvoie vers `/connexion?erreur=…` quand il n'a pas pu être
  // utilisé. Sans cette lecture, la page se réafficherait sans rien dire.
  const codeErreur = useSearchParams().get("erreur");
  const erreurInitiale = codeErreur ? (MESSAGES[codeErreur] ?? MESSAGES["echec-connexion"]) : null;

  async function soumettre(evenement: React.FormEvent) {
    evenement.preventDefault();
    if (occupe) return;
    setOccupe(true);
    setErreur(null);

    try {
      const reponse = await fetch("/api/admin/connexion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const resultat = (await reponse.json().catch(() => null)) as { ok?: boolean; error?: string } | null;

      if (!reponse.ok) {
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

  async function verifierCode(codeAVerifier: string) {
    if (occupe) return;
    setOccupe(true);
    setErreur(null);
    try {
      const reponse = await fetch("/api/admin/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, token: codeAVerifier }),
      });
      const resultat = (await reponse.json().catch(() => null)) as
        | { error?: string; security_phrase_required?: boolean; security_phrase_configured?: boolean }
        | null;
      if (!reponse.ok) {
        setErreur(resultat?.error ?? "Le code n'a pas pu être vérifié.");
        return;
      }
      if (resultat?.security_phrase_required === true) {
        setCodePersonnelAConfigurer(resultat.security_phrase_configured !== true);
        setPhraseRequise(true);
      } else {
        setOuvertureCentre(true);
        router.replace("/");
      }
    } catch {
      setErreur("Vérification impossible. Vérifiez votre internet et réessayez.");
    } finally {
      setOccupe(false);
    }
  }

  if (ouvertureCentre) {
    return (
      <div className="auth-transition">
        <ChargementConsole
          variante="plein"
          titre="Code vérifié"
          description="Ouverture de votre centre de contrôle…"
          detail="MINDGRAPHIXSOLUTION"
        />
      </div>
    );
  }

  if (occupe) {
    return (
      <ChargementConsole
        variante="compact"
        titre={envoye ? "Vérification du code" : "Connexion en cours"}
        description={
          envoye
            ? "Le code à huit chiffres est contrôlé par le serveur sécurisé…"
            : "Envoi du lien et du code de connexion à votre adresse…"
        }
      />
    );
  }

  if (phraseRequise) {
    return (
      <AdminLoginSecurityForm
        setupRequired={codePersonnelAConfigurer}
        afficherMatrice={false}
        modeConnexion
        onSuccess={() => {
          setOuvertureCentre(true);
          router.replace("/");
          router.refresh();
        }}
      />
    );
  }

  if (envoye) {
    return (
      <div className="auth-login-step auth-login-step--email-code">
        <div className="auth-login-email-header">
          <span className="auth-login-email-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
              <path d="m4.5 7 7.5 6 7.5-6" />
            </svg>
          </span>
          <span className="auth-login-header-copy">
            <span className="auth-login-code-kicker">ÉTAPE 1 · E-MAIL</span>
            <strong className="auth-login-step-title">Vérifiez votre adresse</strong>
          </span>
          <span className="auth-login-step-progress" aria-label="Étape 1 sur 2">
            <i data-active="true" />
            <i />
          </span>
        </div>
        <p className="auth-login-message">
          Un lien et un code à 8 chiffres viennent de vous être envoyés par e-mail.
        </p>
        <form
          className="stack auth-login-code-form"
          onSubmit={(evenement) => {
            evenement.preventDefault();
            if (code.length === 8) void verifierCode(code);
          }}>
          <div className="auth-login-code-field">
            <span className="auth-login-code-count" aria-live="polite">
              {code.length}<span>/8</span>
            </span>
            <CodeSegmente
              variante="standard"
              legende="Code reçu par e-mail"
              label="Code à huit chiffres reçu par e-mail"
              valeur={code}
              onChange={(suivant) => {
                setCode(suivant);
                if (erreur) setErreur(null);
              }}
              numerique
              autoComplete="one-time-code"
              autoFocus
              desactive={occupe}
              onComplete={(complet) => {
                // Auto-soumission quand la derniere case se remplit : evite un
                // clic supplementaire sur un ecran de verification.
                if (!occupe) void verifierCode(complet);
              }}
            />
          </div>
          {erreur && <p className="notice warning" role="alert">{erreur}</p>}
          <button type="submit" disabled={occupe || code.length !== 8}>
            Vérifier le code
          </button>
        </form>
        <button
          type="button"
          className="text-button auth-login-restart"
          onClick={() => { setEnvoye(false); setCode(""); setErreur(null); }}>
          Renvoyer un lien ou utiliser une autre adresse
        </button>
      </div>
    );
  }

  return (
    <form className="stack auth-login-step auth-login-step--email" onSubmit={soumettre}>
      {erreurInitiale && <p className="notice" role="alert">{erreurInitiale}</p>}

      <label>
        Adresse e-mail
        <input
          type="email"
          name="email"
          autoComplete="email"
          required
          autoFocus
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </label>

      {erreur && <p className="notice" role="alert">{erreur}</p>}

      <button type="submit" disabled={occupe}>
        Recevoir mon lien de connexion
      </button>
    </form>
  );
}