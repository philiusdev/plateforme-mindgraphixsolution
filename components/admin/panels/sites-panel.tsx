"use client";

import { useState, useCallback, useMemo } from "react";
import { DataTable, DataTableToolbar, EmptyState, EmptyStateAucunSite } from "@/components/admin";
import { Panel, SectionHeader } from "@/components/admin";
import { Bouton } from "@/components/ui/v2/bouton";
import { Badge, BadgeAvecPoint } from "@/components/ui/v2/badge";
import { Champ } from "@/components/ui/v2/champ";
import { Drawer } from "@/components/ui/v2/drawer";
import { ColonneTableau } from "@/components/ui/v2/tableau";
import { IconeTableau, IconePlus, IconeActualiser, IconeLoupe, IconeChevronBas, IconeX, IconeCle, IconeCode, IconeAlerte, IconeArchive, IconeCoche } from "@/components/admin/console-ui";
import styles from "./sites-panel.module.css";

interface SitesPanelProps {
  relecture?: number;
  dashboard?: {
    sites?: {
      lignes: Array<{
        id: string;
        name: string;
        slug: string;
        status: "actif" | "injoignable" | "sans-visite" | "archive" | "maintenance";
        tenant?: { id: string; name: string };
        url?: string;
        githubRepository?: string;
        vercelProject?: string;
        lastCheck?: string;
        nextCheck?: string;
        publicAccessDisabled?: boolean;
        deploymentStatus?: "ready" | "queued" | "error" | null;
      }>;
      pagination: { page: number; pages: number; taille: number; total: number };
    };
    metrics?: any;
  };
  filtresSites?: any;
  setFiltresSites?: any;
  filtresEspaces?: any;
  setFiltresEspaces?: any;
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

const STATUT_CONFIG: Record<string, { label: string; ton: "vert" | "orange" | "rouge" | "bleu" | "neutre"; icone: React.ReactNode }> = {
  actif: { label: "Actif", ton: "vert", icone: <IconeCoche /> },
  injoignable: { label: "Injoignable", ton: "rouge", icone: <IconeAlerte /> },
  "sans-visite": { label: "Sans visite", ton: "orange", icone: <IconeArchive /> },
  archive: { label: "Archive", ton: "neutre", icone: <IconeArchive /> },
  maintenance: { label: "Maintenance", ton: "bleu", icone: <IconeCle /> },
};

const DEPLOYMENT_CONFIG: Record<string, { label: string; ton: "vert" | "orange" | "rouge" | "bleu" | "neutre" }> = {
  ready: { label: "Pret", ton: "vert" },
  queued: { label: "En file", ton: "orange" },
  error: { label: "Echec", ton: "rouge" },
  null: { label: "Non deploye", ton: "neutre" },
};

export function SitesPanel({
  dashboard,
  filtresSites,
  setFiltresSites,
  rafraichir,
  actualisationEnCours,
  ajouter,
  ecrire,
  ecrireSimple,
  renouvelerCles,
  creerProjet,
  changerArchiveSite,
  supprimerSite,
}: SitesPanelProps) {
  const sites = dashboard?.sites?.lignes ?? [];
  const pagination = dashboard?.sites?.pagination;
  const [drawerOuvert, setDrawerOuvert] = useState<{ site: typeof sites[0]; type: "details" | "credentials" | "deploy" } | null>(null);

  const colonnes: ColonneTableau<typeof sites[0]>[] = useMemo(() => [
    {
      cle: "name",
      titre: "Site",
      triable: true,
      minWidth: "280px",
      rendu: (site) => (
        <div className={styles.siteCell}>
          <div className={styles.siteName}>{site.name}</div>
          <div className={styles.siteSlug}>{site.slug}</div>
          {site.tenant && <div className={styles.siteTenant}>{site.tenant.name}</div>}
        </div>
      ),
    },
    {
      cle: "status",
      titre: "Statut",
      triable: true,
      minWidth: "140px",
      rendu: (site) => {
        const config = STATUT_CONFIG[site.status] || { label: site.status, ton: "neutre" as const, icone: null };
        return (
          <BadgeAvecPoint
            ton={config.ton}
            actif={config.ton !== "neutre"}
            taille="small"
          >
            {config.icone}{config.label}
          </BadgeAvecPoint>
        );
      },
    },
    {
      cle: "deploymentStatus",
      titre: "Deploiement",
      triable: true,
      minWidth: "140px",
      rendu: (site) => {
        const config = DEPLOYMENT_CONFIG[site.deploymentStatus ?? "null"];
        return <Badge ton={config.ton} taille="small">{config.label}</Badge>;
      },
    },
    {
      cle: "lastCheck",
      titre: "Derniere verification",
      triable: true,
      minWidth: "180px",
      rendu: (site) => site.lastCheck ? (
        <time dateTime={site.lastCheck} className={styles.dateCell}>
          {new Date(site.lastCheck).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
        </time>
      ) : (
        <span className={styles.emptyCell}>—</span>
      ),
    },
    {
      cle: "actions",
      titre: "Actions",
      minWidth: "200px",
      rendu: (site) => (
        <div className={styles.actionButtons}>
          <Bouton
            variante="ghost"
            taille="small"
            onClick={() => setDrawerOuvert({ site, type: "details" })}
            icone={<IconeTableau />}
            aria-label={`Details de ${site.name}`}
          >
            Details
          </Bouton>
          {site.status !== "archive" && (
            <Bouton
              variante="ghost"
              taille="small"
              onClick={() => setDrawerOuvert({ site, type: "credentials" })}
              icone={<IconeCle />}
              aria-label={`Identifiants de ${site.name}`}
            >
              Cles
            </Bouton>
          )}
          {site.githubRepository && (
            <Bouton
              variante="ghost"
              taille="small"
              onClick={() => setDrawerOuvert({ site, type: "deploy" })}
              icone={<IconeCode />}
              aria-label={`Deploiement de ${site.name}`}
            >
              Deployer
            </Bouton>
          )}
        </div>
      ),
    },
  ], []);

  const handleFiltreChangement = useCallback((patch: Partial<typeof filtresSites>) => {
    setFiltresSites?.({ ...filtresSites, ...patch, page: 1 });
  }, [filtresSites, setFiltresSites]);

  const handlePageChange = useCallback((page: number) => {
    setFiltresSites?.({ ...filtresSites, page });
  }, [filtresSites, setFiltresSites]);

  const handleTailleChange = useCallback((taille: number) => {
    setFiltresSites?.({ ...filtresSites, taille, page: 1 });
  }, [filtresSites, setFiltresSites]);

  const handleRecherche = useCallback((valeur: string) => {
    handleFiltreChangement({ saisie: valeur, page: 1 });
  }, [handleFiltreChangement]);

  const handleEtatChange = useCallback((etat: string) => {
    handleFiltreChangement({ etat, page: 1 });
  }, [handleFiltreChangement]);

  const handleArchiveChange = useCallback((archive: string) => {
    handleFiltreChangement({ archive, page: 1 });
  }, [handleFiltreChangement]);

  const handleActualiser = useCallback(() => {
    rafraichir?.();
  }, [rafraichir]);

  if (!dashboard) {
    return <EmptyState variant="loading" titre="Chargement des sites…" taille="md" />;
  }

  return (
    <div className={styles.sitesPanel}>
      <SectionHeader
        categorie="Infrastructure"
        titre="Sites geres"
        compteur={pagination?.total ?? 0}
        description="Provisionnez, surveillez et deployez les sites clients"
        actions={
          <Bouton onClick={() => ajouter?.("bleu", "Creation de site non implementee dans cette demo")} icone={<IconePlus />}>
            Nouveau site
          </Bouton>
        }
        recherche={{
          valeur: filtresSites?.saisie || "",
          surChangement: handleRecherche,
          placeholder: "Rechercher par nom, slug…",
        }}
        filtresRapides={
        <>
          <Bouton variante={filtresSites?.etat === "actif" ? "primary" : "secondary"} taille="small" onClick={() => handleEtatChange("actif")} aria-pressed={filtresSites?.etat === "actif"}>Actifs</Bouton>
          <Bouton variante={filtresSites?.etat === "injoignable" ? "primary" : "secondary"} taille="small" onClick={() => handleEtatChange("injoignable")} aria-pressed={filtresSites?.etat === "injoignable"}>Injoignables</Bouton>
          <Bouton variante={filtresSites?.etat === "sans-visite" ? "primary" : "secondary"} taille="small" onClick={() => handleEtatChange("sans-visite")} aria-pressed={filtresSites?.etat === "sans-visite"}>Sans visite</Bouton>
          <Bouton variante={filtresSites?.archive === "archives" ? "primary" : "secondary"} taille="small" onClick={() => handleArchiveChange("archives")} aria-pressed={filtresSites?.archive === "archives"}>Archives</Bouton>
        </>
      }
      />

      {sites.length === 0 ? (
        <EmptyStateAucunSite />
      ) : (
        <DataTable
          colonnes={colonnes}
          donnees={sites}
          getCle={(s) => s.id}
          chargement={actualisationEnCours}
          densite="confort"
          toolbar={{
            titre: "Liste des sites",
            total: pagination?.total,
            pagination: pagination ? {
              page: pagination.page,
              totalPages: pagination.pages,
              surChangementPage: handlePageChange,
              taille: pagination.taille,
              surChangementTaille: handleTailleChange,
              taillesDisponibles: [10, 25, 50, 100],
            } : undefined,
            surActualiser: handleActualiser,
            actualisationEnCours,
          }}
        />
      )}

      {/* Drawer de details */}
      {drawerOuvert && (
        <Drawer
          ouvert={true}
          onFermer={() => setDrawerOuvert(null)}
          titre={drawerOuvert.type === "details" ? `Details : ${drawerOuvert.site.name}` : drawerOuvert.type === "credentials" ? `Identifiants : ${drawerOuvert.site.name}` : `Deploiement : ${drawerOuvert.site.name}`}
          taille="large"
          actions={
            <Bouton variante="secondary" onClick={() => setDrawerOuvert(null)}>
              Fermer
            </Bouton>
          }
        >
          {drawerOuvert.type === "details" && (
            <div className={styles.drawerContent}>
              <dl className={styles.detailList}>
                <div><dt>ID</dt><dd>{drawerOuvert.site.id}</dd></div>
                <div><dt>Nom</dt><dd>{drawerOuvert.site.name}</dd></div>
                <div><dt>Slug</dt><dd>{drawerOuvert.site.slug}</dd></div>
                <div><dt>Statut</dt><dd>
                  <BadgeAvecPoint ton={STATUT_CONFIG[drawerOuvert.site.status]?.ton || "neutre"} actif>
                    {STATUT_CONFIG[drawerOuvert.site.status]?.label || drawerOuvert.site.status}
                  </BadgeAvecPoint>
                </dd></div>
                <div><dt>URL</dt><dd>{drawerOuvert.site.url || "—"}</dd></div>
                <div><dt>Espace client</dt><dd>{drawerOuvert.site.tenant?.name || "—"}</dd></div>
                <div><dt>GitHub</dt><dd>{drawerOuvert.site.githubRepository || "—"}</dd></div>
                <div><dt>Vercel</dt><dd>{drawerOuvert.site.vercelProject || "—"}</dd></div>
                <div><dt>Derniere verification</dt><dd>{drawerOuvert.site.lastCheck ? new Date(drawerOuvert.site.lastCheck).toLocaleString("fr-FR") : "—"}</dd></div>
                <div><dt>Prochaine verification</dt><dd>{drawerOuvert.site.nextCheck ? new Date(drawerOuvert.site.nextCheck).toLocaleString("fr-FR") : "—"}</dd></div>
                <div><dt>Acces public</dt><dd>{drawerOuvert.site.publicAccessDisabled ? "Desactive" : "Actif"}</dd></div>
              </dl>
            </div>
          )}
          {drawerOuvert.type === "credentials" && (
            <div className={styles.drawerContent}>
              <p className={styles.credentialsNote}>
                Les identifiants ne sont affiches qu&#39;une seule fois apres creation ou renouvellement.
                Utilisez le bouton « Renouveler les cles » pour generer une nouvelle paire.
              </p>
              <div className={styles.credentialsActions}>
                <Bouton
                  onClick={async () => {
                    const res = await renouvelerCles?.(drawerOuvert.site);
                    if (res) {
                      ajouter?.("vert", `Cles renouvelees pour ${drawerOuvert.site.name}`);
                      setDrawerOuvert({ ...drawerOuvert, site: { ...drawerOuvert.site, ...res } as any });
                    }
                  }}
                  icone={<IconeActualiser />}
                >
                  Renouveler les cles
                </Bouton>
                {drawerOuvert.site.githubRepository || drawerOuvert.site.vercelProject ? null : (
                  <Bouton
                    onClick={async () => {
                      await creerProjet?.(drawerOuvert.site);
                      ajouter?.("vert", `Projet cree pour ${drawerOuvert.site.name}`);
                    }}
                    icone={<IconePlus />}
                  >
                    Creer le projet (GitHub + Vercel)
                  </Bouton>
                )}
              </div>
            </div>
          )}
          {drawerOuvert.type === "deploy" && (
            <div className={styles.drawerContent}>
              <p>Gestion du deploiement pour <strong>{drawerOuvert.site.name}</strong></p>
              <div className={styles.deployStatus}>
                <Badge ton={DEPLOYMENT_CONFIG[drawerOuvert.site.deploymentStatus ?? "null"]?.ton || "neutre"}>
                  {DEPLOYMENT_CONFIG[drawerOuvert.site.deploymentStatus ?? "null"]?.label || "Inconnu"}
                </Badge>
              </div>
              <Bouton
                onClick={async () => {
                  // TODO: declencher deploiement
                  ajouter?.("bleu", "Deploiement declenche (simule)");
                }}
                icone={<IconeActualiser />}
              >
                Declencher un deploiement
              </Bouton>
            </div>
          )}
        </Drawer>
      )}
    </div>
  );
}