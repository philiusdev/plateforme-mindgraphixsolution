"use client";

import { useEffect, useState } from "react";

import { CodeSegmente } from "./admin/code-segmente";
import { Bouton, BoutonCopie, ChargementConsole } from "@/components/ui";

/**
 * Second facteur de la console, adosse a Better Auth.
 *
 * Deux modes :
 *   - `challenge` : la session du lien magique a ete remplacee par un
 *     challenge ; le code TOTP (ou un code de secours) ouvre la session ;
 *   - `enrollment` : le compte n'a pas encore de TOTP ; le secret et les codes
 *     de secours sont affiches une seule fois, puis la session est marquee.
 *
 * Aucun secret n'est conserve apres l'enrolement : le composant oublie le
 * `totpURI` et les codes des que la verification reussit.
 */

type Mode = "challenge" | "enrollment";

type Administrateur = { email?: unknown; role?: unknown } | null;

function messageErreur(corps: unknown, fallback: string): string {
  if (corps && typeof corps === "object") {
    const objet = corps as { error?: unknown; message?: unknown };
    if (typeof objet.error === "string" && objet.error.trim()) return objet.error;
    if (objet.error && typeof objet.error === "object") {
      const message = (objet.error as { message?: unknown }).message;
      if (typeof message === "string" && message.trim()) return message;
    }
    if (typeof objet.message === "string" && objet.message.trim()) return objet.message;
  }
  return fallback;
}

function secretDepuisUri(uri: string): string {
  try {
    return new URL(uri).searchParams.get("secret") ?? "";
  } catch {
    return "";
  }
}

export function AdminLoginTotp({
  mode,
  administrateur,
  onSuccess,
}: {
  mode: Mode;
  administrateur: Administrateur;
  onSuccess: () => void;
}) {
  const [enrolement, setEnrolement] = useState<{ uri: string; codes: string[] } | null>(null);
  const [chargement, setChargement] = useState(mode === "enrollment");
  const [code, setCode] = useState("");
  const [recuperation, setRecuperation] = useState(false);
  const [codeRecuperation, setCodeRecuperation] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [codesVus, setCodesVus] = useState(false);
  const [tentativeEnrolement, setTentativeEnrolement] = useState(0);

  useEffect(() => {
    if (mode !== "enrollment") return;
    let annule = false;
    (async () => {
      try {
        const reponse = await fetch("/api/auth/two-factor/enable", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ method: "totp" }),
        });
        const corps = await reponse.json().catch(() => null);
        if (!reponse.ok) {
          if (!annule) {
            setErreur(messageErreur(corps, "La mise en place du code de vérification a échoué."));
            setChargement(false);
          }
          return;
        }
        const donnees = corps as { totpURI?: unknown; backupCodes?: unknown } | null;
        if (typeof donnees?.totpURI !== "string") {
          if (!annule) {
            setErreur("Le service n’a pas renvoyé la clé à ajouter à votre application.");
            setChargement(false);
          }
          return;
        }
        const codes = Array.isArray(donnees?.backupCodes)
          ? donnees.backupCodes.filter((valeur): valeur is string => typeof valeur === "string")
          : [];
        // Sans code de secours rien ne se saute : le panneau erreur + Reessayer
        // ci-dessous (`!enrolement`) reprend la main, comme pour la cle absente.
        if (codes.length === 0) {
          if (!annule) {
            setErreur("Le service n’a pas renvoyé de codes de secours à conserver.");
            setChargement(false);
          }
          return;
        }
        if (!annule) {
          setEnrolement({ uri: donnees.totpURI, codes });
          setChargement(false);
        }
      } catch {
        if (!annule) {
          setErreur("La mise en place du code de vérification est indisponible.");
          setChargement(false);
        }
      }
    })();
    return () => {
      annule = true;
    };
  }, [mode, tentativeEnrolement]);

  function relancerEnrolement() {
    setErreur(null);
    setEnrolement(null);
    setChargement(true);
    setTentativeEnrolement((valeur) => valeur + 1);
  }

  async function confirmerSession(): Promise<boolean> {
    const reponse = await fetch("/api/admin/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    const corps = await reponse.json().catch(() => null) as
      | { ok?: unknown; requires_totp?: unknown; requires_enrollment?: unknown }
      | null;
    if (reponse.ok && corps?.ok === true) return true;
    if (corps?.requires_totp === true) {
      setErreur("Le code de vérification n’a pas été confirmé. Saisissez un nouveau code.");
      return false;
    }
    setErreur(messageErreur(corps, "La session d’administration n’a pas pu être ouverte."));
    return false;
  }

  async function soumettre(evenement: React.FormEvent) {
    evenement.preventDefault();
    if (occupe) return;
    setOccupe(true);
    setErreur(null);

    try {
      const url = recuperation
        ? "/api/auth/two-factor/verify-backup-code"
        : "/api/auth/two-factor/verify-totp";
      const valeur = recuperation ? codeRecuperation.trim() : code;
      const reponse = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(recuperation ? { code: valeur } : { code: valeur }),
      });
      const corps = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        setErreur(messageErreur(
          corps,
          recuperation
            ? "Ce code de secours est incorrect."
            : "Ce code est incorrect. Vérifiez l’heure de votre téléphone.",
        ));
        if (recuperation) setCodeRecuperation("");
        else setCode("");
        return;
      }

      if (await confirmerSession()) {
        onSuccess();
      } else {
        // Le verify est accepte mais la session n'est pas ouverte : le code
        // ja valide ne reste pas affiche, il faudra en saisir un nouveau.
        setCode("");
        setCodeRecuperation("");
      }
    } catch {
      setErreur("Vérification impossible. Vérifiez votre connexion puis réessayez.");
    } finally {
      setOccupe(false);
    }
  }

  if (chargement) {
    return (
      <ChargementConsole
        variante="compact"
        titre="Préparation du code de vérification"
        description="Préparation de la clé à ajouter à votre application…"
      />
    );
  }

  if (mode === "enrollment" && !enrolement) {
    return (
      <div className="stack auth-login-step auth-login-step--security">
        <p className="notice warning" role="alert">
          {erreur ?? "La mise en place du code de vérification a échoué."}
        </p>
        <Bouton variante="secondary" onClick={relancerEnrolement}>
          Réessayer
        </Bouton>
      </div>
    );
  }

  if (mode === "enrollment" && enrolement) {
    const secret = secretDepuisUri(enrolement.uri);
    if (!codesVus && enrolement.codes.length > 0) {
      return (
        <div className="stack auth-login-step auth-login-step--security">
          <div className="notice warning" role="alert">
            <p>
              <strong>Ces codes de secours ne seront plus jamais affichés.</strong> Conservez-les
              en lieu sûr : chacun ouvre une fois la console si votre téléphone est perdu.
            </p>
          </div>
          <ol>
            {enrolement.codes.map((valeur) => (
              <li key={valeur}><code>{valeur}</code></li>
            ))}
          </ol>
          <BoutonCopie texte={enrolement.codes.join("\n")} libelle="Copier les codes de secours" />
          <Bouton variante="secondary" onClick={() => setCodesVus(true)}>
            J’ai enregistré mes codes
          </Bouton>
        </div>
      );
    }

    return (
      <form className="stack auth-login-step auth-login-step--security" onSubmit={soumettre}>
        <p className="muted">
          Ajoutez cette clé à votre application d’authentification (Google Authenticator, Authy,
          1Password…). Elle ne sera plus affichée ensuite.
        </p>
        <div>
          <span className="muted">Clé d’installation</span>
          <p><code>{(secret.match(/.{1,4}/g) ?? []).join(" ")}</code></p>
          {secret && <BoutonCopie texte={secret} libelle="Copier la clé" />}
        </div>
        <div>
          <span className="muted">Lien à ouvrir dans votre application</span>
          <p><code style={{ wordBreak: "break-all" }}>{enrolement.uri}</code></p>
          <BoutonCopie texte={enrolement.uri} libelle="Copier le lien" />
        </div>
        <CodeSegmente
          longueur={6}
          numerique
          valeur={code}
          onChange={(valeur) => {
            setCode(valeur);
            if (erreur) setErreur(null);
          }}
          label="Saisissez le code à 6 chiffres de votre application d’authentification"
          aideId="totp-enrolement-aide"
          autoComplete="one-time-code"
          autoFocus
          desactive={occupe}
        />
        <p className="auth-login-help" id="totp-enrolement-aide">Code à 6 chiffres de votre application d’authentification</p>
        {erreur && <p className="notice warning" role="alert">{erreur}</p>}
        <button className="ui-bouton" type="submit" disabled={occupe || code.length !== 6}>
          {occupe ? "Vérification…" : "Vérifier et activer"}
        </button>
      </form>
    );
  }

  return (
    <form className="stack auth-login-step auth-login-step--security" onSubmit={soumettre}>
      <p className="muted">
        {administrateur && typeof administrateur.email === "string"
          ? `Session confirmée pour ${administrateur.email}. `
          : ""}
        Saisissez le code de votre application d’authentification.
      </p>
      {!recuperation ? (
        <CodeSegmente
          longueur={6}
          numerique
          valeur={code}
          onChange={(valeur) => {
            setCode(valeur);
            if (erreur) setErreur(null);
          }}
          label="Saisissez le code à 6 chiffres de votre application d’authentification"
          aideId="totp-code-aide"
          autoComplete="one-time-code"
          autoFocus
          desactive={occupe}
        />
      ) : (
        <label>
          Code de secours
          <input
            type="text"
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            maxLength={32}
            value={codeRecuperation}
            disabled={occupe}
            onChange={(evenement) => {
              setCodeRecuperation(evenement.target.value.trim().toUpperCase());
              if (erreur) setErreur(null);
            }}
          />
        </label>
      )}
      {!recuperation && (
        <p className="auth-login-help" id="totp-code-aide">Code à 6 chiffres de votre application d’authentification</p>
      )}
      {erreur && <p className="notice warning" role="alert">{erreur}</p>}
      <button className="ui-bouton" type="submit" disabled={occupe || (!recuperation && code.length !== 6) || (recuperation && codeRecuperation.trim().length < 8)}>
        {occupe ? "Vérification…" : "Ouvrir la console"}
      </button>
      <button
        type="button"
        className="ui-bouton-fantome"
        disabled={occupe}
        onClick={() => {
          setRecuperation((valeur) => !valeur);
          setCode("");
          setCodeRecuperation("");
          if (erreur) setErreur(null);
        }}>
        {recuperation ? "Utiliser le code de l’application" : "Appareil perdu ? Utiliser un code de secours"}
      </button>
    </form>
  );
}
