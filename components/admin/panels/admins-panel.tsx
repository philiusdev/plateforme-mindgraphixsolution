"use client";

import { useState, useEffect, useCallback } from "react";
import { SectionHeader } from "@/components/admin/section-header";
import { Panel } from "@/components/admin/panel";
import { KpiGrid, KpiCard } from "@/components/admin/kpi-grid";
import { DataTable } from "@/components/admin/data-table";
import { EmptyState } from "@/components/admin/empty-state";
import { Bouton } from "@/components/ui/v2/bouton";
import { Badge } from "@/components/ui/v2/badge";
import { Champ, ChampSelect, ChampTextarea } from "@/components/ui/v2/champ";
import { Modal } from "@/components/ui/v2/modal";
import { IconeUtilisateurs, IconeActualiser, IconeTableau, IconeCle, IconePlus, IconeAlerte, IconeLoupe, IconeCoche, IconeX } from "@/components/admin/console-ui";
import { useToast } from "@/components/ui/v2/toast";
import { ColonneTableau } from "@/components/ui/v2/tableau";
import { useRouter } from "next/navigation";

interface MembreEspace {
  tenant_id: string;
  user_id: string;
  email: string | null;
  nom: string | null;
  role: string | null;
  confirmed: boolean | null;
  joined_at: string | null;
  identite: "connue" | "inconnue" | "non_resolue";
  tenant_name: string;
  tenant_slug: string;
}

interface AdminsResponse {
  membres: MembreEspace[];
  pagination: { page: number; taille: number; total: number; pages: number };
  stats: {
    total_membres: number;
    proprietaires: number;
    admins: number;
    membres: number;
    non_confirmes: number;
  };
}

const ROLES = [
  { valeur: "", libelle: "Tous les rôles" },
  { valeur: "proprietaire", libelle: "Propriétaire" },
  { valeur: "admin", libelle: "Admin" },
  { valeur: "membre", libelle: "Membre" },
] as const;

const IDENTITES = [
  { valeur: "", libelle: "Toutes" },
  { valeur: "connue", libelle: "Identité connue" },
  { valeur: "inconnue", libelle: "Identité inconnue" },
  { valeur: "non_resolue", libelle: "Non résolue" },
] as const;

export function AdminsPanel({ relecture }: { relecture?: number }) {
  const [membres, setMembres] = useState<MembreEspace[]>([]);
  const [pagination, setPagination] = useState({ page: 1, taille: 20, total: 0, pages: 0 });
  const [stats, setStats] = useState({ total_membres: 0, proprietaires: 0, admins: 0, membres: 0, non_confirmes: 0 });
  const [charge, setCharge] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [filtres, setFiltres] = useState({
    saisie: "",
    role: "",
    identite: "",
    page: 1,
    taille: 20,
  });
  const [modalOuvert, setModalOuvert] = useState<"inviter" | "modifier" | "retirer" | null>(null);
  const [membreSelectionne, setMembreSelectionne] = useState<MembreEspace | null>(null);
  const [formData, setFormData] = useState({ email: "", role: "membre", tenant_id: "", message: "" });
  const { ajouter } = useToast();
  const router = useRouter();

  const construireParams = useCallback(() => {
    const params = new URLSearchParams();
    if (filtres.saisie) params.set("q", filtres.saisie);
    if (filtres.role) params.set("role", filtres.role);
    if (filtres.identite) params.set("identite", filtres.identite);
    params.set("page", String(filtres.page));
    params.set("taille", String(filtres.taille));
    return params.toString();
  }, [filtres]);

  const charger = useCallback(async () => {
    setCharge(true);
    setErreur(null);
    try {
      const reponse = await fetch(`/api/admin/membres?${construireParams()}`);
      if (!reponse.ok) throw new Error("Impossible de charger les membres");
      const data: AdminsResponse = await reponse.json();
      setMembres(data.membres);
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
        const reponse = await fetch(`/api/admin/membres?${construireParams()}`);
        if (!reponse.ok) throw new Error("Impossible de charger les membres");
        const data: AdminsResponse = await reponse.json();
        if (!ignore) {
          setMembres(data.membres);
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
      const reponse = await fetch(`/api/admin/membres?${construireParams()}`);
      if (!reponse.ok) throw new Error("Impossible de charger les membres");
      const data: AdminsResponse = await reponse.json();
      setMembres(data.membres);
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
      <KpiCard libelle="Total membres" valeur={String(stats.total_membres)} ton="bleu" icone={<IconeUtilisateurs />} />
      <KpiCard libelle="Propriétaires" valeur={String(stats.proprietaires)} ton="bleu" icone={<IconeCle />} />
      <KpiCard libelle="Admins" valeur={String(stats.admins)} ton="bleu" icone={<IconeTableau />} />
      <KpiCard libelle="Non confirmés" valeur={String(stats.non_confirmes)} ton="orange" icone={<IconeAlerte />} />
    </>
  );

  const ouvrirModalInviter = () => {
    setFormData({ email: "", role: "membre", tenant_id: "", message: "" });
    setMembreSelectionne(null);
    setModalOuvert("inviter");
  };

  const ouvrirModalModifier = (m: MembreEspace) => {
    setMembreSelectionne(m);
    setFormData({ email: m.email ?? "", role: m.role ?? "membre", tenant_id: m.tenant_id, message: "" });
    setModalOuvert("modifier");
  };

  const ouvrirModalRetirer = (m: MembreEspace) => {
    setMembreSelectionne(m);
    setModalOuvert("retirer");
  };

  const gererInvitation = async () => {
    if (!formData.email.trim() || !formData.tenant_id.trim()) {
      ajouter({ message: "Email et client sont requis", ton: "rouge" });
      return;
    }
    try {
      const reponse = await fetch("/api/admin/membres/inviter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: formData.email,
          role: formData.role,
          tenant_id: formData.tenant_id,
          message: formData.message || undefined,
        }),
      });
      if (!reponse.ok) {
        const err = await reponse.json();
        throw new Error(err.error ?? "Impossible d&#39;inviter");
      }
      ajouter({ message: "Invitation envoyée", ton: "vert" });
      setModalOuvert(null);
      await recharger();
    } catch (e) {
      ajouter({ message: e instanceof Error ? e.message : "Erreur", ton: "rouge" });
    }
  };

  const gererModification = async () => {
    if (!membreSelectionne) return;
    try {
      const reponse = await fetch("/api/admin/membres", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: membreSelectionne.user_id,
          tenant_id: membreSelectionne.tenant_id,
          role: formData.role,
        }),
      });
      if (!reponse.ok) throw new Error("Impossible de modifier");
      ajouter({ message: "Rôle mis à jour", ton: "vert" });
      setModalOuvert(null);
      setMembreSelectionne(null);
      await recharger();
    } catch (e) {
      ajouter({ message: e instanceof Error ? e.message : "Erreur", ton: "rouge" });
    }
  };

  const gererRetrait = async () => {
    if (!membreSelectionne) return;
    try {
      const reponse = await fetch("/api/admin/membres/retirer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: membreSelectionne.user_id,
          tenant_id: membreSelectionne.tenant_id,
        }),
      });
      if (!reponse.ok) throw new Error("Impossible de retirer");
      ajouter({ message: "Membre retiré", ton: "vert" });
      setModalOuvert(null);
      setMembreSelectionne(null);
      await recharger();
    } catch (e) {
      ajouter({ message: e instanceof Error ? e.message : "Erreur", ton: "rouge" });
    }
  };

  const colonnes: ColonneTableau<MembreEspace>[] = [
    { cle: "tenant_name", titre: "Client", minWidth: "180px", rendu: (m) => <div><strong>{m.tenant_name}</strong><br/><span style={{ fontSize: "var(--ui-text-small)", color: "var(--console-doux)" }}>{m.tenant_slug}</span></div> },
    { cle: "nom", titre: "Membre", minWidth: "180px", rendu: (m) => m.nom ?? m.email ?? m.user_id },
    { cle: "email", titre: "Email", minWidth: "200px", rendu: (m) => m.email ?? "—" },
    { cle: "role", titre: "Rôle", minWidth: "120px", rendu: (m) => {
      const tons: Record<string, "vert" | "bleu" | "orange" | "rouge" | "neutre"> = { proprietaire: "bleu", admin: "bleu", membre: "neutre" };
      return <Badge ton={m.role ? tons[m.role] ?? "neutre" : "neutre"}>{m.role ?? "—"}</Badge>;
    }},
    { cle: "confirmed", titre: "Confirmé", minWidth: "100px", rendu: (m) => <Badge ton={m.confirmed ? "vert" : "orange"}>{m.confirmed ? "Oui" : "Non"}</Badge> },
    { cle: "identite", titre: "Identité", minWidth: "130px", rendu: (m) => {
      const tons: Record<string, "vert" | "bleu" | "orange" | "rouge" | "neutre"> = { connue: "vert", inconnue: "orange", non_resolue: "neutre" };
      const labels: Record<string, string> = { connue: "Connue", inconnue: "Inconnue", non_resolue: "Non résolue" };
      return <Badge ton={tons[m.identite] ?? "neutre"}>{labels[m.identite] ?? m.identite}</Badge>;
    }},
    { cle: "joined_at", titre: "Rejoint le", minWidth: "150px", rendu: (m) => m.joined_at ? new Date(m.joined_at).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : "—" },
    { cle: "actions", titre: "", minWidth: "120px", rendu: (m) => (
      <div style={{ display: "flex", gap: "var(--espace-2)" }}>
        <Bouton variante="ghost" taille="small" onClick={() => ouvrirModalModifier(m)}>Rôle</Bouton>
        <Bouton variante="ghost" taille="small" icone={<IconeAlerte aria-hidden="true" />} onClick={() => ouvrirModalRetirer(m)}>Retirer</Bouton>
      </div>
    ) },
  ];

  return (
    <>
      <SectionHeader
        categorie="Clients"
        titre="Accès boutiques"
        compteur={pagination.total}
        description="Gérer les membres des espaces clients (propriétaires, admins, membres) et envoyer des invitations."
        actions={
          <>
            <Bouton variante="ghost" icone={<IconeActualiser aria-hidden="true" />} onClick={recharger} desactive={charge}>
              Actualiser
            </Bouton>
            <Bouton variante="primary" icone={<IconePlus aria-hidden="true" />} onClick={ouvrirModalInviter}>
              Inviter un membre
            </Bouton>
          </>
        }
        recherche={{
          placeholder: "Rechercher par email, nom, client…",
          valeur: filtres.saisie,
          surChangement: (v) => setFiltres((f) => ({ ...f, saisie: v, page: 1 })),
        }}
        filtresRapides={
          <div style={{ display: "flex", gap: "var(--espace-2)", flexWrap: "wrap" }}>
            <ChampSelect libelle="Rôle" defaultValue={filtres.role} onChange={(e) => setFiltres((f) => ({ ...f, role: e.target.value, page: 1 }))} taille="small" style={{ minWidth: "160px" }}>
              {ROLES.map((r) => <option key={r.valeur} value={r.valeur}>{r.libelle}</option>)}
            </ChampSelect>
            <ChampSelect libelle="Identité" defaultValue={filtres.identite} onChange={(e) => setFiltres((f) => ({ ...f, identite: e.target.value, page: 1 }))} taille="small" style={{ minWidth: "160px" }}>
              {IDENTITES.map((i) => <option key={i.valeur} value={i.valeur}>{i.libelle}</option>)}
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
        ) : membres.length === 0 ? (
          <EmptyState variant="default" titre="Aucun membre" description="Aucun membre ne correspond aux filtres actuels." taille="lg" />
        ) : (
          <DataTable
            donnees={membres}
            colonnes={colonnes}
            getCle={(m) => m.user_id}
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

      {modalOuvert === "inviter" && (
          <Modal
            ouvert={true}
            onFermer={() => { setModalOuvert(null); }}
            titre="Inviter un membre"
            taille="large"
            actions={
              <>
                <Bouton variante="ghost" onClick={() => { setModalOuvert(null); }}>Annuler</Bouton>
                <Bouton variante="primary" onClick={gererInvitation} desactive={!formData.email.trim() || !formData.tenant_id.trim()}>Envoyer l&#39;invitation</Bouton>
              </>
            }
          >
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--espace-4)" }}>
              <Champ
                libelle="Email du destinataire"
                type="email"
                defaultValue={formData.email}
                onChange={(e) => setFormData((d) => ({ ...d, email: e.target.value }))}
                taille="large"
                requis
                placeholder="membre@client.com"
              />
              <ChampSelect
                libelle="Rôle"
                defaultValue={formData.role}
                onChange={(e) => setFormData((d) => ({ ...d, role: e.target.value }))}
                taille="large"
              >
                <option value="proprietaire">Propriétaire</option>
                <option value="admin">Admin</option>
                <option value="membre">Membre</option>
              </ChampSelect>
              <Champ
                libelle="Client (ID ou slug)"
                defaultValue={formData.tenant_id}
                onChange={(e) => setFormData((d) => ({ ...d, tenant_id: e.target.value }))}
                taille="large"
                requis
                placeholder="ID ou slug de l'espace client"
                aide="L&#39;invitation sera rattachée à cet espace client."
              />
              <ChampTextarea
                libelle="Message personnalisé (optionnel)"
                defaultValue={formData.message}
                onChange={(e) => setFormData((d) => ({ ...d, message: e.target.value }))}
                rows={3}
                taille="large"
                placeholder="Message inclus dans l&#39;email d&#39;invitation…"
              />
            </div>
          </Modal>
        )}

        {modalOuvert === "modifier" && membreSelectionne && (
          <Modal
            ouvert={true}
            onFermer={() => { setModalOuvert(null); setMembreSelectionne(null); }}
            titre={`Modifier le rôle de ${membreSelectionne.nom ?? membreSelectionne.email ?? membreSelectionne.user_id}`}
            taille="default"
            actions={
              <>
                <Bouton variante="ghost" onClick={() => { setModalOuvert(null); setMembreSelectionne(null); }}>Annuler</Bouton>
                <Bouton variante="primary" onClick={gererModification}>Enregistrer</Bouton>
              </>
            }
          >
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--espace-4)" }}>
              <ChampSelect
                libelle="Nouveau rôle"
                defaultValue={formData.role}
                onChange={(e) => setFormData((d) => ({ ...d, role: e.target.value }))}
                taille="large"
              >
                <option value="proprietaire">Propriétaire</option>
                <option value="admin">Admin</option>
                <option value="membre">Membre</option>
              </ChampSelect>
              <p style={{ fontSize: "var(--ui-text-small)", color: "var(--console-doux)", margin: 0 }}>
                Client : <strong>{membreSelectionne.tenant_name}</strong> ({membreSelectionne.tenant_slug})
              </p>
            </div>
          </Modal>
        )}

        {modalOuvert === "retirer" && membreSelectionne && (
          <Modal
            ouvert={true}
            onFermer={() => { setModalOuvert(null); setMembreSelectionne(null); }}
            titre="Confirmer le retrait"
            taille="default"
            actions={
              <>
                <Bouton variante="ghost" onClick={() => { setModalOuvert(null); setMembreSelectionne(null); }}>Annuler</Bouton>
                <Bouton variante="danger" onClick={gererRetrait}>Retirer définitivement</Bouton>
              </>
            }
          >
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--espace-3)" }}>
              <IconeAlerte style={{ width: 48, height: 48, color: "var(--console-danger)", marginBottom: "var(--espace-3)" }} />
              <h3 style={{ margin: "0 0 var(--espace-2)" }}>Confirmer le retrait</h3>
              <p style={{ color: "var(--console-doux)", margin: 0 }}>
                Êtes-vous sûr de vouloir retirer <strong>{membreSelectionne.nom ?? membreSelectionne.email ?? membreSelectionne.user_id}</strong>
                de l&#39;espace <strong>{membreSelectionne.tenant_name}</strong> ?
                Cette action est irréversible.
              </p>
            </div>
          </Modal>
        )}
    </>
  );
}