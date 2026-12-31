"use client";

import { useState, useEffect, useCallback } from "react";
import { SectionHeader } from "@/components/admin/section-header";
import { Panel } from "@/components/admin/panel";
import { KpiGrid, KpiCard } from "@/components/admin/kpi-grid";
import { DataTable } from "@/components/admin/data-table";
import { EmptyState } from "@/components/admin/empty-state";
import { Bouton } from "@/components/ui/v2/bouton";
import { Badge } from "@/components/ui/v2/badge";
import { ChampSelect } from "@/components/ui/v2/champ";
import { ColonneTableau } from "@/components/ui/v2/tableau";
import { IconeUtilisateurs, IconeActualiser, IconeTableau, IconeHorloge, IconeLoupe, IconeEtoile, IconeAlerte } from "@/components/admin/console-ui";
import { useToast } from "@/components/ui/v2/toast";
import { useRouter } from "next/navigation";

interface ClientEnLigne {
  tenant: { id: string; name: string; slug: string; status: string };
  sessions_actives: number;
  dernier_appel: string | null;
  dernier_site: { id: string; name: string } | null;
  actions_24h: number;
  erreurs_24h: number;
}

interface ResumeResponse {
  clients: ClientEnLigne[];
  pagination: { page: number; taille: number; total: number; pages: number };
  stats: {
    total_clients_actifs: number;
    total_sessions: number;
    total_actions_24h: number;
    total_erreurs_24h: number;
  };
}

const SEGMENTS = [
  { valeur: "", libelle: "Tous" },
  { valeur: "avec_sessions", libelle: "Avec sessions actives" },
  { valeur: "sans_sessions", libelle: "Sans session active" },
  { valeur: "avec_erreurs", libelle: "Avec erreurs récentes" },
] as const;

export function ResumePanel({ relecture }: { relecture?: number }) {
  const [clients, setClients] = useState<ClientEnLigne[]>([]);
  const [pagination, setPagination] = useState({ page: 1, taille: 20, total: 0, pages: 0 });
  const [stats, setStats] = useState({ total_clients_actifs: 0, total_sessions: 0, total_actions_24h: 0, total_erreurs_24h: 0 });
  const [charge, setCharge] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [filtres, setFiltres] = useState({
    saisie: "",
    segment: "",
    page: 1,
    taille: 20,
  });
  const { ajouter } = useToast();
  const router = useRouter();

  const construireParams = useCallback(() => {
    const params = new URLSearchParams();
    if (filtres.saisie) params.set("q", filtres.saisie);
    if (filtres.segment) params.set("segment", filtres.segment);
    params.set("page", String(filtres.page));
    params.set("taille", String(filtres.taille));
    return params.toString();
  }, [filtres]);

  // Chargement initial et a chaque changement de filtres
  useEffect(() => {
    let ignore = false;
    async function charger() {
      setCharge(true);
      setErreur(null);
      try {
        const reponse = await fetch(`/api/admin/clients/overview?${construireParams()}`);
        if (!reponse.ok) throw new Error("Impossible de charger l'aperçu clients");
        const data: ResumeResponse = await reponse.json();
        if (!ignore) {
          setClients(data.clients);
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
    charger();
    return () => { ignore = true; };
  }, [filtres, ajouter, construireParams]);

  // Fonction de rechargement pour les gestionnaires d'evenements
  const recharger = useCallback(async () => {
    setCharge(true);
    setErreur(null);
    try {
      const reponse = await fetch(`/api/admin/clients/overview?${construireParams()}`);
      if (!reponse.ok) throw new Error("Impossible de charger l'aperçu clients");
      const data: ResumeResponse = await reponse.json();
      setClients(data.clients);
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
      <KpiCard libelle="Clients actifs" valeur={String(stats.total_clients_actifs)} ton="bleu" icone={<IconeUtilisateurs />} />
      <KpiCard libelle="Sessions actives" valeur={String(stats.total_sessions)} ton="vert" icone={<IconeEtoile />} />
      <KpiCard libelle="Actions (24h)" valeur={String(stats.total_actions_24h)} ton="orange" icone={<IconeTableau />} />
      <KpiCard libelle="Erreurs (24h)" valeur={String(stats.total_erreurs_24h)} ton="rouge" icone={<IconeAlerte />} />
    </>
  );

  const colonnes: ColonneTableau<ClientEnLigne>[] = [
    { cle: "tenant", titre: "Client", minWidth: "200px", rendu: (c) => <div><strong>{c.tenant.name}</strong><br/><span style={{ fontSize: "var(--ui-text-small)", color: "var(--console-doux)" }}>{c.tenant.slug}</span></div> },
    { cle: "status", titre: "Statut", minWidth: "110px", rendu: (c) => <Badge ton={c.tenant.status === "active" ? "vert" : "orange"}>{c.tenant.status === "active" ? "Actif" : "Suspendu"}</Badge> },
    { cle: "sessions_actives", titre: "Sessions", minWidth: "100px", rendu: (c) => <Badge ton={c.sessions_actives > 0 ? "bleu" : "neutre"}>{c.sessions_actives}</Badge> },
    { cle: "dernier_appel", titre: "Dernière activité", minWidth: "180px", rendu: (c) => c.dernier_appel ? new Date(c.dernier_appel).toLocaleString("fr-FR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "Jamais" },
    { cle: "dernier_site", titre: "Dernier site visité", minWidth: "180px", rendu: (c) => c.dernier_site?.name ?? "—" },
    { cle: "actions_24h", titre: "Actions (24h)", minWidth: "130px", rendu: (c) => String(c.actions_24h) },
    { cle: "erreurs_24h", titre: "Erreurs (24h)", minWidth: "130px", rendu: (c) => <Badge ton={c.erreurs_24h > 0 ? "rouge" : "vert"}>{c.erreurs_24h}</Badge> },
    { cle: "actions", titre: "", minWidth: "100px", rendu: (c) => <Bouton variante="ghost" taille="small" onClick={() => router.push(`/console/clients/${c.tenant.id}`)}>Détails</Bouton> },
  ];

  return (
    <>
      <SectionHeader
        categorie="Aujourd'hui"
        titre="Clients en ligne"
        compteur={pagination.total}
        description="Vue temps réel des clients connectés et de leur activité récente sur la plateforme."
        actions={
          <Bouton variante="ghost" icone={<IconeActualiser aria-hidden="true" />} onClick={recharger} desactive={charge}>
            Actualiser
          </Bouton>
        }
        recherche={{
          placeholder: "Rechercher un client…",
          valeur: filtres.saisie,
          surChangement: (v) => setFiltres((f) => ({ ...f, saisie: v, page: 1 })),
        }}
        filtresRapides={
          <ChampSelect libelle="Segment" defaultValue={filtres.segment} onChange={(e) => setFiltres((f) => ({ ...f, segment: e.target.value, page: 1 }))} taille="small" style={{ minWidth: "200px" }}>
            {SEGMENTS.map((s) => <option key={s.valeur} value={s.valeur}>{s.libelle}</option>)}
          </ChampSelect>
        }
      />
      <KpiGrid>{kpis}</KpiGrid>
      <Panel>
        {charge ? (
          <EmptyState variant="loading" taille="lg" />
        ) : erreur ? (
          <EmptyState variant="error" titre="Erreur de chargement" description={erreur} actionPrincipale={{ label: "Réessayer", onClick: recharger }} />
        ) : clients.length === 0 ? (
          <EmptyState variant="default" titre="Aucun client en ligne" description="Aucun client ne correspond aux filtres actuels." taille="lg" />
        ) : (
          <DataTable
            donnees={clients}
            colonnes={colonnes}
            getCle={(c) => c.tenant.id}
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