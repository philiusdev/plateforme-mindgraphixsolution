"use client";

/* eslint-disable react-hooks/set-state-in-effect -- Le statut provient de la requête réseau
   déclenchée au montage, pas d'un calcul dérivé d'état. */

import { useCallback, useEffect, useState, type FormEvent } from "react";

import { Badge, Bouton, BoutonCopie, Interrupteur } from "@/components/ui";

import styles from "./admin-securite-totp.module.css";
import { displayDate } from "./admin/affichage";
import { estAnnulationStepUp, fetchAvecReauthentification } from "./admin/reauthentification";

/**
 * Double authentification TOTP (Google Authenticator / Authy) de
 * l'administrateur connecté.
 *
 * Le secret ne vit que le temps de l'enrôlement, en mémoire du navigateur : il
 * y est affiché une seule fois (lien `otpauth://`, clé manuelle), puis oublié
 * après la vérification ou l'annulation. Il n'est jamais renvoyé par l'API
 * ensuite ; le serveur n'en garde qu'une copie chiffrée lisible pour vérifier
 * les codes.
 *
 * Les dix codes de récupération suivent la même règle : affichés une seule
 * fois (activation ou régénération), copiables et téléchargeables en `.txt`,
 * jamais relisibles depuis le serveur ni renvoyés par une API. La 2FA ne
 * s'active pas sans eux : l'activation échoue si leur enregistrement est
 * impossible.
 *
 * L'activation exige la confirmation explicite de testeur (case à cocher) :
 * pour le propriétaire comme pour les autres administrateurs, enrôler puis
 * « croire que ça marche » ne suffit pas — on vérifie avant de valider.
 *
 * La désactivation est réservée au propriétaire ou à un autre administrateur :
 * jamais à soi-même (sauf propriétaire), jamais à un tiers non autorisé.
 */

type Recuperation = {
  generes_le: string | null;
  restants: number;
  total: number;
} | null;

type Statut = {
  disponible: boolean;
  politique: "required" | "optional";
  moi: { enrole: boolean; verifie: boolean; depuis: string | null };
  recuperation?: Recuperation;
  est_proprietaire: boolean;
  peut_gerer_autres: boolean;
};

type Enrolement = {
  secret: string;
  url: string;
  issuer: string;
};

type AdministrateurRegistre = {
  email: string;
  role: string;
};

type StatutRegistre = {
  administrateurs: AdministrateurRegistre[];
  moi: string;
};

function messageErreurServeur(payload: unknown, fallback: string): string {
  if (payload && typeof payload === "object" && "error" in payload) {
    const message = (payload as { error?: unknown }).error;
    if (typeof message === "string" && message.trim()) return message;
  }
  return fallback;
}

function statutValide(valeur: unknown): valeur is Statut {
  if (!valeur || typeof valeur !== "object") return false;
  const statut = valeur as Partial<Statut>;
  const recuperationOk = statut.recuperation === undefined
    || statut.recuperation === null
    || (typeof statut.recuperation === "object"
      && typeof (statut.recuperation as { restants?: unknown }).restants === "number"
      && typeof (statut.recuperation as { total?: unknown }).total === "number");
  return typeof statut.disponible === "boolean"
    && (statut.politique === "required" || statut.politique === "optional")
    && Boolean(statut.moi)
    && typeof statut.moi?.enrole === "boolean"
    && typeof statut.moi?.verifie === "boolean"
    && recuperationOk
    && typeof statut.est_proprietaire === "boolean"
    && typeof statut.peut_gerer_autres === "boolean";
}

function statutRegistreValide(valeur: unknown): valeur is StatutRegistre {
  if (!valeur || typeof valeur !== "object") return false;
  const registre = valeur as Partial<StatutRegistre>;
  return typeof registre.moi === "string"
    && Array.isArray(registre.administrateurs)
    && registre.administrateurs.every((admin) =>
      Boolean(admin) && typeof admin.email === "string" && typeof admin.role === "string");
}

function grouperSecret(secret: string): string {
  return (secret.match(/.{1,4}/g) ?? []).join(" ");
}

const MESSAGE_CLE_ABSENTE =
  "La clé de chiffrement serveur (MGS_COMPTES_FOURNISSEURS_CLE) est absente sur ce déploiement : la double authentification ne peut pas être activée. Définissez la variable, redéployez, puis revenez ici.";

export function AdminSecuriteTotp() {
  const [statut, setStatut] = useState<Statut | null>(null);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState(false);
  const [enroulement, setEnrolement] = useState<Enrolement | null>(null);
  const [code, setCode] = useState("");
  const [actionEnCours, setActionEnCours] = useState(false);
  const [messageSucces, setMessageSucces] = useState<string | null>(null);
  const [desactivationOuverte, setDesactivationOuverte] = useState(false);
  const [desactivationOk, setDesactivationOk] = useState(false);
  const [cibleDesactivation, setCibleDesactivation] = useState("");
  const [cibleConfirm, setCibleConfirm] = useState(false);
  const [codesRecuperation, setCodesRecuperation] = useState<string[] | null>(null);
  const [codesGeneresLe, setCodesGeneresLe] = useState<string | null>(null);
  const [regenerationOuverte, setRegenerationOuverte] = useState(false);
  const [regenerationOk, setRegenerationOk] = useState(false);
  const [registre, setRegistre] = useState<StatutRegistre | null>(null);
  const [registreErreur, setRegistreErreur] = useState<string | null>(null);
  const [cibleReinitialisation, setCibleReinitialisation] = useState<string | null>(null);
  const [raisonReinitialisation, setRaisonReinitialisation] = useState("");
  const [reinitialisationOk, setReinitialisationOk] = useState(false);

  const charger = useCallback(async (signal: AbortSignal) => {
    setChargement(true);
    setErreur(null);
    try {
      const response = await fetch("/api/admin/securite/totp", {
        credentials: "same-origin",
        cache: "no-store",
        signal,
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        setErreur(messageErreurServeur(payload, "La double authentification est momentanément indisponible."));
        return;
      }
      if (!statutValide(payload)) {
        setErreur("La réponse du serveur est invalide.");
        return;
      }
      setStatut(payload);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setErreur("La double authentification est momentanément indisponible.");
    } finally {
      if (!signal.aborted) setChargement(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void charger(controller.signal);
    return () => controller.abort();
  }, [charger]);

  const estProprietaire = Boolean(statut?.est_proprietaire);
  useEffect(() => {
    if (!estProprietaire) return;
    const controller = new AbortController();
    setRegistreErreur(null);
    fetch("/api/admin/registre", {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (reponse) => {
        const payload = await reponse.json().catch(() => null);
        if (!reponse.ok) {
          throw new Error(messageErreurServeur(payload, "Le registre des administrateurs est momentanément indisponible."));
        }
        if (!statutRegistreValide(payload)) {
          throw new Error("La réponse du serveur est invalide.");
        }
        setRegistre(payload);
      })
      .catch((cause: unknown) => {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setRegistreErreur(cause instanceof Error ? cause.message : "Le registre des administrateurs est momentanément indisponible.");
      });
    return () => controller.abort();
  }, [estProprietaire]);

  async function poster<T>(corps: Record<string, unknown>, fallback: string): Promise<T> {
    const response = await fetch("/api/admin/securite/totp", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corps),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(messageErreurServeur(payload, fallback));
    }
    return payload as T;
  }

  async function posterSecurise<T>(url: string, corps: Record<string, unknown>, fallback: string): Promise<T | null> {
    // `fetchAvecReauthentification` demande le code personnel (428) et rejoue
    // la requete avec l'en-tete `x-admin-security-phrase` attendu.
    const response = await fetchAvecReauthentification(url, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corps),
    });
    // Échap : le code n'a pas été saisi. `null` = rien à afficher.
    if (estAnnulationStepUp(response)) return null;
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(messageErreurServeur(payload, fallback));
    }
    return payload as T;
  }

  async function regeneration() {
    if (actionEnCours) return;
    setActionEnCours(true);
    setErreur(null);
    setMessageSucces(null);
    try {
      const payload = await posterSecurise<{ codes_recuperation?: string[]; generes_le?: string }>(
        "/api/admin/securite/totp",
        { mode: "recovery_regenerate", confirmation: true },
        "La génération des codes de récupération est momentanément indisponible.",
      );
      if (!payload || !Array.isArray(payload.codes_recuperation) || payload.codes_recuperation.length === 0) {
        // `null` = annulation silencieuse ; une reponse invalide garde son message.
        if (payload !== null) setErreur("La réponse du serveur est invalide.");
        return;
      }
      const codes = payload.codes_recuperation;
      const generesLe = typeof payload.generes_le === "string" ? payload.generes_le : new Date().toISOString();
      setCodesRecuperation(codes);
      setCodesGeneresLe(generesLe);
      setRegenerationOuverte(false);
      setRegenerationOk(false);
      setStatut((actuel) => actuel ? {
        ...actuel,
        recuperation: { generes_le: generesLe, restants: codes.length, total: codes.length },
      } : actuel);
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "La génération des codes de récupération est momentanément indisponible.");
    } finally {
      setActionEnCours(false);
    }
  }

  async function reinitialiser(cible: string) {
    if (actionEnCours) return;
    const raison = raisonReinitialisation.trim();
    if (raison.length < 20) {
      setErreur("La raison doit comporter au moins 20 caractères.");
      return;
    }
    setActionEnCours(true);
    setErreur(null);
    setMessageSucces(null);
    try {
      const resultat = await posterSecurise<{ reinitialise?: boolean; recuperation_purge?: boolean }>(
        "/api/admin/securite/totp/reinitialiser",
        { email: cible, raison },
        "La réinitialisation est momentanément indisponible.",
      );
      if (!resultat) return; // Annulation silencieuse.
      setMessageSucces(resultat.recuperation_purge === false
        ? `La double authentification de ${cible} est réinitialisée, mais ses codes de récupération n’ont pas pu être purgés : appliquez la migration 202611160010 puis purgez la table admin_recovery_codes pour ce compte.`
        : `La double authentification de ${cible} est réinitialisée. La personne se ré-enrôlera après reconnexion.`);
      setCibleReinitialisation(null);
      setRaisonReinitialisation("");
      setReinitialisationOk(false);
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "La réinitialisation est momentanément indisponible.");
    } finally {
      setActionEnCours(false);
    }
  }

  function telechargerCodes() {
    if (!codesRecuperation) return;
    const entete = [
      "Codes de recuperation 2FA - MindGraphixSolution",
      `Generes le ${codesGeneresLe ?? new Date().toISOString()}`,
      "",
      ...codesRecuperation,
      "",
      "Chaque code ne fonctionne qu'une seule fois. Conservez-les en lieu sûr.",
    ].join("\n");
    const url = URL.createObjectURL(new Blob([entete], { type: "text/plain;charset=utf-8" }));
    const lien = document.createElement("a");
    lien.href = url;
    lien.download = "codes-recuperation-2fa-mgs.txt";
    lien.click();
    URL.revokeObjectURL(url);
  }

  async function demarrerEnrolement() {
    setActionEnCours(true);
    setErreur(null);
    setMessageSucces(null);
    try {
      const payload = await poster<{ enrolement?: Enrolement }>({ mode: "enroll" }, "L’enrôlement est momentanément indisponible.");
      if (!payload.enrolement?.secret || !payload.enrolement.url) {
        setErreur("La réponse du serveur est invalide.");
        return;
      }
      setEnrolement(payload.enrolement);
      setCode("");
      setConfirmation(false);
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "L’enrôlement est momentanément indisponible.");
    } finally {
      setActionEnCours(false);
    }
  }

  async function verifierActivation(evenement: FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    if (!enroulement || actionEnCours) return;
    setActionEnCours(true);
    setErreur(null);
    try {
      const payload = await poster<{ active?: boolean; codes_recuperation?: string[]; generes_le?: string }>({
        mode: "verify",
        secret: enroulement.secret,
        code,
        confirmation: confirmation === true,
      }, "La vérification est momentanément indisponible.");
      if (payload.active !== true) {
        setErreur("La réponse du serveur est invalide.");
        return;
      }
      const codesGeneres = Array.isArray(payload.codes_recuperation) ? payload.codes_recuperation : null;
      const generesLe = typeof payload.generes_le === "string" ? payload.generes_le : new Date().toISOString();
      // Le secret en clair quitte la mémoire : il ne sera plus jamais affiché.
      setEnrolement(null);
      setCode("");
      setConfirmation(false);
      if (codesGeneres && codesGeneres.length > 0) {
        // Affichage unique des codes de récupération : ils ne seront plus
        // jamais renvoyés par l'API ensuite.
        setCodesRecuperation(codesGeneres);
        setCodesGeneresLe(generesLe);
      }
      setMessageSucces("La double authentification est activée pour votre compte.");
      setStatut((actuel) => actuel ? {
        ...actuel,
        moi: { enrole: true, verifie: true, depuis: new Date().toISOString() },
        recuperation: codesGeneres && codesGeneres.length > 0
          ? { generes_le: generesLe, restants: codesGeneres.length, total: codesGeneres.length }
          : actuel.recuperation,
      } : actuel);
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "La vérification est momentanément indisponible.");
    } finally {
      setActionEnCours(false);
    }
  }

  async function desactiver(cible: string | undefined, confirmationDonnee: boolean): Promise<boolean> {
    if (actionEnCours) return false;
    setActionEnCours(true);
    setErreur(null);
    setMessageSucces(null);
    try {
      await poster({
        mode: "disable",
        ...(cible ? { target: cible } : {}),
        confirmation: confirmationDonnee,
      }, "La désactivation est momentanément indisponible.");
      if (cible && cible !== "") {
        setMessageSucces(`La double authentification de ${cible} est désactivée.`);
      } else {
        setMessageSucces("La double authentification est désactivée.");
        setStatut((actuel) => actuel ? {
          ...actuel,
          moi: { enrole: false, verifie: false, depuis: null },
        } : actuel);
      }
      setCibleDesactivation("");
      setCibleConfirm(false);
      setDesactivationOk(false);
      setDesactivationOuverte(false);
      return true;
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "La désactivation est momentanément indisponible.");
      return false;
    } finally {
      setActionEnCours(false);
    }
  }

  function basculer(demande: boolean) {
    if (actionEnCours) return;
    setErreur(null);
    setMessageSucces(null);
    if (demande) {
      void demarrerEnrolement();
      return;
    }
    if (!statut) return;
    if (!statut.est_proprietaire) {
      setErreur("Votre double authentification doit être désactivée par un autre administrateur ou par le propriétaire.");
      return;
    }
    setDesactivationOuverte((valeur) => !valeur);
  }

  const active = Boolean(statut?.moi.verifie);
  const disponible = Boolean(statut?.disponible);

  if (chargement) {
    return <p className="muted">Chargement de la double authentification…</p>;
  }

  return (
    <div className={styles.racine}>
      {erreur ? (
        <div className="notice warning" role="alert">
          <p>{erreur}</p>
        </div>
      ) : null}
      {messageSucces ? (
        <div className="notice" role="status">
          <p>{messageSucces}</p>
        </div>
      ) : null}

      {codesRecuperation ? (
        <div className={styles.bloc}>
          <div className="notice warning" role="alert">
            <p>
              <strong>Ces 10 codes de récupération ne seront plus jamais affichés.</strong> Conservez-les en lieu sûr
              (gestionnaire de mots de passe, coffre). Chaque code franchit une fois le second facteur à la connexion —
              jamais votre code personnel.
            </p>
          </div>
          <ol className={styles.listeCodes}>
            {codesRecuperation.map((codeRecuperation) => (
              <li key={codeRecuperation}><code>{codeRecuperation}</code></li>
            ))}
          </ol>
          <div className={styles.actionsLigne}>
            <BoutonCopie texte={codesRecuperation.join("\n")} libelle="Copier les 10 codes" />
            <button type="button" className="ui-bouton-fantome" onClick={telechargerCodes}>
              Télécharger .txt
            </button>
            <button
              type="button"
              className="ui-bouton"
              onClick={() => {
                // Les codes quittent la mémoire du navigateur.
                setCodesRecuperation(null);
                setCodesGeneresLe(null);
              }}>
              J’ai enregistré mes 10 codes
            </button>
          </div>
        </div>
      ) : null}

      {!statut && !erreur ? null : !disponible && statut ? (
        <>
          <button type="button" className="ui-bouton" disabled>
            Activer la double authentification
          </button>
          <div className="notice warning" role="alert">
            <p>{MESSAGE_CLE_ABSENTE}</p>
          </div>
        </>
      ) : enroulement ? (
        <form className={styles.formulaire} onSubmit={verifierActivation}>
          <div className="notice warning" role="alert">
            <p>
              <strong>Cette clé ne sera plus jamais affichée.</strong> Ajoutez-la maintenant à votre application
              d’authentification : Google Authenticator, Authy ou toute application compatible TOTP.
            </p>
          </div>

          <div className={styles.bloc}>
            <span className={styles.libelle}>Clé d’installation (saisie manuelle)</span>
            <code className={styles.secret}>{grouperSecret(enroulement.secret)}</code>
            <div className={styles.actionsLigne}>
              <BoutonCopie texte={enroulement.secret} libelle="Copier la clé" />
            </div>
          </div>

          <div className={styles.bloc}>
            <span className={styles.libelle}>Lien d’enrôlement otpauth</span>
            <code className={styles.url}>{enroulement.url}</code>
            <div className={styles.actionsLigne}>
              <BoutonCopie texte={enroulement.url} libelle="Copier le lien" />
              <Bouton href={enroulement.url} variante="secondary" taille="small">
                Ouvrir dans l’application d’authentification
              </Bouton>
            </div>
            <p className="muted">
              Sur téléphone, ce lien ajoute le compte dans l’application d’authentification. Sur ordinateur, copiez-le
              ou saisissez la clé manuellement (Google Authenticator : « Ajouter un compte » → « Saisir la clé de
              configuration » ; Authy : « + » → « Ajouter un compte manuellement »). Aucun service tiers n’est contacté :
              le lien ne quitte pas votre écran.
            </p>
            <p className="muted">
              Algorithme SHA-1 · 6 chiffres · période de 30 secondes · compte <strong>{enroulement.issuer}</strong>.
            </p>
          </div>

          <label className={styles.caseACocher}>
            <input
              type="checkbox"
              checked={confirmation}
              onChange={(evenement) => setConfirmation(evenement.target.checked)}
            />
            J’ai testé un code dans mon application d’authentification et je confirme l’activation de la double
            authentification.
          </label>

          <label className={styles.champCode}>
            Code à 6 chiffres affiché par mon application
            <input
              className={styles.code}
              inputMode="numeric"
              pattern="[0-9]{6}"
              autoComplete="one-time-code"
              maxLength={6}
              required
              value={code}
              onChange={(evenement) => setCode(evenement.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
            />
          </label>

          <div className={styles.actionsLigne}>
            <button
              type="submit"
              className="ui-bouton"
              disabled={actionEnCours || code.length !== 6 || !confirmation}>
              {actionEnCours ? "Vérification…" : "Vérifier et activer"}
            </button>
            <button
              type="button"
              className="ui-bouton-fantome"
              disabled={actionEnCours}
              onClick={() => {
                // La clé est oubliée : elle ne sera plus affichée ni renvoyée.
                setEnrolement(null);
                setCode("");
                setConfirmation(false);
              }}>
              Annuler
            </button>
          </div>
        </form>
      ) : statut ? (
        <>
          <div className={styles.etatLigne}>
            <Interrupteur coche={active} onChange={basculer} libelle="Activer la 2FA" />
            {active ? (
              <Badge ton="vert">2FA activée{statut.moi.depuis ? ` · depuis le ${displayDate(statut.moi.depuis)}` : ""}</Badge>
            ) : (
              <Badge ton="neutre">2FA non activée</Badge>
            )}
          </div>

          {active ? (
            <div className={styles.bloc}>
              <span className={styles.libelle}>Codes de récupération</span>
              <p className="muted">
                {statut.recuperation === null || statut.recuperation === undefined
                  ? "Les codes de récupération ne sont pas disponibles sur ce déploiement (migration 202611160010 à appliquer)."
                  : statut.recuperation.total > 0
                    ? `${statut.recuperation.total} codes de récupération générés le ${displayDate(statut.recuperation.generes_le)} : ${statut.recuperation.restants} restant${statut.recuperation.restants > 1 ? "s" : ""} sur ${statut.recuperation.total}.`
                    : "Aucun code de récupération généré pour l’instant."}
              </p>
              {regenerationOuverte ? (
                <div className={styles.bloc}>
                  <label className={styles.caseACocher}>
                    <input
                      type="checkbox"
                      checked={regenerationOk}
                      onChange={(evenement) => setRegenerationOk(evenement.target.checked)}
                    />
                    Je confirme vouloir révoquer mes codes actuels et en générer de nouveaux.
                  </label>
                  <div className={styles.actionsLigne}>
                    <Bouton
                      variante="danger"
                      disabled={actionEnCours || !regenerationOk}
                      onClick={() => void regeneration()}>
                      {actionEnCours ? "Génération…" : "Confirmer la génération"}
                    </Bouton>
                    <button
                      type="button"
                      className="ui-bouton-fantome"
                      disabled={actionEnCours}
                      onClick={() => {
                        setRegenerationOuverte(false);
                        setRegenerationOk(false);
                      }}>
                      Annuler
                    </button>
                  </div>
                </div>
              ) : (
                <div className={styles.actionsLigne}>
                  <button
                    type="button"
                    className="ui-bouton-fantome"
                    disabled={actionEnCours || statut.recuperation === null || statut.recuperation === undefined}
                    title={statut.recuperation === null || statut.recuperation === undefined
                      ? "Les codes de récupération ne sont pas disponibles sur ce déploiement (migration 202611160010)."
                      : undefined}
                    onClick={() => setRegenerationOuverte(true)}>
                    Générer de nouveaux codes
                  </button>
                </div>
              )}
            </div>
          ) : null}

          {active && statut.politique === "required" ? (
            <p className="muted">
              La politique serveur <code>TOTP_ADMIN_POLICY=required</code> est activée : la connexion exigera ce second
              facteur dès le raccordement au login livré dans le chantier dédié.
            </p>
          ) : null}

          {active && !statut.est_proprietaire ? (
            <p className="muted">
              Un autre administrateur, ou le propriétaire, doit désactiver votre double authentification.
            </p>
          ) : null}

          {active && statut.est_proprietaire ? (
            <div className={styles.bloc}>
              <button
                type="button"
                className="ui-bouton-fantome"
                disabled={actionEnCours}
                onClick={() => setDesactivationOuverte((valeur) => !valeur)}>
                {desactivationOuverte ? "Annuler la désactivation" : "Désactiver ma 2FA"}
              </button>
              {desactivationOuverte ? (
                <div className={styles.bloc}>
                  <label className={styles.caseACocher}>
                    <input
                      type="checkbox"
                      checked={desactivationOk}
                      onChange={(evenement) => setDesactivationOk(evenement.target.checked)}
                    />
                    Je confirme vouloir désactiver la double authentification de mon compte.
                  </label>
                  <Bouton
                    variante="danger"
                    disabled={actionEnCours || !desactivationOk}
                    onClick={() => void desactiver(undefined, true)}>
                    {actionEnCours ? "Désactivation…" : "Confirmer la désactivation"}
                  </Bouton>
                </div>
              ) : null}
            </div>
          ) : null}

          {statut.peut_gerer_autres ? (
            <div className={styles.bloc}>
              <span className={styles.libelle}>Désactiver la 2FA d’un autre administrateur</span>
              <p className="muted">
                Réservé à un autre administrateur ou au propriétaire.{" "}
                {statut.est_proprietaire
                  ? "Le propriétaire peut désactiver la 2FA de n’importe quel administrateur."
                  : "Vous ne pouvez pas désactiver la 2FA du propriétaire, ni la vôtre."}
              </p>
              <label className={styles.champCode}>
                Adresse de l’administrateur concerné
                <input
                  type="email"
                  autoComplete="off"
                  spellCheck={false}
                  value={cibleDesactivation}
                  onChange={(evenement) => {
                    setCibleDesactivation(evenement.target.value.trim());
                    setCibleConfirm(false);
                  }}
                  placeholder="prenom.nom@exemple.com"
                />
              </label>
              <label className={styles.caseACocher}>
                <input
                  type="checkbox"
                  checked={cibleConfirm}
                  onChange={(evenement) => setCibleConfirm(evenement.target.checked)}
                />
                Je confirme vouloir désactiver la double authentification de ce compte.
              </label>
              <Bouton
                variante="danger"
                disabled={actionEnCours || !cibleConfirm || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cibleDesactivation)}
                onClick={() => void desactiver(cibleDesactivation.toLowerCase(), true)}>
                {actionEnCours ? "Désactivation…" : "Désactiver la 2FA de ce compte"}
              </Bouton>
            </div>
          ) : null}

          {statut.est_proprietaire ? (
            <div className={styles.bloc}>
              <span className={styles.libelle}>Réinitialiser la 2FA d’un administrateur</span>
              <p className="muted">
                Réservé au propriétaire. Supprime le second facteur du compte ciblé et ses codes de récupération ; la
                personne devra se ré-enrôler. L’action est journalisée avec votre raison. Votre propre compte n’est pas
                listé comme cible : utilisez vos codes de récupération, ou le protocole SQL décrit dans docs/2FA-ADMIN.md.
              </p>
              {registreErreur ? (
                <div className="notice warning" role="alert">
                  <p>{registreErreur}</p>
                </div>
              ) : !registre ? (
                <p className="muted">Chargement du registre des administrateurs…</p>
              ) : (
                <ul className={styles.listeReset}>
                  {registre.administrateurs.map((admin) => {
                    const pourSoi = admin.email === registre.moi;
                    return (
                      <li key={admin.email} className={styles.ligneReset}>
                        <span>{admin.email}</span>
                        {pourSoi ? (
                          <span className="muted">Votre compte — réinitialisation impossible depuis cet écran.</span>
                        ) : (
                          <div className={styles.actionsLigne}>
                            <button
                              type="button"
                              className="ui-bouton-fantome"
                              disabled={actionEnCours}
                              onClick={() => {
                                setCibleReinitialisation((cible) => cible === admin.email ? null : admin.email);
                                setRaisonReinitialisation("");
                                setReinitialisationOk(false);
                                setErreur(null);
                                setMessageSucces(null);
                              }}>
                              {cibleReinitialisation === admin.email ? "Masquer le formulaire" : "Réinitialiser la 2FA"}
                            </button>
                          </div>
                        )}
                        {cibleReinitialisation === admin.email ? (
                          <div className={styles.bloc}>
                            <label className={styles.champCode}>
                              Raison de la réinitialisation (20 caractères minimum, journalisée)
                              <textarea
                                required
                                rows={3}
                                maxLength={500}
                                value={raisonReinitialisation}
                                onChange={(evenement) => setRaisonReinitialisation(evenement.target.value)}
                                placeholder="Ex. : second facteur perdu avec l’appareil — demande confirmée par le titulaire le …"
                              />
                              <span className="muted">{raisonReinitialisation.trim().length}/20 caractères minimum</span>
                            </label>
                            <label className={styles.caseACocher}>
                              <input
                                type="checkbox"
                                checked={reinitialisationOk}
                                onChange={(evenement) => setReinitialisationOk(evenement.target.checked)}
                              />
                              Je confirme vouloir réinitialiser la double authentification de ce compte.
                            </label>
                            <div className={styles.actionsLigne}>
                              <Bouton
                                variante="danger"
                                disabled={actionEnCours || raisonReinitialisation.trim().length < 20 || !reinitialisationOk}
                                onClick={() => void reinitialiser(admin.email)}>
                                {actionEnCours ? "Réinitialisation…" : "Confirmer la réinitialisation"}
                              </Bouton>
                              <button
                                type="button"
                                className="ui-bouton-fantome"
                                disabled={actionEnCours}
                                onClick={() => setCibleReinitialisation(null)}>
                                Annuler
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
