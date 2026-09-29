"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Point d'arrivee du lien de connexion administrateur.
 *
 * Le lien ramene ici avec les jetons dans le fragment — la partie de l'URL apres
 * le `#`, que le navigateur n'envoie jamais au serveur. Ce composant est le seul
 * endroit de la plateforme qui la lit. Il confie les jetons a
 * `/api/admin/session`, qui les pose en cookies, puis renvoie vers la racine ou
 * la garde serveur reconnaitra la session.
 *
 * Les messages de Supabase sont traduits en identifiants courts : rien de ce que
 * renvoie le fournisseur n'est affiche tel quel.
 */
export default function Page() {
  const [message, setMessage] = useState("Ouverture de l’espace administrateur…");
  const parti = useRef(false);

  useEffect(() => {
    // En developpement React rejoue les effets. Le lien est a usage unique : sans
    // ce verrou, la seconde execution poserait la session puis echouerait, et
    // l'utilisateur resterait bloque sur cette page.
    if (parti.current) return;
    parti.current = true;

    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));

    const erreur = hash.get("error_code") ?? hash.get("error_description") ?? hash.get("error");
    if (erreur) {
      effacerLeFragment();
      window.location.replace(`/connexion?erreur=${traduire(erreur)}`);
      return;
    }

    const accessToken = hash.get("access_token");
    const refreshToken = hash.get("refresh_token");

    // Fragment vide : lien deja utilise. Le jeton est a usage unique et ne
    // revient pas. Meme traitement qu'une erreur.
    if (!accessToken || !refreshToken) {
      effacerLeFragment();
      window.location.replace("/connexion?erreur=lien-expire");
      return;
    }

    // Les jetons quittent la barre d'adresse avant tout le reste : s'ils sont
    // copies ou captures a cet instant, ils ne le sont plus.
    effacerLeFragment();

    fetch("/api/admin/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ access_token: accessToken, refresh_token: refreshToken }),
    })
      .then(async (reponse) => {
        if (!reponse.ok) throw new Error();
        // `replace` et non `push` : le fragment portait les jetons, il ne doit
        // ni rester dans l'historique, ni revenir au bouton « precedent ».
        window.location.replace("/");
      })
      .catch(() => {
        setMessage("Ce lien n’a pas pu être utilisé. Demande-en un nouveau.");
      });
  }, []);

  return (
    <main className="auth-shell">
      <section className="auth-card">
        <h1>Espace administrateur</h1>
        <p className="muted" role="status">
          {message}
        </p>
        <a href="/connexion">Revenir à la connexion</a>
      </section>
    </main>
  );
}

/** Retire le fragment de l'adresse sans recharger la page. */
function effacerLeFragment() {
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
}

/** Codes de GoTrue vers identifiants courts, repris par la page de connexion. */
function traduire(source: string): string {
  const texte = decodeURIComponent(source).toLowerCase();
  if (texte.includes("expired")) return "lien-expire";
  if (texte.includes("access_denied")) return "acces-refuse";
  if (texte.includes("email") && texte.includes("change")) return "email-modifie";
  if (texte.includes("invalid")) return "lien-invalide";
  if (texte.includes("rate")) return "trop-de-tentatives";
  return "echec-connexion";
}
