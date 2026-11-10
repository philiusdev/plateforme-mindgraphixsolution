"use client";

import { useEffect, useState } from "react";

import { KpiCard, Squelette, EtatVide } from "@/components/ui";

import { compter } from "./affichage";

type Sante = {
  statut: "ok" | "degrade" | "panne";
  timestamp: string;
  composants: Array<{ nom: string; statut: string; message?: string }>;
  resume: { totalComposants: number; composantsEnPanne: number; tauxReussiteGlobal: number };
};

type Metriques = {
  totalRequetes: number;
  tauxErreur: number;
  tempsReponseMoyen: number;
  connexionsActives: number;
};

type Alerte = {
  id: number | string;
  type: string;
  severite: string;
  message: string;
  resolu: boolean;
  created_at: string;
};

type Job = {
  id: string;
  type: string;
  status: string;
  tentatives: number;
  createdAt?: string;
  created_at?: string;
};

type Workflow = {
  id: string;
  nom: string;
  actif: boolean;
  declencheur: string;
  actions: number;
};

type Sauvegarde = {
  id: string;
  type: string;
  statut: string;
  createdAt: string;
};

export function PlateformeAvancee() {
  const [sante, setSante] = useState<Sante | null>(null);
  const [metriques, setMetriques] = useState<Metriques | null>(null);
  const [alertes, setAlertes] = useState<Alerte[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [sauvegardes, setSauvegardes] = useState<Sauvegarde[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let actif = true;
    async function charger() {
      setChargement(true);
      setErreur(null);
      try {
        const [resSante, resMetriques, resAlertes, resJobs, resWorkflows, resBackups] =
          await Promise.all([
            fetch("/api/v1/monitoring/health").then((r) => r.json()),
            fetch("/api/v1/monitoring/metrics").then((r) => r.json()),
            fetch("/api/v1/monitoring/alerts").then((r) => r.json()),
            fetch("/api/v1/jobs").then((r) => r.json()),
            fetch("/api/v1/workflows").then((r) => r.json()),
            fetch("/api/v1/backup").then((r) => r.json()),
          ]);

        if (!actif) return;
        setSante(resSante);
        setMetriques(resMetriques?.summary ?? resMetriques);
        setAlertes(Array.isArray(resAlertes.alertes) ? resAlertes.alertes : []);
        setJobs(Array.isArray(resJobs.jobs) ? resJobs.jobs : []);
        setWorkflows(
          Array.isArray(resWorkflows.workflows)
            ? resWorkflows.workflows.map((w: any) => ({
                id: w.id,
                nom: w.nom,
                actif: w.actif,
                declencheur: w.declencheur,
                actions: Array.isArray(w.actions) ? w.actions.length : (w.actions ?? 0),
              }))
            : [],
        );
        setSauvegardes(Array.isArray(resBackups.sauvegardes) ? resBackups.sauvegardes : []);
      } catch (e) {
        if (actif) setErreur(e instanceof Error ? e.message : "Erreur de chargement");
      } finally {
        if (actif) setChargement(false);
      }
    }
    void charger();
    return () => { actif = false; };
  }, []);

  if (chargement) return <Squelette lignes={8} colonnes={3} />;

  if (erreur) {
    return (
      <div className="etat-erreur" role="alert">
        <p>{erreur}</p>
      </div>
    );
  }
  return (
    <div className="plateforme-avancee">
      <section aria-labelledby="titre-sante">
        <h3 id="titre-sante">Santé de la plateforme</h3>
        <div className="kpi-grid">
          <KpiCard libelle="Statut" valeur={sante?.statut ?? "—"} ton={sante?.statut === "ok" ? "vert" : sante?.statut === "panne" ? "rouge" : "orange"} />
          <KpiCard libelle="Composants" valeur={sante ? `${sante.resume.totalComposants - sante.resume.composantsEnPanne}/${sante.resume.totalComposants}` : "—"} />
          <KpiCard libelle="Taux de réussite" valeur={sante ? `${sante.resume.tauxReussiteGlobal}%` : "—"} />
          <KpiCard libelle="Dernier check" valeur={sante ? new Date(sante.timestamp).toLocaleTimeString("fr-FR") : "—"} />
        </div>
        {sante?.composants?.length ? (
          <ul className="checks-liste">
            {sante.composants.map((c) => (
              <li key={c.nom} className={`check check-${c.statut}`}>
                <span className="check-nom">{c.nom}</span>
                <span className="check-statut">{c.statut}</span>
                {c.message && <span className="check-erreur">{c.message}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <EtatVide titre="Aucun check de santé." />
        )}
      </section>
      {metriques && (
        <section aria-labelledby="titre-metriques">
          <h3 id="titre-metriques">Métriques</h3>
          <div className="kpi-grid">
            <KpiCard libelle="Requêtes totales" valeur={metriques.totalRequetes} />
            <KpiCard libelle="Taux d'erreur" valeur={`${metriques.tauxErreur}%`} />
            <KpiCard libelle="Temps moyen" valeur={`${metriques.tempsReponseMoyen}ms`} />
            <KpiCard libelle="Connexions actives" valeur={metriques.connexionsActives} />
          </div>
        </section>
      )}
      <section aria-labelledby="titre-alertes">
        <h3 id="titre-alertes">Alertes ({alertes.length})</h3>
        {alertes.length === 0 ? (
          <EtatVide titre="Aucune alerte active." />
        ) : (
          <ul className="alertes-liste">
            {alertes.map((a) => (
              <li key={a.id} className={`alerte alerte-${a.severite}`}>
                <strong>{a.type}</strong>
                <p>{a.message}</p>
                <span className="alerte-date">{new Date(a.created_at).toLocaleString("fr-FR")}</span>
                {a.resolu && <span className="alerte-resolu">Résolue</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="titre-jobs">
        <h3 id="titre-jobs">Jobs ({jobs.length})</h3>
        {jobs.length === 0 ? (
          <EtatVide titre="Aucun job en attente." />
        ) : (
          <table className="table-jobs">
            <caption className="visually-hidden">Jobs en attente de la plateforme</caption>
            <thead>
              <tr>
                <th scope="col">ID</th>
                <th scope="col">Type</th>
                <th scope="col">Statut</th>
                <th scope="col">Tentatives</th>
                <th scope="col">Créé le</th>
              </tr>
            </thead>
            <tbody>
              {jobs.slice(0, 20).map((j) => (
                <tr key={j.id}>
                  <td>{j.id}</td><td>{j.type}</td><td>{j.status}</td><td>{j.tentatives}</td>
                  <td>{(j.createdAt ?? j.created_at) ? new Date((j.createdAt ?? j.created_at) as string).toLocaleString("fr-FR") : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section aria-labelledby="titre-workflows">
        <h3 id="titre-workflows">Workflows ({workflows.length})</h3>
        {workflows.length === 0 ? (
          <EtatVide titre="Aucun workflow configuré." />
        ) : (
          <ul className="workflows-liste">
            {workflows.map((w) => (
              <li key={w.id} className="workflow-item">
                <strong>{w.nom}</strong>
                <span className={`workflow-statut ${w.actif ? "actif" : "inactif"}`}>{w.actif ? "Actif" : "Inactif"}</span>
                <span className="workflow-declencheur">{w.declencheur}</span>
                <span className="workflow-actions">{compter(w.actions, "action", "actions")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="titre-backups">
        <h3 id="titre-backups">Sauvegardes ({sauvegardes.length})</h3>
        {sauvegardes.length === 0 ? (
          <EtatVide titre="Aucune sauvegarde." />
        ) : (
          <ul className="backups-liste">
            {sauvegardes.map((b) => (
              <li key={b.id} className="backup-item">
                <strong>{b.id}</strong>
                <span className="backup-type">{b.type}</span>
                <span className={`backup-statut ${b.statut}`}>{b.statut}</span>
                <span className="backup-date">{new Date(b.createdAt).toLocaleString("fr-FR")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}