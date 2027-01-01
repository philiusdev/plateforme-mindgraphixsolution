"use client";

import * as React from "react";
import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Bouton } from "@/components/ui/v2/bouton";
import { Avatar } from "@/components/ui/v2/avatar";
import { Badge } from "@/components/ui/v2/badge";
import { Interrupteur } from "@/components/ui/v2/interrupteur";
import { useToast } from "@/components/ui/v2/toast";
import {
  IconeUtilisateur,
  IconeParametres,
  IconeCle,
  IconeBouclier,
  IconeDeconnexion,
  IconeAide,
  IconeDocumentation,
  IconeX,
  IconeCoche,
  IconeTableau,
} from "@/components/admin/console-ui";
import { estAdministrateurPlateformeClient } from "@/lib/platform-admin-auth-client";
import type { UtilisateurPlateforme } from "@/lib/platform-admin-auth-client";

interface UserMenuProps {
  utilisateur: UtilisateurPlateforme | null;
  onFermer?: () => void;
  surNaviguer?: (onglet: string) => void;
}

export function UserMenu({ utilisateur, onFermer, surNaviguer }: UserMenuProps) {
  const [ouvert, setOuvert] = useState(false);
  const [deuxFAActif, setDeuxFAActif] = useState(false);
  const [verificationEnCours, setVerificationEnCours] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const declencheurRef = useRef<HTMLButtonElement>(null);
  const { ajouter } = useToast();
  const router = useRouter();

  const estAdmin = utilisateur ? estAdministrateurPlateformeClient(utilisateur) : false;

  // Fermer au clic extérieur
  useEffect(() => {
    function gererClicExterieur(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        if (declencheurRef.current && !declencheurRef.current.contains(e.target as Node)) {
          setOuvert(false);
        }
      }
    }
    if (ouvert) {
      document.addEventListener("mousedown", gererClicExterieur);
    }
    return () => document.removeEventListener("mousedown", gererClicExterieur);
  }, [ouvert]);

  // Fermer à la touche Escape
  useEffect(() => {
    function gererClavier(e: KeyboardEvent) {
      if (e.key === "Escape" && ouvert) {
        setOuvert(false);
      }
    }
    if (ouvert) {
      document.addEventListener("keydown", gererClavier);
    }
    return () => document.removeEventListener("keydown", gererClavier);
  }, [ouvert]);

  const basculer = useCallback(() => {
    setOuvert((prev) => !prev);
  }, []);

  const fermer = useCallback(() => {
    setOuvert(false);
    onFermer?.();
  }, [onFermer]);

  const gererDeuxFA = useCallback(async () => {
    if (verificationEnCours) return;
    setVerificationEnCours(true);
    try {
      // TODO: implémenter l'activation/désactivation 2FA
      // const reponse = await fetch('/api/auth/2fa/toggle', { method: 'POST' });
      // if (reponse.ok) {
      //   setDeuxFAActif(!deuxFAActif);
      //   ajouter({ message: deuxFAActif ? "2FA désactivée" : "2FA activée", ton: "vert" });
      // } else {
      //   throw new Error("Erreur");
      // }
      setDeuxFAActif(!deuxFAActif);
      ajouter({ message: deuxFAActif ? "2FA désactivée" : "2FA activée", ton: "vert" });
    } catch {
      ajouter({ message: "Impossible de modifier la 2FA", ton: "rouge" });
    } finally {
      setVerificationEnCours(false);
    }
  }, [deuxFAActif, verificationEnCours, ajouter]);

  const gererDeconnexion = useCallback(async () => {
    fermer();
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
  }, [fermer, ajouter, router]);

  return (
    <div className="user-menu" ref={menuRef}>
      {/* Déclencheur */}
      <button
        ref={declencheurRef}
        type="button"
        className={`user-menu-declencheur ${ouvert ? "ouvert" : ""}`}
        onClick={basculer}
        aria-label="Menu utilisateur"
        aria-expanded={ouvert}
        aria-haspopup="menu"
        aria-controls="user-menu-panel"
      >
        <Avatar
          taille="default"
          src={utilisateur?.avatarUrl}
          alt=""
          nom={utilisateur?.nom}
          className="user-menu-avatar"
        />
        <span className="user-menu-nom">{utilisateur?.nom || "Invité"}</span>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="user-menu-chevron">
          <path d="M4 6L8 10L12 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </button>

      {/* Panel dropdown */}
      {ouvert && (
        <div
          id="user-menu-panel"
          className="user-menu-panel"
          role="menu"
          aria-label="Options utilisateur"
        >
          {/* En-tête utilisateur */}
          <div className="user-menu-en-tete">
            <Avatar
              taille="large"
              src={utilisateur?.avatarUrl}
              alt=""
              nom={utilisateur?.nom}
              className="user-menu-en-tete-avatar"
            />
            <div className="user-menu-en-tete-infos">
              <p className="user-menu-en-tete-nom">{utilisateur?.nom}</p>
              <p className="user-menu-en-tete-email">{utilisateur?.email}</p>
              <div className="user-menu-en-tete-badges">
                <Badge ton={estAdmin ? "vert" : "bleu"} taille="small">
                  {estAdmin ? "Administrateur plateforme" : "Membre agence"}
                </Badge>
                {utilisateur?.deuxFAActive && (
                  <Badge ton="vert" taille="small" className="user-menu-badge-2fa">
                    <IconeCoche aria-hidden="true" /> 2FA activée
                  </Badge>
                )}
              </div>
            </div>
          </div>

          <div className="user-menu-separateur" role="separator" />

          {/* Navigation */}
          <nav className="user-menu-navigation" aria-label="Navigation utilisateur">
            <button
              role="menuitem"
              className="user-menu-item"
              onClick={() => { surNaviguer?.("home"); fermer(); }}
            >
              <IconeTableau aria-hidden="true" className="user-menu-item-icone" />
              <span>Tableau de bord</span>
            </button>

            <button
              role="menuitem"
              className="user-menu-item"
              onClick={() => { surNaviguer?.("resume"); fermer(); }}
            >
              <IconeUtilisateur aria-hidden="true" className="user-menu-item-icone" />
              <span>Mon profil</span>
            </button>

            {estAdmin && (
              <button
                role="menuitem"
                className="user-menu-item"
                onClick={() => { surNaviguer?.("vitrine"); fermer(); }}
              >
                <IconeParametres aria-hidden="true" className="user-menu-item-icone" />
                <span>Configuration agence</span>
              </button>
            )}

            <button
              role="menuitem"
              className="user-menu-item"
              onClick={() => { surNaviguer?.("security"); fermer(); }}
            >
              <IconeCle aria-hidden="true" className="user-menu-item-icone" />
              <span>Sécurité & 2FA</span>
            </button>

            <button
              role="menuitem"
              className="user-menu-item"
              onClick={() => { surNaviguer?.("guide"); fermer(); }}
            >
              <IconeDocumentation aria-hidden="true" className="user-menu-item-icone" />
              <span>Documentation</span>
            </button>

            <button
              role="menuitem"
              className="user-menu-item"
              onClick={() => { surNaviguer?.("support"); fermer(); }}
            >
              <IconeAide aria-hidden="true" className="user-menu-item-icone" />
              <span>Support</span>
            </button>
          </nav>

          <div className="user-menu-separateur" role="separator" />

          {/* Paramètres rapides */}
          <div className="user-menu-parametres-rapides">
            <h3 className="user-menu-section-titre">Paramètres rapides</h3>

            <label className="user-menu-parametre">
              <div className="user-menu-parametre-infos">
                <IconeBouclier aria-hidden="true" className="user-menu-parametre-icone" />
                <div>
                  <span className="user-menu-parametre-label">Authentification à 2 facteurs</span>
                  <span className="user-menu-parametre-description">Ajouter une couche de sécurité supplémentaire</span>
                </div>
              </div>
              <Interrupteur
                checked={deuxFAActif}
                onChange={gererDeuxFA}
                disabled={verificationEnCours}
                aria-label="Activer l'authentification à 2 facteurs"
              />
            </label>

            <label className="user-menu-parametre">
              <div className="user-menu-parametre-infos">
                <IconeParametres aria-hidden="true" className="user-menu-parametre-icone" />
                <div>
                  <span className="user-menu-parametre-label">Préférences</span>
                  <span className="user-menu-parametre-description">Thème, notifications, langue</span>
                </div>
              </div>
              <button className="user-menu-parametre-lien" onClick={() => { surNaviguer?.("resume"); fermer(); }}>
                Configurer
              </button>
            </label>
          </div>

          <div className="user-menu-separateur" role="separator" />

          {/* Déconnexion */}
          <Bouton
            variante="danger"
            taille="small"
            className="user-menu-deconnexion"
            onClick={gererDeconnexion}
          >
            <IconeDeconnexion aria-hidden="true" className="user-menu-deconnexion-icone" />
            <span>Se déconnecter</span>
          </Bouton>

          {/* Version info */}
          <div className="user-menu-version">
            MGS Console v2.1.0
          </div>
        </div>
      )}

          </div>
  );
}

// Composant simplifié pour l'avatar utilisateur seul (dans la TopBar)
import type { AvatarTaille } from "@/components/ui/v2/avatar";

interface UserAvatarProps {
  utilisateur: UtilisateurPlateforme | null;
  taille?: AvatarTaille;
  onClick?: () => void;
  className?: string;
}

export function UserAvatar({ utilisateur, taille = "default", onClick, className = "" }: UserAvatarProps) {
  const estAdmin = utilisateur ? estAdministrateurPlateformeClient(utilisateur) : false;

  return (
    <button
      type="button"
      className={`user-avatar ${className} ${onClick ? "cliquable" : ""}`}
      onClick={onClick}
      aria-label={utilisateur ? `Menu de ${utilisateur.nom}` : "Utilisateur non connecté"}
    >
      <Avatar taille={taille} src={utilisateur?.avatarUrl} alt="" nom={utilisateur?.nom} />
      {estAdmin && (
        <span className="user-avatar-admin-indicateur" aria-label="Administrateur plateforme">
          <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true">
            <path d="M5 0L7.5 4.33H10L6.25 6.54L7.5 10L5 8.09L2.5 10L3.75 6.54L0 4.33H2.5Z"/>
          </svg>
        </span>
      )}
    </button>
  );
}