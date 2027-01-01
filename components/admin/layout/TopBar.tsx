"use client";

import * as React from "react";
import { useState, useCallback, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Bouton } from "@/components/ui/v2/bouton";
import { Drawer } from "@/components/ui/v2/drawer";
import { Avatar } from "@/components/ui/v2/avatar";
import { Badge } from "@/components/ui/v2/badge";
import { useToast } from "@/components/ui/v2/toast";
import {
  IconeLoupe,
  IconeCloche,
  IconeMenu,
  IconeX,
  IconeUtilisateur,
  IconeParametres,
  IconeDeconnexion,
  IconeCle,
  IconeMaison,
  IconeTableau,
  IconeEtoile,
  IconeBouclier,
  IconeCode,
  IconeUtilisateurs,
  IconeFacture,
  IconeAide,
} from "@/components/admin/console-ui";
import { PaletteCommandes } from "./CommandPalette";
import { estAdministrateurPlateformeClient } from "@/lib/platform-admin-auth-client";
import type { UtilisateurPlateforme } from "@/lib/platform-admin-auth-client";
import type { Tab } from "@/components/admin/contrat";

export interface FilArianeItem {
  label: string;
  href?: string;
}

interface TopBarProps {
  utilisateur: UtilisateurPlateforme | null;
  filAriane: FilArianeItem[];
  titrePage: string;
  surRecherche?: (requete: string) => void;
  surOuvrirPaletteCommandes?: () => void;
  surOuvrirNotifications?: () => void;
  surOuvrirMenuUtilisateur?: () => void;
  surBasculerBarreLaterale?: () => void;
  surNaviguer?: (onglet: Tab) => void;
  barreLateraleOuverte?: boolean;
}

import { NIVEAUX_ADMINISTRATION, type NiveauAdministration } from "@/lib/niveaux-administration";

interface SectionNavigation {
  id: string;
  label: string;
  icone: React.ReactNode;
  onglet: Tab; // Onglet cible (hash fragment)
  roles: NiveauAdministration[];
}

const SECTIONS_NAVIGATION: SectionNavigation[] = [
  { id: "tableau-bord", label: "Tableau de bord", icone: <IconeMaison aria-hidden="true" />, onglet: "home", roles: ["owner", "administrator", "support", "developer", "accounting", "read_only"] },
  { id: "sites", label: "Sites", icone: <IconeTableau aria-hidden="true" />, onglet: "sites", roles: ["owner", "administrator", "developer"] },
  { id: "clients", label: "Clients", icone: <IconeUtilisateurs aria-hidden="true" />, onglet: "clients", roles: ["owner", "administrator", "accounting"] },
  { id: "demandes", label: "Demandes", icone: <IconeEtoile aria-hidden="true" />, onglet: "support", roles: ["owner", "administrator", "support"] },
  { id: "facturation", label: "Facturation", icone: <IconeFacture aria-hidden="true" />, onglet: "billing", roles: ["owner", "administrator", "accounting"] },
  { id: "securite", label: "Sécurité", icone: <IconeBouclier aria-hidden="true" />, onglet: "security", roles: ["owner", "administrator"] },
  { id: "developpement", label: "Développement", icone: <IconeCode aria-hidden="true" />, onglet: "development", roles: ["owner", "administrator", "developer"] },
  { id: "configuration-agence", label: "Configuration agence", icone: <IconeParametres aria-hidden="true" />, onglet: "vitrine", roles: ["owner", "administrator"] },
  { id: "registre-admins", label: "Registre administrateurs", icone: <IconeCle aria-hidden="true" />, onglet: "registre", roles: ["owner"] },
];

export function TopBar({
  utilisateur,
  filAriane,
  titrePage,
  surRecherche,
  surOuvrirPaletteCommandes,
  surOuvrirNotifications,
  surOuvrirMenuUtilisateur,
  surBasculerBarreLaterale,
  surNaviguer,
  barreLateraleOuverte = true,
}: TopBarProps) {
  const [rechercheOuverte, setRechercheOuverte] = useState(false);
  const [rechercheValeur, setRechercheValeur] = useState("");
  const [menuUtilisateurOuvert, setMenuUtilisateurOuvert] = useState(false);
  const [notificationsOuvertes, setNotificationsOuvertes] = useState(false);
  const [paletteCommandesOuverte, setPaletteCommandesOuverte] = useState(false);
  const [barreLateraleMobileOuverte, setBarreLateraleMobileOuverte] = useState(false);
  const { ajouter } = useToast();
  const router = useRouter();

  // Raccourci clavier ⌘K / Ctrl+K
  useEffect(() => {
    function gererRaccourci(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setRechercheOuverte(true);
        surOuvrirPaletteCommandes?.();
      }
      if (e.key === "Escape") {
        setRechercheOuverte(false);
        setMenuUtilisateurOuvert(false);
        setNotificationsOuvertes(false);
        setPaletteCommandesOuverte(false);
        setBarreLateraleMobileOuverte(false);
      }
    }
    document.addEventListener("keydown", gererRaccourci);
    return () => document.removeEventListener("keydown", gererRaccourci);
  }, [surOuvrirPaletteCommandes]);

  // Fermer les menus au clic extérieur
  useEffect(() => {
    function gererClicExterieur(e: MouseEvent) {
      const cible = e.target as HTMLElement;
      if (!cible.closest(".topbar-recherche")) setRechercheOuverte(false);
      if (!cible.closest(".topbar-menu-utilisateur")) setMenuUtilisateurOuvert(false);
    }
    document.addEventListener("mousedown", gererClicExterieur);
    return () => document.removeEventListener("mousedown", gererClicExterieur);
  }, []);

  const gererSoumissionRecherche = useCallback((e: React.FormEvent) => {
    e.preventDefault();
    if (rechercheValeur.trim()) {
      surRecherche?.(rechercheValeur.trim());
      setRechercheOuverte(false);
    }
  }, [rechercheValeur, surRecherche]);

  const sectionsVisibles = SECTIONS_NAVIGATION.filter((s) =>
    utilisateur ? s.roles.includes(utilisateur.role as NiveauAdministration) : false
  );

  const estAdmin = utilisateur ? estAdministrateurPlateformeClient(utilisateur) : false;

  return (
    <>
      {/* Barre supérieure */}
      <header className="topbar" role="banner">
        <div className="topbar-gauche">
          {/* Bouton menu mobile */}
          <Bouton
            variante="ghost"
            taille="small"
            aria-label={barreLateraleOuverte ? "Fermer la barre latérale" : "Ouvrir la barre latérale"}
            aria-expanded={!barreLateraleOuverte}
            aria-controls="barre-laterale"
            onClick={surBasculerBarreLaterale}
            className="topbar-menu-mobile"
          >
            {barreLateraleOuverte ? <IconeX aria-hidden="true" /> : <IconeMenu aria-hidden="true" />}
          </Bouton>

          {/* Logo / Marque - navigation hash sans rechargement */}
          <button
            type="button"
            className="topbar-marque"
            aria-label="Tableau de bord MGS"
            onClick={() => surNaviguer?.("home")}
          >
            <span className="topbar-marque-icone" aria-hidden="true">
              <svg width="28" height="28" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg">
                <rect width="28" height="28" rx="7" fill="currentColor"/>
                <path d="M9 14L13 18L19 10" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </span>
            <span className="topbar-marque-texte">MGS Console</span>
          </button>

          {/* Fil d'Ariane - navigation hash sans rechargement */}
          <nav className="topbar-fil-ariane" aria-label="Fil d'Ariane" role="navigation">
            <ol className="topbar-fil-ariane-liste">
              {filAriane.map((item, index) => (
                <li key={item.href || item.label} className="topbar-fil-ariane-item">
                  {index > 0 && (
                    <span className="topbar-fil-ariane-separateur" aria-hidden="true">
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                        <path d="M5 12L11 8L5 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                    </span>
                  )}
                  {item.href ? (
                    <button
                      type="button"
                      className={index === filAriane.length - 1 ? "topbar-fil-ariane-actuel" : ""}
                      onClick={() => { const h = item.href!; surNaviguer?.(h.replace(/^#?\//, "") as any); }}
                    >
                      {item.label}
                    </button>
                  ) : (
                    <span className="topbar-fil-ariane-actuel" aria-current="page">{item.label}</span>
                  )}
                </li>
              ))}
            </ol>
          </nav>
        </div>

        <div className="topbar-centre">
          {/* Recherche globale */}
          <div className={`topbar-recherche ${rechercheOuverte ? "ouverte" : ""}`}>
            <form onSubmit={gererSoumissionRecherche} className="topbar-recherche-formulaire">
              <label htmlFor="recherche-globale" className="visuellement-cache">Recherche globale</label>
              <div className="topbar-recherche-entree-wrapper">
                <IconeLoupe className="topbar-recherche-icone" aria-hidden="true" />
                <input
                  id="recherche-globale"
                  type="search"
                  className="topbar-recherche-entree"
                  placeholder="Rechercher… (⌘K)"
                  value={rechercheValeur}
                  onChange={(e) => setRechercheValeur(e.target.value)}
                  onFocus={() => setRechercheOuverte(true)}
                  autoComplete="off"
                  aria-label="Recherche globale"
                />
                {rechercheValeur && (
                  <Bouton
                    type="button"
                    variante="ghost"
                    taille="small"
                    aria-label="Effacer la recherche"
                    onClick={() => setRechercheValeur("")}
                    className="topbar-recherche-effacer"
                  >
                    <IconeX aria-hidden="true" />
                  </Bouton>
                )}
              </div>
              <div id="resultats-recherche" className="topbar-recherche-resultats" role="listbox" aria-label="Résultats de recherche">
                {/* Les résultats seraient injectés ici par le composant parent */}
              </div>
            </form>
            <kbd className="topbar-raccourci" aria-hidden="true">⌘K</kbd>
          </div>
        </div>

        <div className="topbar-droite">
          {/* Notifications */}
          <div className="topbar-action">
            <Bouton
              variante="ghost"
              taille="small"
              aria-label="Notifications"
              aria-expanded={notificationsOuvertes}
              aria-haspopup="dialog"
              aria-controls="notifications-panel"
              onClick={() => {
                setNotificationsOuvertes(!notificationsOuvertes);
                surOuvrirNotifications?.();
              }}
              className="topbar-notifications"
            >
              <IconeCloche aria-hidden="true" />
              <span className="topbar-badge" aria-label="3 notifications non lues">3</span>
            </Bouton>

            {/* Panel notifications (Drawer) */}
            <Drawer
              ouvert={notificationsOuvertes}
              onFermer={() => setNotificationsOuvertes(false)}
              cote="right"
              taille="large"
              titre="Notifications"
              className="topbar-notifications-panel"
              id="notifications-panel"
            >
              <div className="notifications-liste" role="feed" aria-live="polite">
                <div className="notification-item">
                  <div className="notification-icone vert" aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                      <circle cx="10" cy="10" r="10" fill="currentColor"/>
                      <path d="M6 10L9 13L14 7" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                  </div>
                  <div className="notification-contenu">
                    <p className="notification-titre">Paiement reçu</p>
                    <p className="notification-message">Facture #INV-2026-0042 payée par Wave</p>
                    <time className="notification-heure" dateTime="2026-12-30T14:30:00">Il y a 2h</time>
                  </div>
                </div>
                <div className="notification-item non-lue">
                  <div className="notification-icone bleu" aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                      <circle cx="10" cy="10" r="10" fill="currentColor"/>
                      <path d="M10 6V14M6 10H14" stroke="white" strokeWidth="2" strokeLinecap="round"/>
                    </svg>
                  </div>
                  <div className="notification-contenu">
                    <p className="notification-titre">Nouvelle demande</p>
                    <p className="notification-message">Boutique Moda — Site vitrine + e-commerce</p>
                    <time className="notification-heure" dateTime="2026-12-30T15:15:00">Il y a 1h</time>
                  </div>
                </div>
                <div className="notification-item">
                  <div className="notification-icone orange" aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                      <path d="M10 3L17 17H3Z" stroke="currentColor" strokeWidth="2" fill="none"/>
                      <path d="M10 8V12M10 14V14.01" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                    </svg>
                  </div>
                  <div className="notification-contenu">
                    <p className="notification-titre">Abonnement expire bientôt</p>
                    <p className="notification-message">FasoMode — Renouvellement dans 7 jours</p>
                    <time className="notification-heure" dateTime="2026-12-30T10:00:00">Ce matin</time>
                  </div>
                </div>
                <Bouton variante="text" taille="small" className="notification-voir-tout" onClick={() => setNotificationsOuvertes(false)}>
                  Voir toutes les notifications
                </Bouton>
              </div>
            </Drawer>
          </div>

          {/* Palette de commandes */}
          <Bouton
            variante="ghost"
            taille="small"
            aria-label="Palette de commandes (⌘K)"
            onClick={() => {
              setPaletteCommandesOuverte(true);
              surOuvrirPaletteCommandes?.();
            }}
            className="topbar-palette"
          >
            <IconeLoupe aria-hidden="true" />
            <kbd className="topbar-raccourci" aria-hidden="true">⌘K</kbd>
          </Bouton>

          {/* Menu utilisateur */}
          <div className={`topbar-menu-utilisateur ${menuUtilisateurOuvert ? "ouvert" : ""}`}>
            <Bouton
              variante="ghost"
              taille="small"
              aria-label="Menu utilisateur"
              aria-expanded={menuUtilisateurOuvert}
              aria-haspopup="menu"
              aria-controls="menu-utilisateur"
              onClick={() => setMenuUtilisateurOuvert(!menuUtilisateurOuvert)}
              className="topbar-utilisateur-declencheur"
            >
              <Avatar
                taille="default"
                src={utilisateur?.avatarUrl}
                alt={utilisateur?.nom || "Utilisateur"}
                nom={utilisateur?.nom}
              />
              <span className="topbar-utilisateur-nom">{utilisateur?.nom || "Invité"}</span>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M4 6L8 10L12 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </Bouton>

            <menu id="menu-utilisateur" className="topbar-menu-utilisateur-panel" role="menu" aria-label="Options utilisateur">
              <li role="none">
                <div className="topbar-menu-utilisateur-en-tete">
                  <Avatar taille="large" src={utilisateur?.avatarUrl} alt="" nom={utilisateur?.nom} />
                  <div>
                    <p className="topbar-menu-utilisateur-nom">{utilisateur?.nom}</p>
                    <p className="topbar-menu-utilisateur-email">{utilisateur?.email}</p>
                    <Badge ton={estAdmin ? "vert" : "neutre"} taille="small">
                      {estAdmin ? "Administrateur plateforme" : "Membre agence"}
                    </Badge>
                  </div>
                </div>
              </li>
              <li role="none"><hr className="topbar-menu-separateur" /></li>
              <li role="none">
                <button role="menuitem" className="topbar-menu-item" onClick={() => { surNaviguer?.("home"); setMenuUtilisateurOuvert(false); }}>
                  <IconeMaison aria-hidden="true" /> Tableau de bord
                </button>
              </li>
              <li role="none">
                <button role="menuitem" className="topbar-menu-item" onClick={() => { surNaviguer?.("resume"); setMenuUtilisateurOuvert(false); }}>
                  <IconeUtilisateur aria-hidden="true" /> Mon profil
                </button>
              </li>
              {estAdmin && (
                <li role="none">
                  <button role="menuitem" className="topbar-menu-item" onClick={() => { surNaviguer?.("vitrine"); setMenuUtilisateurOuvert(false); }}>
                    <IconeParametres aria-hidden="true" /> Configuration agence
                  </button>
                </li>
              )}
              <li role="none">
                <button role="menuitem" className="topbar-menu-item" onClick={() => { surNaviguer?.("security"); setMenuUtilisateurOuvert(false); }}>
                  <IconeCle aria-hidden="true" /> Authentification à 2 facteurs
                </button>
              </li>
              <li role="none"><hr className="topbar-menu-separateur" /></li>
              <li role="none">
                <Bouton
                  variante="danger"
                  taille="small"
                  className="topbar-menu-item-bouton"
                  onClick={async () => {
                    setMenuUtilisateurOuvert(false);
                    try {
                      const reponse = await fetch("/api/auth/deconnexion", { method: "POST" });
                      if (reponse.ok) {
                        router.push("/connexion");
                      } else {
                        ajouter({ message: "Impossible de se déconnecter", ton: "rouge" });
                      }
                    } catch {
                      ajouter({ message: "Erreur réseau", ton: "rouge" });
                    }
                  }}
                >
                  <IconeDeconnexion aria-hidden="true" /> Se déconnecter
                </Bouton>
              </li>
            </menu>
          </div>
        </div>
      </header>

      {/* Palette de commandes (Dialog global) */}
      {paletteCommandesOuverte && (
        <PaletteCommandes
          ouverte={paletteCommandesOuverte}
          onFermer={() => setPaletteCommandesOuverte(false)}
          sectionsNavigation={sectionsVisibles}
          utilisateur={utilisateur}
        />
      )}
    </>
  );
}