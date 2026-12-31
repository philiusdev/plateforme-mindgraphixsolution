"use client";

import { useState, useCallback } from "react";
import { Panel, SectionHeader, EmptyState, DataTable, DataTableToolbar } from "@/components/admin";
import { Bouton } from "@/components/ui/v2/bouton";
import { Badge } from "@/components/ui/v2/badge";
import { Tabs, TabList, Tab, TabPanels, TabPanel } from "@/components/ui/v2/tabs";
import { IconeSupport, IconeActualiser, IconeLoupe, IconeDocumentation, IconeAlerte, IconeCoche, IconeHorloge, IconeX } from "@/components/admin/console-ui";
import styles from "./requests-panel.module.css";

interface RequestsPanelProps {
  relecture?: number;
  dashboard?: {
    demandes?: {
      leads: {
        lignes: Array<{
          id: string;
          reference: string;
          client: { name: string; email: string };
          service: string;
          budget: string;
          statut: "nouveau" | "en_cours" | "devis_envoye" | "accepte" | "refuse" | "archive";
          priorite: "basse" | "normale" | "haute" | "urgente";
          dateCreation: string;
          dateMiseAJour: string;
        }>;
        pagination: { page: number; pages: number; taille: number; total: number };
      };
      tickets: {
        lignes: Array<{
          id: string;
          reference: string;
          client: { name: string; email: string };
          sujet: string;
          statut: "ouvert" | "en_cours" | "en_attente_client" | "resolu" | "ferme";
          priorite: "basse" | "normale" | "haute" | "urgente";
          assigne?: string;
          dateCreation: string;
          dateMiseAJour: string;
        }>;
        pagination: { page: number; pages: number; taille: number; total: number };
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
  vueSupport?: "demandes" | "tickets" | "agence";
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

const STATUT_LEAD: Record<string, { label: string; ton: "vert" | "orange" | "rouge" | "bleu" | "neutre" }> = {
  nouveau: { label: "Nouveau", ton: "bleu" },
  en_cours: { label: "En cours", ton: "orange" },
  devis_envoye: { label: "Devis envoye", ton: "orange" },
  accepte: { label: "Accepte", ton: "vert" },
  refuse: { label: "Refuse", ton: "rouge" },
  archive: { label: "Archive", ton: "neutre" },
};

const STATUT_TICKET: Record<string, { label: string; ton: "vert" | "orange" | "rouge" | "bleu" | "neutre" }> = {
  ouvert: { label: "Ouvert", ton: "rouge" },
  en_cours: { label: "En cours", ton: "orange" },
  en_attente_client: { label: "En attente client", ton: "bleu" },
  resolu: { label: "Resolu", ton: "vert" },
  ferme: { label: "Ferme", ton: "neutre" },
};

const PRIORITE_CONFIG: Record<string, { label: string; ton: "vert" | "orange" | "rouge" | "bleu" | "neutre" }> = {
  basse: { label: "Basse", ton: "neutre" },
  normale: { label: "Normale", ton: "bleu" },
  haute: { label: "Haute", ton: "orange" },
  urgente: { label: "Urgente", ton: "rouge" },
};

export function RequestsPanel({
  dashboard,
  vueSupport = "demandes",
  setVueSupport,
  filtresDemandes,
  setFiltresDemandes,
  rafraichir,
  actualisationEnCours,
  ajouter,
}: RequestsPanelProps) {
  const leads = dashboard?.demandes?.leads?.lignes ?? [];
  const tickets = dashboard?.demandes?.tickets?.lignes ?? [];
  const leadsPagination = dashboard?.demandes?.leads?.pagination;
  const ticketsPagination = dashboard?.demandes?.tickets?.pagination;
  const [recherche, setRecherche] = useState("");
  const [filtreStatut, setFiltreStatut] = useState("");
  const [filtrePriorite, setFiltrePriorite] = useState("");

  const handleActualiser = useCallback(() => {
    rafraichir?.();
  }, [rafraichir]);

  const handleRecherche = useCallback((valeur: string) => {
    setRecherche(valeur);
    if (vueSupport === "tickets") {
      setFiltresDemandes?.({ ...filtresDemandes, tickets: { ...filtresDemandes.tickets, q: valeur, page: 1 } });
    } else {
      setFiltresDemandes?.({ ...filtresDemandes, leads: { ...filtresDemandes.leads, q: valeur, page: 1 } });
    }
  }, [vueSupport, filtresDemandes, setFiltresDemandes]);

  const handleStatutChange = useCallback((statut: string) => {
    setFiltreStatut(statut);
    if (vueSupport === "tickets") {
      setFiltresDemandes?.({ ...filtresDemandes, tickets: { ...filtresDemandes.tickets, statut, page: 1 } });
    } else {
      setFiltresDemandes?.({ ...filtresDemandes, leads: { ...filtresDemandes.leads, statut, page: 1 } });
    }
  }, [vueSupport, filtresDemandes, setFiltresDemandes]);

  if (!dashboard) {
    return <EmptyState variant="loading" titre="Chargement des demandes…" taille="md" />;
  }

  const donneesActuelles = vueSupport === "tickets" ? tickets : leads;
  const paginationActuelle = vueSupport === "tickets" ? ticketsPagination : leadsPagination;
  const configStatut = vueSupport === "tickets" ? STATUT_TICKET : STATUT_LEAD;

  const colonnes = [
    {
      cle: "reference",
      titre: "Reference",
      triable: true,
      minWidth: "140px",
      rendre: (item: any) => ({ contenu: <code>{item.reference}</code> }),
    },
    {
      cle: "client",
      titre: "Client",
      triable: true,
      minWidth: "200px",
      rendre: (item: any) => ({
        contenu: (
          <div>
            <div style={{ fontWeight: 500 }}>{item.client.name}</div>
            <div style={{ fontSize: "var(--ui-text-small)", color: "var(--console-doux)" }}>{item.client.email}</div>
          </div>
        ),
      }),
    },
    {
      cle: "service",
      titre: vueSupport === "tickets" ? "Sujet" : "Service",
      triable: true,
      minWidth: "200px",
      rendre: (item: any) => ({ contenu: vueSupport === "tickets" ? item.sujet : item.service }),
    },
    {
      cle: "statut",
      titre: "Statut",
      triable: true,
      minWidth: "140px",
      rendre: (item: any) => {
        const config = configStatut[item.statut] || { label: item.statut, ton: "neutre" as const };
        return { contenu: <Badge ton={config.ton} taille="small">{config.label}</Badge> };
      },
    },
    {
      cle: "priorite",
      titre: "Priorite",
      triable: true,
      minWidth: "100px",
      rendre: (item: any) => {
        const config = PRIORITE_CONFIG[item.priorite] || { label: item.priorite, ton: "neutre" as const };
        return { contenu: <Badge ton={config.ton} taille="small">{config.label}</Badge> };
      },
    },
    {
      cle: "dateCreation",
      titre: "Cree le",
      triable: true,
      minWidth: "140px",
      rendre: (item: any) => ({ contenu: new Date(item.dateCreation).toLocaleDateString("fr-FR") }),
    },
  ];

  return (
    <div className={styles.requestsPanel}>
      <SectionHeader
        categorie="Support"
        titre={vueSupport === "tickets" ? "Tickets clients" : "Demandes de devis"}
        compteur={paginationActuelle?.total ?? 0}
        description={vueSupport === "tickets" ? "Suivi des tickets de support client" : "Gestion des demandes de devis et prestations"}
        actions={
          <Bouton onClick={handleActualiser} desactive={actualisationEnCours} chargement={actualisationEnCours} icone={<IconeActualiser />}>
            Actualiser
          </Bouton>
        }
        recherche={{
          valeur: recherche,
          surChangement: handleRecherche,
          placeholder: "Rechercher par reference, client, sujet…",
        }}
        filtresRapides={
        <>
          <Bouton variante={!filtreStatut ? "primary" : "secondary"} taille="small" onClick={() => handleStatutChange("")} aria-pressed={!filtreStatut}>Toutes</Bouton>
          {Object.entries(configStatut).map(([key, config]) => (
            <Bouton key={key} variante={filtreStatut === key ? "primary" : "secondary"} taille="small" onClick={() => handleStatutChange(key)} aria-pressed={filtreStatut === key}>{config.label}</Bouton>
          ))}
        </>
      }
      />

      <Tabs valeur={vueSupport} surChangement={(v: string) => setVueSupport?.(v as any)} className={styles.tabs}>
        <TabList>
          <Tab valeur="demandes">
            <IconeDocumentation /> Demandes de devis <span className={styles.tabCount}>{leadsPagination?.total ?? 0}</span>
          </Tab>
          <Tab valeur="tickets">
            <IconeAlerte /> Tickets <span className={styles.tabCount}>{ticketsPagination?.total ?? 0}</span>
          </Tab>
          <Tab valeur="agence">
            <IconeSupport /> Messages agence <span className={styles.tabCount}>—</span>
          </Tab>
        </TabList>

        <TabPanels>
          <TabPanel valeur="demandes">
            {donneesActuelles.length === 0 && vueSupport === "demandes" ? (
              <EmptyState variant="default" titre="Aucune demande de devis" description="Les nouvelles demandes apparaitront ici." taille="md" />
            ) : (
              <DataTable<any>
                colonnes={colonnes as any}
                donnees={donneesActuelles}
                getCle={(item) => item.id}
                chargement={actualisationEnCours}
                toolbar={{
                  titre: vueSupport === "tickets" ? "Tickets clients" : "Demandes de devis",
                  total: paginationActuelle?.total,
                  pagination: paginationActuelle ? {
                    page: paginationActuelle.page,
                    totalPages: paginationActuelle.pages,
                    surChangementPage: (p) => setFiltresDemandes?.({ ...filtresDemandes, [vueSupport === "tickets" ? "tickets" : "leads"]: { ...filtresDemandes[vueSupport === "tickets" ? "tickets" : "leads"], page: p } }),
                    taille: paginationActuelle.taille,
                    surChangementTaille: (t) => setFiltresDemandes?.({ ...filtresDemandes, [vueSupport === "tickets" ? "tickets" : "leads"]: { ...filtresDemandes[vueSupport === "tickets" ? "tickets" : "leads"], taille: t, page: 1 } }),
                    taillesDisponibles: [10, 25, 50, 100],
                  } : undefined,
                }}
              />
            )}
          </TabPanel>

          <TabPanel valeur="tickets">
            {donneesActuelles.length === 0 && vueSupport === "tickets" ? (
              <EmptyState variant="default" titre="Aucun ticket" description="Les nouveaux tickets apparaitront ici." taille="md" />
            ) : null}
          </TabPanel>

          <TabPanel valeur="agence">
            <EmptyState variant="default" titre="Messages agence" description="Les demandes entrantes via le site vitrine apparaissent ici." taille="md" />
          </TabPanel>
        </TabPanels>
      </Tabs>
    </div>
  );
}