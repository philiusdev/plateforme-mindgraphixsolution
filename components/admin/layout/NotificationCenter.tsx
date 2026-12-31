"use client";

import * as React from "react";
import { useState, useEffect, useCallback } from "react";
import { Drawer } from "@/components/ui/v2/drawer";
import { Bouton } from "@/components/ui/v2/bouton";
import { Badge } from "@/components/ui/v2/badge";
import { Avatar } from "@/components/ui/v2/avatar";
import { useToast } from "@/components/ui/v2/toast";
import {
  IconeCloche,
  IconeX,
  IconeCoche,
  IconeUtilisateur,
  IconeTableau,
  IconeFacture,
  IconeBouclier,
  IconeAlerte,
  IconeInfo,
} from "@/components/admin/console-ui";

export interface Notification {
  id: string;
  type: "success" | "warning" | "danger" | "info" | "neutre";
  titre: string;
  message: string;
  heure: Date | string;
  lu: boolean;
  lien?: string;
  action?: {
    label: string;
    onClick: () => void;
  };
  metadata?: Record<string, unknown>;
}

interface NotificationCenterProps {
  notifications?: Notification[];
  surMarquerToutLu?: () => void;
  surOuvrirToutes?: () => void;
  maxVisible?: number;
}

export function NotificationCenter({
  notifications = [],
  surMarquerToutLu,
  surOuvrirToutes,
  maxVisible = 5,
}: NotificationCenterProps) {
  const [ouvert, setOuvert] = useState(false);
  const { ajouter } = useToast();

  // Calculer le nombre de non lues (derived state)
  const nonLuesCount = notifications.filter((n) => !n.lu).length;

  const marquerCommeLue = useCallback((id: string) => {
    // TODO: appeler l'API pour marquer comme lue
    console.log("Marquer comme lue:", id);
  }, []);

  const marquerToutesCommeLues = useCallback(() => {
    surMarquerToutLu?.();
    ajouter({ message: "Toutes les notifications marquées comme lues", ton: "vert" });
  }, [surMarquerToutLu, ajouter]);

  const gererClicNotification = useCallback((notification: Notification) => {
    if (notification.lien) {
      window.location.href = notification.lien;
    }
    if (!notification.lu) {
      marquerCommeLue(notification.id);
    }
    setOuvert(false);
  }, [marquerCommeLue]);

  const notificationsAffichage = notifications.slice(0, maxVisible);

  const obtenirIconeType = (type: Notification["type"]) => {
    switch (type) {
      case "success": return <IconeCoche className="notification-icone-svg vert" aria-hidden="true" />;
      case "warning": return <IconeAlerte className="notification-icone-svg orange" aria-hidden="true" />;
      case "danger": return <IconeAlerte className="notification-icone-svg rouge" aria-hidden="true" />;
      case "info": return <IconeInfo className="notification-icone-svg bleu" aria-hidden="true" />;
      default: return <IconeCloche className="notification-icone-svg neutre" aria-hidden="true" />;
    }
  };

  const formaterHeure = (date: Date | string) => {
    const d = new Date(date);
    const maintenant = new Date();
    const diffMs = maintenant.getTime() - d.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHeures = Math.floor(diffMs / 3600000);
    const diffJours = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return "À l'instant";
    if (diffMins < 60) return `Il y a ${diffMins}min`;
    if (diffHeures < 24) return `Il y a ${diffHeures}h`;
    if (diffJours < 7) return `Il y a ${diffJours}j`;
    return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  };

  return (
    <>
      {/* Déclencheur dans la TopBar */}
      <button
        type="button"
        className={`notification-center-declencheur ${nonLuesCount > 0 ? "a-des-non-lues" : ""}`}
        onClick={() => setOuvert(!ouvert)}
        aria-label={`Notifications${nonLuesCount > 0 ? `, ${nonLuesCount} non lue${nonLuesCount > 1 ? "s" : ""}` : ""}`}
        aria-expanded={ouvert}
        aria-haspopup="dialog"
        aria-controls="notification-center-panel"
      >
        <IconeCloche aria-hidden="true" />
        {nonLuesCount > 0 && (
          <span className="notification-center-badge" aria-label={`${nonLuesCount} notification${nonLuesCount > 1 ? "s" : ""} non lue${nonLuesCount > 1 ? "s" : ""}`}>
            {nonLuesCount > 9 ? "9+" : nonLuesCount}
          </span>
        )}
      </button>

      {/* Panel Drawer */}
      <Drawer
        ouvert={ouvert}
        onFermer={() => setOuvert(false)}
        cote="right"
        taille="lg"
        titre="Notifications"
        className="notification-center-panel"
        id="notification-center-panel"
      >
        <div className="notification-center-contenu">
          {/* En-tête avec actions */}
          <div className="notification-center-en-tete">
            <h2 className="notification-center-titre">
              Notifications
              {nonLuesCount > 0 && (
                <Badge ton="orange" taille="small" className="notification-center-badge-compteur">
                  {nonLuesCount} non lue{nonLuesCount > 1 ? "s" : ""}
                </Badge>
              )}
            </h2>
            <div className="notification-center-actions">
              {nonLuesCount > 0 && (
                <Bouton
                  variante="text"
                  taille="small"
                  onClick={marquerToutesCommeLues}
                  className="notification-center-tout-lu"
                >
                  <IconeCoche aria-hidden="true" /> Tout marquer lu
                </Bouton>
              )}
              {surOuvrirToutes && (
                <Bouton
                  variante="text"
                  taille="small"
                  onClick={() => { surOuvrirToutes(); setOuvert(false); }}
                >
                  Voir tout
                </Bouton>
              )}
            </div>
          </div>

          {/* Liste des notifications */}
          <div className="notification-center-liste" role="feed" aria-live="polite" aria-label="Liste des notifications">
            {notificationsAffichage.length === 0 ? (
              <div className="notification-center-vide" role="status">
                <IconeCloche className="notification-center-vide-icone" aria-hidden="true" />
                <p className="notification-center-vide-titre">Aucune notification</p>
                <p className="notification-center-vide-description">
                  Vous êtes à jour. Les nouvelles notifications apparaîtront ici.
                </p>
              </div>
            ) : (
              <ul className="notification-center-items" role="list">
                {notificationsAffichage.map((notification) => (
                  <li
                    key={notification.id}
                    className={`notification-center-item ${!notification.lu ? "non-lue" : ""} ${notification.type}`}
                    role="listitem"
                  >
                    <article className="notification-center-article" onClick={() => gererClicNotification(notification)}>
                      <div className="notification-center-icone-wrapper">
                        {obtenirIconeType(notification.type)}
                      </div>
                      <div className="notification-center-contenu">
                        <header className="notification-center-article-en-tete">
                          <h3 className="notification-center-article-titre">{notification.titre}</h3>
                          <time className="notification-center-article-heure" dateTime={typeof notification.heure === "string" ? notification.heure : notification.heure.toISOString()}>
                            {formaterHeure(notification.heure)}
                          </time>
                        </header>
                        <p className="notification-center-article-message">{notification.message}</p>
                        {notification.action && (
                          <footer className="notification-center-article-pied">
                            <Bouton
                              variante="ghost"
                              taille="small"
                              onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
                                e.stopPropagation();
                                notification.action?.onClick();
                              }}
                            >
                              {notification.action.label}
                            </Bouton>
                          </footer>
                        )}
                      </div>
                      {!notification.lu && (
                        <span className="notification-center-point-non-lu" aria-label="Non lue" />
                      )}
                    </article>
                  </li>
                ))}
              </ul>
            )}

            {notifications.length > maxVisible && (
              <div className="notification-center-plus">
                <Bouton
                  variante="text"
                  taille="small"
                  onClick={() => { surOuvrirToutes?.(); setOuvert(false); }}
                  className="notification-center-voir-plus"
                >
                  Voir les {notifications.length - maxVisible} autres notifications
                </Bouton>
              </div>
            )}
          </div>
        </div>
      </Drawer>

          </>
  );
}

// Composant pour afficher une liste de notifications inline (dans une page)
interface NotificationListeProps {
  notifications: Notification[];
  surMarquerLue?: (id: string) => void;
  surClic?: (notification: Notification) => void;
  className?: string;
}

export function NotificationListe({
  notifications,
  surMarquerLue,
  surClic,
  className = "",
}: NotificationListeProps) {
  const obtenirIconeType = (type: Notification["type"]) => {
    switch (type) {
      case "success": return <IconeCoche className="notification-liste-icone vert" aria-hidden="true" />;
      case "warning": return <IconeAlerte className="notification-liste-icone orange" aria-hidden="true" />;
      case "danger": return <IconeAlerte className="notification-liste-icone rouge" aria-hidden="true" />;
      case "info": return <IconeInfo className="notification-liste-icone bleu" aria-hidden="true" />;
      default: return <IconeCloche className="notification-liste-icone neutre" aria-hidden="true" />;
    }
  };

  const formaterHeure = (date: Date | string) => {
    const d = new Date(date);
    const maintenant = new Date();
    const diffMs = maintenant.getTime() - d.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHeures = Math.floor(diffMs / 3600000);
    const diffJours = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return "À l'instant";
    if (diffMins < 60) return `Il y a ${diffMins}min`;
    if (diffHeures < 24) return `Il y a ${diffHeures}h`;
    if (diffJours < 7) return `Il y a ${diffJours}j`;
    return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  };

  if (notifications.length === 0) {
    return (
      <div className={`notification-liste-vide ${className}`} role="status">
        <IconeCloche className="notification-liste-vide-icone" aria-hidden="true" />
        <p>Aucune notification</p>
      </div>
    );
  }

  return (
    <div className={`notification-liste ${className}`} role="feed" aria-label="Notifications">
      <ul role="list">
        {notifications.map((notification) => (
          <li key={notification.id} className={`notification-liste-item ${!notification.lu ? "non-lue" : ""} ${notification.type}`}>
            <article className="notification-liste-article" onClick={() => surClic?.(notification)}>
              <div className="notification-liste-icone-wrapper">
                {obtenirIconeType(notification.type)}
              </div>
              <div className="notification-liste-contenu">
                <header className="notification-liste-article-en-tete">
                  <h4 className="notification-liste-article-titre">{notification.titre}</h4>
                  <time className="notification-liste-article-heure" dateTime={typeof notification.heure === "string" ? notification.heure : notification.heure.toISOString()}>
                    {formaterHeure(notification.heure)}
                  </time>
                </header>
                <p className="notification-liste-article-message">{notification.message}</p>
              </div>
              {!notification.lu && (
                <button
                  type="button"
                  className="notification-liste-marquer-lue"
                  onClick={(e) => {
                    e.stopPropagation();
                    surMarquerLue?.(notification.id);
                  }}
                  aria-label="Marquer comme lue"
                >
                  <IconeCoche aria-hidden="true" />
                </button>
              )}
            </article>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Badge de notification pour les icônes dans l'interface
interface NotificationBadgeProps {
  count: number;
  max?: number;
  className?: string;
}

export function NotificationBadge({ count, max = 99, className = "" }: NotificationBadgeProps) {
  if (count <= 0) return null;

  const affiche = count > max ? `${max}+` : count;

  return (
    <span className={`notification-badge ${className}`} aria-label={`${count} notification${count > 1 ? "s" : ""} non lue${count > 1 ? "s" : ""}`}>
      {affiche}
    </span>
  );
}