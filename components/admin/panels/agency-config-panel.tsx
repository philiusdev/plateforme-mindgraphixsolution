"use client";

import Image from "next/image";
import { useState, useCallback } from "react";
import { Panel, SectionHeader, KpiGrid, KpiCard, EmptyState } from "@/components/admin";
import { Bouton } from "@/components/ui/v2/bouton";
import { Champ, ChampSelect, ChampTextarea } from "@/components/ui/v2/champ";
import { Interrupteur } from "@/components/ui/v2/interrupteur";
import { Badge } from "@/components/ui/v2/badge";
import { Tabs, TabList, Tab, TabPanels, TabPanel } from "@/components/ui/v2/tabs";
import { IconeParametres, IconeActualiser, IconeEtoile, IconeAlerte, IconeDocumentation, IconeSupport, IconePlus, IconeCoche, IconeX, IconeLoupe } from "@/components/admin/console-ui";
import styles from "./agency-config-panel.module.css";

interface AgencyConfigPanelProps {
  relecture?: number;
  dashboard?: {
    agencyConfig?: {
      identite: {
        nom: string;
        slug: string;
        description: string;
        logo?: string;
        favicon?: string;
        emailContact: string;
        telephone?: string;
        adresse?: string;
        siteWeb?: string;
        reseauxSociaux?: { twitter?: string; linkedin?: string; facebook?: string; instagram?: string };
      };
      boutonFlottant: {
        actif: boolean;
        texte: string;
        couleur: string;
        position: "bas-droite" | "bas-gauche";
        pagesExclues: string[];
      };
      services: Array<{
        id: string;
        nom: string;
        description: string;
        prix: number;
        unite: "mois" | "an" | "projet";
        actif: boolean;
        ordre: number;
      }>;
      tarifs: Array<{
        id: string;
        nom: string;
        description: string;
        prix: number;
        devise: string;
        periode: "mois" | "an" | "unique";
        caracteristiques: string[];
        populaire: boolean;
        actif: boolean;
      }>;
      mentionsLegales: string;
      cgu: string;
      confidentialite: string;
    };
    metrics?: any;
  };
  filtresDemandes?: any;
  setFiltresDemandes?: any;
  filtresSites?: any;
  setFiltresSites?: any;
  filtresEspaces?: any;
  setFiltresEspaces?: any;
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

const formatMonnaie = (n: number) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "XOF", maximumFractionDigits: 0 }).format(n);

export function AgencyConfigPanel({
  dashboard,
  rafraichir,
  actualisationEnCours,
  ajouter,
}: AgencyConfigPanelProps) {
  const config = dashboard?.agencyConfig;
  const [ongletActif, setOngletActif] = useState<"identite" | "bouton" | "services" | "tarifs" | "legal">("identite");
  const [identite, setIdentite] = useState(config?.identite || {
    nom: "", slug: "", description: "", emailContact: "", telephone: "", adresse: "", siteWeb: "",
    reseauxSociaux: { twitter: "", linkedin: "", facebook: "", instagram: "" }
  });
  const [boutonFlottant, setBoutonFlottant] = useState(config?.boutonFlottant || { actif: false, texte: "Contactez-nous", couleur: "#ff6b00", position: "bas-droite", pagesExclues: [] });

  const handleActualiser = useCallback(() => {
    rafraichir?.();
  }, [rafraichir]);

  const handleOngletChange = useCallback((valeur: string) => {
    setOngletActif(valeur as "identite" | "bouton" | "services" | "tarifs" | "legal");
  }, []);

  const handleIdentiteChange = useCallback((champ: keyof typeof identite, valeur: string) => {
    setIdentite(prev => ({ ...prev, [champ]: valeur }));
  }, []);

  const handleIdentiteNestedChange = useCallback((parent: "reseauxSociaux", champ: string, valeur: string) => {
    setIdentite(prev => ({ ...prev, [parent]: { ...prev[parent], [champ]: valeur } }));
  }, []);

  const handleBoutonChange = useCallback((champ: string, valeur: any) => {
    setBoutonFlottant(prev => ({ ...prev, [champ]: valeur }));
  }, []);

  if (!dashboard) {
    return <div className={styles.agencyPanel}><div className="panel-loading">Chargement de la configuration…</div></div>;
  }

  return (
    <div className={styles.agencyPanel}>
      <SectionHeader
        categorie="Configuration"
        titre="Configuration de l'agence"
        description="Identité visuelle, bouton flottant, services, tarifs et mentions légales"
        actions={
          <Bouton onClick={handleActualiser} disabled={actualisationEnCours} aria-busy={actualisationEnCours} icone={<IconeActualiser className={actualisationEnCours ? styles.spinning : ""} />}>
            Actualiser
          </Bouton>
        }
      />

      <Tabs valeur={ongletActif} surChangement={handleOngletChange} className={styles.tabs}>
        <TabList>
          <Tab valeur="identite">
            <IconeParametres /> Identité
          </Tab>
          <Tab valeur="bouton">
            <IconeSupport /> Bouton flottant
          </Tab>
          <Tab valeur="services">
            <IconeEtoile /> Services
          </Tab>
          <Tab valeur="tarifs">
            <IconeDocumentation /> Tarifs
          </Tab>
          <Tab valeur="legal">
            <IconeAlerte /> Mentions légales
          </Tab>
        </TabList>

        <TabPanels>
          <TabPanel valeur="identite">
            <div className={styles.formGrid}>
              <Panel header={{ titre: "Informations générales" }}>
                <div className={styles.formRow}>
                  <Champ
                    libelle="Nom de l'agence"
                    defaultValue={identite.nom}
                    onChange={(e) => handleIdentiteChange("nom", e.target.value)}
                    placeholder="Mindgraphix Solutions"
                    aide="Nom affiché publiquement"
                    taille="large"
                  />
                  <Champ
                    libelle="Slug"
                    defaultValue={identite.slug}
                    onChange={(e) => handleIdentiteChange("slug", e.target.value)}
                    placeholder="mindgraphix-solutions"
                    aide="Identifiant unique pour l'URL"
                    taille="large"
                  />
                </div>
                <ChampTextarea
                  libelle="Description"
                  defaultValue={identite.description}
                  onChange={(e) => handleIdentiteChange("description", e.target.value)}
                  placeholder="Description de votre agence…"
                  rows={3}
                  taille="large"
                />
              </Panel>

              <Panel header={{ titre: "Contact" }}>
                <div className={styles.formRow}>
                  <Champ
                    libelle="Email de contact"
                    type="email"
                    defaultValue={identite.emailContact}
                    onChange={(e) => handleIdentiteChange("emailContact", e.target.value)}
                    placeholder="contact@mindgraphix.com"
                    taille="large"
                  />
                  <Champ
                    libelle="Téléphone"
                    type="tel"
                    defaultValue={identite.telephone || ""}
                    onChange={(e) => handleIdentiteChange("telephone", e.target.value)}
                    placeholder="+226 XX XX XX XX"
                    taille="large"
                  />
                </div>
                <ChampTextarea
                  libelle="Adresse"
                  defaultValue={identite.adresse || ""}
                  onChange={(e) => handleIdentiteChange("adresse", e.target.value)}
                  placeholder="Adresse physique de l'agence"
                  rows={2}
                  taille="large"
                />
                <Champ
                  libelle="Site web"
                  type="url"
                  defaultValue={identite.siteWeb || ""}
                  onChange={(e) => handleIdentiteChange("siteWeb", e.target.value)}
                  placeholder="https://mindgraphix.com"
                  taille="large"
                />
              </Panel>

              <Panel header={{ titre: "Réseaux sociaux" }}>
                <div className={styles.formRow}>
                  <Champ
                    libelle="Twitter / X"
                    defaultValue={identite.reseauxSociaux?.twitter || ""}
                    onChange={(e) => handleIdentiteNestedChange("reseauxSociaux", "twitter", e.target.value)}
                    placeholder="@mindgraphix"
                    taille="large"
                  />
                  <Champ
                    libelle="LinkedIn"
                    defaultValue={identite.reseauxSociaux?.linkedin || ""}
                    onChange={(e) => handleIdentiteNestedChange("reseauxSociaux", "linkedin", e.target.value)}
                    placeholder="mindgraphix-solutions"
                    taille="large"
                  />
                </div>
                <div className={styles.formRow}>
                  <Champ
                    libelle="Facebook"
                    defaultValue={identite.reseauxSociaux?.facebook || ""}
                    onChange={(e) => handleIdentiteNestedChange("reseauxSociaux", "facebook", e.target.value)}
                    placeholder="mindgraphix"
                    taille="large"
                  />
                  <Champ
                    libelle="Instagram"
                    defaultValue={identite.reseauxSociaux?.instagram || ""}
                    onChange={(e) => handleIdentiteNestedChange("reseauxSociaux", "instagram", e.target.value)}
                    placeholder="@mindgraphix"
                    taille="large"
                  />
                </div>
              </Panel>

              <Panel header={{ titre: "Identité visuelle" }}>
                <div className={styles.formRow}>
                  <Champ
                    libelle="Logo (URL)"
                    type="url"
                    defaultValue={identite.logo || ""}
                    onChange={(e) => handleIdentiteChange("logo", e.target.value)}
                    placeholder="https://cdn.mindgraphix.com/logo.svg"
                    taille="large"
                  />
                  <Champ
                    libelle="Favicon (URL)"
                    type="url"
                    defaultValue={identite.favicon || ""}
                    onChange={(e) => handleIdentiteChange("favicon", e.target.value)}
                    placeholder="https://cdn.mindgraphix.com/favicon.ico"
                    taille="large"
                  />
                </div>
                {identite.logo && (
                  <div style={{ marginTop: "var(--espace-3)", maxHeight: "80px", borderRadius: "var(--rayon)", border: "1px solid var(--console-bord)", position: "relative", width: "fit-content" }}>
                    <Image src={identite.logo} alt="Logo actuel" fill sizes="80px" style={{ objectFit: "contain" }} />
                  </div>
                )}
              </Panel>

              <div className={styles.formActions}>
                <Bouton onClick={() => ajouter?.("vert", "Identité sauvegardée (simulé)")}>Enregistrer les modifications</Bouton>
              </div>
            </div>
          </TabPanel>

          <TabPanel valeur="bouton">
            <Panel header={{ titre: "Configuration du bouton flottant" }}>
              <div className={styles.configSection}>
                <div className={styles.configRow}>
                  <div>
                    <strong>Activer le bouton flottant</strong>
                    <p style={{ fontSize: "var(--ui-text-small)", color: "var(--console-doux)", margin: "var(--espace-1) 0 0" }}>
                      Affiche un bouton de contact permanent sur le site vitrine
                    </p>
                  </div>
                  <Interrupteur
                    checked={boutonFlottant.actif}
                    onChange={(checked) => handleBoutonChange("actif", checked)}
                    label={boutonFlottant.actif ? "Activé" : "Désactivé"}
                  />
                </div>

                <div className={styles.configRow}>
                  <div>
                    <strong>Texte du bouton</strong>
                    <p style={{ fontSize: "var(--ui-text-small)", color: "var(--console-doux)", margin: "var(--espace-1) 0 0" }}>
                      Texte affiché au survol ou sur mobile
                    </p>
                  </div>
                  <Champ
                    libelle="Texte du bouton"
                    defaultValue={boutonFlottant.texte}
                    onChange={(e) => handleBoutonChange("texte", e.target.value)}
                    placeholder="Contactez-nous"
                    taille="large"
                    style={{ maxWidth: "300px" }}
                  />
                </div>

                <div className={styles.configRow}>
                  <div>
                    <strong>Couleur du bouton</strong>
                    <p style={{ fontSize: "var(--ui-text-small)", color: "var(--console-doux)", margin: "var(--espace-1) 0 0" }}>
                      Code hexadécimal de la couleur principale
                    </p>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "var(--espace-3)" }}>
                    <Champ
                      libelle="Couleur"
                      type="color"
                      defaultValue={boutonFlottant.couleur}
                      onChange={(e) => handleBoutonChange("couleur", e.target.value)}
                      taille="large"
                      style={{ width: "80px", height: "44px", padding: 0 }}
                    />
                    <input
                      type="text"
                      value={boutonFlottant.couleur}
                      onChange={(e) => handleBoutonChange("couleur", e.target.value)}
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: "var(--ui-text-body)",
                        padding: "var(--espace-2) var(--espace-3)",
                        background: "var(--console-surface-2)",
                        border: "1px solid var(--console-bord)",
                        borderRadius: "var(--rayon)",
                        color: "var(--console-encre)",
                        width: "140px",
                      }}
                    />
                  </div>
                </div>

                <div className={styles.configRow}>
                  <div>
                    <strong>Position</strong>
                    <p style={{ fontSize: "var(--ui-text-small)", color: "var(--console-doux)", margin: "var(--espace-1) 0 0" }}>
                      Emplacement du bouton sur l&#39;écran
                    </p>
                  </div>
                  <ChampSelect
                    libelle="Position"
                    defaultValue={boutonFlottant.position}
                    onChange={(e) => handleBoutonChange("position", e.target.value)}
                    taille="large"
                    style={{ maxWidth: "200px" }}
                  >
                    <option value="bas-droite">Bas droite</option>
                    <option value="bas-gauche">Bas gauche</option>
                  </ChampSelect>
                </div>

                <div className={styles.configRow}>
                  <div>
                    <strong>Pages exclues</strong>
                    <p style={{ fontSize: "var(--ui-text-small)", color: "var(--console-doux)", margin: "var(--espace-1) 0 0" }}>
                      Chemins d&#39;URL où le bouton ne doit pas apparaître (un par ligne)
                    </p>
                  </div>
                  <ChampTextarea
                    libelle="Pages exclues"
                    defaultValue={boutonFlottant.pagesExclues?.join("\n") || ""}
                    onChange={(e) => handleBoutonChange("pagesExclues", e.target.value.split("\n").filter(Boolean))}
                    placeholder="/connexion\n/inscription\n/admin/*"
                    rows={4}
                    taille="large"
                  />
                </div>

                <div className={styles.formActions}>
                  <Bouton onClick={() => ajouter?.("vert", "Bouton flottant sauvegardé (simulé)")}>Enregistrer la configuration</Bouton>
                </div>
              </div>
            </Panel>
          </TabPanel>

          <TabPanel valeur="services">
            <Panel header={{ titre: "Services proposés", description: "Gérez les services affichés sur le site vitrine" }}>
              <div className={styles.servicesList}>
                {config?.services?.map((service) => (
                  <div key={service.id} className={styles.serviceCard}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "var(--espace-2)", marginBottom: "var(--espace-1)" }}>
                        <strong>{service.nom}</strong>
                        <Badge ton={service.actif ? "vert" : "neutre"} taille="small">{service.actif ? "Actif" : "Inactif"}</Badge>
                      </div>
                      <p style={{ color: "var(--console-doux)", margin: 0 }}>{service.description}</p>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontWeight: 600, fontSize: "var(--ui-text-emphasis)" }}>{formatMonnaie(service.prix)}</div>
                      <div style={{ fontSize: "var(--ui-text-small)", color: "var(--console-doux)" }}>par {service.unite === "mois" ? "mois" : service.unite === "an" ? "an" : "projet"}</div>
                    </div>
                  </div>
                ))}
                {(!config?.services || config.services.length === 0) && (
                  <EmptyState variant="default" titre="Aucun service" description="Ajoutez vos premiers services pour les afficher sur le site vitrine." taille="md" actionPrincipale={{ label: "Ajouter un service", onClick: () => ajouter?.("bleu", "Ajout de service non implémenté dans cette démo"), icone: <IconePlus /> }} />
                )}
              </div>
            </Panel>
          </TabPanel>

          <TabPanel valeur="tarifs">
            <Panel header={{ titre: "Grilles tarifaires", description: "Plans d'abonnement et tarifs pour les clients" }}>
              <div className={styles.tarifsGrid}>
                {config?.tarifs?.map((tarif) => (
                  <div key={tarif.id} className={`${styles.tarifCard}${tarif.populaire ? ` ${styles.populaire}` : ""}`}>
                    {tarif.populaire && <div className={styles.populaireBadge}>Le plus populaire</div>}
                    <h4>{tarif.nom}</h4>
                    <p style={{ color: "var(--console-doux)", fontSize: "var(--ui-text-small)" }}>{tarif.description}</p>
                    <div className={styles.tarifPrix}>
                      <span className={styles.tarifMontant}>{formatMonnaie(tarif.prix)}</span>
                      <span className={styles.tarifPeriode}>/{tarif.periode === "mois" ? "mois" : tarif.periode === "an" ? "an" : "unique"}</span>
                    </div>
                    <ul className={styles.tarifFeatures}>
                      {tarif.caracteristiques.map((c, i) => (
                        <li key={i}><IconeCoche /> {c}</li>
                      ))}
                    </ul>
                    <Badge ton={tarif.actif ? "vert" : "neutre"} taille="small">{tarif.actif ? "Actif" : "Inactif"}</Badge>
                  </div>
                ))}
                {(!config?.tarifs || config.tarifs.length === 0) && (
                  <EmptyState variant="default" titre="Aucun tarif" description="Créez vos premières grilles tarifaires." taille="md" actionPrincipale={{ label: "Ajouter un tarif", onClick: () => ajouter?.("bleu", "Ajout de tarif non implémenté dans cette démo"), icone: <IconePlus /> }} />
                )}
              </div>
            </Panel>
          </TabPanel>

          <TabPanel valeur="legal">
            <Panel header={{ titre: "Mentions légales", description: "Contenu des pages légales obligatoires" }}>
              <div className={styles.legalTabs}>
                <Tabs valeur="mentions" surChangement={() => {}} className={styles.legalSubTabs}>
                  <TabList>
                    <Tab valeur="mentions">Mentions légales</Tab>
                    <Tab valeur="cgu">CGU</Tab>
                    <Tab valeur="confidentialite">Confidentialité</Tab>
                  </TabList>
                  <TabPanels>
                    <TabPanel valeur="mentions">
                      <ChampTextarea
                        libelle="Mentions légales"
                        defaultValue={config?.mentionsLegales || ""}
                        onChange={() => {}}
                        rows={20}
                        taille="large"
                        placeholder="Contenu des mentions légales…"
                      />
                    </TabPanel>
                    <TabPanel valeur="cgu">
                      <ChampTextarea
                        libelle="Conditions générales d'utilisation"
                        defaultValue={config?.cgu || ""}
                        onChange={() => {}}
                        rows={20}
                        taille="large"
                        placeholder="Contenu des CGU…"
                      />
                    </TabPanel>
                    <TabPanel valeur="confidentialite">
                      <ChampTextarea
                        libelle="Politique de confidentialité"
                        defaultValue={config?.confidentialite || ""}
                        onChange={() => {}}
                        rows={20}
                        taille="large"
                        placeholder="Contenu de la politique de confidentialité…"
                      />
                    </TabPanel>
                  </TabPanels>
                </Tabs>
                <div className={styles.formActions}>
                  <Bouton onClick={() => ajouter?.("vert", "Mentions légales sauvegardées (simulé)")}>Enregistrer tout</Bouton>
                </div>
              </div>
            </Panel>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </div>
  );
}