"use client";

import * as React from "react";
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { Bouton } from "@/components/ui/v2/bouton";
import { Badge } from "@/components/ui/v2/badge";
import {
  IconeLoupe,
  IconeMaison,
  IconeTableau,
  IconeUtilisateurs,
  IconeEtoile,
  IconeFacture,
  IconeBouclier,
  IconeCode,
  IconeParametres,
  IconeCle,
  IconeDocumentation,
  IconeSupport,
  IconePlus,
  IconeActualiser,
  IconeTheme,
  IconeX,
  IconeAide,
} from "@/components/admin/console-ui";
import { NIVEAUX_ADMINISTRATION, type NiveauAdministration } from "@/lib/niveaux-administration";
import { estAdministrateurPlateformeClient } from "@/lib/platform-admin-auth-client";
import type { UtilisateurPlateforme } from "@/lib/platform-admin-auth-client";
import { ongletsVisibles, type Tab, type EtatFacturation, TABS } from "@/components/admin/navigation-onglets";
import { roleAutorisePermission } from "@/lib/permissions-administration";

interface ActionPalette {
  id: string;
  type: "navigation" | "action" | "parametre";
  label: string;
  description: string;
  icone: React.ReactNode;
  motsCles: string[];
  action: () => void;
  roles?: NiveauAdministration[];
  badge?: string | number;
}

interface CommandPaletteProps {
  ouverte: boolean;
  onFermer: () => void;
  utilisateur: UtilisateurPlateforme | null;
  etatFacturation?: EtatFacturation;
}

function iconePourOngletPalette(onglet: Tab): React.ReactNode {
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
  return map[onglet] || <IconeMaison aria-hidden="true" />;
}

export function CommandPalette({
  ouverte,
  onFermer,
  utilisateur,
  etatFacturation = "configuree",
}: CommandPaletteProps) {
  const [requete, setRequete] = useState("");
  const [selectionIndex, setSelectionIndex] = useState(0);
  const [historique, setHistorique] = useState<string[]>([]);
  const elementsRef = useRef<HTMLDivElement[]>([]);
  const conteneurRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const etaitOuvertRef = useRef(ouverte);

  // Réinitialiser la requête et la sélection à l'ouverture (via effect)
  useEffect(() => {
    if (ouverte && !etaitOuvertRef.current) {
      setRequete("");
      setSelectionIndex(0);
      etaitOuvertRef.current = true;
    } else if (!ouverte) {
      etaitOuvertRef.current = false;
    }
  }, [ouverte]);

  // Construire la liste des actions disponibles
  const actions = useMemo((): ActionPalette[] => {
    if (!utilisateur) return [];
    const estAdmin = estAdministrateurPlateformeClient(utilisateur);
    const role = utilisateur.role as NiveauAdministration;
    const liste: ActionPalette[] = [];

    // Navigation - utiliser ongletsVisibles du contrat
    const onglets = ongletsVisibles(etatFacturation, role);
    onglets.forEach((onglet) => {
      const tabDef = TABS.find((t) => t.id === onglet.id);
      if (!tabDef) return;
      liste.push({
        id: `nav-${onglet.id}`,
        type: "navigation",
        label: tabDef.label,
        description: `Aller à ${tabDef.label}`,
        icone: iconePourOngletPalette(onglet.id),
        motsCles: [tabDef.label.toLowerCase(), "aller", "ouvrir", "navigation", onglet.id],
        action: () => {
          const fragment = `#${onglet.id}`;
          if (window.location.hash !== fragment) {
            window.history.replaceState(null, "", fragment);
          }
          window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL: window.location.href, newURL: window.location.href }));
          onFermer();
        },
        roles: [role],
      });
    });

    // Actions rapides - selon les permissions réelles
    if (roleAutorisePermission(role, "sites.manage")) {
      liste.push({
        id: "action-nouveau-site",
        type: "action",
        label: "Nouveau site",
        description: "Créer un nouveau site client",
        icone: <IconePlus aria-hidden="true" />,
        motsCles: ["nouveau", "créer", "site", "client", "ajouter"],
        action: () => {
          const fragment = "#sites/nouveau";
          if (window.location.hash !== fragment) {
            window.history.replaceState(null, "", fragment);
          }
          window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL: window.location.href, newURL: window.location.href }));
          onFermer();
        },
        roles: ["owner", "administrator", "developer"],
      });
    }
    if (roleAutorisePermission(role, "clients.manage")) {
      liste.push({
        id: "action-nouveau-client",
        type: "action",
        label: "Nouveau client",
        description: "Ajouter un nouveau client",
        icone: <IconePlus aria-hidden="true" />,
        motsCles: ["nouveau", "créer", "client", "ajouter"],
        action: () => {
          const fragment = "#clients/nouveau";
          if (window.location.hash !== fragment) {
            window.history.replaceState(null, "", fragment);
          }
          window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL: window.location.href, newURL: window.location.href }));
          onFermer();
        },
        roles: ["owner", "administrator", "accounting"],
      });
    }
    if (roleAutorisePermission(role, "support.manage") || roleAutorisePermission(role, "agency.manage")) {
      liste.push({
        id: "action-nouvelle-demande",
        type: "action",
        label: "Nouvelle demande",
        description: "Créer une nouvelle demande de projet",
        icone: <IconePlus aria-hidden="true" />,
        motsCles: ["nouveau", "créer", "demande", "projet", "devis"],
        action: () => {
          const fragment = "#support/nouvelle";
          if (window.location.hash !== fragment) {
            window.history.replaceState(null, "", fragment);
          }
          window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL: window.location.href, newURL: window.location.href }));
          onFermer();
        },
        roles: ["owner", "administrator", "support"],
      });
    }

    // Actions système - accessibles à tous les rôles
    const tousRoles = [...NIVEAUX_ADMINISTRATION];
    liste.push(
      {
        id: "action-actualiser",
        type: "action",
        label: "Actualiser les données",
        description: "Recharger toutes les données du tableau de bord",
        icone: <IconeActualiser aria-hidden="true" />,
        motsCles: ["actualiser", "recharger", "rafraîchir", "reload", "refresh"],
        action: () => { window.location.reload(); },
        roles: tousRoles,
      },
      {
        id: "action-theme",
        type: "parametre",
        label: "Basculer thème clair/sombre",
        description: "Passer en mode clair ou sombre",
        icone: <IconeTheme aria-hidden="true" />,
        motsCles: ["thème", "theme", "sombre", "clair", "dark", "light", "mode"],
        action: () => {
          document.documentElement.classList.toggle("sombre");
          localStorage.setItem("theme", document.documentElement.classList.contains("sombre") ? "sombre" : "clair");
        },
        roles: tousRoles,
      },
      {
        id: "action-raccourcis",
        type: "action",
        label: "Afficher les raccourcis clavier",
        description: "Ouvrir l'aide des raccourcis clavier",
        icone: <IconeAide aria-hidden="true" />,
        motsCles: ["raccourci", "clavier", "shortcut", "aide", "help", "touches"],
        action: () => { /* TODO: ouvrir modal raccourcis */ },
        roles: tousRoles,
      }
    );

    return liste;
  }, [utilisateur, etatFacturation, onFermer]);

  // Filtrer les actions selon la requête
  const actionsFiltrees = actions.filter((action: ActionPalette) => {
    if (!utilisateur || (action.roles && !action.roles.includes(utilisateur.role as NiveauAdministration))) return false;
    if (!requete.trim()) return true;
    const terme = requete.toLowerCase();
    return (
      action.label.toLowerCase().includes(terme) ||
      action.description.toLowerCase().includes(terme) ||
      action.motsCles.some((m: string) => m.includes(terme))
    );
  });

  // Réinitialiser la sélection quand la requête change (derived state)
  const selectionIndexDerive = requete ? selectionIndex : 0;

  // Focus sur l'input à l'ouverture
  useEffect(() => {
    if (ouverte) {
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [ouverte]);

  // Scroll vers l'élément sélectionné
  useEffect(() => {
    if (elementsRef.current[selectionIndexDerive]) {
      elementsRef.current[selectionIndexDerive]?.scrollIntoView({ block: "nearest" });
    }
  }, [selectionIndexDerive, actionsFiltrees]);

  // Gestion clavier
  const gererClavier = useCallback((e: React.KeyboardEvent) => {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setSelectionIndex((i) => Math.min(i + 1, actionsFiltrees.length - 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setSelectionIndex((i) => Math.max(i - 1, 0));
        break;
      case "Enter":
        e.preventDefault();
        actionsFiltrees[selectionIndexDerive]?.action();
        break;
      case "Escape":
        onFermer();
        break;
      case "/":
        // Permettre la saisie dans l'input
        if (e.target === inputRef.current) return;
        e.preventDefault();
        inputRef.current?.focus();
        break;
    }
  }, [actionsFiltrees, selectionIndexDerive, onFermer]);

  if (!ouverte) return null;

  return (
    <div
      className="palette-commandes-overlay"
      onClick={onFermer}
      role="dialog"
      aria-modal="true"
      aria-label="Palette de commandes"
    >
      <div
        ref={conteneurRef}
        className="palette-commandes"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={gererClavier}
      >
        <div className="palette-commandes-en-tete">
          <IconeLoupe className="palette-commandes-icone" aria-hidden="true" />
          <label htmlFor="palette-recherche" className="visuellement-cache">
            Rechercher une commande
          </label>
          <input
            ref={inputRef}
            id="palette-recherche"
            type="search"
            className="palette-commandes-entree"
            placeholder="Tapez une commande…"
            value={requete}
            onChange={(e) => setRequete(e.target.value)}
            autoComplete="off"
            aria-autocomplete="list"
            aria-controls="palette-resultats"
            aria-activedescendant={
              actionsFiltrees[selectionIndexDerive] ? `palette-option-${selectionIndexDerive}` : undefined
            }
          />
          <kbd className="palette-commandes-raccourci" aria-hidden="true">
            <kbd>⎋</kbd> Fermer
          </kbd>
        </div>

        <div
          id="palette-resultats"
          className="palette-commandes-resultats"
          role="listbox"
          aria-label="Commandes disponibles"
        >
          {actionsFiltrees.length === 0 && requete.trim() ? (
            <div className="palette-commandes-vide" role="option" aria-selected="false" id="palette-option-vide">
              <IconeLoupe aria-hidden="true" />
              <span>Aucune commande trouvée pour « {requete} »</span>
            </div>
          ) : actionsFiltrees.length === 0 && !requete.trim() ? (
            // Afficher les actions récentes / suggérées
            <div className="palette-commandes-suggestions" role="group" aria-label="Suggestions">
              <h4 className="palette-commandes-groupe-titre">Actions rapides</h4>
              {actions.filter((a) => a.type === "action").slice(0, 4).map((action, index) => (
                <div
                  key={action.id}
                  ref={(el) => { elementsRef.current[index] = el!; }}
                  id={`palette-option-${index}`}
                  className={`palette-commande-item ${index === selectionIndexDerive ? "selectionnee" : ""}`}
                  role="option"
                  aria-selected={index === selectionIndexDerive}
                  onClick={action.action}
                  onMouseEnter={() => setSelectionIndex(index)}
                >
                  <span className="palette-commande-icone">{action.icone}</span>
                  <div className="palette-commande-contenu">
                    <span className="palette-commande-label">{action.label}</span>
                    <span className="palette-commande-description">{action.description}</span>
                  </div>
                  {action.badge && (
                    <Badge ton="orange" taille="small" className="palette-commande-badge">
                      {action.badge}
                    </Badge>
                  )}
                </div>
              ))}
            </div>
          ) : (
            actionsFiltrees.map((action, index) => (
              <div
                key={action.id}
                ref={(el) => { elementsRef.current[index] = el!; }}
                id={`palette-option-${index}`}
                className={`palette-commande-item ${action.type} ${index === selectionIndexDerive ? "selectionnee" : ""}`}
                role="option"
                aria-selected={index === selectionIndexDerive}
                onClick={action.action}
                onMouseEnter={() => setSelectionIndex(index)}
              >
                <span className="palette-commande-icone">{action.icone}</span>
                <div className="palette-commande-contenu">
                  <span className="palette-commande-label">{action.label}</span>
                  <span className="palette-commande-description">{action.description}</span>
                </div>
                <span className="palette-commande-type" aria-hidden="true">
                  {action.type === "navigation" && "Aller à"}
                  {action.type === "action" && "Action"}
                  {action.type === "parametre" && "Paramètre"}
                </span>
              </div>
            ))
          )}
        </div>

        <div className="palette-commandes-pied">
          <kbd>↑↓</kbd> Naviguer &nbsp;
          <kbd>⏎</kbd> Exécuter &nbsp;
          <kbd>⎋</kbd> Fermer &nbsp;
          <kbd>/</kbd> Rechercher
        </div>
      </div>
    </div>
  );
}

// Hook pour utiliser la palette de commandes facilement
export function useCommandPalette() {
  const [ouverte, setOuverte] = useState(false);

  const ouvrir = useCallback(() => setOuverte(true), []);
  const fermer = useCallback(() => setOuverte(false), []);
  const basculer = useCallback(() => setOuverte((prev) => !prev), []);

  // Raccourci global ⌘K
  useEffect(() => {
    function gererRaccourci(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        basculer();
      }
    }
    document.addEventListener("keydown", gererRaccourci);
    return () => document.removeEventListener("keydown", gererRaccourci);
  }, [basculer]);

  return { ouverte, ouvrir, fermer, basculer };
}

// Alias pour compatibilité
export { CommandPalette as PaletteCommandes };