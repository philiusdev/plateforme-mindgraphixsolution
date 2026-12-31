"use client";

import { useState, useEffect, useCallback } from "react";
import { SectionHeader } from "@/components/admin/section-header";
import { Panel } from "@/components/admin/panel";
import { DataTable } from "@/components/admin/data-table";
import { EmptyState } from "@/components/admin/empty-state";
import { Bouton } from "@/components/ui/v2/bouton";
import { Badge } from "@/components/ui/v2/badge";
import { Champ, ChampSelect, ChampTextarea } from "@/components/ui/v2/champ";
import { Modal } from "@/components/ui/v2/modal";
import { IconeCloche, IconeX, IconePlus, IconeActualiser, IconeAlerte, IconeLoupe } from "@/components/admin/console-ui";
import { useToast } from "@/components/ui/v2/toast";
import { ColonneTableau } from "@/components/ui/v2/tableau";

interface Announcement {
  id: string;
  title: string;
  body: string;
  severity: "info" | "warning" | "critical";
  starts_at: string;
  ends_at: string | null;
  target_site_ids: string[] | null;
  created_at: string;
  updated_at: string;
}

interface AnnouncementsResponse {
  annonces: Announcement[];
  pagination: { page: number; taille: number; total: number; pages: number };
}

const SEVERITES = [
  { valeur: "", libelle: "Toutes les sévérités" },
  { valeur: "info", libelle: "Information" },
  { valeur: "warning", libelle: "Attention" },
  { valeur: "critical", libelle: "Urgent" },
] as const;

const ETIQUETTE_SEVERITE: Record<string, string> = {
  info: "Information",
  warning: "Attention",
  critical: "Urgent",
};

const TON_SEVERITE: Record<string, "vert" | "bleu" | "orange" | "rouge" | "neutre"> = {
  info: "bleu",
  warning: "orange",
  critical: "rouge",
};

export function AnnouncementsPanel({ relecture }: { relecture?: number }) {
  const [annonces, setAnnonces] = useState<Announcement[]>([]);
  const [pagination, setPagination] = useState({ page: 1, taille: 20, total: 0, pages: 0 });
  const [charge, setCharge] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [filtres, setFiltres] = useState({
    saisie: "",
    severite: "",
    page: 1,
    taille: 20,
  });
  const [modalOuvert, setModalOuvert] = useState<"creer" | "modifier" | "supprimer" | null>(null);
  const [annonceSelectionnee, setAnnonceSelectionnee] = useState<Announcement | null>(null);
  const [formData, setFormData] = useState({ title: "", body: "", severity: "info" as "info" | "warning" | "critical", starts_at: "", ends_at: "" });
  const { ajouter } = useToast();

  const construireParams = useCallback(() => {
    const params = new URLSearchParams();
    if (filtres.saisie) params.set("q", filtres.saisie);
    if (filtres.severite) params.set("severite", filtres.severite);
    params.set("page", String(filtres.page));
    params.set("taille", String(filtres.taille));
    return params.toString();
  }, [filtres]);

  const charger = useCallback(async () => {
    setCharge(true);
    setErreur(null);
    try {
      const reponse = await fetch(`/api/admin/annonces?${construireParams()}`);
      if (!reponse.ok) throw new Error("Impossible de charger les annonces");
      const data: AnnouncementsResponse = await reponse.json();
      setAnnonces(data.annonces);
      setPagination(data.pagination);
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
        const reponse = await fetch(`/api/admin/annonces?${construireParams()}`);
        if (!reponse.ok) throw new Error("Impossible de charger les annonces");
        const data: AnnouncementsResponse = await reponse.json();
        if (!ignore) {
          setAnnonces(data.annonces);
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
    chargerEffect();
    return () => { ignore = true; };
  }, [filtres, ajouter, construireParams]);

  // Fonction de rechargement pour les gestionnaires d'evenements
  const recharger = useCallback(async () => {
    setCharge(true);
    setErreur(null);
    try {
      const reponse = await fetch(`/api/admin/annonces?${construireParams()}`);
      if (!reponse.ok) throw new Error("Impossible de charger les annonces");
      const data: AnnouncementsResponse = await reponse.json();
      setAnnonces(data.annonces);
      setPagination(data.pagination);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur inconnue");
      ajouter({ message: "Échec du chargement", ton: "rouge" });
    } finally {
      setCharge(false);
    }
  }, [construireParams, ajouter]);

  const ouvrirModalCreer = () => {
    setFormData({ title: "", body: "", severity: "info", starts_at: new Date().toISOString().slice(0, 16), ends_at: "" });
    setAnnonceSelectionnee(null);
    setModalOuvert("creer");
  };

  const ouvrirModalModifier = (annonce: Announcement) => {
    setAnnonceSelectionnee(annonce);
    setFormData({
      title: annonce.title,
      body: annonce.body,
      severity: annonce.severity,
      starts_at: annonce.starts_at.slice(0, 16),
      ends_at: annonce.ends_at ? annonce.ends_at.slice(0, 16) : "",
    });
    setModalOuvert("modifier");
  };

  const gererSoumission = async () => {
    if (!formData.title.trim() || !formData.body.trim()) {
      ajouter({ message: "Titre et contenu sont requis", ton: "rouge" });
      return;
    }
    const isCreation = modalOuvert === "creer";
    const id = annonceSelectionnee?.id;
    const url = isCreation ? "/api/admin/annonces" : `/api/admin/annonces/${id}`;
    try {
      const reponse = await fetch(url, {
        method: isCreation ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: formData.title,
          body: formData.body,
          severity: formData.severity,
          starts_at: formData.starts_at,
          ends_at: formData.ends_at || null,
        }),
      });
      if (!reponse.ok) throw new Error(isCreation ? "Impossible de créer l&#39;annonce" : "Impossible de modifier l&#39;annonce");
      ajouter({ message: isCreation ? "Annonce créée" : "Annonce modifiée", ton: "vert" });
      setModalOuvert(null);
      setAnnonceSelectionnee(null);
      await recharger();
    } catch (e) {
      ajouter({ message: e instanceof Error ? e.message : "Erreur", ton: "rouge" });
    }
  };

  const gererSuppression = async () => {
    if (!annonceSelectionnee) return;
    try {
      const reponse = await fetch(`/api/admin/annonces/${annonceSelectionnee.id}`, { method: "DELETE" });
      if (!reponse.ok) throw new Error("Impossible de supprimer");
      ajouter({ message: "Annonce supprimée", ton: "vert" });
      setModalOuvert(null);
      setAnnonceSelectionnee(null);
      await recharger();
    } catch (e) {
      ajouter({ message: e instanceof Error ? e.message : "Erreur", ton: "rouge" });
    }
  };

  const colonnes: ColonneTableau<Announcement>[] = [
    { cle: "title", titre: "Titre", minWidth: "250px", rendu: (a) => a.title },
    { cle: "severity", titre: "Sévérité", minWidth: "120px", rendu: (a) => <Badge ton={TON_SEVERITE[a.severity]}>{ETIQUETTE_SEVERITE[a.severity]}</Badge> },
    { cle: "starts_at", titre: "Début", minWidth: "150px", rendu: (a) => new Date(a.starts_at).toLocaleString("fr-FR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) },
    { cle: "ends_at", titre: "Fin", minWidth: "150px", rendu: (a) => a.ends_at ? new Date(a.ends_at).toLocaleString("fr-FR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—" },
    { cle: "target_site_ids", titre: "Sites cibles", minWidth: "120px", rendu: (a) => a.target_site_ids && a.target_site_ids.length > 0 ? `${a.target_site_ids.length} site(s)` : "Tous" },
    { cle: "created_at", titre: "Créée le", minWidth: "150px", rendu: (a) => new Date(a.created_at).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) },
    { cle: "actions", titre: "", minWidth: "100px", rendu: (a) => (
      <div style={{ display: "flex", gap: "var(--espace-2)" }}>
        <Bouton variante="ghost" taille="small" icone={<IconeLoupe aria-hidden="true" />} onClick={() => ouvrirModalModifier(a)}>Modifier</Bouton>
        <Bouton variante="ghost" taille="small" icone={<IconeAlerte aria-hidden="true" />} onClick={() => { setAnnonceSelectionnee(a); setModalOuvert("supprimer"); }}>Supprimer</Bouton>
      </div>
    ) },
  ];

  return (
    <>
      <SectionHeader
        categorie="Réglages"
        titre="Annonces plateforme"
        compteur={pagination.total}
        description="Gérer les annonces diffusées aux sites clients (bannières, alertes, informations)."
        actions={
          <>
            <Bouton variante="ghost" icone={<IconeActualiser aria-hidden="true" />} onClick={recharger} desactive={charge}>
              Actualiser
            </Bouton>
            <Bouton variante="primary" icone={<IconePlus aria-hidden="true" />} onClick={ouvrirModalCreer}>
              Nouvelle annonce
            </Bouton>
          </>
        }
        recherche={{
          placeholder: "Rechercher dans les annonces…",
          valeur: filtres.saisie,
          surChangement: (v) => setFiltres((f) => ({ ...f, saisie: v, page: 1 })),
        }}
        filtresRapides={
          <ChampSelect libelle="Sévérité" defaultValue={filtres.severite} onChange={(e) => setFiltres((f) => ({ ...f, severite: e.target.value, page: 1 }))} taille="small" style={{ minWidth: "160px" }}>
            {SEVERITES.map((s) => <option key={s.valeur} value={s.valeur}>{s.libelle}</option>)}
          </ChampSelect>
        }
      />
      <Panel>
        {charge ? (
          <EmptyState variant="loading" taille="lg" />
        ) : erreur ? (
          <EmptyState variant="error" titre="Erreur de chargement" description={erreur} actionPrincipale={{ label: "Réessayer", onClick: recharger }} />
        ) : annonces.length === 0 ? (
          <EmptyState variant="default" titre="Aucune annonce" description="Aucune annonce ne correspond aux filtres actuels." taille="lg" />
        ) : (
          <DataTable
            donnees={annonces}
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

      {modalOuvert && (
        <Modal
          ouvert={true}
          onFermer={() => { setModalOuvert(null); setAnnonceSelectionnee(null); }}
          titre={modalOuvert === "creer" ? "Nouvelle annonce" : modalOuvert === "modifier" ? "Modifier l&#39;annonce" : "Confirmer la suppression"}
          taille="large"
          actions={
            modalOuvert === "supprimer" ? (
              <>
                <Bouton variante="ghost" onClick={() => { setModalOuvert(null); setAnnonceSelectionnee(null); }}>Annuler</Bouton>
                <Bouton variante="danger" onClick={gererSuppression}>Supprimer définitivement</Bouton>
              </>
            ) : (
              <>
                <Bouton variante="ghost" onClick={() => { setModalOuvert(null); setAnnonceSelectionnee(null); }}>Annuler</Bouton>
                <Bouton variante="primary" onClick={gererSoumission} desactive={!formData.title.trim() || !formData.body.trim()}>
                  {modalOuvert === "creer" ? "Créer" : "Enregistrer"}
                </Bouton>
              </>
            )
          }
        >
          {modalOuvert === "supprimer" && annonceSelectionnee ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--espace-3)" }}>
              <IconeAlerte style={{ width: 48, height: 48, color: "var(--console-danger)", marginBottom: "var(--espace-3)" }} />
              <h3 style={{ margin: "0 0 var(--espace-2)" }}>Confirmer la suppression</h3>
              <p style={{ color: "var(--console-doux)", margin: 0 }}>
                Êtes-vous sûr de vouloir supprimer l&#39;annonce <strong>« {annonceSelectionnee.title} »</strong> ?
                Cette action est irréversible.
              </p>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--espace-4)" }}>
              <Champ
                libelle="Titre"
                defaultValue={formData.title}
                onChange={(e) => setFormData((d) => ({ ...d, title: e.target.value }))}
                taille="large"
                placeholder="Titre de l&#39;annonce"
                requis
              />
              <ChampSelect
                libelle="Sévérité"
                defaultValue={formData.severity}
                onChange={(e) => setFormData((d) => ({ ...d, severity: e.target.value as "info" | "warning" | "critical" }))}
                taille="large"
              >
                <option value="info">Information</option>
                <option value="warning">Attention</option>
                <option value="critical">Urgent</option>
              </ChampSelect>
              <ChampTextarea
                libelle="Contenu"
                defaultValue={formData.body}
                onChange={(e) => setFormData((d) => ({ ...d, body: e.target.value }))}
                rows={6}
                taille="large"
                placeholder="Contenu de l&#39;annonce (Markdown supporté)"
                requis
              />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "var(--espace-3)" }}>
                <Champ
                  libelle="Date de début"
                  type="datetime-local"
                  defaultValue={formData.starts_at}
                  onChange={(e) => setFormData((d) => ({ ...d, starts_at: e.target.value }))}
                  taille="large"
                  requis
                />
                <Champ
                  libelle="Date de fin (optionnel)"
                  type="datetime-local"
                  defaultValue={formData.ends_at}
                  onChange={(e) => setFormData((d) => ({ ...d, ends_at: e.target.value }))}
                  taille="large"
                />
              </div>
              <p style={{ fontSize: "var(--ui-text-small)", color: "var(--console-doux)", margin: 0 }}>
                L&#39;annonce sera visible par les sites ciblés entre les dates indiquées.
              </p>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}