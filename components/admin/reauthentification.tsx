"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { CODE_REAUTHENTIFICATION_REQUISE } from "@/lib/admin-step-up-partage";

import styles from "./reauthentification.module.css";

/**
 * Confirmation recente demandee par les routes sensibles.
 *
 * ---------------------------------------------------------------------------
 * LE PROBLEME QUE CE DIALOGUE RESOUT
 * ---------------------------------------------------------------------------
 * Le serveur refuse certaines mutations avec `428 AUTH_RECENTE_REQUISE` quand
 * le cookie signe pose a la connexion par code a plus de cinq minutes. Sans ce
 * dialogue, l'administrateur lisait « action non effectuee » et devait se
 * deconnecter pour retrouver le formulaire de code — au milieu d'un travail
 * qu'il n'avait pas termine.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI UN DEMANDEUR DE MODULE, ET NON UN CONTEXTE REACT
 * ---------------------------------------------------------------------------
 * Les appels sensibles ne partent pas tous du meme endroit : `ecrire()` du
 * tableau de bord, le registre des administrateurs, l'editeur de code. Les
 * envelopper dans un contexte demanderait de deplacer la frontiere des
 * composants pour une seule boite. Le module expose donc une fonction que les
 * appelants peuvent invoquer sans connaitre l'arbre React ; un seul dialogue
 * est monte, et il repond a tous.
 *
 * Le dialogue ne fait rien de secret lui-meme : il envoie le code par le meme
 * chemin que la connexion (`/api/admin/connexion`) et le fait verifier par la
 * meme route (`/api/admin/session`), qui pose le cookie httpOnly. Aucun jeton
 * n'est lu ni stocke par le navigateur.
 */

type Resolveur = (confirme: boolean) => void;

let demandeurActif: (() => Promise<boolean>) | null = null;

/**
 * Ouvre la demande de code et resout `true` quand la confirmation a reussi.
 *
 * Rend `false` si aucun dialogue n'est monte ou si l'administrateur annule. La
 * requete d'origine n'est alors pas rejouee : un refus reste un refus.
 */
export async function demanderReauthentification(): Promise<boolean> {
  return demandeurActif ? demandeurActif() : false;
}

/**
 * Rejoue une requete sensible apres confirmation du code.
 *
 * Ne s'applique qu'aux appels construits avec une URL et un `init` dont le
 * corps est une chaine : le corps peut alors etre renvoye tel quel. Un `Request`
 * deja consomme ne serait pas rejouable, et aucun appel actuel n'en utilise.
 */
export async function fetchAvecReauthentification(
  entree: string | URL,
  init?: RequestInit,
): Promise<Response> {
  const reponse = await fetch(entree, init);
  if (reponse.status !== 428) return reponse;

  const corps = await reponse.clone().json().catch(() => null) as { code?: unknown } | null;
  if (corps?.code !== CODE_REAUTHENTIFICATION_REQUISE) return reponse;
  if (!(await demanderReauthentification())) return reponse;
  return fetch(entree, init);
}

type Phase = "envoi" | "saisie" | "verification";

/** Dialogue monte une seule fois dans le centre de controle. */
export function DialogueReauthentification({ email }: { email: string }) {
  const [ouvert, setOuvert] = useState(false);
  const [phase, setPhase] = useState<Phase>("envoi");
  const [code, setCode] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const resolveur = useRef<Resolveur | null>(null);
  const champCode = useRef<HTMLInputElement>(null);

  const fermer = useCallback((confirme: boolean) => {
    setOuvert(false);
    setCode("");
    setErreur(null);
    setInfo(null);
    const resoudre = resolveur.current;
    resolveur.current = null;
    resoudre?.(confirme);
  }, []);

  const envoyerCode = useCallback(async () => {
    if (!email) {
      setErreur("Votre adresse de session est indisponible. Reconnectez-vous.");
      setPhase("saisie");
      return;
    }
    setPhase("envoi");
    setErreur(null);
    setInfo(null);
    try {
      const reponse = await fetch("/api/admin/connexion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const corps = await reponse.json().catch(() => null) as { error?: unknown } | null;
      if (!reponse.ok) {
        setErreur(
          corps && typeof corps.error === "string"
            ? corps.error
            : "Le code de confirmation n’a pas pu être envoyé.",
        );
        setPhase("saisie");
        return;
      }
      setPhase("saisie");
      setInfo(`Un code à 8 chiffres vient d’être envoyé à ${email}.`);
    } catch {
      setErreur("Envoi impossible. Vérifiez votre connexion puis réessayez.");
      setPhase("saisie");
    }
  }, [email]);

  const demander = useCallback(() => {
    // Une demande qui remplace une autre ne doit pas laisser la premiere
    // suspendue : elle est traitee comme une annulation.
    resolveur.current?.(false);
    return new Promise<boolean>((resoudre) => {
      resolveur.current = resoudre;
      setOuvert(true);
      setCode("");
      setErreur(null);
      setInfo(null);
      setPhase("envoi");
      void envoyerCode();
    });
  }, [envoyerCode]);

  useEffect(() => {
    demandeurActif = demander;
    return () => {
      if (demandeurActif === demander) demandeurActif = null;
    };
  }, [demander]);

  useEffect(() => () => {
    resolveur.current?.(false);
    resolveur.current = null;
  }, []);

  useEffect(() => {
    if (ouvert && phase === "saisie") champCode.current?.focus();
  }, [ouvert, phase]);

  useEffect(() => {
    if (!ouvert) return;
    const surTouche = (evenement: KeyboardEvent) => {
      if (evenement.key !== "Escape") return;
      evenement.preventDefault();
      fermer(false);
    };
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, [ouvert, fermer]);

  const verifier = useCallback(async (valeur: string) => {
    if (valeur.length !== 8 || phase === "verification") return;
    setPhase("verification");
    setErreur(null);
    try {
      const reponse = await fetch("/api/admin/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, token: valeur }),
      });
      const corps = await reponse.json().catch(() => null) as { error?: unknown } | null;
      if (!reponse.ok) {
        setErreur(
          corps && typeof corps.error === "string"
            ? corps.error
            : "Le code n’a pas pu être vérifié.",
        );
        setPhase("saisie");
        setCode("");
        return;
      }
      fermer(true);
    } catch {
      setErreur("Vérification impossible. Vérifiez votre connexion puis réessayez.");
      setPhase("saisie");
    }
  }, [email, fermer, phase]);

  if (!ouvert) return null;

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-labelledby="reauthentification-titre">
      <div className={styles.boite}>
        <h2 id="reauthentification-titre">Confirmer votre identité</h2>
        <p className={styles.texte}>
          Cette action est sensible. Confirmez-la avec le code à 8 chiffres envoyé à{" "}
          <strong>{email || "votre adresse"}</strong>.
        </p>
        {info && !erreur && <p className={styles.info} role="status">{info}</p>}
        {erreur && <p className="notice warning" role="alert">{erreur}</p>}
        <form
          className={styles.formulaire}
          onSubmit={(evenement) => {
            evenement.preventDefault();
            void verifier(code);
          }}
        >
          <label className={styles.champ}>
            <span>Code reçu par e-mail</span>
            <input
              ref={champCode}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{8}"
              maxLength={8}
              required
              value={code}
              disabled={phase === "envoi"}
              onChange={(evenement) => {
                const suivant = evenement.target.value.replace(/\D/g, "").slice(0, 8);
                setCode(suivant);
                if (suivant.length === 8) void verifier(suivant);
              }}
            />
          </label>
          <div className={styles.actions}>
            <button type="button" className="button-secondary" onClick={() => fermer(false)}>
              Annuler
            </button>
            <button type="button" className="text-button" onClick={() => void envoyerCode()} disabled={phase === "envoi"}>
              Renvoyer le code
            </button>
            <button type="submit" disabled={code.length !== 8 || phase === "envoi" || phase === "verification"}>
              {phase === "verification" ? "Vérification…" : "Confirmer"}
            </button>
          </div>
        </form>
        <p className={styles.note}>La confirmation reste valable cinq minutes.</p>
      </div>
    </div>
  );
}
