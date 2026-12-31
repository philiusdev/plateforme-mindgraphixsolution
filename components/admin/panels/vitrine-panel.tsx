"use client";

import Image from "next/image";
import { useState, useEffect, useCallback } from "react";
import { SectionHeader } from "@/components/admin/section-header";
import { Panel } from "@/components/admin/panel";
import { KpiGrid, KpiCard, TonKpi } from "@/components/admin/kpi-grid";
import { EmptyState, EmptyStateAucunSite } from "@/components/admin/empty-state";
import { Bouton } from "@/components/ui/v2/bouton";
import { Badge } from "@/components/ui/v2/badge";
import { Champ, ChampSelect, ChampTextarea } from "@/components/ui/v2/champ";
import { Modal } from "@/components/ui/v2/modal";
import { Tabs, TabList, Tab, TabPanels, TabPanel } from "@/components/ui/v2/tabs";
import { IconeEtoile, IconePlus, IconeActualiser, IconeAlerte, IconeDocumentation, IconeCode, IconeX } from "@/components/admin/console-ui";
import { useToast } from "@/components/ui/v2/toast";

interface Realisation {
  id: string;
  titre: string;
  description: string;
  image_url: string | null;
  site_url: string | null;
  categorie: string;
  technologies: string[];
  ordre: number;
  visible: boolean;
  created_at: string;
  updated_at: string;
}

interface Offre {
  id: string;
  nom: string;
  description: string;
  prix_centimes: number | null;
  periode: "mois" | "an" | "unique" | null;
  caracteristiques: string[];
  ordre: number;
  visible: boolean;
}

interface VitrineData {
  realisations: Realisation[];
  offres: Offre[];
  identite: {
    nom_agence: string;
    slogan: string;
    logo_url: string | null;
    description: string;
    email_contact: string;
    telephone: string | null;
    adresse: string | null;
    reseaux_sociaux: Record<string, string | null>;
  };
}

const CATEGORIES_REALISATION = [
  { valeur: "site-vitrine", libelle: "Site vitrine" },
  { valeur: "e-commerce", libelle: "E-commerce" },
  { valeur: "application", libelle: "Application" },
  { valeur: "autre", libelle: "Autre" },
] as const;

export function VitrinePanel({ relecture }: { relecture?: number }) {
  const [data, setData] = useState<VitrineData | null>(null);
  const [charge, setCharge] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [ongletActif, setOngletActif] = useState<"realisations" | "offres" | "identite">("realisations");
  const [modalOuvert, setModalOuvert] = useState<"creer-realisation" | "modifier-realisation" | "creer-offre" | "modifier-offre" | "supprimer" | null>(null);
  const [itemSelectionne, setItemSelectionne] = useState<Realisation | Offre | null>(null);
  const [formRealisation, setFormRealisation] = useState({
    titre: "", description: "", image_url: "", site_url: "", categorie: "site-vitrine", technologies: "", ordre: 0, visible: true,
  });
  const [formOffre, setFormOffre] = useState({
    nom: "", description: "", prix_centimes: "", periode: "mois", caracteristiques: "", ordre: 0, visible: true,
  });
  const { ajouter } = useToast();

  // Chargement unique au montage
  useEffect(() => {
    let ignore = false;
    async function charger() {
      setCharge(true);
      setErreur(null);
      try {
        const reponse = await fetch("/api/admin/agency/vitrine");
        if (!reponse.ok) throw new Error("Impossible de charger la vitrine");
        const result = await reponse.json();
        if (!ignore) setData(result);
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
  }, [ajouter]);

  // Fonction de rechargement pour les gestionnaires d'evenements
  const recharger = useCallback(async () => {
    setCharge(true);
    setErreur(null);
    try {
      const reponse = await fetch("/api/admin/agency/vitrine");
      if (!reponse.ok) throw new Error("Impossible de charger la vitrine");
      const result = await reponse.json();
      setData(result);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur inconnue");
      ajouter({ message: "Échec du chargement", ton: "rouge" });
    } finally {
      setCharge(false);
    }
  }, [ajouter]);

  const gererSauvegardeIdentite = async (donnees: Partial<VitrineData["identite"]>) => {
    try {
      const reponse = await fetch("/api/admin/agency/vitrine", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identite: { ...data?.identite, ...donnees } }),
      });
      if (!reponse.ok) throw new Error("Impossible de sauvegarder");
      ajouter({ message: "Identité sauvegardée", ton: "vert" });
      await recharger();
    } catch (e) {
      ajouter({ message: e instanceof Error ? e.message : "Erreur", ton: "rouge" });
    }
  };

  const ouvrirModalCreerRealisation = () => {
    setFormRealisation({ titre: "", description: "", image_url: "", site_url: "", categorie: "site-vitrine", technologies: "", ordre: data?.realisations.length ?? 0, visible: true });
    setItemSelectionne(null);
    setModalOuvert("creer-realisation");
  };

  const ouvrirModalModifierRealisation = (r: Realisation) => {
    setItemSelectionne(r);
    setFormRealisation({
      titre: r.titre, description: r.description, image_url: r.image_url ?? "", site_url: r.site_url ?? "",
      categorie: r.categorie, technologies: r.technologies.join(", "), ordre: r.ordre, visible: r.visible,
    });
    setModalOuvert("modifier-realisation");
  };

  const gererRealisation = async () => {
    if (!formRealisation.titre.trim()) { ajouter({ message: "Titre requis", ton: "rouge" }); return; }
    const isCreation = modalOuvert === "creer-realisation";
    const id = (itemSelectionne as Realisation)?.id;
    const url = isCreation ? "/api/admin/agency/vitrine/realisations" : `/api/admin/agency/vitrine/realisations/${id}`;
    try {
      const reponse = await fetch(url, {
        method: isCreation ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          titre: formRealisation.titre,
          description: formRealisation.description,
          image_url: formRealisation.image_url || null,
          site_url: formRealisation.site_url || null,
          categorie: formRealisation.categorie,
          technologies: formRealisation.technologies.split(",").map((t) => t.trim()).filter(Boolean),
          ordre: formRealisation.ordre,
          visible: formRealisation.visible,
        }),
      });
      if (!reponse.ok) throw new Error(isCreation ? "Impossible de créer" : "Impossible de modifier");
      ajouter({ message: isCreation ? "Réalisation créée" : "Réalisation modifiée", ton: "vert" });
      setModalOuvert(null);
      setItemSelectionne(null);
      await recharger();
    } catch (e) {
      ajouter({ message: e instanceof Error ? e.message : "Erreur", ton: "rouge" });
    }
  };

  const ouvrirModalCreerOffre = () => {
    setFormOffre({ nom: "", description: "", prix_centimes: "", periode: "mois", caracteristiques: "", ordre: data?.offres.length ?? 0, visible: true });
    setItemSelectionne(null);
    setModalOuvert("creer-offre");
  };

  const ouvrirModalModifierOffre = (o: Offre) => {
    setItemSelectionne(o);
    setFormOffre({
      nom: o.nom, description: o.description, prix_centimes: String(o.prix_centimes ?? ""), periode: o.periode ?? "mois",
      caracteristiques: o.caracteristiques.join(", "), ordre: o.ordre, visible: o.visible,
    });
    setModalOuvert("modifier-offre");
  };

  const gererOffre = async () => {
    if (!formOffre.nom.trim()) { ajouter({ message: "Nom requis", ton: "rouge" }); return; }
    const isCreation = modalOuvert === "creer-offre";
    const id = (itemSelectionne as Offre)?.id;
    const url = isCreation ? "/api/admin/agency/vitrine/offres" : `/api/admin/agency/vitrine/offres/${id}`;
    try {
      const reponse = await fetch(url, {
        method: isCreation ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nom: formOffre.nom,
          description: formOffre.description,
          prix_centimes: formOffre.prix_centimes ? parseInt(formOffre.prix_centimes, 10) : null,
          periode: formOffre.periode,
          caracteristiques: formOffre.caracteristiques.split(",").map((t) => t.trim()).filter(Boolean),
          ordre: formOffre.ordre,
          visible: formOffre.visible,
        }),
      });
      if (!reponse.ok) throw new Error(isCreation ? "Impossible de créer" : "Impossible de modifier");
      ajouter({ message: isCreation ? "Offre créée" : "Offre modifiée", ton: "vert" });
      setModalOuvert(null);
      setItemSelectionne(null);
      await recharger();
    } catch (e) {
      ajouter({ message: e instanceof Error ? e.message : "Erreur", ton: "rouge" });
    }
  };

  const supprimerItem = async () => {
    if (!itemSelectionne) return;
    const isRealisation = "titre" in itemSelectionne;
    const url = isRealisation
      ? `/api/admin/agency/vitrine/realisations/${itemSelectionne.id}`
      : `/api/admin/agency/vitrine/offres/${itemSelectionne.id}`;
    try {
      const reponse = await fetch(url, { method: "DELETE" });
      if (!reponse.ok) throw new Error("Impossible de supprimer");
      ajouter({ message: isRealisation ? "Réalisation supprimée" : "Offre supprimée", ton: "vert" });
      setModalOuvert(null);
      setItemSelectionne(null);
      await recharger();
    } catch (e) {
      ajouter({ message: e instanceof Error ? e.message : "Erreur", ton: "rouge" });
    }
  };

  const kpiCards = (
    <>
      <KpiCard libelle="Réalisations" valeur={String(data?.realisations.length ?? 0)} ton="bleu" icone={<IconeEtoile />} />
      <KpiCard libelle="Offres" valeur={String(data?.offres.length ?? 0)} ton="vert" icone={<IconeDocumentation />} />
      <KpiCard libelle="Visibles" valeur={String((data?.realisations.filter((r) => r.visible).length ?? 0) + (data?.offres.filter((o) => o.visible).length ?? 0))} ton="orange" icone={<IconeDocumentation />} />
    </>
  );

  return (
    <>
      <SectionHeader
        categorie="Réglages"
        titre="Votre vitrine"
        compteur={(data?.realisations.length ?? 0) + (data?.offres.length ?? 0)}
        description="Gérer les réalisations et offres présentées sur le site vitrine de l'agence."
        actions={
          <>
            <Bouton variante="ghost" icone={<IconeActualiser aria-hidden="true" />} onClick={recharger} desactive={charge}>
              Actualiser
            </Bouton>
            {ongletActif === "realisations" && <Bouton variante="primary" icone={<IconePlus aria-hidden="true" />} onClick={ouvrirModalCreerRealisation}>Nouvelle réalisation</Bouton>}
            {ongletActif === "offres" && <Bouton variante="primary" icone={<IconePlus aria-hidden="true" />} onClick={ouvrirModalCreerOffre}>Nouvelle offre</Bouton>}
          </>
        }
      />
      <Tabs valeur={ongletActif} surChangement={(v) => setOngletActif(v as "realisations" | "offres" | "identite")} className="vitrine-tabs">
        <TabList>
          <Tab valeur="realisations">
            <IconeEtoile aria-hidden="true" /> Réalisations <Badge ton="bleu" taille="small">{data?.realisations.length ?? 0}</Badge>
          </Tab>
          <Tab valeur="offres">
            <IconeDocumentation aria-hidden="true" /> Offres <Badge ton="vert" taille="small">{data?.offres.length ?? 0}</Badge>
          </Tab>
          <Tab valeur="identite">
            <IconeDocumentation aria-hidden="true" /> Identité agence
          </Tab>
        </TabList>

        <TabPanels>
          <TabPanel valeur="realisations">
            <Panel sansHeader><KpiGrid>{kpiCards}</KpiGrid></Panel>
            <Panel sansHeader>
              {charge ? (
                <EmptyState variant="loading" taille="lg" />
              ) : !data || data.realisations.length === 0 ? (
                <EmptyStateAucunSite />
              ) : (
                <div style={{ overflow: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ borderBottom: "1px solid var(--console-trait)" }}>
                        <th style={{ padding: "var(--espace-3) var(--espace-4)", textAlign: "left", fontWeight: 600, color: "var(--console-doux)", fontSize: "var(--ui-text-small)" }}>Titre</th>
                        <th style={{ padding: "var(--espace-3) var(--espace-4)", textAlign: "left", fontWeight: 600, color: "var(--console-doux)", fontSize: "var(--ui-text-small)" }}>Catégorie</th>
                        <th style={{ padding: "var(--espace-3) var(--espace-4)", textAlign: "left", fontWeight: 600, color: "var(--console-doux)", fontSize: "var(--ui-text-small)" }}>Technologies</th>
                        <th style={{ padding: "var(--espace-3) var(--espace-4)", textAlign: "left", fontWeight: 600, color: "var(--console-doux)", fontSize: "var(--ui-text-small)" }}>Ordre</th>
                        <th style={{ padding: "var(--espace-3) var(--espace-4)", textAlign: "left", fontWeight: 600, color: "var(--console-doux)", fontSize: "var(--ui-text-small)" }}>Visible</th>
                        <th style={{ padding: "var(--espace-3) var(--espace-4)", textAlign: "left", fontWeight: 600, color: "var(--console-doux)", fontSize: "var(--ui-text-small)" }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.realisations.map((r) => (
                        <tr key={r.id} style={{ borderBottom: "1px solid var(--console-trait)" }}>
                          <td style={{ padding: "var(--espace-3) var(--espace-4)" }}>{r.titre}</td>
                          <td style={{ padding: "var(--espace-3) var(--espace-4)" }}><Badge ton="bleu">{CATEGORIES_REALISATION.find((c) => c.valeur === r.categorie)?.libelle ?? r.categorie}</Badge></td>
                          <td style={{ padding: "var(--espace-3) var(--espace-4)", color: "var(--console-doux)", fontSize: "var(--ui-text-small)" }}>{r.technologies.slice(0, 3).join(", ") + (r.technologies.length > 3 ? "…" : "")}</td>
                          <td style={{ padding: "var(--espace-3) var(--espace-4)" }}>{r.ordre}</td>
                          <td style={{ padding: "var(--espace-3) var(--espace-4)" }}><Badge ton={r.visible ? "vert" : "neutre"}>{r.visible ? "Oui" : "Non"}</Badge></td>
                          <td style={{ padding: "var(--espace-3) var(--espace-4)" }}>
                            <div style={{ display: "flex", gap: "var(--espace-2)" }}>
                              <Bouton variante="ghost" taille="small" onClick={() => ouvrirModalModifierRealisation(r)}>Modifier</Bouton>
                              <Bouton variante="ghost" taille="small" icone={<IconeAlerte aria-hidden="true" />} onClick={() => { setItemSelectionne(r); setModalOuvert("supprimer"); }}>Supprimer</Bouton>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </TabPanel>

          <TabPanel valeur="offres">
            <Panel sansHeader>
              {charge ? (
                <EmptyState variant="loading" taille="lg" />
              ) : !data || data.offres.length === 0 ? (
                <EmptyStateAucunSite />
              ) : (
                <div style={{ overflow: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ borderBottom: "1px solid var(--console-trait)" }}>
                        <th style={{ padding: "var(--espace-3) var(--espace-4)", textAlign: "left", fontWeight: 600, color: "var(--console-doux)", fontSize: "var(--ui-text-small)" }}>Nom</th>
                        <th style={{ padding: "var(--espace-3) var(--espace-4)", textAlign: "left", fontWeight: 600, color: "var(--console-doux)", fontSize: "var(--ui-text-small)" }}>Prix</th>
                        <th style={{ padding: "var(--espace-3) var(--espace-4)", textAlign: "left", fontWeight: 600, color: "var(--console-doux)", fontSize: "var(--ui-text-small)" }}>Période</th>
                        <th style={{ padding: "var(--espace-3) var(--espace-4)", textAlign: "left", fontWeight: 600, color: "var(--console-doux)", fontSize: "var(--ui-text-small)" }}>Ordre</th>
                        <th style={{ padding: "var(--espace-3) var(--espace-4)", textAlign: "left", fontWeight: 600, color: "var(--console-doux)", fontSize: "var(--ui-text-small)" }}>Visible</th>
                        <th style={{ padding: "var(--espace-3) var(--espace-4)", textAlign: "left", fontWeight: 600, color: "var(--console-doux)", fontSize: "var(--ui-text-small)" }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.offres.map((o) => (
                        <tr key={o.id} style={{ borderBottom: "1px solid var(--console-trait)" }}>
                          <td style={{ padding: "var(--espace-3) var(--espace-4)" }}>{o.nom}</td>
                          <td style={{ padding: "var(--espace-3) var(--espace-4)" }}>{o.prix_centimes ? new Intl.NumberFormat("fr-FR", { style: "currency", currency: "XOF" }).format(o.prix_centimes / 100) : "Gratuit"}</td>
                          <td style={{ padding: "var(--espace-3) var(--espace-4)" }}>{o.periode ?? "—"}</td>
                          <td style={{ padding: "var(--espace-3) var(--espace-4)" }}>{o.ordre}</td>
                          <td style={{ padding: "var(--espace-3) var(--espace-4)" }}><Badge ton={o.visible ? "vert" : "neutre"}>{o.visible ? "Oui" : "Non"}</Badge></td>
                          <td style={{ padding: "var(--espace-3) var(--espace-4)" }}>
                            <div style={{ display: "flex", gap: "var(--espace-2)" }}>
                              <Bouton variante="ghost" taille="small" onClick={() => ouvrirModalModifierOffre(o)}>Modifier</Bouton>
                              <Bouton variante="ghost" taille="small" icone={<IconeAlerte aria-hidden="true" />} onClick={() => { setItemSelectionne(o); setModalOuvert("supprimer"); }}>Supprimer</Bouton>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </TabPanel>

          <TabPanel valeur="identite">
            <Panel header={{ titre: "Identité de l'agence", description: "Ces informations apparaissent sur la vitrine publique et dans les communications." }}>
              {data && (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "var(--espace-4)" }}>
                  <Champ
                    libelle="Nom de l'agence"
                    defaultValue={data.identite.nom_agence}
                    onChange={(e) => gererSauvegardeIdentite({ nom_agence: e.target.value })}
                    taille="large"
                    requis
                  />
                  <Champ
                    libelle="Slogan"
                    defaultValue={data.identite.slogan}
                    onChange={(e) => gererSauvegardeIdentite({ slogan: e.target.value })}
                    taille="large"
                    placeholder="Votre phrase d'accroche"
                  />
                  <ChampTextarea
                    libelle="Description"
                    defaultValue={data.identite.description}
                    onChange={(e) => gererSauvegardeIdentite({ description: e.target.value })}
                    rows={4}
                    taille="large"
                    placeholder="Présentation de l'agence"
                  />
                  <Champ
                    libelle="Email de contact"
                    type="email"
                    defaultValue={data.identite.email_contact}
                    onChange={(e) => gererSauvegardeIdentite({ email_contact: e.target.value })}
                    taille="large"
                    requis
                  />
                  <Champ
                    libelle="Téléphone"
                    defaultValue={data.identite.telephone ?? ""}
                    onChange={(e) => gererSauvegardeIdentite({ telephone: e.target.value || null })}
                    taille="large"
                  />
                  <ChampTextarea
                    libelle="Adresse"
                    defaultValue={data.identite.adresse ?? ""}
                    onChange={(e) => gererSauvegardeIdentite({ adresse: e.target.value || null })}
                    rows={3}
                    taille="large"
                  />
                  <div style={{ gridColumn: "1 / -1" }}>
                    <h4 style={{ margin: "0 0 var(--espace-3)", fontSize: "var(--ui-text-body)" }}>Réseaux sociaux</h4>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "var(--espace-3)" }}>
                      {["linkedin", "twitter", "github", "instagram", "facebook", "youtube"].map((reseau) => (
                        <Champ
                          key={reseau}
                          libelle={reseau.charAt(0).toUpperCase() + reseau.slice(1)}
                          defaultValue={data.identite.reseaux_sociaux?.[reseau] ?? ""}
                          onChange={(e) => gererSauvegardeIdentite({ reseaux_sociaux: { ...data.identite.reseaux_sociaux, [reseau]: e.target.value || null } })}
                          taille="large"
                          placeholder={`https://${reseau}.com/...`}
                        />
                      ))}
                    </div>
                  </div>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <Champ
                      libelle="URL du logo"
                      defaultValue={data.identite.logo_url ?? ""}
                      onChange={(e) => gererSauvegardeIdentite({ logo_url: e.target.value || null })}
                      taille="large"
                      placeholder="https://.../logo.svg"
                      addendum={
                        data.identite.logo_url && (
                          <div style={{ height: 40, borderRadius: "var(--ui-radius-sm)", position: "relative", width: "fit-content" }}>
                            <Image src={data.identite.logo_url} alt="Logo actuel" fill sizes="40px" style={{ objectFit: "contain" }} />
                          </div>
                        )
                      }
                    />
                  </div>
                </div>
              )}
            </Panel>
          </TabPanel>
        </TabPanels>
      </Tabs>

      {modalOuvert && (
        <Modal
          ouvert={true}
          onFermer={() => { setModalOuvert(null); setItemSelectionne(null); }}
          titre={
            modalOuvert === "creer-realisation" ? "Nouvelle réalisation" :
            modalOuvert === "modifier-realisation" ? "Modifier la réalisation" :
            modalOuvert === "creer-offre" ? "Nouvelle offre" :
            modalOuvert === "modifier-offre" ? "Modifier l'offre" :
            "Confirmer la suppression"
          }
          taille="large"
          actions={
            modalOuvert === "supprimer" ? (
              <>
                <Bouton variante="ghost" onClick={() => { setModalOuvert(null); setItemSelectionne(null); }}>Annuler</Bouton>
                <Bouton variante="danger" onClick={supprimerItem}>Supprimer définitivement</Bouton>
              </>
            ) : (
              <>
                <Bouton variante="ghost" onClick={() => { setModalOuvert(null); setItemSelectionne(null); }}>Annuler</Bouton>
                <Bouton variante="primary" onClick={
                  modalOuvert?.includes("realisation") ? gererRealisation :
                  modalOuvert?.includes("offre") ? gererOffre :
                  undefined
                } desactive={
                  (modalOuvert?.includes("realisation") && !formRealisation.titre.trim()) ||
                  (modalOuvert?.includes("offre") && !formOffre.nom.trim())
                }>
                  {modalOuvert?.startsWith("creer") ? "Créer" : "Enregistrer"}
                </Bouton>
              </>
            )
          }
        >
          {modalOuvert === "supprimer" && itemSelectionne ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--espace-3)" }}>
              <IconeAlerte style={{ width: 48, height: 48, color: "var(--console-danger)", marginBottom: "var(--espace-3)" }} />
              <h3 style={{ margin: "0 0 var(--espace-2)" }}>Confirmer la suppression</h3>
              <p style={{ color: "var(--console-doux)", margin: 0 }}>
                Êtes-vous sûr de vouloir supprimer <strong>{"titre" in itemSelectionne ? itemSelectionne.titre : itemSelectionne.nom}</strong> ?
                Cette action est irréversible.
              </p>
            </div>
          ) : modalOuvert?.includes("realisation") ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--espace-4)" }}>
              <Champ
                libelle="Titre"
                defaultValue={formRealisation.titre}
                onChange={(e) => setFormRealisation((d) => ({ ...d, titre: e.target.value }))}
                taille="large"
                requis
              />
              <ChampTextarea
                libelle="Description"
                defaultValue={formRealisation.description}
                onChange={(e) => setFormRealisation((d) => ({ ...d, description: e.target.value }))}
                rows={4}
                taille="large"
              />
              <Champ
                libelle="URL de l'image"
                defaultValue={formRealisation.image_url}
                onChange={(e) => setFormRealisation((d) => ({ ...d, image_url: e.target.value }))}
                taille="large"
                placeholder="https://.../image.jpg"
                addendum={
                  formRealisation.image_url && (
                    <div style={{ height: 60, borderRadius: "var(--ui-radius-sm)", position: "relative", width: "fit-content" }}>
                      <Image src={formRealisation.image_url} alt="Aperçu" fill sizes="60px" style={{ objectFit: "cover" }} />
                    </div>
                  )
                }
              />
              <Champ
                libelle="URL du site (optionnel)"
                defaultValue={formRealisation.site_url}
                onChange={(e) => setFormRealisation((d) => ({ ...d, site_url: e.target.value }))}
                taille="large"
                placeholder="https://..."
              />
              <ChampSelect
                libelle="Catégorie"
                defaultValue={formRealisation.categorie}
                onChange={(e) => setFormRealisation((d) => ({ ...d, categorie: e.target.value }))}
                taille="large"
              >
                {CATEGORIES_REALISATION.map((c) => <option key={c.valeur} value={c.valeur}>{c.libelle}</option>)}
              </ChampSelect>
              <Champ
                libelle="Technologies (séparées par des virgules)"
                defaultValue={formRealisation.technologies}
                onChange={(e) => setFormRealisation((d) => ({ ...d, technologies: e.target.value }))}
                taille="large"
                placeholder="Next.js, React, Tailwind, PostgreSQL"
              />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: "var(--espace-3)", alignItems: "end" }}>
                <Champ
                  libelle="Ordre d'affichage"
                  type="number"
                  defaultValue={String(formRealisation.ordre)}
                  onChange={(e) => setFormRealisation((d) => ({ ...d, ordre: parseInt(e.target.value, 10) || 0 }))}
                  taille="large"
                />
                <ChampSelect
                  libelle="Visibilité"
                  defaultValue={String(formRealisation.visible)}
                  onChange={(e) => setFormRealisation((d) => ({ ...d, visible: e.target.value === "true" }))}
                  taille="large"
                >
                  <option value="true">Visible</option>
                  <option value="false">Masquée</option>
                </ChampSelect>
              </div>
            </div>
          ) : modalOuvert?.includes("offre") ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--espace-4)" }}>
              <Champ
                libelle="Nom de l'offre"
                defaultValue={formOffre.nom}
                onChange={(e) => setFormOffre((d) => ({ ...d, nom: e.target.value }))}
                taille="large"
                requis
              />
              <ChampTextarea
                libelle="Description"
                defaultValue={formOffre.description}
                onChange={(e) => setFormOffre((d) => ({ ...d, description: e.target.value }))}
                rows={4}
                taille="large"
              />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "var(--espace-3)" }}>
                <Champ
                  libelle="Prix en centimes (optionnel)"
                  type="number"
                  defaultValue={formOffre.prix_centimes}
                  onChange={(e) => setFormOffre((d) => ({ ...d, prix_centimes: e.target.value }))}
                  taille="large"
                  placeholder="299000 pour 2 990 FCFA"
                />
                <ChampSelect
                  libelle="Période"
                  defaultValue={formOffre.periode}
                  onChange={(e) => setFormOffre((d) => ({ ...d, periode: e.target.value }))}
                  taille="large"
                >
                  <option value="mois">Par mois</option>
                  <option value="an">Par an</option>
                  <option value="unique">Paiement unique</option>
                </ChampSelect>
              </div>
              <Champ
                libelle="Caractéristiques (séparées par des virgules)"
                defaultValue={formOffre.caracteristiques}
                onChange={(e) => setFormOffre((d) => ({ ...d, caracteristiques: e.target.value }))}
                taille="large"
                placeholder="Hébergement inclus, Support 24/7, Mises à jour automatiques"
              />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: "var(--espace-3)", alignItems: "end" }}>
                <Champ
                  libelle="Ordre d'affichage"
                  type="number"
                  defaultValue={String(formOffre.ordre)}
                  onChange={(e) => setFormOffre((d) => ({ ...d, ordre: parseInt(e.target.value, 10) || 0 }))}
                  taille="large"
                />
                <ChampSelect
                  libelle="Visibilité"
                  defaultValue={String(formOffre.visible)}
                  onChange={(e) => setFormOffre((d) => ({ ...d, visible: e.target.value === "true" }))}
                  taille="large"
                >
                  <option value="true">Visible</option>
                  <option value="false">Masquée</option>
                </ChampSelect>
              </div>
            </div>
          ) : null}
        </Modal>
      )}
    </>
  );
}