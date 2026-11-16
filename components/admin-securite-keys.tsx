"use client";

/* eslint-disable react-hooks/set-state-in-effect -- Les donnees proviennent de la
   requete declenchee au montage, pas d'un calcul d'etat. */

import { useCallback, useEffect, useRef, useState } from "react";

import { Badge, Bouton, EtatVide } from "@/components/ui";

import styles from "./admin-securite-keys.module.css";
import { displayDate, nombre } from "./admin/affichage";

/**
 * Cles API des sites dans le centre de securite.
 *
 * Ce que cet ecran montre : le prefixe public de chaque cle (jamais le secret,
 * jamais l'empreinte key_hash), son etat, son dernier usage, son compteur
 * d'appels et son anciennete. Une cle active de plus de 90 jours declenche
 * un avertissement discret : la rotation est conseillee, jamais imposee —
 * elle reste un acte volontaire, confirme deux fois.
 *
 * La rotation declenchee ici revoque l'ancienne cle et en cree une nouvelle
 * de facon atomique (fonction SQL rotater_cle_api_site). Le secret de la
 * nouvelle cle n'est montre nulle part, pas plus qu'il n'est affiche apres
 * coup : l'ecran ne rend donc rien de confidentiel, et le site obtiendra
 * une cle utilisable en la renouvelant de son cote.
 */
type CleApi = {
  id: string;
  siteId: string;
  tenantId: string;
  siteName: string | null;
  label: string | null;
  prefixe: string | null;
  active: boolean;
  statut: "active" | "revoquee";
  lastUsedAt: string | null;
  compteurUtilisation: number;
  createdAt: string;
  revokedAt: string | null;
  anciennete: {
    statut: "inconnue" | "recente" | "avertissement" | "ancienne";
    joursDepuisCreation: number | null;
  };
};

type Reponse = { cles: CleApi[]; portee?: string };

function messageErreur(payload: unknown, fallback: string): string {
  if (payload && typeof payload === "object" && "error" in payload) {
    const message = (payload as { error?: unknown }).error;
    if (typeof message === "string" && message.trim()) return message;
  }
  return fallback;
}

function cleApiValide(valeur: unknown): valeur is CleApi {
  if (!valeur || typeof valeur !== "object") return false;
  const cle = valeur as Partial<CleApi>;
  return typeof cle.id === "string"
    && typeof cle.siteId === "string"
    && typeof cle.tenantId === "string"
    && (typeof cle.siteName === "string" || cle.siteName === null)
    && (typeof cle.label === "string" || cle.label === null)
    && (typeof cle.prefixe === "string" || cle.prefixe === null)
    && typeof cle.active === "boolean"
    && (cle.statut === "active" || cle.statut === "revoquee")
    && (typeof cle.lastUsedAt === "string" || cle.lastUsedAt === null)
    && typeof cle.compteurUtilisation === "number"
    && typeof cle.createdAt === "string"
    && (typeof cle.revokedAt === "string" || cle.revokedAt === null)
    && Boolean(cle.anciennete)
    && ["inconnue", "recente", "avertissement", "ancienne"].includes(cle.anciennete?.statut ?? "")
    && (typeof cle.anciennete?.joursDepuisCreation === "number" || cle.anciennete?.joursDepuisCreation === null);
}

function reponseValide(valeur: unknown): valeur is Reponse {
  if (!valeur || typeof valeur !== "object") return false;
  const reponse = valeur as Partial<Reponse>;
  return Array.isArray(reponse.cles) && reponse.cles.every(cleApiValide);
}

export function AdminSecuriteKeys() {
  const [cles, setCles] = useState<CleApi[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [messageSucces, setMessageSucces] = useState<string | null>(null);
  // Cle ciblee par une rotation en cours de confirmation, et ses deux preuves.
  const [cleEnConfirmation, setCleEnConfirmation] = useState<CleApi | null>(null);
  const [nomSaisi, setNomSaisi] = useState("");
  const [caseCochee, setCaseCochee] = useState(false);
  const [actionEnCours, setActionEnCours] = useState(false);
  const champNomRef = useRef<HTMLInputElement | null>(null);

  const charger = useCallback(async (signal: AbortSignal) => {
    setChargement(true);
    setErreur(null);
    try {
      const response = await fetch("/api/admin/securite/cles-api", {
        credentials: "same-origin",
        cache: "no-store",
        signal,
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        setErreur(messageErreur(payload, "Les clés API sont momentanément indisponibles."));
        return;
      }
      if (!reponseValide(payload)) {
        setErreur("La réponse du serveur est invalide.");
        return;
      }
      setCles(payload.cles);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setErreur("Les clés API sont momentanément indisponibles.");
    } finally {
      if (!signal.aborted) setChargement(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void charger(controller.signal);
    return () => controller.abort();
  }, [charger]);

  useEffect(() => {
    if (cleEnConfirmation) champNomRef.current?.focus();
  }, [cleEnConfirmation]);

  function ouvrirConfirmation(cle: CleApi) {
    setErreur(null);
    setMessageSucces(null);
    setNomSaisi("");
    setCaseCochee(false);
    setCleEnConfirmation(cle);
  }

  function fermerConfirmation() {
    setCleEnConfirmation(null);
    setNomSaisi("");
    setCaseCochee(false);
  }

  async function rotationner() {
    if (!cleEnConfirmation || actionEnCours) return;
    const cible = cleEnConfirmation;
    setActionEnCours(true);
    setErreur(null);
    setMessageSucces(null);
    try {
      const response = await fetch("/api/admin/securite/cles-api/rotating-wanted", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cleId: cible.id,
          confirmation: true,
          confirmationSite: nomSaisi,
        }),
      });
      const payload = await response.json().catch(() => null) as { error?: unknown } | null;
      if (!response.ok) {
        setErreur(messageErreur(payload, "La rotation de la clé API a échoué."));
        return;
      }
      setMessageSucces(
        `La clé de ${cible.siteName ?? "ce site"} a été renouvelée. L’ancienne clé est révoquée ; la nouvelle n’est montrée nulle part.`,
      );
      fermerConfirmation();
      const controller = new AbortController();
      await charger(controller.signal);
    } catch {
      setErreur("La rotation de la clé API a échoué.");
    } finally {
      setActionEnCours(false);
    }
  }

  const clesAnciennes = cles.filter((cle) => cle.active && cle.anciennete.statut === "ancienne");
  const formOk = Boolean(cleEnConfirmation)
    && caseCochee
    && nomSaisi.trim() === (cleEnConfirmation?.siteName ?? "")
    && nomSaisi.trim().length > 0;

  if (chargement && cles.length === 0) {
    return <p className="muted">Chargement des clés API…</p>;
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
      {clesAnciennes.length > 0 ? (
        <div className="notice warning" role="status">
          <p>
            <strong>{clesAnciennes.length} clé{clesAnciennes.length > 1 ? "s" : ""} active(s) de plus de 90 jours.</strong>{" "}
            La rotation est conseillée : elle reste facultative et volontaire.
          </p>
        </div>
      ) : null}

      {cles.length === 0 ? (
        <EtatVide titre="Aucune clé API enregistrée." />
      ) : (
        <div className="table-wrap">
          <table>
            <caption className="visually-hidden">Clés API des sites</caption>
            <thead>
              <tr>
                <th scope="col">Site</th>
                <th scope="col">Aperçu</th>
                <th scope="col">État</th>
                <th scope="col">Créée le</th>
                <th scope="col">Dernier usage</th>
                <th scope="col">Appels</th>
                <th scope="col">Ancienneté</th>
                <th scope="col">Rotation</th>
              </tr>
            </thead>
            <tbody>
              {cles.map((cle) => (
                <tr key={cle.id}>
                  <td>
                    <span className={styles.siteNom}>{cle.siteName ?? "Site supprimé"}</span>
                    {cle.label ? <span className={styles.label}>{cle.label}</span> : null}
                  </td>
                  <td><code>{cle.prefixe ?? "—"}</code></td>
                  <td>
                    <Badge ton={cle.active ? "vert" : "neutre"}>
                      {cle.active ? "Active" : "Révoquée"}
                    </Badge>
                  </td>
                  <td>{displayDate(cle.createdAt)}</td>
                  <td>{cle.lastUsedAt ? displayDate(cle.lastUsedAt) : "Jamais"}</td>
                  <td>{nombre(cle.compteurUtilisation)}</td>
                  <td>
                    {cle.active && cle.anciennete.statut === "ancienne" ? (
                      <Badge ton="orange">{cle.anciennete.joursDepuisCreation} j · rotation conseillée</Badge>
                    ) : cle.active && cle.anciennete.statut === "avertissement" ? (
                      <Badge ton="bleu">{cle.anciennete.joursDepuisCreation} j · surveiller</Badge>
                    ) : cle.anciennete.joursDepuisCreation !== null ? (
                      <span className="muted">{cle.anciennete.joursDepuisCreation} j</span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>
                    {cle.active ? (
                      <Bouton variante="ghost" taille="small" onClick={() => ouvrirConfirmation(cle)}>
                        Rotationner maintenant
                      </Bouton>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {cleEnConfirmation ? (
        <div className={styles.confirmation} role="alertdialog" aria-labelledby="confirmation-rotation-titre">
          <h4 id="confirmation-rotation-titre" className={styles.confirmationTitre}>
            Confirmer la rotation de la clé de {cleEnConfirmation.siteName ?? "ce site"}
          </h4>
          <p className="muted">
            L’ancienne clé sera révoquée immédiatement et une nouvelle clé sera créée. La nouvelle clé
            n’est montrée nulle part : le site devra la renouveler pour reprendre ses appels. Cette action
            est journalisée.
          </p>
          <label className={styles.champNom}>
            Retapez le nom du site pour confirmer
            <input
              ref={champNomRef}
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={nomSaisi}
              onChange={(evenement) => setNomSaisi(evenement.target.value)}
              placeholder={cleEnConfirmation.siteName ?? ""}
            />
          </label>
          <label className={styles.caseACocher}>
            <input
              type="checkbox"
              checked={caseCochee}
              onChange={(evenement) => setCaseCochee(evenement.target.checked)}
            />
            Je comprends que l’ancienne clé sera révoquée immédiatement et que cette action ne peut pas
            être annulée.
          </label>
          <div className={styles.actionsLigne}>
            <Bouton
              variante="danger"
              disabled={actionEnCours || !formOk}
              onClick={() => void rotationner()}>
              {actionEnCours ? "Rotation en cours…" : "Confirmer la rotation"}
            </Bouton>
            <button type="button" className="ui-bouton-fantome" onClick={fermerConfirmation} disabled={actionEnCours}>
              Annuler
            </button>
          </div>
        </div>
      ) : null}

      <p className="muted">
        Seul le préfixe public de chaque clé est affiché ; aucune empreinte ni secret n’apparaît ici.
      </p>
    </div>
  );
}
