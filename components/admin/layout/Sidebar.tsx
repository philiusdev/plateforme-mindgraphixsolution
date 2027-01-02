"use client";

import * as React from "react";
import { useState, useEffect, useCallback, useMemo } from "react";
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
  IconePlus,
} from "@/components/admin/console-ui";
import { estAdministrateurPlateformeClient } from "@/lib/platform-admin-auth-client";
import type { UtilisateurPlateforme } from "@/lib/platform-admin-auth-client";
import {
  type Tab,
  TABS,
  famillesVisibles,
  FAMILLES_NAVIGATION,
} from "@/components/admin/contrat";
import { type NiveauAdministration } from "@/lib/niveaux-administration";
import { ongletsVisibles } from "@/components/admin/navigation-onglets";

interface SidebarProps {
  utilisateur: UtilisateurPlateforme | null;
  ongletActif: Tab;
  groupesReplis: Record<string, boolean>;
  surNaviguer: (onglet: Tab) => void;
  surBasculerGroupe: (groupeLabel: string) => void;
  surFermer?: () => void;
  classe?: string;
  "aria-label"?: string;
  etatFacturation: import("@/components/admin/contrat").EtatFacturation;
}

export function Sidebar({
  utilisateur,
  ongletActif,
  groupesReplis,
  surNaviguer,
  surBasculerGroupe,
  surFermer,
  classe = "",
  "aria-label": ariaLabel = "Navigation principale",
  etatFacturation = "configuree",
}: SidebarProps) {
  const [estMobile, setEstMobile] = useState(false);

  useEffect(() => {
    function verifierTaille() {
      setEstMobile(window.innerWidth < 1024);
    }
    verifierTaille();
    window.addEventListener("resize", verifierTaille);
    return () => window.removeEventListener("resize", verifierTaille);
  }, []);

  const estAdmin = utilisateur ? estAdministrateurPlateformeClient(utilisateur) : false;
  const role = utilisateur?.role as NiveauAdministration | undefined;

  const familles = useMemo(() => {
    if (!role) return [];
    const visibles = ongletsVisibles(etatFacturation, role);
    return famillesVisibles(visibles);
  }, [role, etatFacturation]);

  const groupesEtats = groupesReplis;

  const basculerGroupe = useCallback((groupeLabel: string) => {
    surBasculerGroupe(groupeLabel);
  }, [surBasculerGroupe]);

  const gererClicOnglet = useCallback((onglet: Tab) => {
    surNaviguer(onglet);
    if (estMobile && surFermer) {
      surFermer();
    }
  }, [surNaviguer, estMobile, surFermer]);

  const iconePourOnglet = useMemo(() => {
    const map: Record<Tab, React.ReactNode> = {
      home: <IconeMaison aria-hidden="true" />,
      resume: <IconeMaison aria-hidden="true" />,
      sites: <IconeTableau aria-hidden="true" />,
      realisations: <IconeEtoile aria-hidden="true" />,
      clients: <IconeUtilisateurs aria-hidden="true" />,
      development: <IconeCode aria-hidden="true" />,
      commerce: <IconePlus aria-hidden="true" />,
      admins: <IconeUtilisateurs aria-hidden="true" />,
      support: <IconeSupport aria-hidden="true" />,
      billing: <IconeFacture aria-hidden="true" />,
      agency: <IconeEtoile aria-hidden="true" />,
      vitrine: <IconeParametres aria-hidden="true" />,
      announcements: <IconeSupport aria-hidden="true" />,
      client_activity: <IconeUtilisateurs aria-hidden="true" />,
      journal: <IconeDocumentation aria-hidden="true" />,
      security: <IconeBouclier aria-hidden="true" />,
      registre: <IconeCle aria-hidden="true" />,
      propositions: <IconeDocumentation aria-hidden="true" />,
      guide: <IconeAide aria-hidden="true" />,
    };
    return map;
  }, []);

  return (
    <aside
      className={`sidebar ${classe} ${estMobile ? "mobile" : ""} ${groupesEtats["Aujourd'hui"] ? "replie" : ""}`}
      role="navigation"
      aria-label={ariaLabel}
      aria-hidden={estMobile}
      id="barre-laterale"
    >
      <div className="sidebar-contenu">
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
          {familles.map((famille) => {
            const estReplie = groupesEtats[famille.label] ?? false;

            return (
              <div key={famille.label} className="sidebar-groupe">
                <button
                  type="button"
                  className={`sidebar-groupe-en-tete ${estReplie ? "replie" : ""}`}
                  onClick={() => basculerGroupe(famille.label)}
                  aria-expanded={!estReplie}
                  aria-controls={`sidebar-groupe-${famille.label}`}
                  id={`sidebar-groupe-btn-${famille.label}`}
                >
                  <span className="sidebar-groupe-label">{famille.label}</span>
                  <span className="sidebar-groupe-icone" aria-hidden="true">
                    {estReplie ? <IconeChevronBas /> : <IconeChevronHaut />}
                  </span>
                </button>

                <ul
                  id={`sidebar-groupe-${famille.label}`}
                  role="group"
                  aria-label={famille.label}
                  className={`sidebar-groupe-sections ${estReplie ? "replie" : ""}`}
                  hidden={estReplie}
                >
                  {famille.membres.map((ongletId) => {
                    const tabDef = TABS.find((t) => t.id === ongletId);
                    if (!tabDef) return null;

                    const estActif = ongletActif === ongletId;

                    return (
                      <li key={ongletId} role="none">
                        <button
                          role="menuitem"
                          aria-current={estActif ? "page" : undefined}
                          className={`sidebar-section ${estActif ? "active" : ""}`}
                          onClick={() => gererClicOnglet(ongletId)}
                        >
                          <span className="sidebar-section-icone" aria-hidden="true">
                            {iconePourOnglet[ongletId] || <IconeMaison aria-hidden="true" />}
                          </span>
                          <span className="sidebar-section-label">{tabDef.label}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>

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

interface BottomNavProps {
  utilisateur: UtilisateurPlateforme | null;
  ongletActif: Tab;
  surNaviguer: (onglet: Tab) => void;
  surOuvrirToutesSections: () => void;
  etatFacturation: import("@/components/admin/contrat").EtatFacturation;
}

export function BottomNav({ utilisateur, ongletActif, surNaviguer, surOuvrirToutesSections, etatFacturation }: BottomNavProps) {
  const role = utilisateur?.role as NiveauAdministration | undefined;
  const [estBureau, setEstBureau] = useState(false);

  useEffect(() => {
    function verifierTaille() {
      setEstBureau(window.innerWidth >= 1024);
    }
    verifierTaille();
    window.addEventListener("resize", verifierTaille);
    return () => window.removeEventListener("resize", verifierTaille);
  }, []);

  const familles = useMemo(() => {
    if (!role) return [];
    const visibles = ongletsVisibles(etatFacturation, role);
    return famillesVisibles(visibles);
  }, [role, etatFacturation]);

  const ongletsPrincipaux = useMemo(() => {
    return familles.flatMap((f) => f.membres).slice(0, 5);
  }, [familles]);

  return (
    <nav className="bottom-nav" role="navigation" aria-label="Navigation principale mobile" aria-hidden={estBureau}>
      {ongletsPrincipaux.map((ongletId) => {
        const tabDef = TABS.find((t) => t.id === ongletId);
        if (!tabDef) return null;

        const estActif = ongletActif === ongletId;

        return (
          <button
            key={ongletId}
            role="menuitem"
            aria-current={estActif ? "page" : undefined}
            className={`bottom-nav-item ${estActif ? "active" : ""}`}
            onClick={() => surNaviguer(ongletId)}
          >
            <span className="bottom-nav-icone" aria-hidden="true">
              {tabDef.id === "home" && <IconeMaison aria-hidden="true" />}
              {tabDef.id === "sites" && <IconeTableau aria-hidden="true" />}
              {tabDef.id === "clients" && <IconeUtilisateurs aria-hidden="true" />}
              {tabDef.id === "support" && <IconeSupport aria-hidden="true" />}
              {tabDef.id === "billing" && <IconeFacture aria-hidden="true" />}
            </span>
            <span className="bottom-nav-label">{tabDef.label}</span>
          </button>
        );
      })}
      <button
        type="button"
        className="bottom-nav-plus"
        onClick={surOuvrirToutesSections}
        aria-label="Plus de sections"
        aria-expanded="false"
        aria-haspopup="dialog"
      >
        <IconePlus aria-hidden="true" />
      </button>
    </nav>
  );
}

interface ToutesSectionsDrawerProps {
  ouvert: boolean;
  onFermer: () => void;
  utilisateur: UtilisateurPlateforme | null;
  ongletActif: Tab;
  surNaviguer: (onglet: Tab) => void;
  etatFacturation: import("@/components/admin/contrat").EtatFacturation;
}

export function ToutesSectionsDrawer({ ouvert, onFermer, utilisateur, ongletActif, surNaviguer, etatFacturation }: ToutesSectionsDrawerProps) {
  const role = utilisateur?.role as NiveauAdministration | undefined;
  const familles = useMemo(() => {
    if (!role) return [];
    const visibles = ongletsVisibles(etatFacturation, role);
    return famillesVisibles(visibles);
  }, [role, etatFacturation]);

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
        {familles.map((famille) => (
          <div key={famille.label} className="toutes-sections-groupe">
            <h3 className="toutes-sections-groupe-titre">{famille.label}</h3>
            <ul role="list" className="toutes-sections-liste">
              {famille.membres.map((ongletId) => {
                const tabDef = TABS.find((t) => t.id === ongletId);
                if (!tabDef) return null;

                const estActif = ongletActif === ongletId;

                return (
                  <li key={ongletId}>
                    <button
                      role="menuitem"
                      aria-current={estActif ? "page" : undefined}
                      className={`toutes-sections-item ${estActif ? "active" : ""}`}
                      onClick={() => {
                        surNaviguer(ongletId);
                        onFermer();
                      }}
                    >
                      <span className="toutes-sections-icone" aria-hidden="true">
                        {ongletId === "home" && <IconeMaison aria-hidden="true" />}
                        {ongletId === "sites" && <IconeTableau aria-hidden="true" />}
                        {ongletId === "realisations" && <IconeEtoile aria-hidden="true" />}
                        {ongletId === "clients" && <IconeUtilisateurs aria-hidden="true" />}
                        {ongletId === "development" && <IconeCode aria-hidden="true" />}
                        {ongletId === "commerce" && <IconePlus aria-hidden="true" />}
                        {ongletId === "admins" && <IconeUtilisateurs aria-hidden="true" />}
                        {ongletId === "support" && <IconeSupport aria-hidden="true" />}
                        {ongletId === "billing" && <IconeFacture aria-hidden="true" />}
                        {ongletId === "agency" && <IconeEtoile aria-hidden="true" />}
                        {ongletId === "vitrine" && <IconeParametres aria-hidden="true" />}
                        {ongletId === "announcements" && <IconeSupport aria-hidden="true" />}
                        {ongletId === "client_activity" && <IconeUtilisateurs aria-hidden="true" />}
                        {ongletId === "journal" && <IconeDocumentation aria-hidden="true" />}
                        {ongletId === "security" && <IconeBouclier aria-hidden="true" />}
                        {ongletId === "registre" && <IconeCle aria-hidden="true" />}
                        {ongletId === "propositions" && <IconeDocumentation aria-hidden="true" />}
                        {ongletId === "guide" && <IconeAide aria-hidden="true" />}
                        
                      </span>
                      <div className="toutes-sections-contenu">
                        <span className="toutes-sections-label">{tabDef.label}</span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </Drawer>
  );
}