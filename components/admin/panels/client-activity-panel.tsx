"use client";

import { useState, useEffect, useCallback } from "react";
import { SectionHeader } from "@/components/admin/section-header";
import { Panel } from "@/components/admin/panel";
import { KpiGrid, KpiCard } from "@/components/admin/kpi-grid";
import { DataTable } from "@/components/admin/data-table";
import { EmptyState } from "@/components/admin/empty-state";
import { Bouton } from "@/components/ui/v2/bouton";
import { Badge } from "@/components/ui/v2/badge";
import { Champ, ChampSelect } from "@/components/ui/v2/champ";
import { IconeUtilisateurs, IconeActualiser, IconeTableau, IconeHorloge, IconeLoupe, IconeAlerte } from "@/components/admin/console-ui";
import { useToast } from "@/components/ui/v2/toast";
import { ColonneTableau } from "@/components/ui/v2/tableau";

interface ActiviteClient {
  id: string;
  tenant: { id: string; name: string; slug: string };
  site: { id: string; name: string; slug: string } | null;
  type: "connexion" | "action" | "erreur" | "deploiement" | "paiement" | "autre";
  description: string;
  metadata: Record<string, unknown> | null;
  ip: string | null;
  user_agent: string | null;
  created_at: string;
}

interface ActiviteResponse {
  activites: ActiviteClient[];
  pagination: { page: number; taille: number; total: number; pages: number };
  stats: {
    total_connexions: number;
    total_actions: number;
    total_erreurs: number;
    sites_actifs: number;
  };
}

const TYPES_ACTIVITE = [
  { valeur: "", libelle: "Tous les types" },
  { valeur: "connexion", libelle: "Connexion" },
  { valeur: "action", libelle: "Action" },
  { valeur: "erreur", libelle: "Erreur" },
  { valeur: "deploiement", libelle: "Déploiement" },
  { valeur: "paiement", libelle: "Paiement" },
  { valeur: "autre", libelle: "Autre" },
] as const;

const ETIQUETTE_TYPE: Record<string, string> = {
  connexion: "Connexion",
  action: "Action",
  erreur: "Erreur",
  deploiement: "Déploiement",
  paiement: "Paiement",
  autre: "Autre",
};

const TON_TYPE: Record<string, "vert" | "bleu" | "orange" | "rouge" | "neutre"> = {
  connexion: "bleu",
  action: "vert",
  erreur: "rouge",
  deploiement: "orange",
  paiement: "bleu",
  autre: "neutre",
};

export function ClientActivityPanel({ relecture }: { relecture?: number }) {
  const [activites, setActivites] = useState<ActiviteClient[]>([]);
  const [pagination, setPagination] = useState({ page: 1, taille: 50, total: 0, pages: 0 });
  const [stats, setStats] = useState({ total_connexions: 0, total_actions: 0, total_erreurs: 0, sites_actifs: 0 });
  const [charge, setCharge] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [filtres, setFiltres] = useState({
    saisie: "",
    type: "",
    tenant_id: "",
    page: 1,
    taille: 50,
  });
  const { ajouter } = useToast();

  const construireParams = useCallback(() => {
    const params = new URLSearchParams();
    if (filtres.saisie) params.set("q", filtres.saisie);
    if (filtres.type) params.set("type", filtres.type);
    if (filtres.tenant_id) params.set("tenant_id", filtres.tenant_id);
    params.set("page", String(filtres.page));
    params.set("taille", String(filtres.taille));
    return params.toString();
  }, [filtres]);

  const charger = useCallback(async () => {
    setCharge(true);
    setErreur(null);
    try {
      const reponse = await fetch(`/api/admin/activite-clients?${construireParams()}`);
      if (!reponse.ok) throw new Error("Impossible de charger l&#39;activité");
      const data: ActiviteResponse = await reponse.json();
      setActivites(data.activites);
      setPagination(data.pagination);
      setStats(data.stats);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur inconnue");
      ajouter({ message: "Échec du chargement", ton: "rouge" });
    } finally {
      setCharge(false);
    }
  }, [construireParams, ajouter]);

  // Chargement initial et a chaque changement de filtres
  useEffect(() => {
    let ignore = false;
    async function chargerEffect() {
      setCharge(true);
      setErreur(null);
      try {
        const reponse = await fetch(`/api/admin/activite-clients?${construireParams()}`);
        if (!reponse.ok) throw new Error("Impossible de charger l&#39;activité");
        const data: ActiviteResponse = await reponse.json();
        if (!ignore) {
          setActivites(data.activites);
          setPagination(data.pagination);
          setStats(data.stats);
        }
      } catch (e) {
        if (!ignore) {
          setErreur(e instanceof Error ? e.message : "Erreur inconnue");
          ajouter({ message: "Échec du chargement", ton: "rouge" });
        }
      } finally {
        if (!ignore) setCharge(false);
      }
    }
    chargerEffect();
    return () => { ignore = true; };
  }, [filtres, ajouter, construireParams]);

  // Fonction de rechargement pour les gestionnaires d'evenements
  const recharger = useCallback(async () => {
    setCharge(true);
    setErreur(null);
    try {
      const reponse = await fetch(`/api/admin/activite-clients?${construireParams()}`);
      if (!reponse.ok) throw new Error("Impossible de charger l&#39;activité");
      const data: ActiviteResponse = await reponse.json();
      setActivites(data.activites);
      setPagination(data.pagination);
      setStats(data.stats);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur inconnue");
      ajouter({ message: "Échec du chargement", ton: "rouge" });
    } finally {
      setCharge(false);
    }
  }, [construireParams, ajouter]);

  const kpis = (
    <>
      <KpiCard libelle="Connexions (24h)" valeur={String(stats.total_connexions)} ton="bleu" icone={<IconeUtilisateurs />} />
      <KpiCard libelle="Actions (24h)" valeur={String(stats.total_actions)} ton="vert" icone={<IconeTableau />} />
      <KpiCard libelle="Erreurs (24h)" valeur={String(stats.total_erreurs)} ton="rouge" icone={<IconeAlerte />} />
      <KpiCard libelle="Sites actifs" valeur={String(stats.sites_actifs)} ton="orange" icone={<IconeHorloge />} />
    </>
  );

  const colonnes: ColonneTableau<ActiviteClient>[] = [
    { cle: "created_at", titre: "Horodatage", minWidth: "160px", rendu: (a) => new Date(a.created_at).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" }) },
    { cle: "tenant", titre: "Client", minWidth: "180px", rendu: (a) => a.tenant.name },
    { cle: "site", titre: "Site", minWidth: "150px", rendu: (a) => a.site?.name ?? "—" },
    { cle: "type", titre: "Type", minWidth: "120px", rendu: (a) => <Badge ton={TON_TYPE[a.type]}>{ETIQUETTE_TYPE[a.type]}</Badge> },
    { cle: "description", titre: "Description", minWidth: "300px", rendu: (a) => a.description },
    { cle: "ip", titre: "IP", minWidth: "130px", rendu: (a) => a.ip ?? "—" },
  ];

  return (
    <>
      <SectionHeader
        categorie="Réglages"
        titre="Activité des boutiques"
        compteur={pagination.total}
        description="Surveiller l'activité en temps réel sur les sites clients (connexions, actions, erreurs, déploiements)."
        actions={
          <Bouton variante="ghost" icone={<IconeActualiser aria-hidden="true" />} onClick={recharger} desactive={charge}>
            Actualiser
          </Bouton>
        }
        recherche={{
          placeholder: "Filtrer par description, client, site…",
          valeur: filtres.saisie,
          surChangement: (v) => setFiltres((f) => ({ ...f, saisie: v, page: 1 })),
        }}
        filtresRapides={
          <div style={{ display: "flex", gap: "var(--espace-2)", flexWrap: "wrap" }}>
            <ChampSelect libelle="Type" defaultValue={filtres.type} onChange={(e) => setFiltres((f) => ({ ...f, type: e.target.value, page: 1 }))} taille="small" style={{ minWidth: "160px" }}>
              {TYPES_ACTIVITE.map((t) => <option key={t.valeur} value={t.valeur}>{t.libelle}</option>)}
            </ChampSelect>
          </div>
        }
      />
      <KpiGrid>{kpis}</KpiGrid>
      <Panel>
        {charge ? (
          <EmptyState variant="loading" taille="lg" />
        ) : erreur ? (
          <EmptyState variant="error" titre="Erreur de chargement" description={erreur} actionPrincipale={{ label: "Réessayer", onClick: recharger }} />
        ) : activites.length === 0 ? (
          <EmptyState variant="default" titre="Aucune activité" description="Aucune activité enregistrée pour les filtres actuels." taille="lg" />
        ) : (
          <DataTable
            donnees={activites}
            colonnes={colonnes}
            getCle={(a) => a.id}
            chargement={charge}
            densite="compact"
            toolbar={{
              total: pagination.total,
              pagination: {
                page: pagination.page,
                totalPages: pagination.pages,
                surChangementPage: (page) => setFiltres((f) => ({ ...f, page })),
                taille: pagination.taille,
                surChangementTaille: (taille) => setFiltres((f) => ({ ...f, taille, page: 1 })),
                taillesDisponibles: [10, 20, 50, 100],
              },
            }}
          />
        )}
      </Panel>
    </>
  );
}