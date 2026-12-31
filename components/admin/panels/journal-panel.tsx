"use client";

import { useState, useEffect, useCallback } from "react";
import { SectionHeader } from "@/components/admin/section-header";
import { Panel } from "@/components/admin/panel";
import { DataTable } from "@/components/admin/data-table";
import { EmptyState } from "@/components/admin/empty-state";
import { Bouton } from "@/components/ui/v2/bouton";
import { Badge } from "@/components/ui/v2/badge";
import { Champ, ChampSelect } from "@/components/ui/v2/champ";
import { IconeDocumentation, IconeActualiser, IconeLoupe, IconeHorloge, IconeUtilisateur, IconeAlerte } from "@/components/admin/console-ui";
import { useToast } from "@/components/ui/v2/toast";
import { ColonneTableau } from "@/components/ui/v2/tableau";

interface EntreeJournal {
  id: string;
  acteur: { email: string; nom: string | null } | null;
  action: string;
  ressource: string;
  ressource_id: string | null;
  details: Record<string, unknown> | null;
  ip: string | null;
  user_agent: string | null;
  created_at: string;
}

interface JournalResponse {
  entrees: EntreeJournal[];
  pagination: { page: number; taille: number; total: number; pages: number };
}

const ACTIONS = [
  { valeur: "", libelle: "Toutes les actions" },
  { valeur: "create", libelle: "Création" },
  { valeur: "update", libelle: "Modification" },
  { valeur: "delete", libelle: "Suppression" },
  { valeur: "login", libelle: "Connexion" },
  { valeur: "logout", libelle: "Déconnexion" },
  { valeur: "export", libelle: "Export" },
  { valeur: "import", libelle: "Import" },
  { valeur: "deploy", libelle: "Déploiement" },
  { valeur: "payment", libelle: "Paiement" },
  { valeur: "autre", libelle: "Autre" },
] as const;

const RESSOURCES = [
  { valeur: "", libelle: "Toutes les ressources" },
  { valeur: "site", libelle: "Site" },
  { valeur: "tenant", libelle: "Client" },
  { valeur: "admin", libelle: "Administrateur" },
  { valeur: "billing", libelle: "Facturation" },
  { valeur: "deployment", libelle: "Déploiement" },
  { valeur: "security", libelle: "Sécurité" },
  { valeur: "agency", libelle: "Agence" },
] as const;

export function JournalPanel({ relecture }: { relecture?: number }) {
  const [entrees, setEntrees] = useState<EntreeJournal[]>([]);
  const [pagination, setPagination] = useState({ page: 1, taille: 50, total: 0, pages: 0 });
  const [charge, setCharge] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [filtres, setFiltres] = useState({
    saisie: "",
    action: "",
    ressource: "",
    page: 1,
    taille: 50,
  });
  const { ajouter } = useToast();

  const construireParams = useCallback(() => {
    const params = new URLSearchParams();
    if (filtres.saisie) params.set("q", filtres.saisie);
    if (filtres.action) params.set("action", filtres.action);
    if (filtres.ressource) params.set("ressource", filtres.ressource);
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
        const reponse = await fetch(`/api/admin/journal?${construireParams()}`);
        if (!reponse.ok) throw new Error("Impossible de charger le journal");
        const data: JournalResponse = await reponse.json();
        if (!ignore) {
          setEntrees(data.entrees);
          setPagination(data.pagination);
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
      const reponse = await fetch(`/api/admin/journal?${construireParams()}`);
      if (!reponse.ok) throw new Error("Impossible de charger le journal");
      const data: JournalResponse = await reponse.json();
      setEntrees(data.entrees);
      setPagination(data.pagination);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur inconnue");
      ajouter({ message: "Échec du chargement", ton: "rouge" });
    } finally {
      setCharge(false);
    }
  }, [construireParams, ajouter]);

  const colonnes: ColonneTableau<EntreeJournal>[] = [
    { cle: "created_at", titre: "Horodatage", minWidth: "160px", rendu: (e) => new Date(e.created_at).toLocaleString("fr-FR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }) },
    { cle: "acteur", titre: "Acteur", minWidth: "180px", rendu: (e) => e.acteur ? (e.acteur.nom ?? e.acteur.email) : "Système" },
    { cle: "action", titre: "Action", minWidth: "130px", rendu: (e) => {
      const actionLabels: Record<string, string> = {
        create: "Création", update: "Modification", delete: "Suppression",
        login: "Connexion", logout: "Déconnexion", export: "Export",
        import: "Import", deploy: "Déploiement", payment: "Paiement",
      };
      return <Badge ton="bleu">{actionLabels[e.action] ?? e.action}</Badge>;
    }},
    { cle: "ressource", titre: "Ressource", minWidth: "130px", rendu: (e) => {
      const ressourceLabels: Record<string, string> = {
        site: "Site", tenant: "Client", admin: "Admin",
        billing: "Facturation", deployment: "Déploiement",
        security: "Sécurité", agency: "Agence",
      };
      return <Badge ton="bleu">{ressourceLabels[e.ressource] ?? e.ressource}</Badge>;
    }},
    { cle: "ressource_id", titre: "ID Ressource", minWidth: "120px", rendu: (e) => e.ressource_id ?? "—" },
    { cle: "details", titre: "Détails", minWidth: "300px", rendu: (e) => {
      if (!e.details) return "—";
      const cles = Object.keys(e.details);
      if (cles.length === 0) return "—";
      return cles.slice(0, 3).map((k) => `${k}: ${String(e.details![k]).slice(0, 30)}`).join(", ") + (cles.length > 3 ? "…" : "");
    }},
    { cle: "ip", titre: "IP", minWidth: "130px", rendu: (e) => e.ip ?? "—" },
  ];

  return (
    <>
      <SectionHeader
        categorie="Réglages"
        titre="Journal d'audit"
        compteur={pagination.total}
        description="Historique complet des actions administratives sur la plateforme (créations, modifications, suppressions, connexions)."
        actions={
          <Bouton variante="ghost" icone={<IconeActualiser aria-hidden="true" />} onClick={recharger} desactive={charge}>
            Actualiser
          </Bouton>
        }
        recherche={{
          placeholder: "Rechercher dans le journal…",
          valeur: filtres.saisie,
          surChangement: (v) => setFiltres((f) => ({ ...f, saisie: v, page: 1 })),
        }}
        filtresRapides={
          <div style={{ display: "flex", gap: "var(--espace-2)", flexWrap: "wrap" }}>
            <ChampSelect libelle="Action" defaultValue={filtres.action} onChange={(e) => setFiltres((f) => ({ ...f, action: e.target.value, page: 1 }))} taille="small" style={{ minWidth: "160px" }}>
              {ACTIONS.map((a) => <option key={a.valeur} value={a.valeur}>{a.libelle}</option>)}
            </ChampSelect>
            <ChampSelect libelle="Ressource" defaultValue={filtres.ressource} onChange={(e) => setFiltres((f) => ({ ...f, ressource: e.target.value, page: 1 }))} taille="small" style={{ minWidth: "160px" }}>
              {RESSOURCES.map((r) => <option key={r.valeur} value={r.valeur}>{r.libelle}</option>)}
            </ChampSelect>
          </div>
        }
      />
      <Panel>
        {charge ? (
          <EmptyState variant="loading" taille="lg" />
        ) : erreur ? (
          <EmptyState variant="error" titre="Erreur de chargement" description={erreur} actionPrincipale={{ label: "Réessayer", onClick: recharger }} />
        ) : entrees.length === 0 ? (
          <EmptyState variant="default" titre="Journal vide" description="Aucune entrée de journal pour les filtres actuels." taille="lg" />
        ) : (
          <DataTable
            donnees={entrees}
            colonnes={colonnes}
            getCle={(e) => e.id}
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