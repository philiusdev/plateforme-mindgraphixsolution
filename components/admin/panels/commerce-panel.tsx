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
import { IconePlus, IconeActualiser, IconeTableau, IconeFacture, IconeLoupe, IconeUtilisateurs } from "@/components/admin/console-ui";
import { useToast } from "@/components/ui/v2/toast";
import { ColonneTableau } from "@/components/ui/v2/tableau";

interface CommerceSite {
  tenant_id: string;
  slug: string;
  name: string;
  products: number;
  orders: number;
  revenue_cents: number;
  last_order_at: string | null;
  status: "active" | "inactive";
}

interface CommerceResponse {
  boutiques: CommerceSite[];
  pagination: { page: number; taille: number; total: number; pages: number };
  stats: {
    total_products: number;
    total_orders: number;
    total_revenue_cents: number;
    active_shops: number;
  };
}

const STATUTS = [
  { valeur: "", libelle: "Tous les statuts" },
  { valeur: "active", libelle: "Actives" },
  { valeur: "inactive", libelle: "Inactives" },
] as const;

export function CommercePanel({ relecture }: { relecture?: number }) {
  const [boutiques, setBoutiques] = useState<CommerceSite[]>([]);
  const [pagination, setPagination] = useState({ page: 1, taille: 20, total: 0, pages: 0 });
  const [stats, setStats] = useState({ total_products: 0, total_orders: 0, total_revenue_cents: 0, active_shops: 0 });
  const [charge, setCharge] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [filtres, setFiltres] = useState({
    saisie: "",
    statut: "",
    page: 1,
    taille: 20,
  });
  const { ajouter } = useToast();

  const construireParams = useCallback(() => {
    const params = new URLSearchParams();
    if (filtres.saisie) params.set("q", filtres.saisie);
    if (filtres.statut) params.set("statut", filtres.statut);
    params.set("page", String(filtres.page));
    params.set("taille", String(filtres.taille));
    return params.toString();
  }, [filtres]);

  const charger = useCallback(async () => {
    setCharge(true);
    setErreur(null);
    try {
      const reponse = await fetch(`/api/admin/commerce?${construireParams()}`);
      if (!reponse.ok) throw new Error("Impossible de charger les boutiques");
      const data: CommerceResponse = await reponse.json();
      setBoutiques(data.boutiques);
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
        const reponse = await fetch(`/api/admin/commerce?${construireParams()}`);
        if (!reponse.ok) throw new Error("Impossible de charger les boutiques");
        const data: CommerceResponse = await reponse.json();
        if (!ignore) {
          setBoutiques(data.boutiques);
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
      const reponse = await fetch(`/api/admin/commerce?${construireParams()}`);
      if (!reponse.ok) throw new Error("Impossible de charger les boutiques");
      const data: CommerceResponse = await reponse.json();
      setBoutiques(data.boutiques);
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
      <KpiCard libelle="Boutiques actives" valeur={String(stats.active_shops)} ton="bleu" icone={<IconePlus />} />
      <KpiCard libelle="Produits totaux" valeur={String(stats.total_products)} ton="vert" icone={<IconeTableau />} />
      <KpiCard libelle="Commandes totales" valeur={String(stats.total_orders)} ton="orange" icone={<IconeFacture />} />
      <KpiCard libelle="CA total" valeur={new Intl.NumberFormat("fr-FR", { style: "currency", currency: "XOF" }).format(stats.total_revenue_cents / 100)} ton="orange" icone={<IconeUtilisateurs />} />
    </>
  );

  const colonnes: ColonneTableau<CommerceSite>[] = [
    { cle: "name", titre: "Boutique", minWidth: "200px", rendu: (b) => b.name },
    { cle: "tenant_id", titre: "Client", minWidth: "150px", rendu: (b) => b.tenant_id },
    { cle: "products", titre: "Produits", minWidth: "100px", rendu: (b) => String(b.products) },
    { cle: "orders", titre: "Commandes", minWidth: "110px", rendu: (b) => String(b.orders) },
    { cle: "revenue_cents", titre: "CA", minWidth: "140px", rendu: (b) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "XOF" }).format(b.revenue_cents / 100) },
    { cle: "last_order_at", titre: "Dernière commande", minWidth: "160px", rendu: (b) => b.last_order_at ? new Date(b.last_order_at).toLocaleString("fr-FR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—" },
    { cle: "status", titre: "Statut", minWidth: "100px", rendu: (b) => <Badge ton={b.status === "active" ? "vert" : "neutre"}>{b.status === "active" ? "Active" : "Inactive"}</Badge> },
    { cle: "actions", titre: "", minWidth: "100px", rendu: () => <Bouton variante="ghost" taille="small">Voir</Bouton> },
  ];

  return (
    <>
      <SectionHeader
        categorie="Clients"
        titre="Boutiques e-commerce"
        compteur={pagination.total}
        description="Vue d'ensemble des boutiques e-commerce des clients (produits, commandes, chiffre d'affaires)."
        actions={
          <Bouton variante="ghost" icone={<IconeActualiser aria-hidden="true" />} onClick={recharger} desactive={charge}>
            Actualiser
          </Bouton>
        }
        recherche={{
          placeholder: "Rechercher une boutique…",
          valeur: filtres.saisie,
          surChangement: (v) => setFiltres((f) => ({ ...f, saisie: v, page: 1 })),
        }}
        filtresRapides={
          <ChampSelect libelle="Statut" defaultValue={filtres.statut} onChange={(e) => setFiltres((f) => ({ ...f, statut: e.target.value, page: 1 }))} taille="small" style={{ minWidth: "160px" }}>
            {STATUTS.map((s) => <option key={s.valeur} value={s.valeur}>{s.libelle}</option>)}
          </ChampSelect>
        }
      />
      <KpiGrid>{kpis}</KpiGrid>
      <Panel>
        {charge ? (
          <EmptyState variant="loading" taille="lg" />
        ) : erreur ? (
          <EmptyState variant="error" titre="Erreur de chargement" description={erreur} actionPrincipale={{ label: "Réessayer", onClick: recharger }} />
        ) : boutiques.length === 0 ? (
          <EmptyState variant="default" titre="Aucune boutique" description="Aucune boutique e-commerce ne correspond aux filtres actuels." taille="lg" />
        ) : (
          <DataTable
            donnees={boutiques}
            colonnes={colonnes}
            getCle={(b) => b.tenant_id}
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