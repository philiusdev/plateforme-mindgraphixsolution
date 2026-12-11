"use client";

import { useEffect, useState } from "react";

import { EtatVide, Squelette } from "@/components/ui";

import styles from "./panneau-resume-executif.module.css";
import { classesConsole, GrilleKpi, KpiConsole, type NomIcone } from "./console-ui";
import { nombre } from "./affichage";

type Reponse = {
  actifs_5min: number;
  actifs_60min: number;
  uniques_30j: number;
  connexions_30j: number;
  sites_joignables: number;
  sites_total: number;
  tenant_slug?: string | null;
};

/**
 * Synthèse exécutive — présence client.
 *
 * Chaque ligne provient directement de `customer_activity` (ou
 * de `sites.reachable`) : aucune donnée inventée, uniquement ce
 * que la sonde a effectivement enregistré.
 *
 * Avec `tenantSlug`, la lecture est bornee a cet espace ; sans la prop,
 * la synthese couvre toute la plateforme.
 */
export function PanneauResumeExecutif({ tenantSlug }: { tenantSlug?: string | null } = {}) {
  const slugDemande = tenantSlug?.trim() ?? "";
  const [donnees, setDonnees] = useState<Reponse | null>(null);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [tentative, setTentative] = useState(0);

  useEffect(() => {
    const controleur = new AbortController();
    async function lire() {
      try {
        const adresse = slugDemande
          ? `/api/admin/resume-executif?tenant=${encodeURIComponent(slugDemande)}`
          : "/api/admin/resume-executif";
        const reponse = await fetch(adresse, {
          cache: "no-store",
          signal: controleur.signal,
        });
        const corps = await reponse.json().catch(() => null);
        if (!reponse.ok) {
          throw new Error(corps && typeof corps === "object" && "error" in corps && typeof (corps as { error?: unknown }).error === "string"
            ? (corps as { error: string }).error
            : "La présence est indisponible.");
        }
        setDonnees(corps as Reponse);
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setErreur(cause instanceof Error ? cause.message : "La présence est indisponible.");
      } finally {
        if (!controleur.signal.aborted) setChargement(false);
      }
    }
    void lire();
    return () => controleur.abort();
  }, [tentative, slugDemande]);

  if (chargement) {
    return (
      <div className={styles.zone} aria-busy="true">
        <p className="muted">Chargement de la présence…</p>
        <Squelette lignes={4} colonnes={4} />
      </div>
    );
  }

  if (erreur) {
    return (
      <EtatVide
        titre="La présence est indisponible."
        description={erreur}>
        <button type="button" className="text-button" onClick={() => { setChargement(true); setErreur(null); setTentative((t) => t + 1); }}>Réessayer</button>
      </EtatVide>
    );
  }

  const perimetreNonApplique = Boolean(slugDemande) && donnees?.tenant_slug !== slugDemande;

  return (
    <div className={styles.zone}>
      <section className={classesConsole.enteteConsole}>
        <div>
          <p className="eyebrow">Synthèse exécutive</p>
          <h3>{slugDemande && !perimetreNonApplique ? `Clients en ligne — ${slugDemande}` : "Clients en ligne — maintenant"}</h3>
          <p className="muted">
            Nombre de clients distincts vus par les journaux d’activité dans les cinq et soixante dernières minutes.
            La lecture dépend de la sonde déployée ; aucun total ne peut être composé hors de ce que la base connaît.
          </p>
          {slugDemande && !perimetreNonApplique ? (
            <p className="muted">Présence de cet espace uniquement : les chiffres ci-dessous sont bornés à cet espace.</p>
          ) : null}
        </div>
      </section>

      {perimetreNonApplique ? (
        <p className="notice warning" role="alert">
          Le serveur n’a pas appliqué le périmètre de cet espace : les chiffres ci-dessous concernent toute la plateforme.
        </p>
      ) : null}

      <GrilleKpi>
        <KpiConsole
          icone={"users" as NomIcone}
          ton="vert"
          libelle="Clients en ligne — 5 min"
          valeur={String(donnees?.actifs_5min ?? 0)}
          note="distincts, derniers 5 min"
        />
        <KpiConsole
          icone={"users" as NomIcone}
          ton="orange"
          libelle="Clients en ligne — 60 min"
          valeur={String(donnees?.actifs_60min ?? 0)}
          note="distincts, dernière heure"
        />
        <KpiConsole
          icone={"users" as NomIcone}
          ton="bleu"
          libelle="Clients uniques — 30 j"
          valeur={nombre(donnees?.uniques_30j ?? 0)}
          note="distincts, 30 derniers jours"
        />
        <KpiConsole
          icone={"boutique" as NomIcone}
          ton="neutre"
          libelle="Sites joignables"
          valeur={`${donnees?.sites_joignables ?? 0}/${donnees?.sites_total ?? 0}`}
          note="au dernier sonde"
        />
      </GrilleKpi>

      <section className={styles.panneau} aria-labelledby="connexions-titre">
        <h4 id="connexions-titre">Activité de connexion</h4>
        <div className={styles.tableau}>
          <table>
            <caption className="visually-hidden">Activité de connexion</caption>
            <thead>
              <tr><th scope="col">Mesure</th><th scope="col">Valeur</th></tr>
            </thead>
            <tbody>
              <tr><th scope="row">Connexions enregistrées — 30 j</th><td>{nombre(donnees?.connexions_30j ?? 0)}</td></tr>
              <tr><th scope="row">Clients distincts — 30 j</th><td>{nombre(donnees?.uniques_30j ?? 0)}</td></tr>
              <tr><th scope="row">Sites joignables</th><td>{donnees?.sites_joignables ?? 0} / {donnees?.sites_total ?? 0}</td></tr>
            </tbody>
          </table>
        </div>
        <p className="muted">
          Les valeurs ne peuvent pas dépasser ce que les sondes sources sont capables d’écrire — une ligne reste vide tant que personne n’est connecté.
        </p>
      </section>
    </div>
  );
}
