"use client";

import { KpiGrid, KpiCard, Panel, SectionHeader, EmptyState } from "@/components/admin";
import { Carte } from "@/components/ui/v2/carte";
import { Badge } from "@/components/ui/v2/badge";
import { Bouton } from "@/components/ui/v2/bouton";
import { IconeMaison, IconeActualiser, IconeBouclier, IconeEtoile, IconeUtilisateurs, IconeTableau, IconeFacture, IconeCode, IconeCloche, IconeAlerte, IconeCoche, IconeSupport } from "@/components/admin/console-ui";
import styles from "./executive-panel.module.css";

interface ExecutivePanelProps {
  relecture?: number;
  dashboard?: {
    metrics?: {
      sitesTotal: number;
      sitesActifs: number;
      sitesInjoignables: number;
      sitesSansVisite: number;
      espacesTotal: number;
      espacesActifs: number;
      espacesSuspendus: number;
      devisTotal: number;
      devisEnAttente: number;
      devisAcceptes: number;
      devisRefuses: number;
      ticketsTotal: number;
      ticketsOuverts: number;
      ticketsEnCours: number;
      ticketsResolus: number;
      facturesImpayees: number;
      facturesImpayeesMontant: number;
      caMois: number;
      caAnnee: number;
      santeGlobale: "saine" | "degradee" | "critique";
      alertesNonLues: number;
      deploiementsEnCours: number;
      deploiementsEchec: number;
    };
    sites?: { lignes: Array<{ id: string; name: string; status: string; lastCheck: string }> };
    tenants?: { lignes: Array<{ id: string; name: string; status: string }> };
    announcements?: Array<{ id: string; titre: string; date: string; priorite: string }>;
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

export function ExecutivePanel({
  dashboard,
  actualisationEnCours,
  rafraichir,
  role,
  naviguerVersOnglet,
}: ExecutivePanelProps) {
  const metriques = dashboard?.metrics;

  if (!metriques) {
    return <EmptyState variant="loading" titre="Chargement des indicateurs…" taille="md" />;
  }

  const santeGlobale = metriques.santeGlobale || "saine";
  const santeConfig: Record<string, { label: string; ton: "vert" | "orange" | "rouge" | "bleu"; icone: React.ReactNode }> = {
    saine: { label: "Saine", ton: "vert", icone: <IconeCoche /> },
    degradee: { label: "Degradee", ton: "orange", icone: <IconeAlerte /> },
    critique: { label: "Critique", ton: "rouge", icone: <IconeAlerte /> },
  };
  const sante = santeConfig[santeGlobale] || santeConfig.saine;

  const formatNombre = (n: number | null | undefined) => n == null ? "—" : new Intl.NumberFormat("fr-FR").format(n);
  const formatMonnaie = (n: number | null | undefined) => n == null ? "—" : new Intl.NumberFormat("fr-FR", { style: "currency", currency: "XOF", maximumFractionDigits: 0 }).format(n);

  return (
    <div className={styles.executivePanel}>
      {/* En-tete de la page */}
      <SectionHeader
        categorie="Tableau de bord"
        titre="Vue d'ensemble"
        description="Etat de sante global de la plateforme et indicateurs cles"
        actions={
          <Bouton
            variante="ghost"
            taille="small"
            onClick={rafraichir}
            disabled={actualisationEnCours}
            aria-busy={actualisationEnCours}
            icone={<IconeActualiser className={actualisationEnCours ? styles.spinning : ""} />}
          >
            Actualiser
          </Bouton>
        }
      />

      {/* KPIs principaux */}
      <Panel
        header={{
          categorie: "Indicateurs",
          titre: "Sante de la plateforme",
          description: "Les metriques cles a surveiller en temps reel",
        }}
      >
        <KpiGrid>
          <KpiCard
            icone="bouclier"
            ton={sante.ton}
            libelle="Sante globale"
            valeur={sante.label}
            note={santeGlobale === "saine" ? "Tous les systemes sont operationnels" : `${santeGlobale === "critique" ? "Action immediate requise" : "Surveillance renforcee recommandee"}`}
            notePrioritaire={santeGlobale !== "saine"}
          />
          <KpiCard
            icone="tableau"
            ton="bleu"
            libelle="Sites totaux"
            valeur={formatNombre(metriques.sitesTotal)}
            note={`${metriques.sitesActifs} actifs · ${metriques.sitesInjoignables} injoignables · ${metriques.sitesSansVisite} sans visite`}
          />
          <KpiCard
            icone="utilisateurs"
            ton="neutre"
            libelle="Espaces clients"
            valeur={formatNombre(metriques.espacesTotal)}
            note={`${metriques.espacesActifs} actifs · ${metriques.espacesSuspendus} suspendus`}
          />
          <KpiCard
            icone="etoile"
            ton="vert"
            libelle="Chiffre d'affaires (mois)"
            valeur={formatMonnaie(metriques.caMois)}
            note={`Annee: ${formatMonnaie(metriques.caAnnee)}`}
          />
        </KpiGrid>
      </Panel>

      {/* Grille de KPIs secondaires */}
      <div className={styles.kpiGridSecondary}>
        <Panel
          header={{
            titre: "Demandes & Devis",
            description: "Pipeline commercial",
          }}
        >
          <KpiGrid auto>
            <KpiCard
              icone="document"
              ton="bleu"
              libelle="Total devis"
              valeur={formatNombre(metriques.devisTotal)}
            />
            <KpiCard
              icone="horloge"
              ton="orange"
              libelle="En attente"
              valeur={formatNombre(metriques.devisEnAttente)}
              notePrioritaire={metriques.devisEnAttente > 10}
            />
            <KpiCard
              icone="coche"
              ton="vert"
              libelle="Acceptes"
              valeur={formatNombre(metriques.devisAcceptes)}
            />
            <KpiCard
              icone="x"
              ton="rouge"
              libelle="Refuses"
              valeur={formatNombre(metriques.devisRefuses)}
            />
          </KpiGrid>
        </Panel>

        <Panel
          header={{
            titre: "Support & Tickets",
            description: "Activite du support client",
          }}
        >
          <KpiGrid auto>
            <KpiCard
              icone="ticket"
              ton="bleu"
              libelle="Total tickets"
              valeur={formatNombre(metriques.ticketsTotal)}
            />
            <KpiCard
              icone="alerte"
              ton="rouge"
              libelle="Ouverts"
              valeur={formatNombre(metriques.ticketsOuverts)}
              notePrioritaire={metriques.ticketsOuverts > 5}
            />
            <KpiCard
              icone="eclair"
              ton="orange"
              libelle="En cours"
              valeur={formatNombre(metriques.ticketsEnCours)}
            />
            <KpiCard
              icone="coche"
              ton="vert"
              libelle="Resolus"
              valeur={formatNombre(metriques.ticketsResolus)}
            />
          </KpiGrid>
        </Panel>

        <Panel
          header={{
            titre: "Facturation",
            description: "Etat des recouvrements",
          }}
        >
          <KpiGrid auto>
            <KpiCard
              icone="facture"
              ton="rouge"
              libelle="Factures impayees"
              valeur={formatNombre(metriques.facturesImpayees)}
              note={formatMonnaie(metriques.facturesImpayeesMontant)}
              notePrioritaire={metriques.facturesImpayees > 0}
            />
            <KpiCard
              icone="code"
              ton="orange"
              libelle="Deploiements en cours"
              valeur={formatNombre(metriques.deploiementsEnCours)}
            />
            <KpiCard
              icone="alerte"
              ton="rouge"
              libelle="Deploiements en echec"
              valeur={formatNombre(metriques.deploiementsEchec)}
              notePrioritaire={metriques.deploiementsEchec > 0}
            />
            <KpiCard
              icone="cloche"
              ton="bleu"
              libelle="Alertes non lues"
              valeur={formatNombre(metriques.alertesNonLues)}
            />
          </KpiGrid>
        </Panel>
      </div>

      {/* Activite recente & Alertes */}
      <div className={styles.activitySection}>
        <Panel
          header={{
            titre: "Activite recente",
            description: "Derniers evenements sur la plateforme",
            actions: (
              <Bouton variante="ghost" taille="small" onClick={() => naviguerVersOnglet?.("journal")}>
                Voir tout
              </Bouton>
            )
          }}
        >
          {dashboard?.announcements?.length ? (
            <div className={styles.activityList}>
              {dashboard.announcements.slice(0, 5).map((annonce) => (
                <div key={annonce.id} className={styles.activityItem}>
                  <div className={styles.activityIcon}>
                    <Badge
                      ton={annonce.priorite === "haute" ? "rouge" : annonce.priorite === "moyenne" ? "orange" : "bleu"}
                      taille="small"
                    >
                      {annonce.priorite === "haute" ? "Urgent" : annonce.priorite === "moyenne" ? "Important" : "Info"}
                    </Badge>
                  </div>
                  <div className={styles.activityContent}>
                    <p className={styles.activityTitle}>{annonce.titre}</p>
                    <time className={styles.activityTime} dateTime={annonce.date}>
                      {new Date(annonce.date).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                    </time>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              variant="default"
              titre="Aucune activite recente"
              description="Les annonces et evenements apparaitront ici."
              taille="sm"
            />
          )}
        </Panel>

        <Panel
          header={{
            titre: "Acces rapides",
            description: "Actions frequentes depuis le tableau de bord",
          }}
        >
          <div className={styles.quickActions}>
            <Bouton
              variante="secondary"
              onClick={() => naviguerVersOnglet?.("sites")}
              icone={<IconeTableau />}
              className={styles.quickAction}
            >
              <span>Gerler les sites</span>
              <span className={styles.quickActionDesc}>Provisionner, suspendre, deployer</span>
            </Bouton>
            <Bouton
              variante="secondary"
              onClick={() => naviguerVersOnglet?.("clients")}
              icone={<IconeUtilisateurs />}
              className={styles.quickAction}
            >
              <span>Espaces clients</span>
              <span className={styles.quickActionDesc}>Voir, modifier, facturer</span>
            </Bouton>
            <Bouton
              variante="secondary"
              onClick={() => naviguerVersOnglet?.("billing")}
              icone={<IconeFacture />}
              className={styles.quickAction}
            >
              <span>Facturation</span>
              <span className={styles.quickActionDesc}>Factures, abonnements, paiements</span>
            </Bouton>
            <Bouton
              variante="secondary"
              onClick={() => naviguerVersOnglet?.("support")}
              icone={<IconeSupport />}
              className={styles.quickAction}
            >
              <span>Support</span>
              <span className={styles.quickActionDesc}>Devis, tickets, messages</span>
            </Bouton>
            <Bouton
              variante="secondary"
              onClick={() => naviguerVersOnglet?.("development")}
              icone={<IconeCode />}
              className={styles.quickAction}
            >
              <span>Developpement</span>
              <span className={styles.quickActionDesc}>GitHub, Vercel, deploiements</span>
            </Bouton>
            <Bouton
              variante="secondary"
              onClick={() => naviguerVersOnglet?.("security")}
              icone={<IconeBouclier />}
              className={styles.quickAction}
            >
              <span>Securite</span>
              <span className={styles.quickActionDesc}>Sessions, 2FA, audit, taux limites</span>
            </Bouton>
          </div>
        </Panel>
      </div>
    </div>
  );
}