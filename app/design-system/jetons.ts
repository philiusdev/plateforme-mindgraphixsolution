/**
 * Valeurs recopiees de `app/globals.css` (`:root` et `[data-theme="light"]`)
 * et de `components/ui/tokens.css`.
 *
 * La page `/design-system` est statique : elle n'interroge aucun jeton a
 * l'execution, elle affiche ce qui est ecrit ici. Toute evolution du CSS doit
 * donc etre reportee dans ce fichier — `tests/design-system-page.test.mjs`
 * verifie que les deux ne divergent pas.
 *
 * Une valeur recopiee l'est a l'identique, y compris les espaces et les
 * fonctions (`color-mix`). Quand le theme clair ne redefinit pas un jeton,
 * `clair` vaut `null` : il herite alors de `:root`.
 */

export type JetonCouleur = {
  /** Nom du jeton sans le prefixe `--`. */
  nom: string;
  groupe: string;
  /** Valeur effective recopiee de `:root` (theme sombre). */
  sombre: string;
  /** Valeur effective recopiee de `[data-theme="light"]`, ou `null` si herite. */
  clair: string | null;
  /** Precision utile a la lecture (alias, decor sans information...). */
  note?: string;
  /** Rendu en anneau plutot qu'en pastille pleine (jeton d'anneau de focus). */
  anneau?: boolean;
};

const GROUPE_FONDS = "Fonds et surfaces";
const GROUPE_TEXTE = "Texte";
const GROUPE_FILETS = "Filets";
const GROUPE_ACCENT = "Accent";
const GROUPE_ETATS = "Etats";
const GROUPE_VOILES = "Voiles et halos";

export const ORDRE_GROUPES_COULEURS = [
  GROUPE_FONDS,
  GROUPE_TEXTE,
  GROUPE_FILETS,
  GROUPE_ACCENT,
  GROUPE_ETATS,
  GROUPE_VOILES,
] as const;

export const COULEURS: readonly JetonCouleur[] = [
  // Fonds et surfaces — la clarte des niveaux monte de fond vers surface-3.
  { nom: "fond", groupe: GROUPE_FONDS, sombre: "#0e1420", clair: "#f5efe0" },
  { nom: "surface", groupe: GROUPE_FONDS, sombre: "#141b29", clair: "#fdfbf3" },
  { nom: "surface-2", groupe: GROUPE_FONDS, sombre: "#1b2433", clair: "#f0e9da" },
  { nom: "surface-3", groupe: GROUPE_FONDS, sombre: "#232f43", clair: "#e4dac6" },
  { nom: "carte", groupe: GROUPE_FONDS, sombre: "#141b29", clair: "#fdfbf3", note: "identique a --surface" },

  // Texte — trois niveaux de contraste, encre renforcee sur fond sombre.
  { nom: "ink", groupe: GROUPE_TEXTE, sombre: "#ece4d1", clair: "#2c2418" },
  { nom: "ink-doux", groupe: GROUPE_TEXTE, sombre: "#c4b9a0", clair: "#55483a" },
  { nom: "muted", groupe: GROUPE_TEXTE, sombre: "#9d927a", clair: "#6f6350" },

  // Filets — surfaces separees par des traits fins plutot que des ombres.
  { nom: "line", groupe: GROUPE_FILETS, sombre: "rgba(201, 162, 75, 0.16)", clair: "rgba(138, 109, 51, 0.2)" },
  { nom: "line-fort", groupe: GROUPE_FILETS, sombre: "rgba(201, 162, 75, 0.38)", clair: "rgba(138, 109, 51, 0.42)" },
  { nom: "carte-border", groupe: GROUPE_FILETS, sombre: "rgba(201, 162, 75, 0.22)", clair: "rgba(138, 109, 51, 0.3)" },

  // Accent — l'orange doux commun a toute la console.
  { nom: "primary", groupe: GROUPE_ACCENT, sombre: "#c9a24b", clair: "#8a6d33" },
  { nom: "primary-vif", groupe: GROUPE_ACCENT, sombre: "#e0b95c", clair: "#6f5a26", note: "survol des boutons principaux" },
  { nom: "primary-texte", groupe: GROUPE_ACCENT, sombre: "#e6c87a", clair: "#8a6d33", note: "accent lisible en texte" },
  { nom: "primary-profond", groupe: GROUPE_ACCENT, sombre: "#8a6d33", clair: "#5c4a22" },
  { nom: "sur-accent", groupe: GROUPE_ACCENT, sombre: "#ffffff", clair: "#ffffff", note: "encre sur fond accent" },
  { nom: "corail", groupe: GROUPE_ACCENT, sombre: "#d0a37a", clair: "#8a5f28", note: "information teintee accent" },

  // Etats — tons de texte sur fond theme, avec encre dediee aux pastilles.
  { nom: "info", groupe: GROUPE_ETATS, sombre: "#7fb4e8", clair: "#1d4ed8" },
  { nom: "success", groupe: GROUPE_ETATS, sombre: "#7dd3a0", clair: "#15803d" },
  { nom: "warning", groupe: GROUPE_ETATS, sombre: "#e0b95c", clair: "#8a6d33" },
  { nom: "danger", groupe: GROUPE_ETATS, sombre: "#f08080", clair: "#dc2626" },
  { nom: "danger-fonce", groupe: GROUPE_ETATS, sombre: "#f4a3a3", clair: "#991b1b", note: "bordure danger au survol" },
  { nom: "neutral", groupe: GROUPE_ETATS, sombre: "#c4b9a0", clair: "#55483a", note: "alias de --ink-doux" },
  { nom: "sur-succes", groupe: GROUPE_ETATS, sombre: "#0e1420", clair: "#ffffff", note: "encre sur pastille verte" },
  { nom: "sur-danger", groupe: GROUPE_ETATS, sombre: "#0e1420", clair: "#ffffff", note: "encre sur pastille rouge" },
  { nom: "sur-warning", groupe: GROUPE_ETATS, sombre: "#1a1305", clair: "#ffffff", note: "encre sur pastille orange" },
  { nom: "focus", groupe: GROUPE_ETATS, sombre: "#c9a24b", clair: "#8a6d33", note: "alias de --primary", anneau: true },

  // Voiles et halos — decoratifs ou de superposition, sans autre information.
  { nom: "voile", groupe: GROUPE_VOILES, sombre: "rgba(5, 8, 16, 0.72)", clair: "rgba(44, 36, 24, 0.28)", note: "superposition derriere un tiroir" },
  { nom: "halo-page", groupe: GROUPE_VOILES, sombre: "rgba(201, 162, 75, 0.1)", clair: "rgba(138, 109, 51, 0.08)", note: "decor de fond, sans information" },
  { nom: "halo-violet", groupe: GROUPE_VOILES, sombre: "transparent", clair: null, note: "decor de fond, sans information ; herite en clair" },
  { nom: "halo-corail", groupe: GROUPE_VOILES, sombre: "transparent", clair: null, note: "decor de fond, sans information ; herite en clair" },
];

export type JetonEspacement = {
  nom: string;
  valeur: string;
  usage: string;
  /** `true` si la meme valeur existe aussi dans `components/ui/tokens.css`. */
  doublonUi?: boolean;
};

export const ESPACEMENTS: readonly JetonEspacement[] = [
  { nom: "espace-1", valeur: "4px", usage: "espacement minimal (interligne d'icone)", doublonUi: true },
  { nom: "espace-2", valeur: "8px", usage: "interstice compact", doublonUi: true },
  { nom: "espace-3", valeur: "12px", usage: "interstice standard", doublonUi: true },
  { nom: "espace-4", valeur: "16px", usage: "rembourrage courant", doublonUi: true },
  { nom: "espace-5", valeur: "24px", usage: "separation de blocs", doublonUi: true },
  { nom: "espace-6", valeur: "32px", usage: "grandes separations", doublonUi: true },
  { nom: "espace-7", valeur: "48px", usage: "espacement exterieur de page", doublonUi: true },
  { nom: "cible-tactile", valeur: "44px", usage: "hauteur minimale des cibles tactiles" },
  { nom: "navigation-largeur", valeur: "252px", usage: "largeur de la navigation laterale de la console" },
  { nom: "largeur", valeur: "1200px", usage: "largeur maximale du contenu centre" },
];

export const RAYONS: readonly JetonEspacement[] = [
  { nom: "rayon", valeur: "8px", usage: "rayon courant (boutons, champs, panneaux)", doublonUi: true },
  { nom: "rayon-lg", valeur: "8px", usage: "rayon des superpositions ; identique a --rayon", doublonUi: true },
  { nom: "carte-rayon", valeur: "10px", usage: "rayon des cartes de la console" },
  { nom: "puce", valeur: "999px", usage: "pastilles entierement arrondies" },
];

export const DIMENSIONS_CARTES: readonly JetonEspacement[] = [
  { nom: "ui-card-min-width", valeur: "15rem", usage: "components/ui/tokens.css — largeur minimale de carte" },
  { nom: "ui-card-min-height", valeur: "10rem", usage: "components/ui/tokens.css — hauteur minimale de carte" },
];

export type JetonOmbre = {
  nom: string;
  sombre: string;
  /** `null` quand le theme clair ne redefinit pas le jeton (herite de `:root`). */
  clair: string | null;
  note?: string;
};

export const OMBRES: readonly JetonOmbre[] = [
  {
    nom: "carte-ombre",
    sombre: "0 18px 44px -26px rgba(2, 6, 18, 0.6)",
    clair: "0 1px 2px rgba(44, 36, 24, 0.08)",
    note: "repos des cartes",
  },
  {
    nom: "ombre",
    sombre: "0 2px 10px rgba(2, 6, 18, 0.3)",
    clair: "0 2px 8px rgba(44, 36, 24, 0.1)",
    note: "elevation discrete",
  },
  {
    nom: "ombre-forte",
    sombre: "0 20px 56px -24px rgba(2, 6, 18, 0.62)",
    clair: "0 16px 48px -24px rgba(44, 36, 24, 0.26)",
    note: "superpositions (tiroirs, dialogues) uniquement",
  },
  {
    nom: "lueur",
    sombre: "0 0 0 1px color-mix(in srgb, var(--primary) 28%, transparent)",
    clair: "0 0 0 1px rgba(138, 109, 51, 0.18)",
    note: "contour lumineux accent",
  },
  {
    nom: "ui-focus-glow",
    sombre: "color-mix(in srgb, var(--primary) 35%, transparent)",
    clair: null,
    note: "components/ui/tokens.css — halo de focus ; herite en clair",
  },
  {
    nom: "transition",
    sombre: "180ms",
    clair: null,
    note: "duree de transition commune",
  },
  {
    nom: "ease",
    sombre: "cubic-bezier(0.2, 0.65, 0.3, 1)",
    clair: null,
    note: "courbe d'acceleration commune",
  },
];

export type JetonTypographie = {
  nom: string;
  taille: string;
  usage: string;
};

export const TYPOGRAPHIE: readonly JetonTypographie[] = [
  { nom: "ui-text-small", taille: "12px", usage: "petit texte — metas, dates, aide" },
  { nom: "ui-text-label", taille: "13px", usage: "libelles de champs" },
  { nom: "ui-text-body", taille: "14px", usage: "corps de texte — taille du document" },
  { nom: "ui-text-emphasis", taille: "16px", usage: "emphase dans le corps de texte" },
  { nom: "ui-text-heading", taille: "16px", usage: "titre de bloc (carte, panneau)" },
  { nom: "ui-text-section-heading", taille: "20px", usage: "titre de section" },
  { nom: "ui-text-kpi", taille: "24px", usage: "valeur d'indicateur" },
  { nom: "ui-text-page-heading", taille: "24px", usage: "titre de page" },
];
