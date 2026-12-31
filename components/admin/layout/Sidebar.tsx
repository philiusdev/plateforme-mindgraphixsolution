"use client";

import * as React from "react";
import { useState, useEffect, useCallback } from "react";
import { Bouton } from "@/components/ui/v2/bouton";
import { Badge } from "@/components/ui/v2/badge";
import { Avatar } from "@/components/ui/v2/avatar";
import { Drawer } from "@/components/ui/v2/drawer";
import {
  IconeMaison,
  IconeTableau,
  IconeUtilisateurs,
  IconeEtoile,
  IconeFacture,
  IconeBouclier,
  IconeCode,
  IconeParametres,
  IconeCle,
  IconeAide,
  IconeDocumentation,
  IconeSupport,
  IconeChevronBas,
  IconeChevronHaut,
  IconeX,
} from "@/components/admin/console-ui";
import { estAdministrateurPlateformeClient } from "@/lib/platform-admin-auth-client";
import type { UtilisateurPlateforme } from "@/lib/platform-admin-auth-client";

interface GroupeNavigation {
  id: string;
  label: string;
  icone?: React.ReactNode;
  roles: ("admin" | "membre" | "support")[];
  sections: SectionNavigation[];
  replieParDefaut?: boolean;
}

interface SectionNavigation {
  id: string;
  label: string;
  href: string;
  icone: React.ReactNode;
  roles: ("admin" | "membre" | "support")[];
  badge?: string | number;
  description?: string;
}

const GROUPES_NAVIGATION: GroupeNavigation[] = [
  {
    id: "principal",
    label: "Principal",
    roles: ["admin", "membre"],
    sections: [
      { id: "tableau-bord", label: "Tableau de bord", href: "/console", icone: <IconeMaison aria-hidden="true" />, roles: ["admin", "membre"] },
    ],
  },
  {
    id: "gestion",
    label: "Gestion",
    roles: ["admin"],
    sections: [
      { id: "sites", label: "Sites", href: "/console/sites", icone: <IconeTableau aria-hidden="true" />, roles: ["admin"], badge: 12 },
      { id: "clients", label: "Clients", href: "/console/clients", icone: <IconeUtilisateurs aria-hidden="true" />, roles: ["admin"], badge: 8 },
      { id: "demandes", label: "Demandes", href: "/console/demandes", icone: <IconeEtoile aria-hidden="true" />, roles: ["admin"], badge: 3 },
    ],
  },
  {
    id: "operations",
    label: "Opérations",
    roles: ["admin"],
    sections: [
      { id: "facturation", label: "Facturation", href: "/console/facturation", icone: <IconeFacture aria-hidden="true" />, roles: ["admin"], badge: 2 },
      { id: "securite", label: "Sécurité", href: "/console/securite", icone: <IconeBouclier aria-hidden="true" />, roles: ["admin"] },
    ],
  },
  {
    id: "technique",
    label: "Technique",
    roles: ["admin"],
    replieParDefaut: true,
    sections: [
      { id: "developpement", label: "Développement", href: "/console/developpement", icone: <IconeCode aria-hidden="true" />, roles: ["admin"] },
      { id: "configuration", label: "Configuration agence", href: "/console/configuration", icone: <IconeParametres aria-hidden="true" />, roles: ["admin"] },
      { id: "administrateurs", label: "Registre administrateurs", href: "/console/administrateurs", icone: <IconeCle aria-hidden="true" />, roles: ["admin"] },
    ],
  },
  {
    id: "aide",
    label: "Aide & Support",
    roles: ["admin", "membre"],
    replieParDefaut: true,
    sections: [
      { id: "documentation", label: "Documentation", href: "/console/aide/documentation", icone: <IconeDocumentation aria-hidden="true" />, roles: ["admin", "membre"] },
      { id: "support", label: "Support", href: "/console/aide/support", icone: <IconeSupport aria-hidden="true" />, roles: ["admin", "membre"] },
    ],
  },
];

interface SidebarProps {
  utilisateur: UtilisateurPlateforme | null;
  sectionActive: string;
  groupeReplie: Record<string, boolean>;
  surNaviguer: (href: string) => void;
  surBasculerGroupe: (groupeId: string) => void;
  surFermer?: () => void;
  classe?: string;
  "aria-label"?: string;
}

export function Sidebar({
  utilisateur,
  sectionActive,
  groupeReplie,
  surNaviguer,
  surBasculerGroupe,
  surFermer,
  classe = "",
  "aria-label": ariaLabel = "Navigation principale",
}: SidebarProps) {
  const [estMobile, setEstMobile] = useState(false);

  // Détection mobile
  useEffect(() => {
    function verifierTaille() {
      setEstMobile(window.innerWidth < 1024);
    }
    verifierTaille();
    window.addEventListener("resize", verifierTaille);
    return () => window.removeEventListener("resize", verifierTaille);
  }, []);

  const estAdmin = utilisateur ? estAdministrateurPlateformeClient(utilisateur) : false;

  // Utiliser l'état contrôlé par le parent (groupeReplie)
  const groupesEtats = groupeReplie;

  const groupesVisibles = GROUPES_NAVIGATION.filter((g) =>
    utilisateur ? g.roles.includes(utilisateur.role as "admin" | "membre" | "support") : false
  );

  const basculerGroupe = useCallback((groupeId: string) => {
    surBasculerGroupe(groupeId);
  }, [surBasculerGroupe]);

  const gererClicSection = useCallback((href: string) => {
    surNaviguer(href);
    if (estMobile && surFermer) {
      surFermer();
    }
  }, [surNaviguer, estMobile, surFermer]);

  return (
    <aside
      className={`sidebar ${classe} ${estMobile ? "mobile" : ""} ${groupesEtats["principal"] ? "replie" : ""}`}
      role="navigation"
      aria-label={ariaLabel}
      aria-hidden={estMobile}
      id="barre-laterale"
    >
      <div className="sidebar-contenu">
        {/* En-tête avec infos utilisateur */}
        <div className="sidebar-en-tete">
          <div className="sidebar-utilisateur">
            <Avatar
              taille="large"
              src={utilisateur?.avatarUrl}
              alt=""
              nom={utilisateur?.nom}
              className="sidebar-avatar"
            />
            <div className="sidebar-utilisateur-infos">
              <p className="sidebar-utilisateur-nom">{utilisateur?.nom || "Invité"}</p>
              <p className="sidebar-utilisateur-role">
                <Badge
                  ton={estAdmin ? "vert" : "bleu"}
                  taille="small"
                  className="sidebar-role-badge"
                >
                  {estAdmin ? "Administrateur plateforme" : "Membre agence"}
                </Badge>
              </p>
            </div>
          </div>
          {estMobile && (
            <Bouton
              variante="ghost"
              taille="small"
              aria-label="Fermer la barre latérale"
              onClick={surFermer}
              className="sidebar-fermer-mobile"
            >
              <IconeX aria-hidden="true" />
            </Bouton>
          )}
        </div>

        <nav className="sidebar-navigation" aria-label="Sections de navigation">
          {groupesVisibles.map((groupe) => {
            const sectionsVisibles = groupe.sections.filter((s) =>
              utilisateur ? s.roles.includes(utilisateur.role as "admin" | "membre" | "support") : false
            );
            if (sectionsVisibles.length === 0) return null;

            const estReplie = groupesEtats[groupe.id] ?? false;

            return (
              <div key={groupe.id} className="sidebar-groupe">
                <button
                  type="button"
                  className={`sidebar-groupe-en-tete ${estReplie ? "replie" : ""}`}
                  onClick={() => basculerGroupe(groupe.id)}
                  aria-expanded={!estReplie}
                  aria-controls={`sidebar-groupe-${groupe.id}`}
                  id={`sidebar-groupe-btn-${groupe.id}`}
                >
                  <span className="sidebar-groupe-label">{groupe.label}</span>
                  <span className="sidebar-groupe-icone" aria-hidden="true">
                    {estReplie ? <IconeChevronBas /> : <IconeChevronHaut />}
                  </span>
                </button>

                <ul
                  id={`sidebar-groupe-${groupe.id}`}
                  role="group"
                  aria-label={groupe.label}
                  className={`sidebar-groupe-sections ${estReplie ? "replie" : ""}`}
                  hidden={estReplie}
                >
                  {sectionsVisibles.map((section) => (
                    <li key={section.id} role="none">
                      <a
                        href={section.href}
                        role="menuitem"
                        aria-current={sectionActive === section.id ? "page" : undefined}
                        className={`sidebar-section ${sectionActive === section.id ? "active" : ""}`}
                        onClick={(e) => {
                          e.preventDefault();
                          gererClicSection(section.href);
                        }}
                      >
                        <span className="sidebar-section-icone" aria-hidden="true">
                          {section.icone}
                        </span>
                        <span className="sidebar-section-label">{section.label}</span>
                        {section.badge !== undefined && (
                          <Badge ton="orange" taille="small" className="sidebar-section-badge">
                            {section.badge}
                          </Badge>
                        )}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </nav>

        {/* Pied de page - version, raccourcis */}
        <div className="sidebar-pied">
          <div className="sidebar-raccourcis">
            <kbd className="sidebar-raccourci"><kbd>⌘</kbd><kbd>K</kbd></kbd>
            <span>Palette de commandes</span>
          </div>
          <div className="sidebar-raccourcis">
            <kbd className="sidebar-raccourci"><kbd>⌘</kbd><kbd>/</kbd></kbd>
            <span>Raccourcis clavier</span>
          </div>
          <div className="sidebar-version">
            MGS Console v2.1.0
          </div>
        </div>
      </div>

      {/* Overlay mobile */}
      {estMobile && (
        <div
          className="sidebar-overlay"
          onClick={surFermer}
          aria-hidden="true"
        />
      )}
    </aside>
  );
}

// Composant pour le menu mobile (Bottom Navigation)
interface BottomNavProps {
  utilisateur: UtilisateurPlateforme | null;
  sectionActive: string;
  surNaviguer: (href: string) => void;
  surOuvrirToutesSections: () => void;
}

export function BottomNav({ utilisateur, sectionActive, surNaviguer, surOuvrirToutesSections }: BottomNavProps) {
  const sectionsPrincipales = GROUPES_NAVIGATION
    .flatMap((g) => g.sections)
    .filter((s) => utilisateur ? s.roles.includes(utilisateur.role as "admin" | "membre" | "support") : false)
    .slice(0, 5); // Max 5 pour bottom nav

  return (
    <nav className="bottom-nav" role="navigation" aria-label="Navigation principale mobile" aria-hidden={window.innerWidth >= 1024}>
      {sectionsPrincipales.map((section) => (
        <a
          key={section.id}
          href={section.href}
          role="menuitem"
          aria-current={sectionActive === section.id ? "page" : undefined}
          className={`bottom-nav-item ${sectionActive === section.id ? "active" : ""}`}
          onClick={(e) => {
            e.preventDefault();
            surNaviguer(section.href);
          }}
        >
          <span className="bottom-nav-icone" aria-hidden="true">{section.icone}</span>
          <span className="bottom-nav-label">{section.label}</span>
          {section.badge !== undefined && (
            <Badge ton="orange" taille="small" className="bottom-nav-badge">
              {section.badge}
            </Badge>
          )}
        </a>
      ))}
      <button
        type="button"
        className="bottom-nav-plus"
        onClick={surOuvrirToutesSections}
        aria-label="Plus de sections"
        aria-expanded="false"
        aria-haspopup="dialog"
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="1.5"/>
          <path d="M12 8V16M8 12H16" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
        </svg>
      </button>
    </nav>
  );
}

// Drawer "Toutes les sections" pour mobile
interface ToutesSectionsDrawerProps {
  ouvert: boolean;
  onFermer: () => void;
  utilisateur: UtilisateurPlateforme | null;
  sectionActive: string;
  surNaviguer: (href: string) => void;
}

export function ToutesSectionsDrawer({ ouvert, onFermer, utilisateur, sectionActive, surNaviguer }: ToutesSectionsDrawerProps) {
  const groupesVisibles = GROUPES_NAVIGATION.filter((g) =>
    utilisateur ? g.roles.includes(utilisateur.role as "admin" | "membre" | "support") : false
  );

  return (
    <Drawer
      ouvert={ouvert}
      onFermer={onFermer}
      cote="bottom"
      taille="100%"
      titre="Toutes les sections"
      className="toutes-sections-drawer"
    >
      <nav className="toutes-sections-navigation" aria-label="Toutes les sections">
        {groupesVisibles.map((groupe) => {
          const sectionsVisibles = groupe.sections.filter((s) =>
            utilisateur ? s.roles.includes(utilisateur.role as "admin" | "membre" | "support") : false
          );
          if (sectionsVisibles.length === 0) return null;

          return (
            <div key={groupe.id} className="toutes-sections-groupe">
              <h3 className="toutes-sections-groupe-titre">{groupe.label}</h3>
              <ul role="list" className="toutes-sections-liste">
                {sectionsVisibles.map((section) => (
                  <li key={section.id}>
                    <a
                      href={section.href}
                      role="menuitem"
                      aria-current={sectionActive === section.id ? "page" : undefined}
                      className={`toutes-sections-item ${sectionActive === section.id ? "active" : ""}`}
                      onClick={(e) => {
                        e.preventDefault();
                        surNaviguer(section.href);
                        onFermer();
                      }}
                    >
                      <span className="toutes-sections-icone" aria-hidden="true">{section.icone}</span>
                      <div className="toutes-sections-contenu">
                        <span className="toutes-sections-label">{section.label}</span>
                        {section.description && (
                          <span className="toutes-sections-description">{section.description}</span>
                        )}
                      </div>
                      {section.badge !== undefined && (
                        <Badge ton="orange" taille="small">{section.badge}</Badge>
                      )}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </nav>
    </Drawer>
  );
}