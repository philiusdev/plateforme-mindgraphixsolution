"use client";

import { createBrowserClient } from "@supabase/ssr";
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

export function AdminLoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoye, setEnvoye] = useState(false);
  const [occupe, setOccupe] = useState(false);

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
      const resultat = (await reponse.json().catch(() => null)) as { ok?: boolean; error?: string; delivery?: string } | null;

      if (!reponse.ok) {
        // 429 : le message de GoTrue est déjà clair (« laissez passer N
        // secondes »), on l'affiche tel quel plutôt qu'un échec générique.
        setErreur(resultat?.error ?? "La connexion n'a pas abouti.");
        return;
      }
      if (resultat?.ok !== true) {
        throw new Error("Le service de connexion a renvoyé une réponse inattendue.");
      }

      if (resultat?.delivery === "supabase_auth_smtp") {
        const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
        const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
        if (!url || !key) throw new Error("La connexion n’est pas configurée sur ce déploiement.");
        const supabase = createBrowserClient(url, key);
        const { error } = await supabase.auth.signInWithOtp({
          email: email.trim().toLowerCase(),
          options: {
            shouldCreateUser: false,
            emailRedirectTo: "https://plateforme-mindgraphixsolution.vercel.app/connexion/termine",
          },
        });
        if (error) throw error;
      } else if (resultat?.delivery !== undefined) {
        throw new Error("Le service de connexion a renvoyé une réponse inattendue.");
      }
      setEnvoye(true);
    } catch {
      setErreur("Connexion impossible. Vérifiez votre internet et réessayez.");
    } finally {
      setOccupe(false);
    }
  }

  async function verifierCode(evenement: React.FormEvent) {
    evenement.preventDefault();
    if (occupe) return;
    setOccupe(true);
    setErreur(null);
    try {
      const reponse = await fetch("/api/admin/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, token: code }),
      });
      const resultat = (await reponse.json().catch(() => null)) as { error?: string } | null;
      if (!reponse.ok) {
        setErreur(resultat?.error ?? "Le code n'a pas pu être vérifié.");
        return;
      }
      router.replace("/");
    } catch {
      setErreur("Vérification impossible. Vérifiez votre internet et réessayez.");
    } finally {
      setOccupe(false);
    }
  }

  if (envoye) {
    return (
      <div className="stack">
        <p style={{ margin: 0 }}>
          Un lien et un code de connexion à 8 chiffres viennent d’être envoyés à {email}. Ouvrez le lien dans ce navigateur ou saisissez le code ci-dessous.
        </p>
        <form className="stack" onSubmit={verifierCode}>
          <label>
            Code reçu par e-mail
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{8}"
              maxLength={8}
              required
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 8))}
            />
          </label>
          {erreur && <p className="notice" role="alert">{erreur}</p>}
          <button type="submit" disabled={occupe || code.length !== 8}>
            {occupe ? "Vérification…" : "Vérifier le code"}
          </button>
        </form>
        <button type="button" className="text-button" onClick={() => { setEnvoye(false); setCode(""); setErreur(null); }}>
          Renvoyer un lien ou utiliser une autre adresse
        </button>
        <p className="muted" style={{ marginBottom: 0 }}>
          Le lien et le code sont à usage unique. Seules les adresses inscrites dans le registre MGS peuvent se connecter.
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
          autoComplete="email"
          required
          autoFocus
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </label>

      {erreur && <p className="notice" role="alert">{erreur}</p>}

      <button type="submit" disabled={occupe}>
        {occupe ? "Envoi…" : "Recevoir mon lien de connexion"}
      </button>

      <p className="muted" style={{ marginBottom: 0 }}>
        Accès réservé aux adresses inscrites dans le registre des administrateurs.
        Aucun compte n’est créé pendant la connexion.
      </p>
    </form>
  );
}