"use client";

import { Drawer } from "@/components/ui";

import styles from "./aide-raccourcis.module.css";

/**
 * L'aide des raccourcis de la console.
 *
 * Les raccourcis existaient sans etre annonces nulle part : « / » et les
 * « Alt + chiffre » ne se devinent pas, et une commande que personne ne connait
 * ne raccourcit rien. Le panneau les rassemble, dit ce qu'ils font et rappelle
 * qu'ils sont ignores pendant une saisie — la seule limite qui surprend quand
 * on decouvre les touches.
 *
 * Le tiroir est volontairement court : il ne documente que les commandes que la
 * console ecoute vraiment. Une liste qui promet une touche absente est pire que
 * pas de liste du tout.
 */

const RACCOURCIS: { touches: string[]; description: string }[] = [
  {
    touches: ["/"],
    description:
      "Aller à la recherche de l’onglet ouvert, ou à la recherche globale quand l’onglet n’en a pas.",
  },
  {
    touches: ["Ctrl", "K"],
    description: "Ouvrir la recherche globale depuis n’importe quel onglet.",
  },
  {
    touches: ["Ctrl", "Maj", "K"],
    description: "Ouvrir la palette de commandes (santé, sessions, tâches, système, actualisation, aide).",
  },
  {
    touches: ["H"],
    description:
      "Ouvrir le diagnostic de santé de la plateforme, depuis la pastille permanente de l’en-tête.",
  },
  {
    touches: ["Alt", "1…9"],
    description: "Ouvrir le premier au neuvième onglet visible, selon le rôle connecté.",
  },
  {
    touches: ["R"],
    description:
      "Relire les mesures et l’onglet ouvert, sauf pendant une saisie, une confirmation ou une lecture déjà en cours.",
  },
  {
    touches: ["F"],
    description: "Basculer en mode plein écran / Kiosk pour monitoring.",
  },
  {
    touches: ["M"],
    description: "Activer ou couper le son des alertes et notifications.",
  },
  {
    touches: ["←", "→", "↑", "↓"],
    description: "Parcourir les onglets quand le focus se trouve dans la navigation.",
  },
  {
    touches: ["Origine", "Fin"],
    description: "Aller au premier ou au dernier onglet de la navigation.",
  },
  {
    touches: ["?"],
    description: "Afficher ou fermer cette aide.",
  },
  {
    touches: ["Échap"],
    description: "Fermer une boîte de dialogue ou quitter le champ de recherche.",
  },
];

export function AideRaccourcis({ ouvert, onFermer }: { ouvert: boolean; onFermer: () => void }) {
  return (
    <Drawer
      open={ouvert}
      title="Raccourcis clavier"
      description="Les commandes disponibles dans le centre de contrôle."
      onClose={onFermer}>
      <dl className={styles.liste}>
        {RACCOURCIS.map((raccourci) => (
          <div className={styles.ligne} key={raccourci.description}>
            <dt className={styles.touches}>
              {raccourci.touches.map((touche, position) => (
                <span className={styles.toucheGroupe} key={`${raccourci.description}-${touche}`}>
                  {position > 0 ? <span className={styles.separateur} aria-hidden="true">+</span> : null}
                  <kbd className={styles.touche}>{touche}</kbd>
                </span>
              ))}
            </dt>
            <dd className={styles.description}>{raccourci.description}</dd>
          </div>
        ))}
      </dl>
      <p className={styles.note}>
        Les raccourcis sont ignorés pendant la saisie dans un champ. L’adresse de la console
        conserve l’onglet ouvert : le bouton « Copier le lien » la place dans le presse-papiers
        pour ouvrir directement la même section. Le bouton « Vues enregistrées » conserve de plus
        le filtre des sites sur cet appareil ; rien de ce qui est enregistré ne part au serveur.
      </p>
    </Drawer>
  );
}
