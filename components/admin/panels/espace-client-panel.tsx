"use client";

import { useState, useCallback, useMemo, useEffect, useRef } from "react";
import { Panel, SectionHeader, KpiGrid, KpiCard } from "@/components/admin";
import { CardGrid, DataCard, EmptyState } from "@/components/admin";
import { DataTable } from "@/components/admin/data-table";
import { Bouton } from "@/components/ui/v2/bouton";
import { Badge, BadgeAvecPoint, BadgeCompteur } from "@/components/ui/v2/badge";
import { Avatar } from "@/components/ui/v2/avatar";
import { Tabs, TabList, Tab, TabPanels, TabPanel } from "@/components/ui/v2/tabs";
import { Champ, ChampSelect } from "@/components/ui/v2/champ";
import { AnimatedDiv, StaggerContainer, StaggerItem } from "@/components/ui/v2/animated";
import {
  IconeUtilisateurs,
  IconePlus,
  IconeActualiser,
  IconeLoupe,
  IconeChevronBas,
  IconeFacture,
  IconeTableau,
  IconeAlerte,
  IconeMessage,
  IconeCommande,
  IconeCarte,
  IconeHorloge,
  IconeCoche,
  IconeX,
  IconeAide,
  IconeParametres,
  IconeMaison,
  IconeActivite,
  IconeOeil,
  IconeModifier,
  IconeTelecharger,
  IconeImprimer,
  IconeCarteCredit,
} from "@/components/admin/console-ui";
import styles from "./espace-client-panel.module.css";

/* ==========================================================================
   Types
   ========================================================================== */

interface ClientEspace {
  id: string;
  name: string;
  slug: string;
  email: string;
  phone?: string | null;
  status: "actif" | "suspendu" | "archive";
  sitesCount: number;
  facturesImpayees: number;
  facturesImpayeesMontant: number;
  caTotal: number;
  dernierPaiement?: string | null;
  createdAt: string;
  stats?: {
    totalCommandes: number;
    commandesEnCours: number;
    totalMessages: number;
    messagesNonLus: number;
    panierMoyen: number;
    tauxConversion: number;
  };
  sites?: ClientSite[];
  recentOrders?: ClientOrder[];
  recentMessages?: ClientMessage[];
}

interface ClientSite {
  id: string;
  name: string;
  slug: string;
  type: string;
  status: string;
  url?: string;
}

interface ClientOrder {
  id: string;
  numero: string;
  status: string;
  montant: number;
  date: string;
  siteName: string;
}

interface ClientMessage {
  id: string;
  sujet: string;
  date: string;
  lu: boolean;
  expediteur: string;
  type: string;
  priorite: string;
}

interface EspaceClientPanelProps {
  client?: ClientEspace;
  surFermer?: () => void;
  surChangerClient?: (clientId: string) => void;
  listeClients?: ClientEspace[];
  relecture?: number;
}

const STATUT_CLIENT_CONFIG: Record<string, { label: string; ton: "vert" | "orange" | "rouge" | "bleu" | "neutre" }> = {
  actif: { label: "Actif", ton: "vert" },
  suspendu: { label: "Suspendu", ton: "orange" },
  archive: { label: "Archive", ton: "neutre" },
};

const STATUT_COMMANDE_CONFIG: Record<string, { label: string; ton: "vert" | "orange" | "rouge" | "bleu" | "neutre" }> = {
  en_attente: { label: "En attente", ton: "orange" },
  confirme: { label: "Confirme", ton: "bleu" },
  en_preparation: { label: "En preparation", ton: "bleu" },
  expedie: { label: "Expedie", ton: "bleu" },
  livre: { label: "Livre", ton: "vert" },
  annule: { label: "Annule", ton: "rouge" },
  rembourse: { label: "Rembourse", ton: "neutre" },
};

const STATUT_SITE_CONFIG: Record<string, { label: string; ton: "vert" | "orange" | "rouge" | "bleu" | "neutre" }> = {
  actif: { label: "Actif", ton: "vert" },
  en_maintenance: { label: "Maintenance", ton: "orange" },
  suspendu: { label: "Suspendu", ton: "orange" },
  en_construction: { label: "En construction", ton: "bleu" },
};

const MESSAGE_PRIORITE_CONFIG: Record<string, { label: string; ton: "vert" | "orange" | "rouge" | "bleu" | "neutre" }> = {
  basse: { label: "Basse", ton: "neutre" },
  normale: { label: "Normale", ton: "bleu" },
  haute: { label: "Haute", ton: "orange" },
  urgente: { label: "Urgente", ton: "rouge" },
};

/* ==========================================================================
   Formatters
   ========================================================================== */

const formatMonnaie = (n: number) =>
  new Intl.NumberFormat("fr-FR", { style: "currency", currency: "XOF", maximumFractionDigits: 0 }).format(n);

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const formatDateCourte = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });

/* ==========================================================================
   Main Panel
   ========================================================================== */

export function EspaceClientPanel({
  client,
  surFermer,
  surChangerClient,
  listeClients = [],
  relecture,
}: EspaceClientPanelProps) {
  const [ongletActif, setOngletActif] = useState<"vue-ensemble" | "commandes" | "messages" | "sites" | "facturation">("vue-ensemble");
  const [chargeDonnees, setChargeDonnees] = useState(false);
  const chargeEnCoursRef = useRef<Set<string>>(new Set());

  const chargerDonneesClient = useCallback(async (clientId: string) => {
    if (chargeEnCoursRef.current.has(clientId)) return null;
    chargeEnCoursRef.current.add(clientId);
    setChargeDonnees(true);
    try {
      const reponse = await fetch(`/api/admin/clients/${clientId}/overview`);
      if (!reponse.ok) throw new Error("Impossible de charger l'espace client");
      return await reponse.json();
    } catch (e) {
      console.error("Erreur chargement espace client:", e);
      return null;
    } finally {
      setChargeDonnees(false);
      chargeEnCoursRef.current.delete(clientId);
    }
  }, []);

  useEffect(() => {
    if (client && !client.stats && client.id && !chargeEnCoursRef.current.has(client.id)) {
      chargerDonneesClient(client.id);
    }
  }, [client, chargerDonneesClient]);

  const [clientSelectionne, setClientSelectionne] = useState<ClientEspace | null>(client ?? null);

  const c = clientSelectionne;
  const cfg = c ? STATUT_CLIENT_CONFIG[c.status] || { label: c.status, ton: "neutre" as const } : { label: "", ton: "neutre" as const };

  // KPIs simplifies: 4 au lieu de 6
  const kpis = useMemo(() => {
    if (!c) return <></>;
    return (
      <>
        <KpiCard libelle="Commandes" valeur={String(c.stats?.totalCommandes ?? 0)} ton="bleu" icone={<IconeCommande />} />
        <KpiCard libelle="En cours" valeur={String(c.stats?.commandesEnCours ?? 0)} ton="orange" icone={<IconeHorloge />} />
        <KpiCard libelle="Messages non lus" valeur={String(c.stats?.messagesNonLus ?? 0)} ton="rouge" icone={<IconeAlerte />} />
        <KpiCard libelle="CA total" valeur={formatMonnaie(c.caTotal)} ton="vert" icone={<IconeCarte />} />
      </>
    );
  }, [c]);

  const sites = c?.sites ?? [];
  const recentOrders = c?.recentOrders ?? [];
  const recentMessages = c?.recentMessages ?? [];

  const colonnesCommandes = useMemo(() => [
    { cle: "numero", titre: "N°", minWidth: "120px", rendu: (v: ClientOrder) => <code>{v.numero}</code> },
    { cle: "siteName", titre: "Site", minWidth: "160px", rendu: (v: ClientOrder) => v.siteName },
    { cle: "status", titre: "Statut", minWidth: "140px", rendu: (v: ClientOrder) => {
      const cfg = STATUT_COMMANDE_CONFIG[v.status] || { label: v.status, ton: "neutre" as const };
      return <Badge ton={cfg.ton}>{cfg.label}</Badge>;
    }},
    { cle: "montant", titre: "Montant", minWidth: "140px", aligne: "droite" as const, rendu: (v: ClientOrder) => <span style={{ fontWeight: 600, fontFamily: "var(--font-mono)" }}>{formatMonnaie(v.montant)}</span> },
    { cle: "date", titre: "Date", minWidth: "180px", rendu: (v: ClientOrder) => formatDate(v.date) },
    { cle: "actions", titre: "Actions", minWidth: "100px", rendu: (_v: ClientOrder) => (
      <Bouton variante="ghost" taille="small" icone={<IconeOeil />}>Voir</Bouton>
    )},
  ], []);

  const colonnesMessages = useMemo(() => [
    { cle: "sujet", titre: "Sujet", minWidth: "200px", rendu: (v: ClientMessage) => (
      <div>
        <strong style={{ color: v.lu ? "var(--console-encre)" : "var(--console-accent-texte)" }}>{v.sujet}</strong>
        <div style={{ fontSize: "var(--ui-text-small)", color: "var(--console-doux)" }}>De {v.expediteur}</div>
      </div>
    )},
    { cle: "type", titre: "Type", minWidth: "120px", rendu: (v: ClientMessage) => <Badge ton={v.type === "ticket" ? "orange" : v.type === "devis" ? "bleu" : "neutre"}>{v.type}</Badge> },
    { cle: "priorite", titre: "Priorite", minWidth: "120px", rendu: (v: ClientMessage) => {
      const cfg = MESSAGE_PRIORITE_CONFIG[v.priorite] || { label: v.priorite, ton: "neutre" as const };
      return <Badge ton={cfg.ton}>{cfg.label}</Badge>;
    }},
    { cle: "lu", titre: "Lu", minWidth: "80px", aligne: "centre" as const, rendu: (v: ClientMessage) => (
      <BadgeAvecPoint ton={v.lu ? "vert" : "orange"} actif>{v.lu ? "Oui" : "Non"}</BadgeAvecPoint>
    )},
    { cle: "date", titre: "Date", minWidth: "180px", rendu: (v: ClientMessage) => formatDate(v.date) },
    { cle: "actions", titre: "Actions", minWidth: "140px", rendu: (v: ClientMessage) => (
      <div style={{ display: "flex", gap: "var(--espace-2)" }}>
        {!v.lu && <Bouton variante="ghost" taille="small" icone={<IconeCoche />}>Lu</Bouton>}
        <Bouton variante="primary" taille="small" icone={<IconeOeil />}>Ouvrir</Bouton>
      </div>
    )},
  ], []);

  const colonnesSites = useMemo(() => [
    { cle: "name", titre: "Nom", minWidth: "180px", rendu: (v: ClientSite) => v.name },
    { cle: "slug", titre: "Slug", minWidth: "160px", rendu: (v: ClientSite) => <code>{v.slug}</code> },
    { cle: "type", titre: "Type", minWidth: "140px", rendu: (v: ClientSite) => v.type },
    { cle: "status", titre: "Statut", minWidth: "140px", rendu: (v: ClientSite) => {
      const cfg = STATUT_SITE_CONFIG[v.status] || { label: v.status, ton: "neutre" as const };
      return <BadgeAvecPoint ton={cfg.ton} actif={cfg.ton === "vert"}>{cfg.label}</BadgeAvecPoint>;
    }},
    { cle: "url", titre: "URL", minWidth: "200px", rendu: (v: ClientSite) => v.url ? (
      <a href={v.url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--console-accent-texte)", display: "flex", alignItems: "center", gap: "var(--espace-2)" }}>
        {v.url} <IconeOeil style={{ width: 14, height: 14 }} />
      </a>
    ) : "—" },
    { cle: "actions", titre: "Actions", minWidth: "100px", rendu: (_v: ClientSite) => <Bouton variante="ghost" taille="small" icone={<IconeOeil />}>Voir</Bouton> },
  ], []);

  if (!c) {
    return (
      <div className={styles.espaceClientPanel}>
        <Panel variant="elevated">
          <EmptyState variant="default" titre="Aucun client selectionne" description="Choisissez un client dans la liste ou passez un client en props." taille="lg" />
        </Panel>
      </div>
    );
  }

  if (!c && listeClients.length > 0) {
    return (
      <Panel variant="elevated">
        <SectionHeader
          categorie="Clients"
          titre="Espace client"
          compteur={listeClients.length}
          description="Selectionnez un client pour acceder a son espace de gestion."
          actions={
            <Bouton variante="ghost" icone={<IconeActualiser aria-hidden="true" />} onClick={() => surChangerClient?.("")} desactive={chargeDonnees}>
              Actualiser
            </Bouton>
          }
          recherche={{ placeholder: "Rechercher un client…", valeur: "", surChangement: () => {} }}
        />
        <CardGrid minLargeur={320} gap={16}>
          {listeClients.map((clientItem) => {
            const clientCfg = STATUT_CLIENT_CONFIG[clientItem.status] || { label: clientItem.status, ton: "neutre" as const };
            return (
              <DataCard
                key={clientItem.id}
                id={clientItem.id}
                titre={clientItem.name}
                sousTitre={clientItem.email}
                avatar={{ initiales: clientItem.name.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase(), taille: "large" }}
                badges={[
                  { label: clientCfg.label, ton: clientCfg.ton, avecPoint: clientCfg.ton !== "neutre" },
                  { label: `${clientItem.sitesCount} site${clientItem.sitesCount > 1 ? "s" : ""}`, ton: "bleu" },
                ]}
                metadonnees={[
                  { label: "CA total", valeur: formatMonnaie(clientItem.caTotal), type: "nombre" },
                  { label: "Impayes", valeur: clientItem.facturesImpayees > 0 ? `${clientItem.facturesImpayees} (${formatMonnaie(clientItem.facturesImpayeesMontant)})` : "Aucun", type: "nombre" },
                  { label: "Messages non lus", valeur: String(clientItem.stats?.messagesNonLus ?? 0), type: "nombre" },
                ]}
                actions={
                  <Bouton variante="primary" taille="small" onClick={() => { setClientSelectionne(clientItem); surChangerClient?.(clientItem.id); }} icone={<IconeTableau />}>
                    Ouvrir
                  </Bouton>
                }
                surClic={() => { setClientSelectionne(clientItem); surChangerClient?.(clientItem.id); }}
              />
            );
          })}
        </CardGrid>
      </Panel>
    );
  }

  if (!c) {
    return (
      <div className={styles.espaceClientPanel}>
        <Panel variant="elevated">
          <EmptyState variant="default" titre="Aucun client selectionne" description="Choisissez un client dans la liste ou passez un client en props." taille="lg" />
        </Panel>
      </div>
    );
  }

  return (
    <div className={styles.espaceClientPanel}>
      <div className={styles.clientHeader}>
        <div className={styles.clientIdentity}>
          <Avatar nom={c.name} taille="xlarge" />
          <div>
            <h2 style={{ margin: "0 0 var(--espace-1)", fontSize: "var(--ui-text-section-heading)" }}>{c.name}</h2>
            <p style={{ margin: 0, color: "var(--console-doux)", fontSize: "var(--ui-text-body)" }}>
              {c.email} {c.phone && <span> • {c.phone}</span>}
            </p>
            <div style={{ display: "flex", alignItems: "center", gap: "var(--espace-2)", marginTop: "var(--espace-2)" }}>
              <BadgeAvecPoint ton={cfg.ton} actif={c.status === "actif"}>{cfg.label}</BadgeAvecPoint>
              <BadgeCompteur ton="bleu" valeur={c.sitesCount} />
              {c.stats && c.stats.messagesNonLus > 0 && <BadgeCompteur ton="rouge" valeur={c.stats.messagesNonLus} />}
            </div>
          </div>
        </div>

        <div className={styles.clientActions}>
          {surFermer && <Bouton variante="ghost" icone={<IconeX />} onClick={surFermer} taille="small">Fermer</Bouton>}
          {listeClients.length > 1 && (
            <ChampSelect
              libelle="Changer de client"
              defaultValue={c.id}
              onChange={(e) => { const n = listeClients.find((cl) => cl.id === e.target.value); if (n) { setClientSelectionne(n); surChangerClient?.(n.id); } }}
              taille="small"
              style={{ minWidth: "240px" }}
            >
              {listeClients.map((cl) => <option key={cl.id} value={cl.id}>{cl.name} ({cl.slug})</option>)}
            </ChampSelect>
          )}
          <Bouton variante="primary" icone={<IconeActualiser />} onClick={() => chargerDonneesClient(c.id)} desactive={chargeDonnees} taille="small">Actualiser</Bouton>
        </div>
      </div>

      <AnimatedDiv variant="fadeInUp" delay={100}><KpiGrid>{kpis}</KpiGrid></AnimatedDiv>

      <Tabs valeur={ongletActif} surChangement={(v: string) => setOngletActif(v as "vue-ensemble" | "commandes" | "messages" | "sites" | "facturation")} className={styles.tabsContainer}>
        <TabList aria-label="Sections de l&#39;espace client">
          <Tab valeur="vue-ensemble" icon={<IconeMaison />} count={1}>Vue d&#39;ensemble</Tab>
          <Tab valeur="commandes" icon={<IconeCommande />} count={c.stats?.commandesEnCours ?? 0}>Commandes</Tab>
          <Tab valeur="messages" icon={<IconeMessage />} count={c.stats?.messagesNonLus ?? 0}>Messages</Tab>
          <Tab valeur="sites" icon={<IconeCarte />} count={c.sitesCount}>Sites</Tab>
          <Tab valeur="facturation" icon={<IconeFacture />} count={c.facturesImpayees}>Facturation</Tab>
        </TabList>

        <TabPanels>
          <TabPanel valeur="vue-ensemble">
            <StaggerContainer staggerChildren={0.05} delayChildren={0.1}>
              <StaggerItem variant="card">
                <Panel header={{ titre: "Sites", actions: sites.length > 3 ? <Bouton variante="ghost" taille="small">Voir tout</Bouton> : undefined }}>
                  {sites.length === 0 ? <EmptyState variant="default" titre="Aucun site" description="Ce client n'a pas encore de site configure." taille="sm" /> : (
                    <CardGrid minLargeur={280} gap={12}>
                      {sites.slice(0, 3).map((site) => {
                        const scfg = STATUT_SITE_CONFIG[site.status] || { label: site.status, ton: "neutre" as const };
                        return <DataCard key={site.id} id={site.id} titre={site.name} sousTitre={site.slug} badges={[{ label: scfg.label, ton: scfg.ton, avecPoint: scfg.ton !== "neutre" }]} metadonnees={[{ label: "Type", valeur: site.type, type: "texte" }]} actions={<Bouton variante="ghost" taille="small" icone={<IconeOeil />}>Voir</Bouton>} />;
                      })}
                    </CardGrid>
                  )}
                </Panel>
              </StaggerItem>
              <StaggerItem variant="card">
                <Panel header={{ titre: "Commandes recentes", actions: recentOrders.length > 3 ? <Bouton variante="ghost" taille="small">Voir tout</Bouton> : undefined }}>
                  {recentOrders.length === 0 ? <EmptyState variant="default" titre="Aucune commande" description="Ce client n'a pas encore passe de commande." taille="sm" /> : (
                    <DataTable donnees={recentOrders.slice(0, 5)} colonnes={colonnesCommandes} getCle={(o) => o.id} surClicLigne={() => {}} etatVide={{ titre: "Aucune commande" }} />
                  )}
                </Panel>
              </StaggerItem>
              <StaggerItem variant="card">
                <Panel header={{ titre: "Messages recents", actions: recentMessages.length > 3 ? <Bouton variante="ghost" taille="small">Voir tout</Bouton> : undefined }}>
                  {recentMessages.length === 0 ? <EmptyState variant="default" titre="Aucun message" description="Aucun message recent pour ce client." taille="sm" /> : (
                    <DataTable donnees={recentMessages.slice(0, 5)} colonnes={colonnesMessages} getCle={(m) => m.id} surClicLigne={() => {}} etatVide={{ titre: "Aucun message" }} />
                  )}
                </Panel>
              </StaggerItem>
            </StaggerContainer>
          </TabPanel>

          <TabPanel valeur="commandes">
            <Panel header={{ titre: "Toutes les commandes", actions: <div style={{ display: "flex", gap: "var(--espace-2)" }}><Champ libelle="Rechercher" placeholder="Rechercher…" taille="small" style={{ width: "240px" }} addendum={<IconeLoupe />} /><Bouton variante="ghost" icone={<IconeActualiser />} onClick={() => chargerDonneesClient(c.id)} desactive={chargeDonnees} taille="small">Actualiser</Bouton></div> }}>
              {chargeDonnees ? <div style={{ display: "flex", flexDirection: "column", gap: "var(--espace-2)" }}>{Array.from({ length: 5 }).map((_, i) => <div key={i} style={{ display: "grid", gridTemplateColumns: "140px 1fr 120px 140px 180px 100px", gap: "var(--espace-3)", alignItems: "center", padding: "var(--espace-3)", border: "1px solid var(--console-bord)", borderRadius: "var(--rayon)" }}><div style={{ height: "24px", background: "var(--console-bord)", borderRadius: "var(--rayon)" }} /><div style={{ height: "24px", background: "var(--console-bord)", borderRadius: "var(--rayon)", width: "200px" }} /><div style={{ height: "24px", background: "var(--console-bord)", borderRadius: "var(--rayon)", width: "100px" }} /><div style={{ height: "24px", background: "var(--console-bord)", borderRadius: "var(--rayon)", width: "100px" }} /><div style={{ height: "24px", background: "var(--console-bord)", borderRadius: "var(--rayon)", width: "150px" }} /><div style={{ height: "36px", background: "var(--console-bord)", borderRadius: "var(--rayon)", width: "80px" }} /></div>)}</div> : recentOrders.length === 0 ? <EmptyState variant="default" titre="Aucune commande" description="Ce client n'a pas encore passe de commande." taille="lg" /> : <DataTable donnees={recentOrders} colonnes={colonnesCommandes} getCle={(o) => o.id} surClicLigne={() => {}} etatVide={{ titre: "Aucune commande" }} />}
            </Panel>
          </TabPanel>

          <TabPanel valeur="messages">
            <Panel header={{ titre: "Tous les messages", actions: <div style={{ display: "flex", gap: "var(--espace-2)" }}><Champ libelle="Rechercher" placeholder="Rechercher…" taille="small" style={{ width: "240px" }} addendum={<IconeLoupe />} /><Bouton variante="ghost" icone={<IconeActualiser />} onClick={() => chargerDonneesClient(c.id)} desactive={chargeDonnees} taille="small">Actualiser</Bouton></div> }}>
              {recentMessages.length === 0 ? <EmptyState variant="default" titre="Aucun message" description="Aucun message pour ce client." taille="lg" /> : <DataTable donnees={recentMessages} colonnes={colonnesMessages} getCle={(m) => m.id} surClicLigne={() => {}} etatVide={{ titre: "Aucun message" }} />}
            </Panel>
          </TabPanel>

          <TabPanel valeur="sites">
            <Panel header={{ titre: "Sites du client", actions: <Bouton variante="primary" icone={<IconePlus />} onClick={() => surChangerClient?.("sites")} taille="small">Nouveau site</Bouton> }}>
              {sites.length === 0 ? <EmptyState variant="default" titre="Aucun site" description="Ce client n'a pas encore de site." taille="lg" actionPrincipale={{ label: "Creer un site", onClick: () => surChangerClient?.("sites") }} /> : <DataTable donnees={sites} colonnes={colonnesSites} getCle={(s) => s.id} surClicLigne={() => {}} etatVide={{ titre: "Aucun site" }} />}
            </Panel>
          </TabPanel>

          <TabPanel valeur="facturation">
            <Panel>
              <StaggerContainer staggerChildren={0.05}>
                <StaggerItem variant="card">
                  <Panel header={{ titre: "Factures impayees", actions: c.facturesImpayees > 0 ? <Bouton variante="ghost" taille="small">Voir tout</Bouton> : undefined }}>
                    {c.facturesImpayees === 0 ? <EmptyState variant="success" titre="Aucune facture impayee" description="Toutes les factures sont a jour pour ce client." taille="sm" /> : (
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "var(--espace-3)", border: "1px solid var(--console-bord)", borderRadius: "var(--rayon)", background: "var(--console-surface-2)" }}>
                        <div><strong style={{ color: "var(--console-danger)" }}>{c.facturesImpayees} facture{c.facturesImpayees > 1 ? "s" : ""} impayee{c.facturesImpayees > 1 ? "s" : ""}</strong><p style={{ margin: "var(--espace-1) 0 0", color: "var(--console-doux)", fontSize: "var(--ui-text-small)" }}>Montant total : {formatMonnaie(c.facturesImpayeesMontant)}</p></div>
                        <Bouton variante="danger" taille="small" icone={<IconeAlerte />}>Relancer</Bouton>
                      </div>
                    )}
                  </Panel>
                </StaggerItem>
                <StaggerItem variant="card">
                  <Panel header={{ titre: "Chiffre d'affaires" }}>
                    <div style={{ display: "flex", alignItems: "baseline", gap: "var(--espace-3)" }}><span style={{ fontSize: "48px", fontWeight: 700, fontFamily: "var(--font-display)", color: "var(--console-encre)" }}>{formatMonnaie(c.caTotal)}</span><span style={{ color: "var(--console-doux)" }}>Total historique</span></div>
                    <p style={{ margin: "var(--espace-3) 0 0", color: "var(--console-doux)", fontSize: "var(--ui-text-small)" }}>Dernier paiement : {c.dernierPaiement ? formatDate(c.dernierPaiement) : "Aucun"}</p>
                    <div style={{ marginTop: "var(--espace-5)", display: "flex", gap: "var(--espace-3)", flexWrap: "wrap" }}><Bouton variante="ghost" icone={<IconeTelecharger />} taille="small">Exporter PDF</Bouton><Bouton variante="ghost" icone={<IconeImprimer />} taille="small" onClick={() => window.print()}>Imprimer</Bouton><Bouton variante="primary" icone={<IconeCarteCredit />} taille="small">Nouveau paiement</Bouton></div>
                  </Panel>
                </StaggerItem>
              </StaggerContainer>
            </Panel>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </div>
  );
}