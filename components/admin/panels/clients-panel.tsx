"use client";

import { useState, useCallback, useMemo } from "react";
import { CardGrid, DataCard, EmptyState, EmptyStateAucunClient } from "@/components/admin";
import { Panel, SectionHeader } from "@/components/admin";
import { Bouton } from "@/components/ui/v2/bouton";
import { Badge, BadgeAvecPoint } from "@/components/ui/v2/badge";
import { Avatar } from "@/components/ui/v2/avatar";
import { Drawer } from "@/components/ui/v2/drawer";
import { Champ, ChampSelect } from "@/components/ui/v2/champ";
import { IconeUtilisateurs, IconePlus, IconeActualiser, IconeLoupe, IconeChevronBas, IconeFacture, IconeTableau, IconeAlerte, IconeCoche } from "@/components/admin/console-ui";
import styles from "./clients-panel.module.css";

interface ClientsPanelProps {
  relecture?: number;
  dashboard?: {
    tenants?: {
      lignes: Array<{
        id: string;
        name: string;
        slug: string;
        email: string;
        status: "actif" | "suspendu" | "archive";
        sitesCount: number;
        facturesImpayees: number;
        facturesImpayeesMontant: number;
        caTotal: number;
        dernierPaiement?: string;
        createdAt: string;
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

const STATUT_CONFIG: Record<string, { label: string; ton: "vert" | "orange" | "rouge" | "bleu" | "neutre" }> = {
  actif: { label: "Actif", ton: "vert" },
  suspendu: { label: "Suspendu", ton: "orange" },
  archive: { label: "Archive", ton: "neutre" },
};

export function ClientsPanel({
  dashboard,
  filtresEspaces,
  setFiltresEspaces,
  rafraichir,
  actualisationEnCours,
  ajouter,
  naviguerVersOnglet,
}: ClientsPanelProps) {
  const clients = dashboard?.tenants?.lignes ?? [];
  const pagination = dashboard?.tenants?.pagination;
  const [drawerOuvert, setDrawerOuvert] = useState<typeof clients[0] | null>(null);
  const [recherche, setRecherche] = useState(filtresEspaces?.saisie || "");

  const handleRecherche = useCallback((valeur: string) => {
    setRecherche(valeur);
    setFiltresEspaces?.({ ...filtresEspaces, saisie: valeur, page: 1 });
  }, [filtresEspaces, setFiltresEspaces]);

  const handleEtatChange = useCallback((etat: string) => {
    setFiltresEspaces?.({ ...filtresEspaces, etat, page: 1 });
  }, [filtresEspaces, setFiltresEspaces]);

  const handlePageChange = useCallback((page: number) => {
    setFiltresEspaces?.({ ...filtresEspaces, page });
  }, [filtresEspaces, setFiltresEspaces]);

  const handleTailleChange = useCallback((taille: number) => {
    setFiltresEspaces?.({ ...filtresEspaces, taille, page: 1 });
  }, [filtresEspaces, setFiltresEspaces]);

  const handleActualiser = useCallback(() => {
    rafraichir?.();
  }, [rafraichir]);

  const formatMonnaie = (n: number) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "XOF", maximumFractionDigits: 0 }).format(n);

  if (!dashboard) {
    return <EmptyState variant="loading" titre="Chargement des clients…" taille="md" />;
  }

  return (
    <div className={styles.clientsPanel}>
      <SectionHeader
        categorie="Clients"
        titre="Espaces clients"
        compteur={pagination?.total ?? 0}
        description="Gerez les espaces clients, leur facturation et leurs sites"
        actions={
          <Bouton onClick={() => ajouter?.("bleu", "Creation d'espace client non implementee dans cette demo")} icone={<IconePlus />}>
            Nouvel espace
          </Bouton>
        }
        recherche={{
          valeur: recherche,
          surChangement: handleRecherche,
          placeholder: "Rechercher par nom, email, slug…",
        }}
        filtresRapides={
        <>
          <Bouton variante={filtresEspaces?.etat === "actif" ? "primary" : "secondary"} taille="small" onClick={() => handleEtatChange("actif")} aria-pressed={filtresEspaces?.etat === "actif"}>Actifs</Bouton>
          <Bouton variante={filtresEspaces?.etat === "suspendu" ? "primary" : "secondary"} taille="small" onClick={() => handleEtatChange("suspendu")} aria-pressed={filtresEspaces?.etat === "suspendu"}>Suspendus</Bouton>
          <Bouton variante={filtresEspaces?.etat === "archive" ? "primary" : "secondary"} taille="small" onClick={() => handleEtatChange("archive")} aria-pressed={filtresEspaces?.etat === "archive"}>Archives</Bouton>
        </>
      }
      />

      {clients.length === 0 ? (
        <EmptyStateAucunClient />
      ) : (
        <CardGrid minLargeur={320} gap={16}>
          {clients.map((client) => {
            const config = STATUT_CONFIG[client.status] || { label: client.status, ton: "neutre" as const };
            return (
              <DataCard
                key={client.id}
                id={client.id}
                titre={client.name}
                sousTitre={client.email}
                avatar={{ initiales: client.name.split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase(), taille: "large" }}
                badges={[
                  { label: config.label, ton: config.ton, avecPoint: config.ton !== "neutre" },
                  { label: `${client.sitesCount} site${client.sitesCount > 1 ? "s" : ""}`, ton: "bleu" },
                ]}
                metadonnees={[
                  { label: "CA total", valeur: formatMonnaie(client.caTotal), type: "nombre" },
                  { label: "Impayes", valeur: client.facturesImpayees > 0 ? `${client.facturesImpayees} (${formatMonnaie(client.facturesImpayeesMontant)})` : "Aucun", type: "nombre" },
                  { label: "Dernier paiement", valeur: client.dernierPaiement ? new Date(client.dernierPaiement).toLocaleDateString("fr-FR") : "—", type: "date" },
                  { label: "Cree le", valeur: new Date(client.createdAt).toLocaleDateString("fr-FR"), type: "date" },
                ]}
                actions={
                  <>
                    <Bouton
                      variante="ghost"
                      taille="small"
                      onClick={() => setDrawerOuvert(client)}
                      icone={<IconeTableau />}
                      aria-label={`Voir les sites de ${client.name}`}
                    >
                      Sites
                    </Bouton>
                    <Bouton
                      variante="ghost"
                      taille="small"
                      onClick={() => naviguerVersOnglet?.("billing")}
                      icone={<IconeFacture />}
                      aria-label={`Facturation de ${client.name}`}
                    >
                      Factures
                    </Bouton>
                  </>
                }
                surClic={() => setDrawerOuvert(client)}
              />
            );
          })}
        </CardGrid>
      )}

      {/* Pagination simplifiee pour la vue carte */}
      {pagination && pagination.pages > 1 && (
        <div className={styles.pagination} role="navigation" aria-label="Pagination">
          <span className={styles.paginationInfo}>
            Page {pagination.page} sur {pagination.pages} — {pagination.total} client{pagination.total > 1 ? "s" : ""}
          </span>
          <div className={styles.paginationControls}>
            <Bouton
              variante="ghost"
              taille="small"
              onClick={() => handlePageChange(pagination.page - 1)}
              desactive={pagination.page <= 1}
              aria-label="Page precedente"
            >
              <IconeChevronBas style={{ transform: "rotate(-90deg)" }} />
            </Bouton>
            <Bouton
              variante="ghost"
              taille="small"
              onClick={() => handlePageChange(pagination.page + 1)}
              desactive={pagination.page >= pagination.pages}
              aria-label="Page suivante"
            >
              <IconeChevronBas />
            </Bouton>
            <ChampSelect
              libelle="Elements par page"
              defaultValue={String(pagination.taille)}
              onChange={(e) => handleTailleChange(Number(e.target.value))}
              taille="small"
            >
              <option value="10">10 par page</option>
              <option value="25">25 par page</option>
              <option value="50">50 par page</option>
            </ChampSelect>
          </div>
        </div>
      )}

      {/* Drawer detail client */}
      {drawerOuvert && (
        <Drawer
          ouvert={true}
          onFermer={() => setDrawerOuvert(null)}
          titre={drawerOuvert.name}
          taille="large"
          actions={
            <Bouton variante="secondary" onClick={() => setDrawerOuvert(null)}>
              Fermer
            </Bouton>
          }
        >
          <div className={styles.drawerContent}>
            <div className={styles.drawerHeader}>
              <Avatar
                nom={drawerOuvert.name}
                taille="large"
              />
              <div>
                <h3 style={{ margin: 0, fontSize: "var(--ui-text-section-heading)" }}>{drawerOuvert.name}</h3>
                <p style={{ margin: "var(--espace-1) 0 0", color: "var(--console-doux)" }}>{drawerOuvert.email}</p>
                <BadgeAvecPoint
                  ton={STATUT_CONFIG[drawerOuvert.status]?.ton || "neutre"}
                  actif={drawerOuvert.status === "actif"}
                >
                  {STATUT_CONFIG[drawerOuvert.status]?.label || drawerOuvert.status}
                </BadgeAvecPoint>
              </div>
            </div>

            <dl className={styles.detailGrid}>
              <div><dt>Slug</dt><dd>{drawerOuvert.slug}</dd></div>
              <div><dt>Sites</dt><dd>{drawerOuvert.sitesCount}</dd></div>
              <div><dt>Chiffre d&#39;affaires total</dt><dd>{formatMonnaie(drawerOuvert.caTotal)}</dd></div>
              <div><dt>Factures impayees</dt><dd>{drawerOuvert.facturesImpayees} ({formatMonnaie(drawerOuvert.facturesImpayeesMontant)})</dd></div>
              <div><dt>Dernier paiement</dt><dd>{drawerOuvert.dernierPaiement ? new Date(drawerOuvert.dernierPaiement).toLocaleString("fr-FR") : "—"}</dd></div>
              <div><dt>Date de creation</dt><dd>{new Date(drawerOuvert.createdAt).toLocaleDateString("fr-FR")}</dd></div>
            </dl>

            <div className={styles.drawerActions}>
              <Bouton
                onClick={() => { setDrawerOuvert(null); naviguerVersOnglet?.("sites"); }}
                icone={<IconeTableau />}
              >
                Voir les sites
              </Bouton>
              <Bouton
                onClick={() => { setDrawerOuvert(null); naviguerVersOnglet?.("billing"); }}
                icone={<IconeFacture />}
              >
                Facturation
              </Bouton>
              <Bouton
                variante="ghost"
                onClick={() => { setDrawerOuvert(null); naviguerVersOnglet?.("support"); }}
                icone={<IconeAlerte />}
              >
                Ouvrir un ticket
              </Bouton>
            </div>
          </div>
        </Drawer>
      )}
    </div>
  );
}