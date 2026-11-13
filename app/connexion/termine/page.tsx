"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

import { AdminLoginSecurityForm } from "@/components/admin-login-security-form";
import { ChargementConsole } from "@/components/ui/chargement-console";

/**
 * Point d'arrivee du lien de connexion administrateur.
 *
 * Supabase PKCE renvoie un code dans la query string. Les anciens liens peuvent
 * encore porter leurs jetons dans le fragment : les deux formes sont echangees
 * sur le serveur via `/api/admin/session`, qui pose les cookies de session.
 *
 * Les messages de Supabase sont traduits en identifiants courts : rien de ce que
 * renvoie le fournisseur n'est affiche tel quel.
 */
export default function Page() {
  const [message, setMessage] = useState("Ouverture de l’espace administrateur…");
  const [erreur, setErreur] = useState(false);
  const [phraseRequise, setPhraseRequise] = useState(false);
  const [codePersonnelAConfigurer, setCodePersonnelAConfigurer] = useState(false);
  const parti = useRef(false);

  useEffect(() => {
    // En developpement React rejoue les effets. Le lien est a usage unique : sans
    // ce verrou, la seconde execution poserait la session puis echouerait, et
    // l'utilisateur resterait bloque sur cette page.
    if (parti.current) return;
    parti.current = true;

    const query = new URLSearchParams(window.location.search);
    const code = query.get("code");
    const tokenHash = query.get("token_hash");
    const tokenType = query.get("type");
    const queryError = query.get("error_code") ?? query.get("error_description") ?? query.get("error");
    if (queryError) {
      nettoyerAdresse();
      window.location.replace(`/connexion?erreur=${traduire(queryError)}`);
      return;
    }

    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));

    const erreur = hash.get("error_code") ?? hash.get("error_description") ?? hash.get("error");
    if (erreur) {
      effacerLeFragment();
      window.location.replace(`/connexion?erreur=${traduire(erreur)}`);
      return;
    }

    if (code || (tokenHash && tokenType === "magiclink")) {
      nettoyerAdresse();
      fetch("/api/admin/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(code ? { code } : { token_hash: tokenHash, type: tokenType }),
      })
        .then(async (reponse) => {
          const corps = await reponse.json().catch(() => null) as
            | { error?: unknown; security_phrase_required?: boolean; security_phrase_configured?: boolean }
            | null;
          if (!reponse.ok) {
            throw new Error(
              typeof corps?.error === "string" && corps.error.trim()
                ? corps.error
                : "Ce lien a expiré ou a déjà été utilisé. Demandez-en un nouveau.",
            );
          }
          if (corps?.security_phrase_required === true) {
            setCodePersonnelAConfigurer(corps.security_phrase_configured !== true);
            setPhraseRequise(true);
            return;
          }
          window.location.replace("/");
        })
        .catch((cause: unknown) => {
          setErreur(true);
          setMessage(
            cause instanceof Error && cause.message
              ? cause.message
              : "La connexion n’a pas pu être vérifiée. Vérifiez votre connexion puis demandez un nouveau lien.",
          );
        });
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
        const corps = await reponse.json().catch(() => null) as
          | { error?: unknown; security_phrase_required?: boolean; security_phrase_configured?: boolean }
          | null;
        if (!reponse.ok) {
          throw new Error(
            typeof corps?.error === "string"
              ? corps.error
              : "Ce lien a expiré ou a déjà été utilisé. Demandez-en un nouveau.",
          );
        }
        if (corps?.security_phrase_required === true) {
          setCodePersonnelAConfigurer(corps.security_phrase_configured !== true);
          setPhraseRequise(true);
          return;
        }
        // Le fragment portait des jetons de session : ils ne doivent pas rester
        // dans l'historique ni revenir au bouton « précédent ».
        window.location.replace("/");
      })
      .catch(() => {
        setErreur(true);
        setMessage("Ce lien n’a pas pu être utilisé. Demande-en un nouveau.");
      });
  }, []);

  if (phraseRequise) {
    return (
      <main className="auth-shell auth-shell--security" id="contenu">
        <div className="auth-cadre">
          <p className="auth-marque">
            <Image src="/images/logo-mark.png" alt="" width={36} height={39} priority />
            <span>MindGraphixSolution</span>
          </p>
          <section className="auth-card">
            <h1>Vérification finale</h1>
            <AdminLoginSecurityForm
              setupRequired={codePersonnelAConfigurer}
              modeConnexion
              onSuccess={() => window.location.replace("/")}
            />
          </section>
        </div>
      </main>
    );
  }

  return (
    <main className="auth-shell" id="contenu">
      <div className="auth-cadre">
        <p className="auth-marque">
          {/* Le meme fichier que la vitrine : le logo n'est pas redessine pour la console. */}
          <Image src="/images/logo-mark.png" alt="" width={36} height={39} priority />
          <span>MindGraphixSolution</span>
        </p>
        <section className="auth-card">
          {erreur ? (
            <>
              <h1>Connexion impossible</h1>
              <p className="notice error" role="alert">{message}</p>
            </>
          ) : (
            <>
              <h1>Ouverture de l’espace</h1>
              <ChargementConsole
                variante="ligne"
                titre="Connexion sécurisée"
                description={message}
              />
            </>
          )}
          <div className="actions">
            <a className="button-secondary" href="/connexion">Revenir à la connexion</a>
          </div>
        </section>
      </div>
    </main>
  );
}

/** Retire code PKCE et jetons de l'adresse avant tout appel réseau. */
function nettoyerAdresse() {
  window.history.replaceState(null, "", window.location.pathname);
}

/** Retire le fragment historique sans recharger la page. */
function effacerLeFragment() {
  nettoyerAdresse();
}

/** Codes de GoTrue vers identifiants courts, repris par la page de connexion. */
function traduire(source: string): string {
  const texte = source.toLowerCase();
  if (texte.includes("expired")) return "lien-expire";
  if (texte.includes("access_denied")) return "acces-refuse";
  if (texte.includes("email") && texte.includes("change")) return "email-modifie";
  if (texte.includes("invalid")) return "lien-invalide";
  if (texte.includes("rate")) return "trop-de-tentatives";
  return "echec-connexion";
}
