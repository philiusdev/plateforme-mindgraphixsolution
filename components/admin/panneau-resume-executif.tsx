"use client";

import { useEffect, useState } from "react";

import { EtatVide, Squelette } from "@/components/ui";

import styles from "./panneau-resume-executif.module.css";
import { classesConsole, GrilleKpi, KpiConsole, type NomIcone } from "./console-ui";
import { compter, nombre } from "./affichage";

type Boutique = { commandes: number; revenus: number };
type Reponse = {
  global: {
    commandes: number;
    revenus: number;
    ventes_payees: number;
    clients: number;
    panier_moyen: number;
  };
  boutiques: Record<string, Boutique>;
};

const BOUTIQUES_ORDONNEES: { slug: string; libelle: string }[] = [
  { slug: "royal-shop", libelle: "Royal Shop" },
  { slug: "faso-mode", libelle: "Faso Mode" },
];

function depuisFrancaise(montant: number) {
  if (!Number.isFinite(montant)) return "—";
  return `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(montant)} FCFA`;
}

function libelle(signal: string) {
  return signal === "royal-shop" ? "Royal Shop" : signal === "faso-mode" ? "Faso Mode" : signal;
}

/**
 * Synthèse exécutive — rédige automatiquement la lecture utile.
 *
 * Sans prop = résumé global de l'agence (tous les magasins).
 * Avec `boutique=<slug>` = lecture filtrée sur un magasin unique.
 */
export function PanneauResumeExecutif({ boutique }: { boutique?: string | null } = {}) {
  const [donnees, setDonnees] = useState<Reponse | null>(null);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    const controleur = new AbortController();
    async function lire() {
      try {
        const url = boutique
          ? `/api/admin/resume-executif?boutique=${encodeURIComponent(boutique)}`
          : "/api/admin/resume-executif";
        const reponse = await fetch(url, {
          cache: "no-store",
          signal: controleur.signal,
        });
        const corps = await reponse.json().catch(() => null);
        if (!reponse.ok) {
          throw new Error(corps && typeof corps === "object" && "error" in corps && typeof (corps as { error?: unknown }).error === "string"
            ? (corps as { error: string }).error
            : "Les indicateurs sont indisponibles.");
        }
        setDonnees(corps as Reponse);
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setErreur(cause instanceof Error ? cause.message : "Les indicateurs sont indisponibles.");
      } finally {
        if (!controleur.signal.aborted) setChargement(false);
      }
    }
    void lire();
    return () => controleur.abort();
  }, [boutique]);

  const global = donnees?.global;
  const boutiquesFiltrees = donnees?.boutiques ?? {};
  const titres = boutique
    ? [libelle(boutique)]
    : BOUTIQUES_ORDONNEES.map((b) => b.slug);

  if (chargement) {
    return (
      <div className={styles.zone} aria-busy="true">
        <p className="muted">Chargement des indicateurs…</p>
        <Squelette lignes={4} colonnes={4} />
      </div>
    );
  }

  if (erreur) {
    return (
      <EtatVide
        titre="Les indicateurs sont indisponibles."
        description={erreur}>
        <button type="button" className="text-button" onClick={() => { setChargement(true); setErreur(null); }}>Réessayer</button>
      </EtatVide>
    );
  }

  return (
    <div className={styles.zone}>
      <section className={classesConsole.enteteConsole}>
        <div>
          <p className="eyebrow">Synthèse exécutive</p>
          <h3>{boutique ? `${libelle(boutique)} en un coup d’œil` : "La plateforme en un coup d’œil"}</h3>
          <p className="muted">
            {boutique
              ? "Chiffres magasin agrégés pour ce tenant uniquement."
              : "Les chiffres ci-dessous agrègent Faso Mode et Royal Shop depuis la base. Mise à jour à chaque chargement."}
          </p>
        </div>
      </section>

      <GrilleKpi>
        <KpiConsole
          icone={"boutique" as NomIcone}
          ton="neutre"
          libelle="Commandes"
          valeur={String(global?.commandes ?? 0)}
          note="sur l’historique connu"
        />
        <KpiConsole
          icone={"facture" as NomIcone}
          ton="vert"
          libelle="Chiffre d’affaires"
          valeur={depuisFrancaise(global?.revenus ?? 0)}
          note="encaissé + à encaisser"
        />
        <KpiConsole
          icone={"users" as NomIcone}
          ton="bleu"
          libelle="Clients identifiés"
          valeur={String(global?.clients ?? 0)}
          note={boutique ? "non filtré par boutique" : "distincts dans les journaux"}
        />
        <KpiConsole
          icone={"facture" as NomIcone}
          ton="orange"
          libelle="Ventes livrées"
          valeur={String(global?.ventes_payees ?? 0)}
          note={boutique ? "non filtré par boutique" : "paiement validé ou en cours"}
        />
      </GrilleKpi>

      <section className={styles.panneau} aria-labelledby="boutiques-titre">
        <h4 id="boutiques-titre">Chiffre d’affaires par boutique</h4>
        <div className={styles.tableau}>
          <table>
            <caption className="visually-hidden">Chiffre d’affaires par boutique</caption>
            <thead>
              <tr><th scope="col">Boutique</th><th scope="col">Commandes</th><th scope="col">Revenu</th></tr>
            </thead>
            <tbody>
              {titres.map((slug) => {
                const b = boutiquesFiltrees[slug];
                if (!b) return null;
                return (
                  <tr key={slug}>
                    <th scope="row">{libelle(slug)}</th>
                    <td>{nombre(b.commandes)}</td>
                    <td>{depuisFrancaise(b.revenus)}</td>
                  </tr>
                );
              })}
              {!boutique && (
                <tr className={styles.total}>
                  <th scope="row">Total</th>
                  <td>{nombre(global?.commandes ?? 0)}</td>
                  <td>{depuisFrancaise(global?.revenus ?? 0)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
