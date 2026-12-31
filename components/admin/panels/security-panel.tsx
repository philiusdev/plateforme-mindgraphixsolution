"use client";

import { useState, useCallback } from "react";
import { Panel, SectionHeader, KpiGrid, KpiCard, EmptyState } from "@/components/admin";
import { Bouton } from "@/components/ui/v2/bouton";
import { Badge } from "@/components/ui/v2/badge";
import { Tabs, TabList, Tab, TabPanels, TabPanel } from "@/components/ui/v2/tabs";
import { Interrupteur } from "@/components/ui/v2/interrupteur";
import { IconeBouclier, IconeActualiser, IconeUtilisateurs, IconeCle, IconeAlerte, IconeHorloge, IconeCoche, IconeX } from "@/components/admin/console-ui";
import styles from "./security-panel.module.css";

interface SecurityPanelProps {
  relecture?: number;
  dashboard?: {
    security?: {
      sessions: Array<{
        id: string;
        user: { name: string; email: string };
        ip: string;
        userAgent: string;
        dateCreation: string;
        derniereActivite: string;
        mfa: boolean;
        pays?: string;
      }>;
      auditLog: Array<{
        id: string;
        action: string;
        auteur: { name: string; email: string };
        cible?: string;
        date: string;
        ip: string;
        succes: boolean;
      }>;
      tauxLimites: Array<{
        endpoint: string;
        limite: number;
        restant: number;
        resetDans: number;
      }>;
      mfaStats: {
        totalUtilisateurs: number;
        avecMfa: number;
        sansMfa: number;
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

export function SecurityPanel({
  dashboard,
  rafraichir,
  actualisationEnCours,
  ajouter,
}: SecurityPanelProps) {
  const sessions = dashboard?.security?.sessions ?? [];
  const auditLog = dashboard?.security?.auditLog ?? [];
  const tauxLimites = dashboard?.security?.tauxLimites ?? [];
  const mfaStats = dashboard?.security?.mfaStats;
  const [ongletActif, setOngletActif] = useState<"sessions" | "audit" | "taux" | "mfa">("sessions");

  const handleActualiser = useCallback(() => {
    rafraichir?.();
  }, [rafraichir]);

  if (!dashboard) {
    return <div className={styles.securityPanel}><div className="panel-loading">Chargement de la securite…</div></div>;
  }

  return (
    <div className={styles.securityPanel}>
      <SectionHeader
        categorie="Securite"
        titre="Centre de securite"
        description="Sessions actives, journal d'audit, taux limites et authentification a deux facteurs"
        actions={
          <Bouton onClick={handleActualiser} desactive={actualisationEnCours} chargement={actualisationEnCours} icone={<IconeActualiser />}>
            Actualiser
          </Bouton>
        }
      />

      {mfaStats && (
        <Panel>
          <KpiGrid>
            <KpiCard icone={<IconeUtilisateurs />} ton="bleu" libelle="Utilisateurs totaux" valeur={mfaStats.totalUtilisateurs} />
            <KpiCard icone={<IconeBouclier />} ton="vert" libelle="Avec 2FA" valeur={mfaStats.avecMfa} note={`${Math.round((mfaStats.avecMfa / mfaStats.totalUtilisateurs) * 100)}%`} notePrioritaire={mfaStats.sansMfa > 0} />
            <KpiCard icone={<IconeAlerte />} ton="rouge" libelle="Sans 2FA" valeur={mfaStats.sansMfa} notePrioritaire={mfaStats.sansMfa > 0} />
            <KpiCard icone={<IconeHorloge />} ton="orange" libelle="Sessions actives" valeur={sessions.length} />
          </KpiGrid>
        </Panel>
      )}

      <Tabs valeur={ongletActif} surChangement={(v: string) => setOngletActif(v as any)} className={styles.tabs}>
        <TabList>
          <Tab valeur="sessions">
            <IconeUtilisateurs /> Sessions actives <span className={styles.tabCount}>{sessions.length}</span>
          </Tab>
          <Tab valeur="audit">
            <IconeHorloge /> Journal d&#39;audit <span className={styles.tabCount}>{auditLog.length}</span>
          </Tab>
          <Tab valeur="taux">
            <IconeAlerte /> Taux limites <span className={styles.tabCount}>{tauxLimites.length}</span>
          </Tab>
          <Tab valeur="mfa">
            <IconeCle /> Authentification 2FA
          </Tab>
        </TabList>

        <TabPanels>
          <TabPanel valeur="sessions">
            <div className={styles.tableWrapper}>
              {sessions.length === 0 ? (
                <EmptyState variant="default" titre="Aucune session active" description="Aucune session utilisateur n'est actuellement active." taille="md" />
              ) : (
                <table className={styles.dataTable}>
                  <thead>
                    <tr>
                      <th>Utilisateur</th>
                      <th>IP / Pays</th>
                      <th>Navigateur</th>
                      <th>Creee le</th>
                      <th>Derniere activite</th>
                      <th>2FA</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sessions.map((session) => (
                      <tr key={session.id}>
                        <td>
                          <div style={{ fontWeight: 500 }}>{session.user.name}</div>
                          <div style={{ fontSize: "var(--ui-text-small)", color: "var(--console-doux)" }}>{session.user.email}</div>
                        </td>
                        <td>
                          <code>{session.ip}</code>
                          {session.pays && <span style={{ marginLeft: "var(--espace-2)", color: "var(--console-doux)" }}>{session.pays}</span>}
                        </td>
                        <td style={{ maxWidth: "200px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {session.userAgent}
                        </td>
                        <td>{new Date(session.dateCreation).toLocaleString("fr-FR")}</td>
                        <td>{new Date(session.derniereActivite).toLocaleString("fr-FR")}</td>
                        <td>
                          <Badge ton={session.mfa ? "vert" : "orange"} taille="small">
                            {session.mfa ? "Active" : "Non active"}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </TabPanel>

          <TabPanel valeur="audit">
            <div className={styles.tableWrapper}>
              {auditLog.length === 0 ? (
                <EmptyState variant="default" titre="Aucune entree d'audit" description="Les actions administratives apparaitront ici." taille="md" />
              ) : (
                <table className={styles.dataTable}>
                  <thead>
                    <tr>
                      <th>Action</th>
                      <th>Auteur</th>
                      <th>Cible</th>
                      <th>Date</th>
                      <th>IP</th>
                      <th>Resultat</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLog.map((entry) => (
                      <tr key={entry.id}>
                        <td>{entry.action}</td>
                        <td>
                          <div style={{ fontWeight: 500 }}>{entry.auteur.name}</div>
                          <div style={{ fontSize: "var(--ui-text-small)", color: "var(--console-doux)" }}>{entry.auteur.email}</div>
                        </td>
                        <td>{entry.cible || "—"}</td>
                        <td>{new Date(entry.date).toLocaleString("fr-FR")}</td>
                        <td><code>{entry.ip}</code></td>
                        <td>
                          <Badge ton={entry.succes ? "vert" : "rouge"} taille="small">
                            {entry.succes ? "Succes" : "Echec"}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </TabPanel>

          <TabPanel valeur="taux">
            <div className={styles.tableWrapper}>
              {tauxLimites.length === 0 ? (
                <EmptyState variant="default" titre="Aucune limite de taux" description="Les limites de taux API apparaitront ici." taille="md" />
              ) : (
                <table className={styles.dataTable}>
                  <thead>
                    <tr>
                      <th>Endpoint</th>
                      <th>Limite</th>
                      <th>Restant</th>
                      <th>Utilisation</th>
                      <th>Reset dans</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tauxLimites.map((limite) => (
                      <tr key={limite.endpoint}>
                        <td><code>{limite.endpoint}</code></td>
                        <td>{limite.limite}</td>
                        <td>{limite.restant}</td>
                        <td>
                          <div style={{ height: 8, background: "var(--console-surface-2)", borderRadius: "var(--puce)", overflow: "hidden" }}>
                            <div
                              style={{
                                height: "100%",
                                width: `${((limite.limite - limite.restant) / limite.limite) * 100}%`,
                                background: limite.restant / limite.limite < 0.2 ? "var(--console-danger)" : limite.restant / limite.limite < 0.5 ? "var(--console-accent)" : "var(--console-succes)",
                                borderRadius: "var(--puce)",
                                transition: "width var(--transition) var(--ease)",
                              }}
                            />
                          </div>
                        </td>
                        <td>{Math.ceil(limite.resetDans / 60)} min</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </TabPanel>

          <TabPanel valeur="mfa">
            <Panel>
              <h3 style={{ margin: "0 0 var(--espace-4)", fontSize: "var(--ui-text-section-heading)" }}>Configuration de l&#39;authentification a deux facteurs</h3>
              <p style={{ color: "var(--console-doux)", marginBottom: "var(--espace-5)" }}>
                La 2FA (TOTP) ajoute une couche de securite en exigeant un code genere par une application d&#39;authentification
                (Google Authenticator, Authy, 1Password, etc.) en plus du mot de passe.
              </p>
              <div className={styles.mfaSettings}>
                <div className={styles.mfaItem}>
                  <div>
                    <strong>2FA obligatoire pour les administrateurs</strong>
                    <p style={{ fontSize: "var(--ui-text-small)", color: "var(--console-doux)", margin: "var(--espace-1) 0 0" }}>
                      Exige la 2FA pour tous les comptes avec role administrateur ou super-admin
                    </p>
                  </div>
                  <Interrupteur
                    checked={true}
                    onChange={() => ajouter?.("bleu", "Parametre 2FA modifie (simule)")}
                    label="Active"
                  />
                </div>
                <div className={styles.mfaItem}>
                  <div>
                    <strong>Periode de grace pour l&#39;activation</strong>
                    <p style={{ fontSize: "var(--ui-text-small)", color: "var(--console-doux)", margin: "var(--espace-1) 0 0" }}>
                      Delai accorde aux nouveaux administrateurs pour configurer leur 2FA
                    </p>
                  </div>
                  <select className={styles.mfaSelect} defaultValue="7">
                    <option value="0">Immediat</option>
                    <option value="1">1 jour</option>
                    <option value="7" selected>7 jours</option>
                    <option value="14">14 jours</option>
                    <option value="30">30 jours</option>
                  </select>
                </div>
                <div className={styles.mfaItem}>
                  <div>
                    <strong>Methodes 2FA autorisees</strong>
                    <p style={{ fontSize: "var(--ui-text-small)", color: "var(--console-doux)", margin: "var(--espace-1) 0 0" }}>
                      Types d&#39;authentification a deux facteurs acceptes
                    </p>
                  </div>
                  <div style={{ display: "flex", gap: "var(--espace-3)", flexWrap: "wrap" }}>
                    <label style={{ display: "flex", alignItems: "center", gap: "var(--espace-2)", cursor: "pointer" }}>
                      <input type="checkbox" checked disabled /> TOTP (Application)
                    </label>
                    <label style={{ display: "flex", alignItems: "center", gap: "var(--espace-2)", cursor: "pointer" }}>
                      <input type="checkbox" /> Codes de secours
                    </label>
                    <label style={{ display: "flex", alignItems: "center", gap: "var(--espace-2)", cursor: "pointer" }}>
                      <input type="checkbox" /> WebAuthn / Passkeys
                    </label>
                  </div>
                </div>
              </div>
            </Panel>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </div>
  );
}