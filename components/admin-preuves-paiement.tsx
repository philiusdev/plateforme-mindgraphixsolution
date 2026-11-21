"use client";

const LIBELLES_STATUT_PREUVE: Record<string, string> = {
  en_attente: "En attente",
  validees: "Validées",
  rejetees: "Rejetées",
};

import { useCallback, useEffect, useRef, useState } from "react";

import { Bouton, EtatVide, Squelette } from "@/components/ui";
import { PanneauConsole } from "./admin/console-ui";
import { exporterListeCsv } from "./admin/export-csv";
import { estAnnulationStepUp, fetchAvecReauthentification } from "./admin/reauthentification";
import styles from "./admin-preuves-paiement.module.css";

/**
 * Panneau « Preuves de paiement » pour l'onglet Facturation.
 *
 * A : un client depose un recu (Wave / Orange Money) depuis son espace,
 * pour une facture qu'il doit regler.
 * B : en personne a l'agence, le reglement est enregistre avec la meme preuve.
 *
 * L'admin verifie le fichier contre sa consultation, accepte (la facture est
 * marquee payee) ou rejette (avec motif obligatoire). La preuve reste dans le
 * bucket prive ; le bouton « Voir le fichier » ouvre l'original.
 */

type Preuve = {
  id: string;
  tenant_id: string;
  tenant_name: string;
  invoice_kind: "billing_invoices" | "agency_invoices";
  invoice_number: string;
  amount_declared: number;
  amount_invoice: number | null;
  transaction_ref: string;
  file_name: string | null;
  mime_type: string;
  file_bytes: number;
  source: "site" | "agence";
  status: "en_attente" | "validee" | "rejetee";
  declared_by: string;
  created_at: string;
  rejection_reason: string | null;
};

type Statut = "en_attente" | "validees" | "rejetees";

function euro(centimes: number, devise = "XOF"): string {
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency: devise }).format(centimes / 100);
}

function dateFr(valeur: string): string {
  const d = new Date(valeur);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(d);
}

export function PanneauPreuvesPaiement({ peutGerer }: { peutGerer: boolean }) {
  const [statut, setStatut] = useState<Statut>("en_attente");
  const [preuves, setPreuves] = useState<Preuve[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [occupeId, setOccupeId] = useState<string | null>(null);
  const [motif, setMotif] = useState<Record<string, string>>({});
  const [reload, setReload] = useState(0);

  const sequence = useRef(0);

  const lire = useCallback(async () => {
    const mien = ++sequence.current;
    setChargement(true);
    setErreur(null);
    try {
      const reponse = await fetch(`/api/admin/agency/facturation/preuves?statut=${statut}&taille=50`, { cache: "no-store" });
      const corps = await reponse.json().catch(() => null);
      if (mien !== sequence.current) return;
      if (!reponse.ok) {
        setErreur(typeof corps?.error === "string" ? corps.error : "Impossible de lire les preuves.");
        setPreuves([]);
        return;
      }
      setPreuves(Array.isArray(corps?.preuves) ? corps.preuves : []);
    } catch {
      if (mien !== sequence.current) return;
      setErreur("Connexion impossible. Réessayez.");
      setPreuves([]);
    } finally {
      if (mien === sequence.current) setChargement(false);
    }
  }, [statut]);

  useEffect(() => {
    const id = setTimeout(() => {
      void lire();
    }, 0);
    return () => clearTimeout(id);
  }, [lire, reload]);

  async function valider(p: Preuve) {
    setOccupeId(p.id);
    setErreur(null);
    try {
      const reponse = await fetchAvecReauthentification(`/api/admin/agency/facturation/preuves/${p.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "valider" }),
      });
      // Échap ou voile fermé : le code personnel n'a pas été saisi, aucune
      // validation n'a eu lieu. L'écran ne doit pas afficher d'erreur.
      if (estAnnulationStepUp(reponse)) return;
      const corps = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        setErreur(typeof corps?.error === "string" ? corps.error : "Validation impossible.");
        return;
      }
      setReload((v) => v + 1);
    } catch {
      // Reseau coupe pendant l'appel : la preuve reste en attente, l'ecran
      // doit le dire plutot que laisser le bouton muet.
      setErreur("Connexion impossible. La preuve n’a pas été validée.");
    } finally {
      setOccupeId(null);
    }
  }

  async function rejeter(p: Preuve) {
    const raison = (motif[p.id] ?? "").trim();
    if (!raison || raison.length < 3) { setErreur("Précisez le motif du rejet."); return; }
    setOccupeId(p.id);
    setErreur(null);
    try {
      const reponse = await fetchAvecReauthentification(`/api/admin/agency/facturation/preuves/${p.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rejeter", raison }),
      });
      // Échap ou voile fermé : aucun rejet n'a été enregistré.
      if (estAnnulationStepUp(reponse)) return;
      const corps = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        setErreur(typeof corps?.error === "string" ? corps.error : "Rejet impossible.");
        return;
      }
      setReload((v) => v + 1);
    } catch {
      setErreur("Connexion impossible. La preuve n’a pas été rejetée.");
    } finally {
      setOccupeId(null);
    }
  }

  const enAttente = preuves.filter((p) => p.status === "en_attente").length;

  return (
    <PanneauConsole
      titre="Preuves de paiement"
      description="Photos / PDF de reçus déposés (Wave, Orange Money, virements…). Vérifiez contre votre relevé, puis validez ou rejetez."
    >
      <div className={styles.actionsHaut}>
        {(["en_attente", "validees", "rejetees"] as const).map((valeur) => (
          <button
            key={valeur}
            className={valeur === statut ? styles.ongletActif : styles.onglet}
            onClick={() => setStatut(valeur)}
            type="button"
          >
            {valeur === "en_attente" ? "En attente" : valeur === "validees" ? "Validées" : "Rejetées"}
            {valeur === "en_attente" && enAttente ? ` (${enAttente})` : ""}
          </button>
        ))}
        <Bouton variante="text" type="button" onClick={() => void lire()}>Actualiser</Bouton>
        {preuves.length > 0 && (
          <Bouton
            variante="secondary"
            type="button"
            onClick={() => {
              exporterListeCsv(
                "preuves-paiement",
                ["ID", "Espace", "Facture", "Montant déclaré", "Référence", "Source", "Statut", "Date"],
                preuves.map((preuve) => [
                  preuve.id.slice(0, 8),
                  preuve.tenant_name,
                  `${preuve.invoice_number} (${preuve.invoice_kind === "billing_invoices" ? "abonnement" : "prestation"})`,
                  preuve.amount_declared,
                  preuve.transaction_ref,
                  preuve.source === "site" ? "Envoyée par le site" : "Reçue en personne",
                  LIBELLES_STATUT_PREUVE[preuve.status] ?? preuve.status,
                  dateFr(preuve.created_at),
                ]),
              );
            }}
          >
            Exporter CSV
          </Bouton>
        )}
      </div>

      {erreur ? <p className="notice error" role="alert">{erreur}</p> : null}

      {chargement ? <Squelette lignes={4} colonnes={5} /> : null}

      {!chargement && preuves.length === 0 ? (
        <EtatVide
          titre={statut === "en_attente" ? "Aucune preuve en attente." : "Vide."}
          description={statut === "en_attente"
            ? "Quand un client dépose un reçu (ou que vous enregistrez un règlement en personne), les preuves apparaissent ici."
            : "Aucune preuve dans cette catégorie."}
        />
      ) : null}

      {!chargement && preuves.length > 0 ? (
        <div className={styles.liste}>
          {preuves.map((p) => {
            const lienFichier = `/api/admin/agency/facturation/preuves/${p.id}`;
            const ext = p.mime_type === "application/pdf" ? "PDF" : "image";
            const confiance = p.amount_invoice !== null && p.amount_declared === p.amount_invoice;
            return (
              <div key={p.id} className={styles.ligne}>
                <div className={styles.colPrincipale}>
                  <strong>{p.invoice_number}</strong>
                  <span className="muted">{p.tenant_name} · {p.source === "site" ? "par le site" : "en agence"}</span>
                </div>
                <div className={styles.colMontant}>
                  <strong>{euro(p.amount_declared)}</strong>
                  {p.amount_invoice !== null && (
                    <span className={confiance ? styles.ok : styles.ko}>
                      {confiance ? "montant concordant" : `sur la facture ${euro(p.amount_invoice)}`}
                    </span>
                  )}
                </div>
                <div className={styles.colMeta}>
                  <code className={styles.reference}>{p.transaction_ref}</code>
                  <span className="muted">{dateFr(p.created_at)} · {ext} · {(p.file_bytes / 1024).toFixed(0)} Ko</span>
                </div>
                <div className={styles.colActions}>
                  <a className={styles.lienVoir} href={lienFichier} target="_blank" rel="noreferrer noopener">Voir le fichier</a>
                  {peutGerer && statut === "en_attente" ? (
                    <>
                      <Bouton
                        variante="primary"
                        type="button"
                        disabled={occupeId === p.id}
                        onClick={() => void valider(p)}
                      >
                        {occupeId === p.id ? "…" : "Valider"}
                      </Bouton>
                      <Bouton
                        variante="secondary"
                        type="button"
                        disabled={occupeId === p.id}
                        onClick={() => void rejeter(p)}
                      >
                        Rejeter
                      </Bouton>
                      <input
                        className={styles.champRejet}
                        type="text"
                        placeholder="Motif du rejet (obligatoire)"
                        value={motif[p.id] ?? ""}
                        onChange={(e) => setMotif((m) => ({ ...m, [p.id]: e.target.value }))}
                        aria-label="Motif du rejet"
                      />
                    </>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </PanneauConsole>
  );
}
