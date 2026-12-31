"use client";

import { useState, useCallback } from "react";
import { Panel, SectionHeader, EmptyState, DataTable } from "@/components/admin";
import { Bouton } from "@/components/ui/v2/bouton";
import { Badge, BadgeAvecPoint } from "@/components/ui/v2/badge";
import { Modal } from "@/components/ui/v2/modal";
import { Champ, ChampSelect } from "@/components/ui/v2/champ";
import { IconeCle, IconeActualiser, IconeUtilisateurs, IconePlus, IconeAlerte, IconeCoche, IconeX, IconeBouclier, IconeDocumentation, IconeSupport } from "@/components/admin/console-ui";
import styles from "./admin-registry-panel.module.css";

const IconeFacture = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" style={{width:16,height:16}}><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20M6 15h3" /></svg>;

const ROLE_CONFIG: Record<string, { label: string; ton: "vert" | "orange" | "rouge" | "bleu" | "neutre"; icone: React.ReactNode }> = {
  super_admin: { label: "Super Admin", ton: "rouge", icone: <IconeBouclier /> },
  admin: { label: "Admin", ton: "orange", icone: <IconeCle /> },
  editor: { label: "Éditeur", ton: "bleu", icone: <IconeDocumentation /> },
  viewer: { label: "Lecteur", ton: "neutre", icone: <IconeUtilisateurs /> },
  billing: { label: "Facturation", ton: "vert", icone: <IconeFacture /> },
  support: { label: "Support", ton: "bleu", icone: <IconeSupport /> },
};

interface AdminRegistryPanelProps {
  relecture?: number;
  dashboard?: {
    admins?: {
      lignes: Array<{
        id: string;
        email: string;
        nom: string;
        role: "super_admin" | "admin" | "editor" | "viewer" | "billing" | "support";
        mfa: boolean;
        actif: boolean;
        derniereConnexion?: string;
        dateCreation: string;
      }>;
      pagination: { page: number; pages: number; taille: number; total: number };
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

export function AdminRegistryPanel({
  dashboard,
  rafraichir,
  actualisationEnCours,
  ajouter,
}: AdminRegistryPanelProps) {
  const admins = dashboard?.admins?.lignes ?? [];
  const pagination = dashboard?.admins?.pagination;
  const [recherche, setRecherche] = useState("");
  const [filtreRole, setFiltreRole] = useState("");
  const [filtreStatut, setFiltreStatut] = useState("");
  const [modalOuvert, setModalOuvert] = useState<"create" | "edit" | "delete" | null>(null);
  const [adminSelectionne, setAdminSelectionne] = useState<typeof admins[0] | null>(null);
  const [nouvelAdmin, setNouvelAdmin] = useState({ email: "", nom: "", role: "viewer" as const, motDePasse: "" });

  const handleActualiser = useCallback(() => {
    rafraichir?.();
  }, [rafraichir]);

  const handleRecherche = useCallback((valeur: string) => {
    setRecherche(valeur);
  }, []);

  const ouvrirModalCreation = useCallback(() => {
    setNouvelAdmin({ email: "", nom: "", role: "viewer", motDePasse: "" });
    setModalOuvert("create");
  }, []);

  const ouvrirModalEdition = useCallback((admin: typeof admins[0]) => {
    setAdminSelectionne(admin);
    setModalOuvert("edit");
  }, []);

  const ouvrirModalSuppression = useCallback((admin: typeof admins[0]) => {
    setAdminSelectionne(admin);
    setModalOuvert("delete");
  }, []);

  const handleSubmitAdmin = useCallback(async () => {
    if (modalOuvert === "create") {
      ajouter?.("vert", `Administrateur ${nouvelAdmin.email} créé (simulé)`);
    } else if (modalOuvert === "edit" && adminSelectionne) {
      ajouter?.("vert", `Administrateur ${adminSelectionne.email} modifié (simulé)`);
    } else if (modalOuvert === "delete" && adminSelectionne) {
      ajouter?.("vert", `Administrateur ${adminSelectionne.email} supprimé (simulé)`);
    }
    setModalOuvert(null);
    setAdminSelectionne(null);
  }, [modalOuvert, nouvelAdmin, adminSelectionne, ajouter]);

  if (!dashboard) {
    return <div className={styles.adminPanel}><div className="panel-loading">Chargement du registre administrateurs…</div></div>;
  }

  const colonnes = [
    {
      cle: "email",
      titre: "Email",
      triable: true,
      minWidth: "220px",
      rendu: (admin: any) => <code>{admin.email}</code>,
    },
    {
      cle: "nom",
      titre: "Nom",
      triable: true,
      minWidth: "180px",
      rendu: (admin: any) => admin.nom,
    },
    {
      cle: "role",
      titre: "Rôle",
      triable: true,
      minWidth: "140px",
      rendu: (admin: any) => {
        const config = ROLE_CONFIG[admin.role] || { label: admin.role, ton: "neutre" as const, icone: null };
        return <Badge ton={config.ton} taille="small">{config.label}</Badge>;
      },
    },
    {
      cle: "mfa",
      titre: "2FA",
      triable: true,
      minWidth: "80px",
      rendu: (admin: any) => (
        <BadgeAvecPoint ton={admin.mfa ? "vert" : "orange"} actif={admin.mfa}>{admin.mfa ? "Activé" : "Désactivé"}</BadgeAvecPoint>
      ),
    },
    {
      cle: "actif",
      titre: "Statut",
      triable: true,
      minWidth: "100px",
      rendu: (admin: any) => (
        <BadgeAvecPoint ton={admin.actif ? "vert" : "neutre"} actif={admin.actif}>{admin.actif ? "Actif" : "Inactif"}</BadgeAvecPoint>
      ),
    },
    {
      cle: "derniereConnexion",
      titre: "Dernière connexion",
      triable: true,
      minWidth: "160px",
      rendu: (admin: any) => admin.derniereConnexion ? new Date(admin.derniereConnexion).toLocaleString("fr-FR") : "Jamais",
    },
    {
      cle: "actions",
      titre: "Actions",
      minWidth: "140px",
      rendu: (admin: any) => (
        <div className={styles.actionButtons}>
          <Bouton variante="ghost" taille="small" onClick={() => ouvrirModalEdition(admin)} icone={<IconeUtilisateurs />} aria-label={`Modifier ${admin.email}`}>
            Modifier
          </Bouton>
          <Bouton variante="danger" taille="small" onClick={() => ouvrirModalSuppression(admin)} icone={<IconeAlerte />} aria-label={`Supprimer ${admin.email}`}>
            Supprimer
          </Bouton>
        </div>
      ),
    },
  ];

  const adminsFiltres = admins.filter((admin) => {
    if (recherche && !admin.email.toLowerCase().includes(recherche.toLowerCase()) && !admin.nom.toLowerCase().includes(recherche.toLowerCase())) {
      return false;
    }
    if (filtreRole && admin.role !== filtreRole) return false;
    if (filtreStatut === "actif" && !admin.actif) return false;
    if (filtreStatut === "inactif" && admin.actif) return false;
    if (filtreStatut === "mfa" && !admin.mfa) return false;
    if (filtreStatut === "sans-mfa" && admin.mfa) return false;
    return true;
  });

  return (
    <div className={styles.adminPanel}>
      <SectionHeader
        categorie="Administration"
        titre="Registre des administrateurs"
        compteur={pagination?.total ?? 0}
        description="Gestion des comptes administrateurs, rôles et authentification à deux facteurs"
        actions={
          <>
            <Bouton onClick={handleActualiser} disabled={actualisationEnCours} aria-busy={actualisationEnCours} icone={<IconeActualiser className={actualisationEnCours ? styles.spinning : ""} />}>
              Actualiser
            </Bouton>
            <Bouton onClick={ouvrirModalCreation} icone={<IconePlus />}>
              Nouvel administrateur
            </Bouton>
          </>
        }
        recherche={{
          valeur: recherche,
          surChangement: handleRecherche,
          placeholder: "Rechercher par email, nom…",
        }}
        filtresRapides={
        <>
          <Bouton variante={filtreStatut === "actif" ? "primary" : "secondary"} taille="small" onClick={() => setFiltreStatut(filtreStatut === "actif" ? "" : "actif")} aria-pressed={filtreStatut === "actif"}>Actifs</Bouton>
          <Bouton variante={filtreStatut === "inactif" ? "primary" : "secondary"} taille="small" onClick={() => setFiltreStatut(filtreStatut === "inactif" ? "" : "inactif")} aria-pressed={filtreStatut === "inactif"}>Inactifs</Bouton>
          <Bouton variante={filtreStatut === "mfa" ? "primary" : "secondary"} taille="small" onClick={() => setFiltreStatut(filtreStatut === "mfa" ? "" : "mfa")} aria-pressed={filtreStatut === "mfa"}>2FA activé</Bouton>
          <Bouton variante={filtreStatut === "sans-mfa" ? "primary" : "secondary"} taille="small" onClick={() => setFiltreStatut(filtreStatut === "sans-mfa" ? "" : "sans-mfa")} aria-pressed={filtreStatut === "sans-mfa"}>Sans 2FA</Bouton>
        </>
      }
      />

      {adminsFiltres.length === 0 ? (
        <EmptyState variant="default" titre="Aucun administrateur" description={recherche || filtreRole || filtreStatut ? "Aucun administrateur ne correspond aux filtres." : "Aucun administrateur n'a été créé pour le moment."} taille="md" actionPrincipale={!recherche && !filtreRole && !filtreStatut ? { label: "Créer le premier admin", onClick: ouvrirModalCreation, icone: <IconePlus /> } : undefined} />
      ) : (
        <DataTable
          colonnes={colonnes}
          donnees={adminsFiltres}
          getCle={(a) => a.id}
          chargement={actualisationEnCours}
          toolbar={{
            titre: "Liste des administrateurs",
            total: adminsFiltres.length,
            pagination: pagination ? {
              page: pagination.page,
              totalPages: pagination.pages,
              surChangementPage: (p) => {}, // TODO: implement pagination
              taille: pagination.taille,
              surChangementTaille: (t) => {},
              taillesDisponibles: [10, 25, 50, 100],
            } : undefined,
          }}
        />
      )}

      {/* Modal création/édition */}
      {modalOuvert && (
        <Modal
          ouvert={true}
          onFermer={() => { setModalOuvert(null); setAdminSelectionne(null); }}
          titre={modalOuvert === "create" ? "Créer un administrateur" : modalOuvert === "edit" ? `Modifier ${adminSelectionne?.email}` : `Supprimer ${adminSelectionne?.email}`}
          taille="default"
          actions={
            <>
              <Bouton variante="secondary" onClick={() => { setModalOuvert(null); setAdminSelectionne(null); }}>Annuler</Bouton>
              {modalOuvert === "delete" ? (
                <Bouton variante="danger" onClick={handleSubmitAdmin}>Supprimer définitivement</Bouton>
              ) : (
                <Bouton onClick={handleSubmitAdmin}>{modalOuvert === "create" ? "Créer" : "Enregistrer"}</Bouton>
              )}
            </>
          }
        >
          {modalOuvert === "delete" && adminSelectionne && (
            <div className={styles.deleteConfirm}>
              <IconeAlerte style={{ width: 48, height: 48, color: "var(--console-danger)", marginBottom: "var(--espace-3)" }} />
              <h3 style={{ margin: "0 0 var(--espace-2)" }}>Confirmer la suppression</h3>
              <p style={{ color: "var(--console-doux)", margin: 0 }}>
                Êtes-vous sûr de vouloir supprimer l&#39;administrateur <strong>{adminSelectionne.email}</strong> ?
                Cette action est irréversible.
              </p>
            </div>
          )}

          {(modalOuvert === "create" || modalOuvert === "edit") && (
            <div className={styles.adminForm}>
              <Champ
                libelle="Email"
                type="email"
                defaultValue={modalOuvert === "edit" && adminSelectionne ? adminSelectionne.email : nouvelAdmin.email}
                onChange={(e) => setNouvelAdmin({ ...nouvelAdmin, email: e.target.value })}
                placeholder="admin@mindgraphix.com"
                taille="large"
                requis
                disabled={modalOuvert === "edit"}
              />
              <Champ
                libelle="Nom complet"
                defaultValue={modalOuvert === "edit" && adminSelectionne ? adminSelectionne.nom : nouvelAdmin.nom}
                onChange={(e) => setNouvelAdmin({ ...nouvelAdmin, nom: e.target.value })}
                placeholder="Jean Dupont"
                taille="large"
                requis
              />
              <ChampSelect
                libelle="Rôle"
                defaultValue={modalOuvert === "edit" && adminSelectionne ? adminSelectionne.role : nouvelAdmin.role}
                onChange={(e) => setNouvelAdmin({ ...nouvelAdmin, role: e.target.value as any })}
                taille="large"
                requis
              >
                <option value="super_admin">Super Admin (accès total)</option>
                <option value="admin">Admin (gestion sites, clients, facturation)</option>
                <option value="editor">Éditeur (contenu, annonces)</option>
                <option value="viewer">Lecteur (consultation seule)</option>
                <option value="billing">Facturation (factures, paiements)</option>
                <option value="support">Support (tickets, devis)</option>
              </ChampSelect>
              {modalOuvert === "create" && (
                <Champ
                  libelle="Mot de passe initial"
                  type="password"
                  defaultValue={nouvelAdmin.motDePasse}
                  onChange={(e) => setNouvelAdmin({ ...nouvelAdmin, motDePasse: e.target.value })}
                  placeholder="Laisser vide pour générer automatiquement"
                  taille="large"
                  aide="Un lien de définition de mot de passe sera envoyé par email"
                />
              )}
              <div style={{ display: "flex", alignItems: "center", gap: "var(--espace-3)", marginTop: "var(--espace-3)", paddingTop: "var(--espace-3)", borderTop: "1px solid var(--console-bord)" }}>
                <input
                  type="checkbox"
                  id="mfaRequired"
                  defaultChecked={true}
                  disabled={modalOuvert === "edit"}
                />
                <label htmlFor="mfaRequired" style={{ fontSize: "var(--ui-text-body)", color: "var(--console-encre)" }}>
                  Exiger l&#39;authentification à deux facteurs (2FA) à la première connexion
                </label>
              </div>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}