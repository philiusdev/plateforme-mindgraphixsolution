"use client";

import * as React from "react";
import { useState, useCallback, useEffect } from "react";
import { TopBar } from "./TopBar";
import { Sidebar, BottomNav, ToutesSectionsDrawer } from "./Sidebar";
import { useToast } from "@/components/ui/v2/toast";
import { Bouton } from "@/components/ui/v2/bouton";
import type { UtilisateurPlateforme } from "@/lib/platform-admin-auth-client";
import type { Tab, EtatFacturation } from "@/components/admin/contrat";

interface FilArianeItem {
  label: string;
  href?: string;
}

interface PageShellProps {
  enfants: React.ReactNode;
  utilisateur: UtilisateurPlateforme | null;
  titrePage: string;
  filAriane?: FilArianeItem[];
  ongletActif?: Tab;
  surRecherche?: (requete: string) => void;
  className?: string;
  etatFacturation?: EtatFacturation;
}

export function PageShell({
  enfants,
  utilisateur,
  titrePage,
  filAriane = [],
  ongletActif = "home",
  surRecherche,
  className = "",
  etatFacturation = "configuree",
}: PageShellProps) {
  const [barreLateraleOuverte, setBarreLateraleOuverte] = useState(false);
  const [groupeReplie, setGroupeReplie] = useState<Record<string, boolean>>({});
  const [toutesSectionsOuvert, setToutesSectionsOuvert] = useState(false);
  const [estBureau, setEstBureau] = useState(false);
  const { ajouter } = useToast();

  useEffect(() => {
    function verifierTaille() {
      setEstBureau(window.innerWidth >= 1024);
    }
    verifierTaille();
    window.addEventListener("resize", verifierTaille);
    return () => window.removeEventListener("resize", verifierTaille);
  }, []);

  // Construire le fil d'Ariane complet
  const filArianeComplet = useCallback((): FilArianeItem[] => {
    const base: FilArianeItem[] = [{ label: "Tableau de bord", href: "home" }];
    if (filAriane.length > 0) {
      return [...base, ...filAriane];
    }
    return base;
  }, [filAriane]);

  const basculerBarreLaterale = useCallback(() => {
    setBarreLateraleOuverte((prev) => !prev);
  }, []);

  const fermerBarreLaterale = useCallback(() => {
    setBarreLateraleOuverte(false);
  }, []);

  const basculerGroupe = useCallback((groupeId: string) => {
    setGroupeReplie((prev) => ({ ...prev, [groupeId]: !prev[groupeId] }));
  }, []);

  // Navigation par hash (SPA) - ne pas recharger la page
  const naviguer = useCallback((cible: Tab) => {
    const fragment = `#${cible}`;
    if (window.location.hash !== fragment) {
      window.history.replaceState(null, "", fragment);
    }
    // Déclencher le hashchange pour que DashboardRouter mette à jour l'onglet
    window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL: window.location.href, newURL: window.location.href }));
    // Fermer la barre latérale sur mobile
    if (window.innerWidth < 1024) {
      setBarreLateraleOuverte(false);
    }
    // Scroll instantané en haut
    requestAnimationFrame(() => {
      window.scrollTo({ top: 0, behavior: "instant" });
      document.getElementById(`panneau-${cible}`)?.focus({ preventScroll: true });
    });
  }, []);

  const ouvrirToutesSections = useCallback(() => {
    setToutesSectionsOuvert(true);
  }, []);

  return (
    <div className={`pageshell ${className}`}>
      {/* Top Bar - toujours visible */}
      <TopBar
        utilisateur={utilisateur}
        filAriane={filArianeComplet()}
        titrePage={titrePage}
        surRecherche={surRecherche}
        surBasculerBarreLaterale={basculerBarreLaterale}
        surNaviguer={naviguer}
        barreLateraleOuverte={!barreLateraleOuverte || estBureau}
      />

      <div className="pageshell-corps">
        {/* Sidebar - bureau */}
        <Sidebar
          utilisateur={utilisateur}
          ongletActif={ongletActif}
          groupesReplis={groupeReplie}
          surNaviguer={naviguer}
          surBasculerGroupe={basculerGroupe}
          surFermer={fermerBarreLaterale}
          etatFacturation={etatFacturation}
        />

        {/* Contenu principal */}
        <main className="pageshell-contenu" role="main" id="contenu-principal" tabIndex={-1}>
          {enfants}
        </main>

        {/* Bottom Nav - mobile */}
        <BottomNav
          utilisateur={utilisateur}
          ongletActif={ongletActif}
          surNaviguer={naviguer}
          surOuvrirToutesSections={ouvrirToutesSections}
          etatFacturation={etatFacturation}
        />

        {/* Drawer "Toutes les sections" - mobile */}
        <ToutesSectionsDrawer
          ouvert={toutesSectionsOuvert}
          onFermer={() => setToutesSectionsOuvert(false)}
          utilisateur={utilisateur}
          ongletActif={ongletActif}
          surNaviguer={naviguer}
          etatFacturation={etatFacturation}
        />
      </div>
    </div>
  );
}

// HOC pour créer des pages de console avec le shell
interface CreerPageConsoleProps {
  titre: string;
  filAriane?: FilArianeItem[];
  ongletActif?: Tab;
  enfants: React.ReactNode;
  utilisateur: UtilisateurPlateforme | null;
  surRecherche?: (requete: string) => void;
}

export function CreerPageConsole({
  titre,
  filAriane = [],
  ongletActif = "home",
  enfants,
  utilisateur,
  surRecherche,
}: CreerPageConsoleProps) {
  return (
    <PageShell
      titrePage={titre}
      filAriane={filAriane}
      ongletActif={ongletActif}
      utilisateur={utilisateur}
      surRecherche={surRecherche}
      enfants={enfants}
    />
  );
}

// Composant pour les sections de page avec en-tête standardisé
interface SectionPageProps {
  titre: string;
  description?: string;
  actions?: React.ReactNode;
  enfants: React.ReactNode;
  className?: string;
}

export function SectionPage({ titre, description, actions, enfants, className = "" }: SectionPageProps) {
  return (
    <section className={`section-page ${className}`} aria-labelledby={titre.toLowerCase().replace(/\s+/g, "-")}>
      <header className="section-page-en-tete">
        <div className="section-page-titre-groupe">
          <h1 className="section-page-titre" id={titre.toLowerCase().replace(/\s+/g, "-")}>
            {titre}
          </h1>
          {description && (
            <p className="section-page-description">{description}</p>
          )}
        </div>
        {actions && (
          <div className="section-page-actions" role="group" aria-label="Actions de la section">
            {actions}
          </div>
        )}
      </header>
      <div className="section-page-contenu">
        {enfants}
      </div>
    </section>
  );
}

// Composant pour grille de KPI
interface KpiGrilleProps {
  enfants: React.ReactNode;
  className?: string;
  colonnes?: 1 | 2 | 3 | 4;
}

export function KpiGrille({ enfants, className = "", colonnes = 4 }: KpiGrilleProps) {
  return (
    <div
      className={`kpi-grille ${className}`}
      style={{ "--kpi-colonnes": colonnes } as React.CSSProperties}
      role="list"
      aria-label="Indicateurs cles de performance"
    >
      {enfants}
    </div>
  );
}

// Composant pour carte KPI
interface KpiCarteProps {
  titre: string;
  valeur: string | number;
  variation?: {
    valeur: number;
    label: string;
    positive?: boolean;
  };
  icone?: React.ReactNode;
  tendance?: "hausse" | "baisse" | "stable";
  className?: string;
  surClic?: () => void;
}

export function KpiCarte({
  titre,
  valeur,
  variation,
  icone,
  tendance = "stable",
  className = "",
  surClic,
}: KpiCarteProps) {
  return (
    <article
      className={`kpi-carte ${className} ${surClic ? "cliquable" : ""}`}
      role="listitem"
      onClick={surClic}
      tabIndex={surClic ? 0 : undefined}
      onKeyDown={surClic ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); surClic(); }} : undefined}
    >
      <div className="kpi-carte-en-tete">
        <div className="kpi-carte-titre-groupe">
          <h3 className="kpi-carte-titre">{titre}</h3>
          {variation && (
            <span className={`kpi-carte-variation ${variation.positive ? "positive" : "negative"}`} aria-label={variation.positive ? `En hausse de ${variation.valeur}%` : `En baisse de ${Math.abs(variation.valeur)}%`}>
              {variation.positive ? "▲" : "▼"} {Math.abs(variation.valeur)}%
              <span className="kpi-carte-variation-label">{variation.label}</span>
            </span>
          )}
        </div>
        {icone && (
          <div className="kpi-carte-icone" aria-hidden="true">
            {icone}
          </div>
        )}
      </div>
      <div className="kpi-carte-valeur">
        <span className="kpi-carte-nombre">{valeur}</span>
        {tendance !== "stable" && (
          <span className={`kpi-carte-tendance ${tendance}`} aria-hidden="true">
            {tendance === "hausse" ? "↗" : "↘"}
          </span>
        )}
      </div>
    </article>
  );
}

// Composant pour état vide
interface EtatVideProps {
  titre: string;
  description?: string;
  icone?: React.ReactNode;
  action?: {
    label: string;
    onClick: () => void;
    variante?: "primary" | "secondary" | "ghost";
  };
  className?: string;
}

export function EtatVide({ titre, description, icone, action, className = "" }: EtatVideProps) {
  return (
    <div className={`etat-vide ${className}`} role="status" aria-live="polite">
      <div className="etat-vide-contenu">
        {icone && (
          <div className="etat-vide-icone" aria-hidden="true">
            {icone}
          </div>
        )}
        <h3 className="etat-vide-titre">{titre}</h3>
        {description && <p className="etat-vide-description">{description}</p>}
        {action && (
          <div className="etat-vide-action">
            <Bouton variante={action.variante || "primary"} onClick={action.onClick}>
              {action.label}
            </Bouton>
          </div>
        )}
      </div>
    </div>
  );
}