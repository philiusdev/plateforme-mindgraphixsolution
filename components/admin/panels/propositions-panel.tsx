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
import { IconeDocumentation, IconeX, IconeCoche, IconeLoupe, IconeActualiser, IconeAlerte } from "@/components/admin/console-ui";
import { useToast } from "@/components/ui/v2/toast";
import { ColonneTableau } from "@/components/ui/v2/tableau";

interface Proposition {
  id: string;
  auteur: { email: string; nom: string | null };
  categorie: "amelioration" | "bug" | "fonctionnalite" | "autre";
  titre: string;
  description: string;
  statut: "nouveau" | "en_revue" | "accepte" | "refuse" | "archive";
  priorite: "basse" | "normale" | "haute" | "critique";
  created_at: string;
  updated_at: string;
  reponse_admin?: string;
  repondu_par?: string | null;
  repondu_le?: string | null;
}

interface PropositionsResponse {
  propositions: Proposition[];
  pagination: { page: number; taille: number; total: number; pages: number };
}

const CATEGORIES = [
  { valeur: "", libelle: "Toutes les catégories" },
  { valeur: "amelioration", libelle: "Amélioration" },
  { valeur: "bug", libelle: "Bug" },
  { valeur: "fonctionnalite", libelle: "Fonctionnalité" },
  { valeur: "autre", libelle: "Autre" },
] as const;

const STATUTS = [
  { valeur: "", libelle: "Tous les statuts" },
  { valeur: "nouveau", libelle: "Nouveau" },
  { valeur: "en_revue", libelle: "En revue" },
  { valeur: "accepte", libelle: "Accepté" },
  { valeur: "refuse", libelle: "Refusé" },
  { valeur: "archive", libelle: "Archivé" },
] as const;

const PRIORITES = [
  { valeur: "", libelle: "Toutes les priorités" },
  { valeur: "basse", libelle: "Basse" },
  { valeur: "normale", libelle: "Normale" },
  { valeur: "haute", libelle: "Haute" },
  { valeur: "critique", libelle: "Critique" },
] as const;

const ETIQUETTE_CATEGORIE: Record<string, string> = {
  amelioration: "Amélioration",
  bug: "Bug",
  fonctionnalite: "Fonctionnalité",
  autre: "Autre",
};

const ETIQUETTE_STATUT: Record<string, string> = {
  nouveau: "Nouveau",
  en_revue: "En revue",
  accepte: "Accepté",
  refuse: "Refusé",
  archive: "Archivé",
};

const ETIQUETTE_PRIORITE: Record<string, string> = {
  basse: "Basse",
  normale: "Normale",
  haute: "Haute",
  critique: "Critique",
};

const TON_PRIORITE: Record<string, "vert" | "bleu" | "orange" | "rouge" | "neutre"> = {
  basse: "neutre",
  normale: "bleu",
  haute: "orange",
  critique: "rouge",
};

const TON_STATUT: Record<string, "vert" | "bleu" | "orange" | "rouge" | "neutre"> = {
  nouveau: "bleu",
  en_revue: "orange",
  accepte: "vert",
  refuse: "rouge",
  archive: "neutre",
};

export function PropositionsPanel({ relecture }: { relecture?: number }) {
  const [propositions, setPropositions] = useState<Proposition[]>([]);
  const [pagination, setPagination] = useState({ page: 1, taille: 20, total: 0, pages: 0 });
  const [charge, setCharge] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [filtres, setFiltres] = useState({
    saisie: "",
    categorie: "",
    statut: "",
    priorite: "",
    page: 1,
    taille: 20,
  });
  const [modalOuvert, setModalOuvert] = useState<"repondre" | "supprimer" | null>(null);
  const [propositionSelectionnee, setPropositionSelectionnee] = useState<Proposition | null>(null);
  const [reponseAdmin, setReponseAdmin] = useState("");
  const [nouveauStatut, setNouveauStatut] = useState<Proposition["statut"]>("en_revue");
  const { ajouter } = useToast();

  const construireParams = useCallback(() => {
    const params = new URLSearchParams();
    if (filtres.saisie) params.set("q", filtres.saisie);
    if (filtres.categorie) params.set("categorie", filtres.categorie);
    if (filtres.statut) params.set("statut", filtres.statut);
    if (filtres.priorite) params.set("priorite", filtres.priorite);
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
        const reponse = await fetch(`/api/admin/propositions?${construireParams()}`);
        if (!reponse.ok) throw new Error("Impossible de charger les propositions");
        const data: PropositionsResponse = await reponse.json();
        if (!ignore) {
          setPropositions(data.propositions);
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

  // Fonction de rechargement utilisable par les gestionnaires d'evenements
  const recharger = useCallback(async () => {
    setCharge(true);
    setErreur(null);
    try {
      const reponse = await fetch(`/api/admin/propositions?${construireParams()}`);
      if (!reponse.ok) throw new Error("Impossible de charger les propositions");
      const data: PropositionsResponse = await reponse.json();
      setPropositions(data.propositions);
      setPagination(data.pagination);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur inconnue");
      ajouter({ message: "Échec du chargement", ton: "rouge" });
    } finally {
      setCharge(false);
    }
  }, [construireParams, ajouter]);

  const gererReponse = async () => {
    if (!propositionSelectionnee) return;
    try {
      const reponse = await fetch(`/api/admin/propositions/${propositionSelectionnee.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ statut: nouveauStatut, reponse_admin: reponseAdmin }),
      });
      if (!reponse.ok) throw new Error("Impossible de répondre");
      ajouter({ message: "Réponse enregistrée", ton: "vert" });
      setModalOuvert(null);
      setPropositionSelectionnee(null);
      setReponseAdmin("");
      await recharger();
    } catch (e) {
      ajouter({ message: e instanceof Error ? e.message : "Erreur", ton: "rouge" });
    }
  };

  const gererSuppression = async () => {
    if (!propositionSelectionnee) return;
    try {
      const reponse = await fetch(`/api/admin/propositions/${propositionSelectionnee.id}`, { method: "DELETE" });
      if (!reponse.ok) throw new Error("Impossible de supprimer");
      ajouter({ message: "Proposition supprimée", ton: "vert" });
      setModalOuvert(null);
      setPropositionSelectionnee(null);
      await recharger();
    } catch (e) {
      ajouter({ message: e instanceof Error ? e.message : "Erreur", ton: "rouge" });
    }
  };

  const colonnes: ColonneTableau<Proposition>[] = [
    { cle: "titre", titre: "Titre", minWidth: "280px", rendu: (p) => p.titre },
    { cle: "categorie", titre: "Catégorie", minWidth: "130px", rendu: (p) => <Badge ton={p.categorie === "bug" ? "rouge" : p.categorie === "amelioration" ? "vert" : p.categorie === "fonctionnalite" ? "bleu" : "neutre"}>{ETIQUETTE_CATEGORIE[p.categorie]}</Badge> },
    { cle: "statut", titre: "Statut", minWidth: "130px", rendu: (p) => <Badge ton={TON_STATUT[p.statut]}>{ETIQUETTE_STATUT[p.statut]}</Badge> },
    { cle: "priorite", titre: "Priorité", minWidth: "110px", rendu: (p) => <Badge ton={TON_PRIORITE[p.priorite]}>{ETIQUETTE_PRIORITE[p.priorite]}</Badge> },
    { cle: "auteur", titre: "Auteur", minWidth: "180px", rendu: (p) => p.auteur.nom ?? p.auteur.email },
    { cle: "created_at", titre: "Créée le", minWidth: "150px", rendu: (p) => new Date(p.created_at).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) },
    { cle: "actions", titre: "", minWidth: "100px", rendu: (p) => (
      <div style={{ display: "flex", gap: "var(--espace-2)" }}>
        <Bouton variante="ghost" taille="small" icone={<IconeCoche aria-hidden="true" />} onClick={() => { setPropositionSelectionnee(p); setNouveauStatut("accepte"); setReponseAdmin(""); setModalOuvert("repondre"); }}>Accepter</Bouton>
        <Bouton variante="ghost" taille="small" icone={<IconeX aria-hidden="true" />} onClick={() => { setPropositionSelectionnee(p); setNouveauStatut("refuse"); setReponseAdmin(""); setModalOuvert("repondre"); }}>Refuser</Bouton>
        <Bouton variante="ghost" taille="small" icone={<IconeAlerte aria-hidden="true" />} onClick={() => { setPropositionSelectionnee(p); setModalOuvert("supprimer"); }}>Supprimer</Bouton>
      </div>
    ) },
  ];

  return (
    <>
      <SectionHeader
        categorie="Suggestions"
        titre="Propositions de l&#39;équipe"
        compteur={pagination.total}
        description="Gérer les suggestions, rapports de bugs et demandes de fonctionnalités soumis par l&#39;équipe."
        actions={
          <Bouton variante="primary" icone={<IconeActualiser aria-hidden="true" />} onClick={recharger} desactive={charge}>
            Actualiser
          </Bouton>
        }
        recherche={{
          placeholder: "Rechercher dans les propositions…",
          valeur: filtres.saisie,
          surChangement: (v) => setFiltres((f) => ({ ...f, saisie: v, page: 1 })),
        }}
        filtresRapides={
          <div style={{ display: "flex", gap: "var(--espace-2)", flexWrap: "wrap" }}>
            <ChampSelect libelle="Catégorie" defaultValue={filtres.categorie} onChange={(e) => setFiltres((f) => ({ ...f, categorie: e.target.value, page: 1 }))} taille="small" style={{ minWidth: "160px" }}>
              {CATEGORIES.map((c) => <option key={c.valeur} value={c.valeur}>{c.libelle}</option>)}
            </ChampSelect>
            <ChampSelect libelle="Statut" defaultValue={filtres.statut} onChange={(e) => setFiltres((f) => ({ ...f, statut: e.target.value, page: 1 }))} taille="small" style={{ minWidth: "140px" }}>
              {STATUTS.map((s) => <option key={s.valeur} value={s.valeur}>{s.libelle}</option>)}
            </ChampSelect>
            <ChampSelect libelle="Priorité" defaultValue={filtres.priorite} onChange={(e) => setFiltres((f) => ({ ...f, priorite: e.target.value, page: 1 }))} taille="small" style={{ minWidth: "140px" }}>
              {PRIORITES.map((p) => <option key={p.valeur} value={p.valeur}>{p.libelle}</option>)}
            </ChampSelect>
          </div>
        }
      />
      <Panel>
        {charge ? (
          <EmptyState variant="loading" taille="lg" />
        ) : erreur ? (
          <EmptyState variant="error" titre="Erreur de chargement" description={erreur} actionPrincipale={{ label: "Réessayer", onClick: recharger }} />
        ) : propositions.length === 0 ? (
          <EmptyState variant="default" titre="Aucune proposition" description="Aucune proposition ne correspond aux filtres actuels." taille="lg" />
        ) : (
          <DataTable
            donnees={propositions}
            colonnes={colonnes}
            getCle={(p) => p.id}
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

      {modalOuvert === "repondre" && propositionSelectionnee && (
        <Modal
          ouvert={true}
          onFermer={() => { setModalOuvert(null); setPropositionSelectionnee(null); setReponseAdmin(""); }}
          titre={`Répondre à « ${propositionSelectionnee.titre} »`}
          taille="large"
          actions={
            <>
              <Bouton variante="ghost" onClick={() => { setModalOuvert(null); setPropositionSelectionnee(null); setReponseAdmin(""); }}>Annuler</Bouton>
              <Bouton variante="primary" onClick={gererReponse} desactive={!reponseAdmin.trim()}>Envoyer la réponse</Bouton>
            </>
          }
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "var(--espace-4)" }}>
            <ChampSelect
              libelle="Nouveau statut"
              defaultValue={nouveauStatut}
              onChange={(e) => setNouveauStatut(e.target.value as Proposition["statut"])}
              taille="large"
            >
              <option value="nouveau">Nouveau</option>
              <option value="en_revue">En revue</option>
              <option value="accepte">Accepté</option>
              <option value="refuse">Refusé</option>
              <option value="archive">Archivé</option>
            </ChampSelect>
            <ChampTextarea
              libelle="Votre réponse (visible par l&#39;auteur)"
              defaultValue={reponseAdmin}
              onChange={(e) => setReponseAdmin(e.target.value)}
              rows={6}
              taille="large"
              placeholder="Expliquez votre décision…"
              requis
            />
            <p style={{ fontSize: "var(--ui-text-small)", color: "var(--console-doux)", margin: 0 }}>
              L&#39;auteur recevra une notification avec votre réponse et le nouveau statut.
            </p>
          </div>
        </Modal>
      )}

      {modalOuvert === "supprimer" && propositionSelectionnee && (
        <Modal
          ouvert={true}
          onFermer={() => { setModalOuvert(null); setPropositionSelectionnee(null); }}
          titre="Confirmer la suppression"
          taille="default"
          actions={
            <>
              <Bouton variante="ghost" onClick={() => { setModalOuvert(null); setPropositionSelectionnee(null); }}>Annuler</Bouton>
              <Bouton variante="danger" onClick={gererSuppression}>Supprimer définitivement</Bouton>
            </>
          }
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "var(--espace-3)" }}>
            <IconeAlerte style={{ width: 48, height: 48, color: "var(--console-danger)", marginBottom: "var(--espace-3)" }} />
            <h3 style={{ margin: "0 0 var(--espace-2)" }}>Confirmer la suppression</h3>
            <p style={{ color: "var(--console-doux)", margin: 0 }}>
              Êtes-vous sûr de vouloir supprimer la proposition <strong>« {propositionSelectionnee.titre} »</strong> ?
              Cette action est irréversible.
            </p>
          </div>
        </Modal>
      )}
    </>
  );
}