"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { getBrowserSupabaseClient } from "@/lib/supabase/client";

export function AdminLoginForm() {
  const router = useRouter();
  const supabase = getBrowserSupabaseClient();
  const [email, setEmail] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
  const [erreur, setErreur] = useState<string | null>(
    supabase ? null : "La connexion administrateur n’est pas configurée sur ce déploiement.",
  );
  const [occupé, setOccupé] = useState(false);

  async function soumettre(evenement: React.FormEvent) {
    evenement.preventDefault();
    if (!supabase) return;
    setOccupé(true);
    setErreur(null);

    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password: motDePasse,
    });

    if (error) {
      // Message volontairement identique quelle que soit la cause : ne pas
      // révéler si l’adresse existe ou si c’est le mot de passe qui est faux.
      setErreur("Identifiants incorrects.");
      setOccupé(false);
      return;
    }

    router.replace("/");
    router.refresh();
  }

  return (
    <form className="stack" onSubmit={soumettre}>
      <label>
        Adresse e-mail
        <input
          type="email"
          name="email"
          autoComplete="username"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </label>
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
      {erreur && <p className="notice" role="alert">{erreur}</p>}
      <button type="submit" disabled={occupé || !supabase}>
        {occupé ? "Connexion…" : "Se connecter"}
      </button>
    </form>
  );
}
