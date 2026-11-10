"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

import { ChargementConsole, Drawer } from "@/components/ui";
import { CodeSegmente } from "./code-segmente";
import { fetchAvecReauthentification } from "./reauthentification";

import { ParametresComptesPersonnels } from "./comptes-fournisseurs";
import styles from "./menu-compte.module.css";

/**
 * L'adresse et la sortie de session derriere un seul bouton.
 *
 * La deconnexion n'est pas une action frequente : un bouton encadre dans
 * l'en-tete la mettait au meme niveau que la navigation. Ici elle apparait au
 * clic sur l'adresse, qui est deja l'identite de la session.
 */
function initiales(email: string): string {
  const local = email.split("@")[0] ?? "";
  const morceaux = local.split(/[._-]+/).filter(Boolean);
  if (morceaux.length > 1) return `${morceaux[0][0]}${morceaux[1][0]}`.toUpperCase();
  return (local.slice(0, 2) || "?").toUpperCase();
}

export function MenuCompte({
  email,
  onDeconnexion,
  onConfigurerCode,
  onModifierPhrase,
  onReinitialiserPhrase,
  peutVoirConnexions,
  afficherGithub,
  afficherVercel,
  occupe,
}: {
  email: string;
  onDeconnexion: () => void | Promise<void>;
  onConfigurerCode: () => void | Promise<void>;
  onModifierPhrase: () => void | Promise<void>;
  onReinitialiserPhrase: () => void | Promise<void>;
  peutVoirConnexions: boolean;
  afficherGithub: boolean;
  afficherVercel: boolean;
  occupe: boolean;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [profilOuvert, setProfilOuvert] = useState(false);
  const [etatCode, setEtatCode] = useState<
    "chargement" | "personnel" | "a_configurer" | "erreur"
  >("chargement");
  const [erreurCode, setErreurCode] = useState<string | null>(null);
  const [tentativeCode, setTentativeCode] = useState(0);
  const [etatTotp, setEtatTotp] = useState<"chargement" | "active" | "a_configurer" | "erreur">("chargement");
  const [erreurTotp, setErreurTotp] = useState<string | null>(null);
  const [totpOuvert, setTotpOuvert] = useState(false);
  const [tentativeTotp, setTentativeTotp] = useState(0);
  const zone = useRef<HTMLDivElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);
  const panneau = useRef<HTMLDivElement>(null);

  // Meme fermeture que tout menu : clic a l'exterieur ou Echap, avec retour du
  // focus sur le bouton pour ne pas perdre le clavier.
  useEffect(() => {
    if (!ouvert) return;
    function surClic(evenement: MouseEvent) {
      if (zone.current && !zone.current.contains(evenement.target as Node)) setOuvert(false);
    }
    function surTouche(evenement: KeyboardEvent) {
      if (evenement.key === "Escape") {
        setOuvert(false);
        bouton.current?.focus();
      }
    }
    document.addEventListener("mousedown", surClic);
    document.addEventListener("keydown", surTouche);
    return () => {
      document.removeEventListener("mousedown", surClic);
      document.removeEventListener("keydown", surTouche);
    };
  }, [ouvert, tentativeCode]);

  useEffect(() => {
    if (!ouvert) return;
    const premiereAction = panneau.current?.querySelector<HTMLButtonElement>("button:not(:disabled)");
    (premiereAction ?? panneau.current)?.focus();
  }, [ouvert]);

  useEffect(() => {
    if (!ouvert) return;
    const controleur = new AbortController();
    void fetch("/api/admin/authenticator", {
      cache: "no-store",
      signal: controleur.signal,
    })
      .then(async (reponse) => {
        const resultat = await reponse.json().catch(() => null) as {
          configured?: unknown;
          error?: unknown;
        } | null;
        if (!reponse.ok || typeof resultat?.configured !== "boolean") {
          throw new Error(typeof resultat?.error === "string"
            ? resultat.error
            : "Le statut de l’authentificateur est indisponible.");
        }
        setEtatTotp(resultat.configured ? "active" : "a_configurer");
        setErreurTotp(null);
      })
      .catch((cause: unknown) => {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setErreurTotp(cause instanceof Error
          ? cause.message
          : "Le statut de l’authentificateur est indisponible.");
        setEtatTotp("erreur");
      });
    return () => controleur.abort();
  }, [ouvert, tentativeTotp]);

  useEffect(() => {
    if (!ouvert) return;
    const controleur = new AbortController();
    void (async () => {
      setEtatCode("chargement");
      setErreurCode(null);
      try {
        const response = await fetch("/api/admin/security-phrase", {
          cache: "no-store",
          credentials: "same-origin",
          signal: controleur.signal,
        });
        const resultat = await response.json().catch(() => null) as {
          configured?: unknown;
          personalConfigured?: unknown;
          error?: unknown;
        } | null;
        if (!response.ok || typeof resultat?.configured !== "boolean") {
          throw new Error(typeof resultat?.error === "string" ? resultat.error : "Le statut du code est indisponible.");
        }
        setEtatCode(resultat.personalConfigured === true ? "personnel" : "a_configurer");
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setErreurCode(cause instanceof Error ? cause.message : "Le statut du code est indisponible.");
        setEtatCode("erreur");
      }
    })();
    return () => controleur.abort();
  }, [ouvert]);

  return (
    <div className={styles.zone} ref={zone}>
      <button
        ref={bouton}
        className={styles.bouton}
        type="button"
        aria-label={`Compte de ${email}`}
        aria-haspopup="dialog"
        aria-controls="compte-console"
        aria-expanded={ouvert}
        title={email}
        onClick={() => setOuvert((valeur) => !valeur)}>
        <span className={styles.avatar} aria-hidden="true">{initiales(email)}</span>
      </button>

      {ouvert && (
        <div
          ref={panneau}
          id="compte-console"
          className={styles.panneau}
          role="dialog"
          aria-label="Compte"
          tabIndex={-1}>
          <p className={styles.identite}>
            <small>Connecté en tant que</small>
            <span>{email}</span>
          </p>

          <div className={styles.groupe} role="group" aria-label="Compte et profil">
            <span className={styles.groupeLibelle}>Profil</span>
            {peutVoirConnexions ? (
              <button
                className={styles.actionCompte}
                type="button"
                onClick={() => {
                  setOuvert(false);
                  setProfilOuvert(true);
                }}>
                Profil et comptes connectés
              </button>
            ) : null}
          </div>

          <div className={styles.groupe} role="group" aria-label="Sécurité du compte">
            <span className={styles.groupeLibelle}>Sécurité</span>
            <p className={styles.etatCode} aria-live="polite">
              {etatTotp === "chargement"
                ? "Vérification de l’application d’authentification…"
                : etatTotp === "active"
                  ? "Application d’authentification active pour les actions critiques"
                  : etatTotp === "a_configurer"
                    ? "Application d’authentification à configurer"
                    : erreurTotp}
            </p>
            {etatTotp === "erreur" ? (
              <button
                className={styles.actionCompte}
                type="button"
                onClick={() => setTentativeTotp((valeur) => valeur + 1)}>
                Réessayer
              </button>
            ) : etatTotp === "active" ? null : (
              <button
                className={styles.actionCompte}
                type="button"
                disabled={occupe || etatTotp === "chargement"}
                onClick={() => {
                  setOuvert(false);
                  setTotpOuvert(true);
                }}>
                Configurer mon application
              </button>
            )}
            {etatCode === "chargement" ? (
              <ChargementConsole variante="mini" titre="Vérification du code de sécurité" />
            ) : (
              <p className={styles.etatCode} aria-live="polite">
                {etatCode === "personnel"
                  ? "Votre code personnel est configuré"
                  : etatCode === "a_configurer"
                    ? "Code personnel à configurer pour les actions courantes"
                    : erreurCode}
              </p>
            )}
            {etatCode === "erreur" ? (
              <button
                className={styles.actionCompte}
                type="button"
                onClick={() => setTentativeCode((valeur) => valeur + 1)}
              >
                Réessayer
              </button>
            ) : etatCode === "chargement" ? null : etatCode === "a_configurer" ? (
              <button
                className={styles.actionCompte}
                type="button"
                disabled={occupe}
                onClick={() => {
                  setOuvert(false);
                  void onConfigurerCode();
                }}>
                Configurer mon code personnel
              </button>
            ) : (
              <>
                <button
                  className={styles.actionCompte}
                  type="button"
                  disabled={occupe}
                  onClick={() => {
                    setOuvert(false);
                    void onModifierPhrase();
                  }}>
                  Modifier mon code de sécurité
                </button>
                <button
                  className={styles.actionCompte}
                  type="button"
                  disabled={occupe}
                  onClick={() => {
                    setOuvert(false);
                    void onReinitialiserPhrase();
                  }}>
                  Code oublié ? Réinitialiser
                </button>
              </>
            )}
          </div>

          <div className={styles.session} role="group" aria-label="Session">
            <span className={styles.groupeLibelle}>Session</span>
            <button
              className={styles.deconnexion}
              type="button"
              disabled={occupe}
              onClick={() => {
                setOuvert(false);
                void onDeconnexion();
              }}>
              {occupe ? "Déconnexion…" : "Se déconnecter"}
            </button>
          </div>
        </div>
      )}
      <Drawer
        open={profilOuvert}
        title="Profil et comptes connectés"
        description={`Paramètres personnels de ${email}. Les réglages globaux de publication restent dans Paramètres plateforme.`}
        onClose={() => setProfilOuvert(false)}
        size="wide">
        <ParametresComptesPersonnels afficherGithub={afficherGithub} afficherVercel={afficherVercel} />
      </Drawer>
      <Drawer
        open={totpOuvert}
        title="Application d’authentification"
        description="Configurez un code TOTP pour confirmer les actions critiques sans code envoyé par e-mail."
        onClose={() => setTotpOuvert(false)}
        size="default">
        <ConfigurationAuthentificateur
          onComplete={() => {
            setEtatTotp("active");
            setTotpOuvert(false);
          }}
        />
      </Drawer>
    </div>
  );
}

function ConfigurationAuthentificateur({ onComplete }: { onComplete: () => void }) {
  const [secret, setSecret] = useState<string | null>(null);
  const [uri, setUri] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [etat, setEtat] = useState<"initial" | "chargement" | "verification" | "pret">("initial");
  const [erreur, setErreur] = useState<string | null>(null);
  const [copie, setCopie] = useState(false);
  const champCode = useRef<HTMLInputElement>(null);

  async function preparer() {
    setEtat("chargement");
    setErreur(null);
    try {
      const reponse = await fetchAvecReauthentification("/api/admin/authenticator", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "enroll" }),
      });
      const resultat = await reponse.json().catch(() => null) as {
        secret?: unknown;
        uri?: unknown;
        error?: unknown;
      } | null;
      if (!reponse.ok || typeof resultat?.secret !== "string" || typeof resultat.uri !== "string") {
        throw new Error(typeof resultat?.error === "string"
          ? resultat.error
          : "La configuration de l’application n’a pas pu démarrer.");
      }
      setSecret(resultat.secret);
      setUri(resultat.uri);
      setEtat("pret");
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "La configuration de l’application a échoué.");
      setEtat("initial");
    }
  }

  async function verifier(evenement: FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    if (code.length !== 6 || etat === "verification") return;
    setEtat("verification");
    setErreur(null);
    try {
      const reponse = await fetch("/api/admin/authenticator", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify", code }),
      });
      const resultat = await reponse.json().catch(() => null) as { error?: unknown } | null;
      if (!reponse.ok) {
        throw new Error(typeof resultat?.error === "string"
          ? resultat.error
          : "Le code n’a pas pu être vérifié.");
      }
      onComplete();
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "Le code n’a pas pu être vérifié.");
      setCode("");
      setEtat("pret");
      champCode.current?.focus();
    }
  }

  if (etat === "initial" || etat === "chargement") {
    return (
      <div className={styles.configurationTotp}>
        <p>Les actions critiques seront confirmées par un code temporaire à six chiffres. La configuration initiale demande votre code de sécurité personnel.</p>
        {erreur ? <p className="notice warning" role="alert">{erreur}</p> : null}
        <button className="ui-bouton" type="button" disabled={etat === "chargement"} onClick={() => void preparer()}>
          {etat === "chargement" ? "Préparation…" : "Générer une clé TOTP"}
        </button>
      </div>
    );
  }

  return (
    <form className={styles.configurationTotp} onSubmit={(evenement) => void verifier(evenement)}>
      {etat === "pret" || etat === "verification" ? (
        <>
          <p>Ajoutez cette clé à votre application (Google Authenticator, Aegis, 1Password ou équivalent), en mode TOTP avec six chiffres.</p>
          {uri ? <a href={uri}>Ouvrir dans une application compatible</a> : null}
          <div className={styles.cleTotp}>
            <code>{secret}</code>
            <button
              className="ui-bouton-fantome"
              type="button"
              onClick={async () => {
                if (!secret) return;
                try {
                  await navigator.clipboard.writeText(secret);
                  setCopie(true);
                } catch {
                  setErreur("Copie impossible. Sélectionnez la clé et copiez-la manuellement.");
                }
              }}>
              {copie ? "Clé copiée" : "Copier la clé"}
            </button>
          </div>
          <p>Conservez la clé dans votre application privée. Elle ne sera plus affichée après la fermeture de ce panneau.</p>
          <label className={styles.champTotp}>
            Code de vérification
            <CodeSegmente
              longueur={6}
              numerique
              valeur={code}
              onChange={setCode}
              label="Saisissez le code à six chiffres de votre application"
              legende="Code TOTP"
              masque
              inputRef={champCode}
              autoComplete="one-time-code"
              desactive={etat === "verification"}
            />
          </label>
          {erreur ? <p className="notice warning" role="alert">{erreur}</p> : null}
          <button className="ui-bouton" type="submit" disabled={code.length !== 6 || etat === "verification"}>
            {etat === "verification" ? "Vérification…" : "Activer l’authentificateur"}
          </button>
        </>
      ) : (
        <p role="status">L’application d’authentification est activée.</p>
      )}
    </form>
  );
}
