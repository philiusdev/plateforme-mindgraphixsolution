"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import {
  CODE_PHRASE_SECURITE_A_CONFIGURER,
  CODE_PHRASE_SECURITE_REQUISE,
  CODE_REAUTHENTIFICATION_REQUISE,
} from "@/lib/admin-step-up-partage";

import styles from "./reauthentification.module.css";
import { CodeSegmente } from "./code-segmente";
import { SecurityMatrix } from "./security-matrix";

/**
 * Code de sécurité ou confirmation renforcée demandés par les routes mutantes.
 *
 * ---------------------------------------------------------------------------
 * LE PROBLEME QUE CE DIALOGUE RESOUT
 * ---------------------------------------------------------------------------
 * Les opérations courantes demandent le code personnel. Le serveur demande
 * aussi un nouveau code e-mail pour les opérations critiques, puis le rejeu
 * réclame le code personnel. Le code e-mail reste valable cinq minutes.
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
 * Aucun jeton de session n'est lu ni stocké par le navigateur.
 */

type Resolveur = (confirme: boolean) => void;

let demandeurActif: (() => Promise<boolean>) | null = null;
type ModePhrase = "saisir" | "creer" | "modifier" | "reinitialiser";
type ResultatPhrase =
  | string
  | { anciennePhrase: string; nouvellePhrase: string }
  | null;
type ResolveurPhrase = (valeur: ResultatPhrase) => void;
let demandeurPhraseActif: ((mode: ModePhrase) => Promise<ResultatPhrase>) | null = null;
const suivreHydratation = () => () => {};
const hydratationCoteClient = () => true;
const hydratationCoteServeur = () => false;

export async function demanderModificationPhraseSecurite(): Promise<ResultatPhrase> {
  return demandeurPhraseActif ? demandeurPhraseActif("modifier") : null;
}

export async function demanderCreationCodeSecurite(): Promise<string | null> {
  const resultat = demandeurPhraseActif ? await demandeurPhraseActif("creer") : null;
  return typeof resultat === "string" ? resultat : null;
}

export async function demanderPhraseSecurite(): Promise<string | null> {
  const resultat = demandeurPhraseActif ? await demandeurPhraseActif("saisir") : null;
  return typeof resultat === "string" ? resultat : null;
}

export async function demanderReinitialisationPhraseSecurite(): Promise<string | null> {
  const resultat = demandeurPhraseActif ? await demandeurPhraseActif("reinitialiser") : null;
  return typeof resultat === "string" ? resultat : null;
}

export function encoderPhraseSecurite(phrase: string): string {
  const octets = new TextEncoder().encode(phrase);
  const binaire = String.fromCharCode(...octets);
  return btoa(binaire).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function lireCodeReponse(reponse: Response): Promise<string | null> {
  const corps = await reponse.clone().json().catch(() => null) as { code?: unknown } | null;
  return typeof corps?.code === "string" ? corps.code : null;
}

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
  const headers = new Headers(init?.headers);
  let reponse: Response | null = null;

  for (let tentative = 0; tentative < 4; tentative += 1) {
    reponse = await fetch(entree, { ...init, headers });
    if (
      reponse.status === 423 &&
      await lireCodeReponse(reponse) === "COMPTE_ADMIN_VERROUILLE" &&
      typeof window !== "undefined"
    ) {
      window.location.replace("/connexion?erreur=compte-verrouille");
    }
    if (reponse.status !== 428) return reponse;

    const code = await lireCodeReponse(reponse);
    if (code === CODE_REAUTHENTIFICATION_REQUISE) {
      if (!(await demanderReauthentification())) return reponse;
      continue;
    }

    if (code === CODE_PHRASE_SECURITE_REQUISE || code === CODE_PHRASE_SECURITE_A_CONFIGURER) {
      const mode: ModePhrase = code === CODE_PHRASE_SECURITE_A_CONFIGURER ? "creer" : "saisir";
      const phrase = await (demandeurPhraseActif ? demandeurPhraseActif(mode) : Promise.resolve(null));
      if (typeof phrase !== "string") return reponse;

      if (mode === "creer") {
        const inscription = await fetch("/api/admin/security-phrase", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phrase }),
        });
        if (!inscription.ok) return inscription;
      }

      headers.set("x-admin-security-phrase", encoderPhraseSecurite(phrase));
      continue;
    }

    return reponse;
  }

  return reponse ?? fetch(entree, { ...init, headers });
}

type Phase = "envoi" | "saisie" | "verification";

/** Dialogue monte une seule fois dans le centre de controle. */
export function DialogueReauthentification({ email }: { email: string }) {
  const portailDisponible = useSyncExternalStore(
    suivreHydratation,
    hydratationCoteClient,
    hydratationCoteServeur,
  );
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
        body: JSON.stringify({ email, token: valeur, step_up: true }),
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

  if (!ouvert || !portailDisponible) return null;

  return createPortal(
    <div className={styles.overlay} data-mode="email" role="dialog" aria-modal="true" aria-labelledby="reauthentification-titre">
      <form
        className={`${styles.boite} auth-login-step auth-login-step--email-code`}
        data-mode="email"
        onSubmit={(evenement) => {
          evenement.preventDefault();
          void verifier(code);
        }}
      >
        <div className="auth-login-email-header">
          <span className="auth-login-email-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
              <path d="m4.5 7 7.5 6 7.5-6" />
            </svg>
          </span>
          <span className="auth-login-header-copy">
            <span className="auth-login-code-kicker">ÉTAPE 1 · E-MAIL</span>
            <h2 id="reauthentification-titre" className="auth-login-step-title">Confirmez votre identité</h2>
          </span>
          <span className="auth-login-step-progress" aria-label="Étape 1 sur 2">
            <i data-active="true" />
            <i />
          </span>
        </div>
        <p className={`${styles.texte} auth-login-message`}>
          Cette action critique demande une nouvelle confirmation. Saisissez le code envoyé à{" "}
          <strong>{email || "votre adresse"}</strong>.
        </p>
        {info && !erreur && <p className={styles.info} role="status">{info}</p>}
        {erreur && <p className="notice warning" role="alert">{erreur}</p>}
        <div className="auth-login-code-form">
          <div className="auth-login-code-field">
            <span className="auth-login-code-count" aria-live="polite">
              {code.length}<span>/8</span>
            </span>
            <CodeSegmente
              valeur={code}
              onChange={setCode}
              onComplete={(valeur) => void verifier(valeur)}
              legende="Code reçu par e-mail"
              label="Saisissez le code à huit chiffres reçu par e-mail"
              aideId="reauthentification-code-aide"
              numerique
              masque
              inputRef={champCode}
              autoComplete="one-time-code"
              desactive={phase === "envoi" || phase === "verification"}
            />
          </div>
          <div className={styles.actions}>
            <button className={styles.confirmer} type="submit" disabled={code.length !== 8 || phase === "envoi" || phase === "verification"}>
              {phase === "envoi" ? "Envoi du code…" : phase === "verification" ? "Vérification…" : "Vérifier le code"}
            </button>
            <button type="button" className="button-secondary" onClick={() => fermer(false)}>
              Annuler
            </button>
            <button type="button" className="text-button auth-login-restart" onClick={() => void envoyerCode()} disabled={phase === "envoi"}>
              Renvoyer le code
            </button>
          </div>
        </div>
        <p className={styles.note}>Après cette vérification, votre code personnel sera demandé. La confirmation e-mail reste valable cinq minutes.</p>
      </form>
    </div>,
    document.body,
  );
}

/** Phrase personnelle demandée après le code e-mail, ou à la première action protégée. */
export function DialoguePhraseSecurite({ ownerAccount = false }: { ownerAccount?: boolean }) {
  const portailDisponible = useSyncExternalStore(
    suivreHydratation,
    hydratationCoteClient,
    hydratationCoteServeur,
  );
  const [mode, setMode] = useState<ModePhrase | null>(null);
  const [phrase, setPhrase] = useState("");
  const [anciennePhrase, setAnciennePhrase] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [codeVisible, setCodeVisible] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const resolveur = useRef<ResolveurPhrase | null>(null);
  const champPrincipal = useRef<HTMLInputElement>(null);

  const fermer = useCallback((resultat: ResultatPhrase) => {
    setMode(null);
    setPhrase("");
    setAnciennePhrase("");
    setConfirmation("");
    setCodeVisible(false);
    setErreur(null);
    const resoudre = resolveur.current;
    resolveur.current = null;
    resoudre?.(resultat);
  }, []);

  const demander = useCallback((nouveauMode: ModePhrase) => {
    resolveur.current?.(null);
    return new Promise<ResultatPhrase>((resoudre) => {
      resolveur.current = resoudre;
      setPhrase("");
      setAnciennePhrase("");
      setConfirmation("");
      setCodeVisible(false);
      setErreur(null);
      setMode(nouveauMode);
    });
  }, []);

  useEffect(() => {
    demandeurPhraseActif = demander;
    return () => {
      if (demandeurPhraseActif === demander) demandeurPhraseActif = null;
    };
  }, [demander]);

  useEffect(() => () => {
    resolveur.current?.(null);
    resolveur.current = null;
  }, []);

  useEffect(() => {
    if (mode) champPrincipal.current?.focus();
  }, [mode]);

  useEffect(() => {
    if (!mode) return;
    const surTouche = (evenement: KeyboardEvent) => {
      if (evenement.key === "Escape") {
        evenement.preventDefault();
        fermer(null);
      }
    };
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, [mode, fermer]);

  if (!mode || !portailDisponible) return null;

  const modifier = mode === "modifier";
  const creer = mode === "creer" || modifier || mode === "reinitialiser";
  const phraseNormalisee = phrase.normalize("NFKC").trim();

  return createPortal(
    <div className={styles.overlay} data-mode={mode} role="dialog" aria-modal="true" aria-labelledby="phrase-securite-titre">
      {mode === "saisir" && <SecurityMatrix inline />}
      <form
        className={`${styles.boite}${mode === "saisir" ? " auth-login-step auth-login-step--security auth-login-dialog" : ""}`}
        data-mode={mode}
        onSubmit={(evenement) => {
          evenement.preventDefault();
          if (mode === "saisir") {
            if (!/^[\x21-\x7e]{8}$/.test(phrase)) {
              setErreur("Saisissez les 8 caractères de votre code personnel. Le code maître est réservé aux actions critiques confirmées par e-mail.");
              return;
            }
            fermer(phrase);
            return;
          }
          if (modifier && !anciennePhrase) {
            setErreur("Saisissez votre code actuel de 8 caractères.");
            return;
          }
          if (!/^[\x21-\x7e]{8}$/.test(phraseNormalisee)) {
            setErreur("Le code doit contenir exactement 8 caractères sans espace.");
            return;
          }
          if (phrase !== confirmation) {
            setErreur("Les deux codes ne correspondent pas.");
            return;
          }
          fermer(modifier ? { anciennePhrase, nouvellePhrase: phrase } : phrase);
        }}>
        {mode === "saisir" ? (
          <div className="auth-login-step-header auth-login-step-header--security">
            <span className="auth-login-email-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <rect x="5" y="10" width="14" height="11" rx="2" />
                <path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" />
              </svg>
            </span>
            <span className="auth-login-header-copy">
              <span className="auth-login-code-kicker">ÉTAPE 2 · AUTHENTIFICATEUR</span>
              <h2 id="phrase-securite-titre" className="auth-login-step-title">Code confidentiel</h2>
            </span>
            <span className="auth-login-step-progress" aria-label="Étape 2 sur 2">
              <i />
              <i data-active="true" />
            </span>
          </div>
        ) : (
          <h2 id="phrase-securite-titre">
            {modifier
              ? "Modifier mon code de sécurité"
              : mode === "reinitialiser"
                ? "Réinitialiser mon code"
                : mode === "creer"
                  ? "Créer mon code personnel"
                  : "Code de sécurité"}
          </h2>
        )}
        {mode !== "saisir" && <p className={styles.texte}>
          {modifier
            ? "Choisissez un nouveau code de 8 caractères : mélangez lettres, chiffres et symboles pour le rendre plus difficile à deviner."
            : mode === "reinitialiser"
              ? "Après vérification d’un nouveau code reçu par e-mail, choisissez un nouveau code personnel de 8 caractères."
              : mode === "creer"
              ? ownerAccount
                ? "Ce code maître de 8 caractères sera accepté pour les actions sensibles de tous les administrateurs, en plus de leur code personnel. Mélangez lettres, chiffres et symboles. Seule son empreinte salée est conservée."
                : "Ce code personnel de 8 caractères protège les actions sensibles. Le code maître de Philippe est aussi accepté. Mélangez lettres, chiffres et symboles. Seule son empreinte salée est conservée."
              : "Saisissez votre code personnel de 8 caractères. Le code maître de Philippe est accepté uniquement après confirmation par e-mail pour une action critique."}
        </p>}
        <div className={`${styles.ecranSecurite}${mode === "saisir" ? " auth-login-terminal" : ""}`}>
          <div className={styles.ecranEntete}>
            <span className={styles.terminalTitre}>
              <span className={styles.terminalLed} aria-hidden="true" />
              {mode === "saisir" ? "MGS · CODE CONFIDENTIEL" : "MGS · AUTHORIZATION TERMINAL"}
            </span>
            <span className={styles.compteur}>{phrase.length}<span>/8</span></span>
            <button
              type="button"
              className={styles.boutonTerminal}
              aria-pressed={codeVisible}
              onClick={() => setCodeVisible((visible) => !visible)}>
              {codeVisible ? "Masquer" : "Afficher"}
            </button>
          </div>
          <CodeSegmente
            variante={mode === "saisir" ? "matrix" : "standard"}
            valeur={phrase}
            onChange={setPhrase}
            label="Saisissez votre code personnel dans les huit cases du terminal"
            aideId={creer ? "phrase-securite-hint" : "phrase-securite-hint"}
            autoComplete="off"
            inputRef={champPrincipal}
            masque={mode === "saisir" || !codeVisible}
          />
          {mode !== "saisir" && <p className={styles.terminalAide} id="phrase-securite-hint">
            {creer
              ? "Cliquez dans les cases et composez votre code, puis confirmez-le"
              : "Cliquez dans les cases ci-dessus et tapez votre code"}
          </p>}
          <div className={styles.ecranPied} aria-live="polite">
            <span className={styles.indicateurSecurite} />
            <span>{mode === "saisir"
              ? phrase.length === 8 ? "CODE PRÊT" : "EN ATTENTE"
              : phrase.length === 8 ? "CLÉ PRÊTE · VÉRIFICATION REQUISE" : "EN ATTENTE DE VOTRE CODE"}</span>
          </div>
        </div>
        {modifier && (
          <CodeSegmente
            legende="Code actuel (8 caractères)"
            label="Code actuel de huit caractères"
            valeur={anciennePhrase}
            onChange={setAnciennePhrase}
            autoComplete="off"
            masque={!codeVisible}
          />
        )}
        {creer && (
          <CodeSegmente
            legende="Confirmer le code (8 caractères)"
            label="Confirmation du code personnel"
            valeur={confirmation}
            onChange={setConfirmation}
            autoComplete="off"
            masque={!codeVisible}
          />
        )}
        {erreur && <p className="notice warning" role="alert">{erreur}</p>}
        {mode === "saisir" && (
          <p className={`${styles.noteSecurite} auth-login-note`}>
            Ce code personnel confirme votre identité pour cette action sensible.
          </p>
        )}
        <div className={styles.actions}>
          <button type="button" className="button-secondary" onClick={() => fermer(null)}>
            Annuler
          </button>
          <button
            type="submit"
            className={mode === "saisir" ? "auth-login-submit" : styles.boutonAutoriser}
            disabled={mode === "saisir" && phrase.length !== 8}>
            {modifier
              ? "Enregistrer"
              : mode === "reinitialiser"
                ? "Réinitialiser"
                : mode === "creer"
                  ? "Enregistrer mon code"
                  : "Continuer"}
          </button>
        </div>
        {!modifier && creer && (
          <p className={styles.note}>Utilisez 8 caractères sans espace (lettres, chiffres et symboles). Ne le partagez pas. Après trois codes incorrects, le compte est verrouillé jusqu’à son déblocage par un autre administrateur.</p>
        )}
      </form>
    </div>,
    document.body,
  );
}
