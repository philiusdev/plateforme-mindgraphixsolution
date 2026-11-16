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
 * jamais l'empreinte key_hash), son etat reel (active, remplacee, revoquee —
 * plus la mention jamais utilisee), son dernier usage, son compteur d'appels,
 * son anciennete et l'alerte « sans usage depuis 30 jours » : une cle
 * active qui n'a pas servi depuis 30 jours est signalee, jamais supprimee ni
 * revoquee automatiquement. Une cle active de plus de 90 jours declenche
 * un avertissement discret : la rotation est conseillee, jamais imposee —
 * elle reste un acte volontaire, confirme deux fois.
 *
 * La rotation declenchee ici remplace l'ancienne cle et en cree une nouvelle
 * de facon atomique (fonction SQL rotater_cle_api_site). L'ancienne reste
 * utilisable pendant une grace courte (24 heures par defaut), puis elle
 * est refusee. Le secret de la nouvelle cle n'est montre nulle part, pas
 * plus qu'il n'est affiche apres coup : l'ecran ne rend donc rien de
 * confidentiel, et le site obtiendra une cle utilisable en la renouvelant
 * de son cote. La revocation immediate est disponible cle par cle, avec
 * confirmation explicite : la cle cesse d'etre acceptee sur-le-champ.
 */
type CleApi = {
  id: string;
  siteId: string;
  tenantId: string;
  siteName: string | null;
  label: string | null;
  prefixe: string | null;
  active: boolean;
  statut: "active" | "remplacee" | "revoquee";
  lastUsedAt: string | null;
  compteurUtilisation: number;
  createdAt: string;
  revokedAt: string | null;
  replacedAt: string | null;
  graceUntil: string | null;
  jamaisUtilisee: boolean;
  alerteInactivite: boolean;
  joursSansUsage: number | null;
  anciennete: {
    statut: "inconnue" | "recente" | "avertissement" | "ancienne";
    joursDepuisCreation: number | null;
  };
};

type Reponse = { cles: CleApi[]; clesSansUsage30Jours?: number; portee?: string };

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
    && (cle.statut === "active" || cle.statut === "remplacee" || cle.statut === "revoquee")
    && (typeof cle.lastUsedAt === "string" || cle.lastUsedAt === null)
    && typeof cle.compteurUtilisation === "number"
    && typeof cle.createdAt === "string"
    && (typeof cle.revokedAt === "string" || cle.revokedAt === null)
    && (typeof cle.replacedAt === "string" || cle.replacedAt === null)
    && (typeof cle.graceUntil === "string" || cle.graceUntil === null)
    && typeof cle.jamaisUtilisee === "boolean"
    && typeof cle.alerteInactivite === "boolean"
    && (typeof cle.joursSansUsage === "number" || cle.joursSansUsage === null)
    && Boolean(cle.anciennete)
    && ["inconnue", "recente", "avertissement", "ancienne"].includes(cle.anciennete?.statut ?? "")
    && (typeof cle.anciennete?.joursDepuisCreation === "number" || cle.anciennete?.joursDepuisCreation === null);
}

function reponseValide(valeur: unknown): valeur is Reponse {
  if (!valeur || typeof valeur !== "object") return false;
  const reponse = valeur as Partial<Reponse>;
  if (!Array.isArray(reponse.cles) || !reponse.cles.every(cleApiValide)) return false;
  return reponse.clesSansUsage30Jours === undefined
    || typeof reponse.clesSansUsage30Jours === "number";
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
  // Cle ciblee par une revocation en cours de confirmation.
  const [cleEnRevocation, setCleEnRevocation] = useState<CleApi | null>(null);
  const [revocationCochee, setRevocationCochee] = useState(false);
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
    setCleEnRevocation(null);
    setRevocationCochee(false);
    setCleEnConfirmation(cle);
  }

  function fermerConfirmation() {
    setCleEnConfirmation(null);
    setNomSaisi("");
    setCaseCochee(false);
  }

  function ouvrirRevocation(cle: CleApi) {
    setErreur(null);
    setMessageSucces(null);
    setRevocationCochee(false);
    setCleEnConfirmation(null);
    setNomSaisi("");
    setCaseCochee(false);
    setCleEnRevocation(cle);
  }

  function fermerRevocation() {
    setCleEnRevocation(null);
    setRevocationCochee(false);
  }

  async function revoquer() {
    if (!cleEnRevocation || actionEnCours) return;
    const cible = cleEnRevocation;
    setActionEnCours(true);
    setErreur(null);
    setMessageSucces(null);
    try {
      const response = await fetch(`/api/admin/securite/cles-api/${encodeURIComponent(cible.id)}`, {
        method: "DELETE",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmer: true }),
      });
      const payload = await response.json().catch(() => null) as { error?: unknown } | null;
      if (!response.ok) {
        setErreur(messageErreur(payload, "La révocation de la clé API a échoué."));
        return;
      }
      setMessageSucces(`La clé de ${cible.siteName ?? "ce site"} est révoquée. Elle est refusée immédiatement.`);
      fermerRevocation();
      const controller = new AbortController();
      await charger(controller.signal);
    } catch {
      setErreur("La révocation de la clé API a échoué.");
    } finally {
      setActionEnCours(false);
    }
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
        `La clé de ${cible.siteName ?? "ce site"} a été renouvelée. L’ancienne clé est remplacée (utilisable pendant la grâce) puis sera refusée ; la nouvelle n’est montrée nulle part.`,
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
  const clesSansUsage = cles.filter((cle) => cle.alerteInactivite);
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
      {clesSansUsage.length > 0 ? (
        <div className="notice warning" role="status">
          <p>
            <strong>{clesSansUsage.length} clé{clesSansUsage.length > 1 ? "s" : ""} active(s) sans usage depuis 30 jours ou plus.</strong>{" "}
            Vérifiez la configuration des sites concernés — aucune clé n’est supprimée ni révoquée automatiquement.
          </p>
        </div>
      ) : null}

      {cles.length === 0 ? (
        <EtatVide
          titre="Aucune clé API enregistrée."
          description="Aucune clé API n’est configurée. Un site créera la sienne depuis ses identifiants techniques (POST /api/v1/sites/keys/rotate) ; elle apparaîtra ici avec son préfixe public uniquement."
        />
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
                <th scope="col">Actions</th>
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
                    <span className={styles.etatGroupe}>
                      {cle.statut === "active" ? (
                        <Badge ton="vert">Active</Badge>
                      ) : cle.statut === "remplacee" ? (
                        <Badge ton="bleu">Remplacée</Badge>
                      ) : (
                        <Badge ton="neutre">Révoquée</Badge>
                      )}
                      {cle.statut === "remplacee" && cle.graceUntil ? (
                        <span className="muted">grâce jusqu’au {displayDate(cle.graceUntil)}</span>
                      ) : null}
                      {cle.jamaisUtilisee ? <Badge ton="neutre">Jamais utilisée</Badge> : null}
                      {cle.alerteInactivite ? (
                        <Badge ton="orange">{cle.joursSansUsage} j sans usage</Badge>
                      ) : null}
                    </span>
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
                    <span className={styles.actionsColonne}>
                      {cle.statut === "active" ? (
                        <Bouton variante="ghost" taille="small" onClick={() => ouvrirConfirmation(cle)}>
                          Rotationner maintenant
                        </Bouton>
                      ) : null}
                      {cle.statut !== "revoquee" ? (
                        <Bouton variante="ghost" taille="small" onClick={() => ouvrirRevocation(cle)}>
                          Révoquer
                        </Bouton>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {cleEnRevocation ? (
        <div className={styles.confirmation} role="alertdialog" aria-labelledby="confirmation-revocation-titre">
          <h4 id="confirmation-revocation-titre" className={styles.confirmationTitre}>
            Révoquer la clé de {cleEnRevocation.siteName ?? "ce site"} ?
          </h4>
          <p className="muted">
            La clé cessera d’être acceptée immédiatement, sans grâce. Les appels encore en vol échoueront à partir
            du prochain. Cette action est journalisée et irréversible : seul le site pourra créer une nouvelle clé.
          </p>
          <label className={styles.caseACocher}>
            <input
              type="checkbox"
              checked={revocationCochee}
              onChange={(evenement) => setRevocationCochee(evenement.target.checked)}
            />
            Je comprends que la clé sera refusée immédiatement et que cette action ne peut pas être annulée.
          </label>
          <div className={styles.actionsLigne}>
            <Bouton
              variante="danger"
              disabled={actionEnCours || !revocationCochee}
              onClick={() => void revoquer()}>
              {actionEnCours ? "Révocation en cours…" : "Confirmer la révocation"}
            </Bouton>
            <button type="button" className="ui-bouton-fantome" onClick={fermerRevocation} disabled={actionEnCours}>
              Annuler
            </button>
          </div>
        </div>
      ) : null}

      {cleEnConfirmation ? (
        <div className={styles.confirmation} role="alertdialog" aria-labelledby="confirmation-rotation-titre">
          <h4 id="confirmation-rotation-titre" className={styles.confirmationTitre}>
            Confirmer la rotation de la clé de {cleEnConfirmation.siteName ?? "ce site"}
          </h4>
          <p className="muted">
            L’ancienne clé sera remplacée et restera utilisable pendant la grâce (24 heures par défaut), puis elle
            sera refusée. Une nouvelle clé sera créée. La nouvelle clé n’est montrée nulle part : le site devra la
            renouveler pour reprendre ses appels. Cette action est journalisée.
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
            Je comprends que l’ancienne clé sera remplacée et refusée après la grâce, et que cette action ne peut
            pas être annulée.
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
