"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

import { AdminLoginTotp } from "@/components/admin-login-totp";
import { raisonDepuisErreur } from "@/components/admin/raison-erreur";
import { ChargementConsole } from "@/components/ui/chargement-console";
import {
  URL_ESPACE_CLIENT_VITRINE,
  aiguillageDepuisMe,
  analyserMe,
} from "@/lib/classification-session";

/**
 * Point d'arrivee des liens de connexion administrateur.
 *
 * `mgs-vps` envoie un lien vers cette page avec un jeton a usage unique dans
 * la query string. Le jeton est retire de l'adresse avant tout appel reseau,
 * puis echange cote serveur par `/api/connexion/session` : c'est la
 * console qui parle a l'API, pas le navigateur. La session et le challenge
 * TOTP restent donc des cookies de premiere partie, sur l'origine de la
 * console.
 *
 * L'echange ne classe pas encore : il ouvre la session, relit `/v1/me` et
 * rend l'aiguillage. Si l'aiguillage dit « plateforme », la classification
 * historique `/api/admin/session` (sans jeton, session deja ouverte) decide
 * ensuite — session ouverte, challenge TOTP ou enrolement. Sinon, le membre
 * est redirige vers l'espace client de la vitrine, seul lieu de l'espace
 * client. Cet ordre evite d'appeler `/v1/admin/session` pour un membre :
 * sur le contrat actuel, cet endpoint supprime la session d'un compte
 * hors registre.
 */

type Etape = "echange" | "challenge" | "enrolement" | "erreur";

type Administrateur = { email?: unknown; role?: unknown } | null;

type CorpsSession = {
  ok?: unknown;
  administrateur?: Administrateur;
  requires_totp?: unknown;
  requires_enrollment?: unknown;
  error?: unknown;
};

function messageErreur(corps: CorpsSession | null, fallback: string): string {
  if (corps && typeof corps === "object") {
    if (typeof corps.error === "string" && corps.error.trim()) return corps.error;
    if (corps.error && typeof corps.error === "object") {
      const message = (corps.error as { message?: unknown }).message;
      if (typeof message === "string" && message.trim()) return message;
    }
  }
  return fallback;
}

export default function Page() {
  const [etape, setEtape] = useState<Etape>("echange");
  const [message, setMessage] = useState("Ouverture de votre espace…");
  const [administrateur, setAdministrateur] = useState<Administrateur>(null);
  const parti = useRef(false);

  useEffect(() => {
    // En developpement React rejoue les effets. Le jeton est a usage unique :
    // sans ce verrou, la seconde execution echouerait et l'utilisateur
    // resterait bloque sur cette page.
    if (parti.current) return;
    parti.current = true;

    const query = new URLSearchParams(window.location.search);
    const token = query.get("token");
    const erreur = query.get("error") ?? query.get("error_description");

    // Le jeton quitte la barre d'adresse avant tout appel reseau : il ne doit
    // ni rester dans l'historique ni partir dans un en-tete Referer.
    window.history.replaceState(null, "", window.location.pathname);

    if (erreur) {
      window.location.replace(`/connexion?erreur=${traduire(erreur)}`);
      return;
    }

    if (!token) {
      window.location.replace("/connexion?erreur=lien-expire");
      return;
    }

    fetch("/api/connexion/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (reponse) => {
        const corps = (await reponse.json().catch(() => null)) as
          | (CorpsSession & { me?: unknown; aiguillage?: unknown })
          | null;
        if (!reponse.ok) {
          throw new Error(
            messageErreur(corps, "Ce lien a expiré ou a déjà été utilisé. Demandez-en un nouveau."),
          );
        }
        if (corps?.ok !== true) {
          throw new Error("La session n’a pas pu être vérifiée.");
        }

        const aiguillage =
          corps.aiguillage === "plateforme" || corps.aiguillage === "membre"
            ? corps.aiguillage
            : aiguillageDepuisMe(analyserMe(corps.me));
        if (aiguillage === "anonyme") {
          throw new Error("La session n’a pas pu être vérifiée.");
        }
        if (aiguillage === "membre") {
          // L'espace client se vit sur la vitrine, jamais dans la console.
          window.location.replace(URL_ESPACE_CLIENT_VITRINE);
          return;
        }

        // Administrateur plateforme : classification historique, sur la
        // session deja ouverte par l'echange ci-dessus (aucun jeton a
        // rejouer, il est a usage unique et vient d'etre consomme).
        const reponseAdmin = await fetch("/api/admin/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        const corpsAdmin = (await reponseAdmin.json().catch(() => null)) as CorpsSession | null;
        if (!reponseAdmin.ok) {
          throw new Error(
            messageErreur(corpsAdmin, "La session d’administration n’a pas pu être vérifiée."),
          );
        }
        if (corpsAdmin?.ok !== true) {
          throw new Error("La session d’administration n’a pas pu être vérifiée.");
        }

        setAdministrateur(corpsAdmin.administrateur ?? null);
        if (corpsAdmin.requires_enrollment === true) {
          setEtape("enrolement");
          return;
        }
        if (corpsAdmin.requires_totp === true) {
          setEtape("challenge");
          return;
        }
        window.location.replace("/");
      })
      .catch((cause: unknown) => {
        setEtape("erreur");
        setMessage(
          raisonDepuisErreur(cause, "La connexion n’a pas pu être vérifiée. Vérifiez votre connexion puis demandez un nouveau lien."),
        );
      });
  }, []);

  if (etape === "challenge" || etape === "enrolement") {
    return (
      <main className="auth-shell auth-shell--security" id="contenu">
        <div className="auth-cadre">
          <p className="auth-marque">
            <Image src="/images/logo-mark.png" alt="" width={36} height={39} priority />
            <span>Mind Graphix Solution</span>
          </p>
          <section className="auth-card">
            <h1>{etape === "enrolement" ? "Activez la vérification en deux étapes" : "Vérification finale"}</h1>
            <AdminLoginTotp
              mode={etape === "challenge" ? "challenge" : "enrollment"}
              administrateur={administrateur}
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
          <span>Mind Graphix Solution</span>
        </p>
        <section className="auth-card">
          {etape === "erreur" ? (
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

/** Codes renvoyes par Better Auth vers les identifiants courts de `/connexion`. */
function traduire(source: string): string {
  const texte = source.toLowerCase();
  if (texte.includes("expired")) return "lien-expire";
  if (texte.includes("access_denied")) return "acces-refuse";
  if (texte.includes("email") && texte.includes("change")) return "email-modifie";
  if (texte.includes("invalid")) return "lien-invalide";
  if (texte.includes("rate")) return "trop-de-tentatives";
  return "echec-connexion";
}
