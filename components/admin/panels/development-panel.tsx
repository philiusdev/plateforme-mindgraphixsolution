"use client";

import { useState, useCallback } from "react";
import { Panel, SectionHeader, KpiGrid, KpiCard, EmptyState } from "@/components/admin";
import { Bouton } from "@/components/ui/v2/bouton";
import { Badge } from "@/components/ui/v2/badge";
import { Tabs, TabList, Tab, TabPanels, TabPanel } from "@/components/ui/v2/tabs";
import { IconeCode, IconeActualiser, IconeAlerte, IconeCoche, IconeHorloge, IconeEclair, IconePlus, IconeCle } from "@/components/admin/console-ui";
import styles from "./development-panel.module.css";

interface DevelopmentPanelProps {
  relecture?: number;
  dashboard?: {
    development?: {
      deployments: Array<{
        id: string;
        site: { name: string; slug: string };
        commit: string;
        branche: string;
        statut: "en_attente" | "en_cours" | "reussi" | "echec" | "annule";
        dateDebut: string;
        dateFin?: string;
        duree?: number;
        url?: string;
      }>;
      taches: Array<{
        id: string;
        nom: string;
        type: "deploy" | "sync" | "backup" | "cleanup" | "renewal";
        statut: "planifiee" | "en_cours" | "terminee" | "echouee";
        datePlanifiee: string;
        dateDebut?: string;
        dateFin?: string;
        resultat?: string;
      }>;
      systeme: {
        cpu: number;
        memoire: number;
        disque: number;
        uptime: number;
        version: string;
        environnement: string;
      };
      github: {
        connecte: boolean;
        organisation?: string;
        reposTotal: number;
        reposActifs: number;
      };
      vercel: {
        connecte: boolean;
        equipe?: string;
        projetsTotal: number;
        projetsActifs: number;
      };
    };
    metrics?: any;
  };
  filtresDemandes?: any;
  setFiltresDemandes?: any;
  filtresSites?: any;
  setFiltresSites?: any;
  filtresEspaces?: any;
  setFiltresEspaces?: any;
  vueSupport?: any;
  setVueSupport?: any;
  demandeAgenceRechercheId?: any;
  setDemandeAgenceRechercheId?: any;
  demandeAgenceAttenteNonce?: any;
  setDemandeAgenceAttenteNonce?: any;
  devisAgenceAOuvrir?: any;
  setDevisAgenceAOuvrir?: any;
  sectionSiteRecherche?: any;
  setSectionSiteRecherche?: any;
  clientCible?: any;
  setClientCible?: any;
  termeActiviteRecherche?: any;
  setTermeActiviteRecherche?: any;
  factureRechercheEpinglee?: any;
  setFactureRechercheEpinglee?: any;
  siteRechercheId?: any;
  setSiteRechercheId?: any;
  espaceRechercheId?: any;
  setEspaceRechercheId?: any;
  selectionDemandeRecherche?: any;
  setSelectionDemandeRecherche?: any;
  naviguerVersOnglet?: any;
  rafraichir?: any;
  actualisationEnCours?: boolean;
  ajouter?: any;
  role?: string;
  theme?: string;
  setTheme?: any;
  densite?: string;
  setDensite?: any;
  autoActif?: boolean;
  setAutoActif?: any;
  intervalleAuto?: number;
  setIntervalleAuto?: any;
  sonActif?: boolean;
  setSonActif?: any;
  notificationsNonLues?: number;
  setNotificationsNonLues?: any;
  enLigne?: boolean;
  busy?: boolean;
  setBusy?: any;
  navigationRepliee?: boolean;
  setNavigationRepliee?: any;
  lues?: Set<string>;
  setLues?: any;
  lire?: any;
  ecrire?: any;
  ecrireSimple?: any;
  renouvelerCles?: any;
  creerProjet?: any;
  changerArchiveSite?: any;
  supprimerEspaceClient?: any;
  supprimerSite?: any;
}

const STATUT_DEPLOY: Record<string, { label: string; ton: "vert" | "orange" | "rouge" | "bleu" | "neutre" }> = {
  en_attente: { label: "En attente", ton: "bleu" },
  en_cours: { label: "En cours", ton: "orange" },
  reussi: { label: "Reussi", ton: "vert" },
  echec: { label: "Echec", ton: "rouge" },
  annule: { label: "Annule", ton: "neutre" },
};

const STATUT_TACHE: Record<string, { label: string; ton: "vert" | "orange" | "rouge" | "bleu" | "neutre" }> = {
  planifiee: { label: "Planifiee", ton: "bleu" },
  en_cours: { label: "En cours", ton: "orange" },
  terminee: { label: "Terminee", ton: "vert" },
  echouee: { label: "Echouee", ton: "rouge" },
};

const formatDuree = (secondes: number) => {
  if (secondes < 60) return `${secondes}s`;
  if (secondes < 3600) return `${Math.floor(secondes / 60)}m ${secondes % 60}s`;
  return `${Math.floor(secondes / 3600)}h ${Math.floor((secondes % 3600) / 60)}m`;
};

export function DevelopmentPanel({
  dashboard,
  rafraichir,
  actualisationEnCours,
  ajouter,
}: DevelopmentPanelProps) {
  const deployments = dashboard?.development?.deployments ?? [];
  const taches = dashboard?.development?.taches ?? [];
  const systeme = dashboard?.development?.systeme;
  const github = dashboard?.development?.github;
  const vercel = dashboard?.development?.vercel;
  const [ongletActif, setOngletActif] = useState<"deployments" | "taches" | "systeme" | "integrations">("deployments");

  const handleActualiser = useCallback(() => {
    rafraichir?.();
  }, [rafraichir]);

  if (!dashboard) {
    return <div className={styles.devPanel}><div className="panel-loading">Chargement du developpement…</div></div>;
  }

  const deploymentsEnCours = deployments.filter(d => d.statut === "en_cours" || d.statut === "en_attente").length;
  const deploymentsEchec = deployments.filter(d => d.statut === "echec").length;
  const tachesEnCours = taches.filter(t => t.statut === "en_cours").length;
  const tachesEchouees = taches.filter(t => t.statut === "echouee").length;

  return (
    <div className={styles.devPanel}>
      <SectionHeader
        categorie="Developpement"
        titre="Deploiement & Infrastructure"
        description="GitHub, Vercel, taches planifiees et monitoring systeme"
        actions={
          <Bouton onClick={handleActualiser} disabled={actualisationEnCours} aria-busy={actualisationEnCours} icone={<IconeActualiser className={actualisationEnCours ? styles.spinning : ""} />}>
            Actualiser
          </Bouton>
        }
      />

      <Panel>
        <KpiGrid>
          <KpiCard icone="code" ton="bleu" libelle="Deploiements en cours" valeur={deploymentsEnCours} notePrioritaire={deploymentsEnCours > 0} />
          <KpiCard icone="alerte" ton="rouge" libelle="Echecs recents" valeur={deploymentsEchec} notePrioritaire={deploymentsEchec > 0} />
          <KpiCard icone="eclair" ton="orange" libelle="Taches actives" valeur={tachesEnCours} />
          <KpiCard icone="coche" ton="vert" libelle="Taches echouees" valeur={tachesEchouees} notePrioritaire={tachesEchouees > 0} />
        </KpiGrid>
      </Panel>

      <Tabs valeur={ongletActif} surChangement={(v: string) => setOngletActif(v as any)} className={styles.tabs}>
        <TabList>
          <Tab valeur="deployments">
            <IconeCode /> Deploiements <span className={styles.tabCount}>{deployments.length}</span>
          </Tab>
          <Tab valeur="taches">
            <IconeHorloge /> Taches planifiees <span className={styles.tabCount}>{taches.length}</span>
          </Tab>
          <Tab valeur="systeme">
            <IconeEclair /> Systeme
          </Tab>
          <Tab valeur="integrations">
            <IconePlus /> Integrations
          </Tab>
        </TabList>

        <TabPanels>
          <TabPanel valeur="deployments">
            <div className={styles.tableWrapper}>
              {deployments.length === 0 ? (
                <EmptyState variant="default" titre="Aucun deploiement" description="Les deploiements apparaitront ici lorsqu'ils seront declenches." taille="md" />
              ) : (
                <table className={styles.dataTable}>
                  <thead>
                    <tr>
                      <th>Site</th>
                      <th>Commit</th>
                      <th>Branche</th>
                      <th>Statut</th>
                      <th>Debut</th>
                      <th>Duree</th>
                      <th>URL</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deployments.map((deploy) => {
                      const config = STATUT_DEPLOY[deploy.statut] || { label: deploy.statut, ton: "neutre" as const };
                      return (
                        <tr key={deploy.id}>
                          <td>
                            <div style={{ fontWeight: 500 }}>{deploy.site.name}</div>
                            <div style={{ fontSize: "var(--ui-text-small)", color: "var(--console-doux)" }}>{deploy.site.slug}</div>
                          </td>
                          <td><code>{deploy.commit.slice(0, 8)}</code></td>
                          <td>{deploy.branche}</td>
                          <td><Badge ton={config.ton} taille="small">{config.label}</Badge></td>
                          <td>{new Date(deploy.dateDebut).toLocaleString("fr-FR")}</td>
                          <td>{deploy.duree ? formatDuree(deploy.duree) : "—"}</td>
                          <td>{deploy.url ? <a href={deploy.url} target="_blank" rel="noopener noreferrer">Voir</a> : "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </TabPanel>

          <TabPanel valeur="taches">
            <div className={styles.tableWrapper}>
              {taches.length === 0 ? (
                <EmptyState variant="default" titre="Aucune tache planifiee" description="Les taches cron apparaitront ici." taille="md" />
              ) : (
                <table className={styles.dataTable}>
                  <thead>
                    <tr>
                      <th>Nom</th>
                      <th>Type</th>
                      <th>Statut</th>
                      <th>Planifiee</th>
                      <th>Debut</th>
                      <th>Fin</th>
                      <th>Resultat</th>
                    </tr>
                  </thead>
                  <tbody>
                    {taches.map((tache) => {
                      const config = STATUT_TACHE[tache.statut] || { label: tache.statut, ton: "neutre" as const };
                      return (
                        <tr key={tache.id}>
                          <td>{tache.nom}</td>
                          <td><code>{tache.type}</code></td>
                          <td><Badge ton={config.ton} taille="small">{config.label}</Badge></td>
                          <td>{new Date(tache.datePlanifiee).toLocaleString("fr-FR")}</td>
                          <td>{tache.dateDebut ? new Date(tache.dateDebut).toLocaleString("fr-FR") : "—"}</td>
                          <td>{tache.dateFin ? new Date(tache.dateFin).toLocaleString("fr-FR") : "—"}</td>
                          <td>{tache.resultat || "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </TabPanel>

          <TabPanel valeur="systeme">
            {systeme && (
              <div className={styles.systemGrid}>
                <Panel header={{ titre: "Ressources systeme" }}>
                  <div className={styles.metricRow}>
                    <div className={styles.metricItem}>
                      <span className={styles.metricLabel}>CPU</span>
                      <div className={styles.metricBar}>
                        <div
                          className={styles.metricFill}
                          style={{ width: `${systeme.cpu}%`, background: systeme.cpu > 80 ? "var(--console-danger)" : systeme.cpu > 60 ? "var(--console-accent)" : "var(--console-succes)" }}
                        />
                      </div>
                      <span className={styles.metricValue}>{systeme.cpu}%</span>
                    </div>
                    <div className={styles.metricItem}>
                      <span className={styles.metricLabel}>Memoire</span>
                      <div className={styles.metricBar}>
                        <div
                          className={styles.metricFill}
                          style={{ width: `${systeme.memoire}%`, background: systeme.memoire > 80 ? "var(--console-danger)" : systeme.memoire > 60 ? "var(--console-accent)" : "var(--console-succes)" }}
                        />
                      </div>
                      <span className={styles.metricValue}>{systeme.memoire}%</span>
                    </div>
                    <div className={styles.metricItem}>
                      <span className={styles.metricLabel}>Disque</span>
                      <div className={styles.metricBar}>
                        <div
                          className={styles.metricFill}
                          style={{ width: `${systeme.disque}%`, background: systeme.disque > 80 ? "var(--console-danger)" : systeme.disque > 60 ? "var(--console-accent)" : "var(--console-succes)" }}
                        />
                      </div>
                      <span className={styles.metricValue}>{systeme.disque}%</span>
                    </div>
                  </div>
                </Panel>

                <Panel header={{ titre: "Informations serveur" }}>
                  <dl className={styles.infoList}>
                    <div><dt>Uptime</dt><dd>{Math.floor(systeme.uptime / 86400)}j {Math.floor((systeme.uptime % 86400) / 3600)}h</dd></div>
                    <div><dt>Version</dt><dd>{systeme.version}</dd></div>
                    <div><dt>Environnement</dt><dd>{systeme.environnement}</dd></div>
                  </dl>
                </Panel>
              </div>
            )}
          </TabPanel>

          <TabPanel valeur="integrations">
            <div className={styles.integrationsGrid}>
              <Panel header={{ titre: "GitHub", description: github?.connecte ? `Connecte a ${github.organisation || "l'organisation"}` : "Non connecte" }}>
                <dl className={styles.infoList}>
                  <div><dt>Statut</dt><dd><Badge ton={github?.connecte ? "vert" : "rouge"} taille="small">{github?.connecte ? "Connecte" : "Deconnecte"}</Badge></dd></div>
                  <div><dt>Organisation</dt><dd>{github?.organisation || "—"}</dd></div>
                  <div><dt>Depots total</dt><dd>{github?.reposTotal || 0}</dd></div>
                  <div><dt>Depots actifs</dt><dd>{github?.reposActifs || 0}</dd></div>
                </dl>
                {!github?.connecte && (
                  <Bouton icone={<IconePlus />} onClick={() => ajouter?.("bleu", "Connexion GitHub non implementee dans cette demo")}>
                    Connecter GitHub
                  </Bouton>
                )}
              </Panel>

              <Panel header={{ titre: "Vercel", description: vercel?.connecte ? `Connecte a ${vercel.equipe || "l'equipe"}` : "Non connecte" }}>
                <dl className={styles.infoList}>
                  <div><dt>Statut</dt><dd><Badge ton={vercel?.connecte ? "vert" : "rouge"} taille="small">{vercel?.connecte ? "Connecte" : "Deconnecte"}</Badge></dd></div>
                  <div><dt>Equipe</dt><dd>{vercel?.equipe || "—"}</dd></div>
                  <div><dt>Projets total</dt><dd>{vercel?.projetsTotal || 0}</dd></div>
                  <div><dt>Projets actifs</dt><dd>{vercel?.projetsActifs || 0}</dd></div>
                </dl>
                {!vercel?.connecte && (
                  <Bouton icone={<IconePlus />} onClick={() => ajouter?.("bleu", "Connexion Vercel non implementee dans cette demo")}>
                    Connecter Vercel
                  </Bouton>
                )}
              </Panel>
            </div>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </div>
  );
}