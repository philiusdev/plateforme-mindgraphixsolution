"use client";

import { useState, useCallback } from "react";
import { Panel, SectionHeader, EmptyState, KpiGrid, KpiCard } from "@/components/admin";
import { Bouton } from "@/components/ui/v2/bouton";
import { Badge } from "@/components/ui/v2/badge";
import { Tabs, TabPanels, TabList, Tab, TabPanel } from "@/components/ui/v2/tabs";
import { IconeFacture, IconePlus, IconeActualiser, IconeLoupe, IconeChevronBas, IconeCoche, IconeHorloge, IconeAlerte, IconeX, IconeEtoile } from "@/components/admin/console-ui";
import styles from "./billing-panel.module.css";

interface BillingPanelProps {
  relecture?: number;
  dashboard?: {
    billing?: {
      factures: Array<{
        id: string;
        numero: string;
        tenant: { id: string; name: string };
        montant: number;
        statut: "brouillon" | "envoyee" | "payee" | "en_retard" | "annulee";
        dateEmission: string;
        dateEcheance: string;
        datePaiement?: string;
      }>;
      abonnements: Array<{
        id: string;
        tenant: { id: string; name: string };
        plan: { nom: string; prix: number; intervalle: "mois" | "an" };
        statut: "actif" | "suspendu" | "annule" | "essaie";
        dateDebut: string;
        dateFin?: string;
      }>;
      paiements: Array<{
        id: string;
        facture: { numero: string };
        montant: number;
        prestataire: "wave" | "orange_money" | "virement" | "especes";
        statut: "en_attente" | "confirme" | "echoue" | "rembourse";
        date: string;
      }>;
      pagination: { page: number; pages: number; taille: number; total: number };
    };
    metrics?: any;
  };
  filtresEspaces?: any;
  setFiltresEspaces?: any;
  filtresSites?: any;
  setFiltresSites?: any;
  filtresDemandes?: any;
  setFiltresDemandes?: any;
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

const STATUT_FACTURE: Record<string, { label: string; ton: "vert" | "orange" | "rouge" | "bleu" | "neutre" }> = {
  brouillon: { label: "Brouillon", ton: "neutre" },
  envoyee: { label: "Envoyée", ton: "bleu" },
  payee: { label: "Payée", ton: "vert" },
  en_retard: { label: "En retard", ton: "rouge" },
  annulee: { label: "Annulée", ton: "neutre" },
};

const STATUT_ABONNEMENT: Record<string, { label: string; ton: "vert" | "orange" | "rouge" | "bleu" | "neutre" }> = {
  actif: { label: "Actif", ton: "vert" },
  suspendu: { label: "Suspendu", ton: "orange" },
  annule: { label: "Annulé", ton: "neutre" },
  essaie: { label: "Essai", ton: "bleu" },
};

const STATUT_PAIEMENT: Record<string, { label: string; ton: "vert" | "orange" | "rouge" | "bleu" | "neutre" }> = {
  en_attente: { label: "En attente", ton: "orange" },
  confirme: { label: "Confirmé", ton: "vert" },
  echoue: { label: "Échoué", ton: "rouge" },
  rembourse: { label: "Remboursé", ton: "bleu" },
};

const formatMonnaie = (n: number) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "XOF", maximumFractionDigits: 0 }).format(n);

export function BillingPanel({
  dashboard,
  rafraichir,
  actualisationEnCours,
  ajouter,
}: BillingPanelProps) {
  const factures = dashboard?.billing?.factures ?? [];
  const abonnements = dashboard?.billing?.abonnements ?? [];
  const paiements = dashboard?.billing?.paiements ?? [];
  const pagination = dashboard?.billing?.pagination;
  const [ongletActif, setOngletActif] = useState<"factures" | "abonnements" | "paiements">("factures");

  const handleActualiser = useCallback(() => {
    rafraichir?.();
  }, [rafraichir]);

  const handleOngletChange = useCallback((valeur: string) => {
    setOngletActif(valeur as "factures" | "abonnements" | "paiements");
  }, []);

  if (!dashboard) {
    return <div className={styles.billingPanel}><div className="panel-loading">Chargement de la facturation…</div></div>;
  }

  const facturesImpayees = factures.filter(f => f.statut === "en_retard" || f.statut === "envoyee").length;
  const montantImpayes = factures.filter(f => f.statut === "en_retard" || f.statut === "envoyee").reduce((sum, f) => sum + f.montant, 0);
  const caMois = factures.filter(f => f.statut === "payee" && new Date(f.datePaiement || "").getMonth() === new Date().getMonth()).reduce((sum, f) => sum + f.montant, 0);
  const abonnementsActifs = abonnements.filter(a => a.statut === "actif").length;

  return (
    <div className={styles.billingPanel}>
      <SectionHeader
        categorie="Finances"
        titre="Facturation"
        description="Factures, abonnements et suivi des paiements"
        actions={
          <Bouton onClick={handleActualiser} desactive={actualisationEnCours} chargement={actualisationEnCours} icone={<IconeActualiser />}>
            Actualiser
          </Bouton>
        }
      />

      <Panel>
        <KpiGrid>
          <KpiCard icone={<IconeFacture />} ton="rouge" libelle="Factures impayées" valeur={facturesImpayees} note={formatMonnaie(montantImpayes)} notePrioritaire={facturesImpayees > 0} />
          <KpiCard icone={<IconeCoche />} ton="vert" libelle="CA du mois" valeur={formatMonnaie(caMois)} />
          <KpiCard icone={<IconeEtoile />} ton="bleu" libelle="Abonnements actifs" valeur={abonnementsActifs} note={`${abonnements.length} au total`} />
          <KpiCard icone={<IconeHorloge />} ton="orange" libelle="Paiements en attente" valeur={paiements.filter(p => p.statut === "en_attente").length} />
        </KpiGrid>
      </Panel>

      <Tabs valeur={ongletActif} surChangement={handleOngletChange} className={styles.tabs}>
        <TabList>
          <Tab valeur="factures">
            <IconeFacture /> Factures <span className={styles.tabCount}>{factures.length}</span>
          </Tab>
          <Tab valeur="abonnements">
            <IconeEtoile /> Abonnements <span className={styles.tabCount}>{abonnements.length}</span>
          </Tab>
          <Tab valeur="paiements">
            <IconeCoche /> Paiements <span className={styles.tabCount}>{paiements.length}</span>
          </Tab>
        </TabList>

        <TabPanels>
          <TabPanel valeur="factures">
            <div className={styles.tableWrapper}>
              {factures.length === 0 ? (
                <EmptyState variant="default" titre="Aucune facture" description="Les factures apparaîtront ici lorsqu'elles seront émises." taille="md" />
              ) : (
                <table className={styles.dataTable}>
                  <thead>
                    <tr>
                      <th>Numéro</th>
                      <th>Client</th>
                      <th>Montant</th>
                      <th>Statut</th>
                      <th>Émission</th>
                      <th>Échéance</th>
                      <th>Paiement</th>
                    </tr>
                  </thead>
                  <tbody>
                    {factures.map((facture) => {
                      const config = STATUT_FACTURE[facture.statut] || { label: facture.statut, ton: "neutre" as const };
                      return (
                        <tr key={facture.id}>
                          <td><code>{facture.numero}</code></td>
                          <td>{facture.tenant.name}</td>
                          <td>{formatMonnaie(facture.montant)}</td>
                          <td><Badge ton={config.ton} taille="small">{config.label}</Badge></td>
                          <td>{new Date(facture.dateEmission).toLocaleDateString("fr-FR")}</td>
                          <td>{new Date(facture.dateEcheance).toLocaleDateString("fr-FR")}</td>
                          <td>{facture.datePaiement ? new Date(facture.datePaiement).toLocaleDateString("fr-FR") : "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </TabPanel>

          <TabPanel valeur="abonnements">
            <div className={styles.tableWrapper}>
              {abonnements.length === 0 ? (
                <EmptyState variant="default" titre="Aucun abonnement" description="Les abonnements apparaîtront ici lorsqu'ils seront créés." taille="md" />
              ) : (
                <table className={styles.dataTable}>
                  <thead>
                    <tr>
                      <th>Client</th>
                      <th>Plan</th>
                      <th>Prix</th>
                      <th>Intervalle</th>
                      <th>Statut</th>
                      <th>Début</th>
                      <th>Fin</th>
                    </tr>
                  </thead>
                  <tbody>
                    {abonnements.map((abo) => {
                      const config = STATUT_ABONNEMENT[abo.statut] || { label: abo.statut, ton: "neutre" as const };
                      return (
                        <tr key={abo.id}>
                          <td>{abo.tenant.name}</td>
                          <td>{abo.plan.nom}</td>
                          <td>{formatMonnaie(abo.plan.prix)}</td>
                          <td>{abo.plan.intervalle === "mois" ? "Mensuel" : "Annuel"}</td>
                          <td><Badge ton={config.ton} taille="small">{config.label}</Badge></td>
                          <td>{new Date(abo.dateDebut).toLocaleDateString("fr-FR")}</td>
                          <td>{abo.dateFin ? new Date(abo.dateFin).toLocaleDateString("fr-FR") : "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </TabPanel>

          <TabPanel valeur="paiements">
            <div className={styles.tableWrapper}>
              {paiements.length === 0 ? (
                <EmptyState variant="default" titre="Aucun paiement" description="Les paiements apparaîtront ici lorsqu'ils seront enregistrés." taille="md" />
              ) : (
                <table className={styles.dataTable}>
                  <thead>
                    <tr>
                      <th>Facture</th>
                      <th>Montant</th>
                      <th>Prestataire</th>
                      <th>Statut</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paiements.map((paiement) => {
                      const config = STATUT_PAIEMENT[paiement.statut] || { label: paiement.statut, ton: "neutre" as const };
                      return (
                        <tr key={paiement.id}>
                          <td><code>{paiement.facture.numero}</code></td>
                          <td>{formatMonnaie(paiement.montant)}</td>
                          <td>{paiement.prestataire.replace("_", " ").toUpperCase()}</td>
                          <td><Badge ton={config.ton} taille="small">{config.label}</Badge></td>
                          <td>{new Date(paiement.date).toLocaleString("fr-FR")}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </div>
  );
}