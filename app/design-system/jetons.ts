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
  { nom: "fond", groupe: GROUPE_FONDS, sombre: "#14161c", clair: "#f5f1e8" },
  { nom: "surface", groupe: GROUPE_FONDS, sombre: "#1b1e26", clair: "#fffdf8" },
  { nom: "surface-2", groupe: GROUPE_FONDS, sombre: "#232733", clair: "#f1ede0" },
  { nom: "surface-3", groupe: GROUPE_FONDS, sombre: "#2d323f", clair: "#e6e0d1" },
  { nom: "carte", groupe: GROUPE_FONDS, sombre: "#1b1e26", clair: "#fffdf8", note: "identique a --surface" },

  // Texte — trois niveaux de contraste, encre renforcee sur fond sombre.
  { nom: "ink", groupe: GROUPE_TEXTE, sombre: "#ece4d6", clair: "#211b15" },
  { nom: "ink-doux", groupe: GROUPE_TEXTE, sombre: "#cfc8bb", clair: "#494034" },
  { nom: "muted", groupe: GROUPE_TEXTE, sombre: "#a9a498", clair: "#6f665a" },

  // Filets — surfaces separees par des traits fins plutot que des ombres.
  { nom: "line", groupe: GROUPE_FILETS, sombre: "rgba(236, 228, 214, 0.14)", clair: "#e4ddd0" },
  { nom: "line-fort", groupe: GROUPE_FILETS, sombre: "rgba(236, 228, 214, 0.32)", clair: "#cfc3b1" },
  { nom: "carte-border", groupe: GROUPE_FILETS, sombre: "rgba(236, 228, 214, 0.14)", clair: "#e2dacc" },

  // Accent — l'orange doux commun a toute la console.
  { nom: "primary", groupe: GROUPE_ACCENT, sombre: "#ff6b00", clair: "#d94800", note: "accent de la vitrine" },
  { nom: "primary-vif", groupe: GROUPE_ACCENT, sombre: "#ff8a2a", clair: "#e05a00", note: "survol des boutons principaux" },
  { nom: "primary-texte", groupe: GROUPE_ACCENT, sombre: "#ffc08a", clair: "#a63f00", note: "accent lisible en texte" },
  { nom: "primary-profond", groupe: GROUPE_ACCENT, sombre: "#c25700", clair: "#8a3c00" },
  { nom: "sur-accent", groupe: GROUPE_ACCENT, sombre: "#14161c", clair: "#ffffff", note: "encre sur fond accent" },
  { nom: "corail", groupe: GROUPE_ACCENT, sombre: "#7fb4c9", clair: "#2f7d97", note: "information teintée accent" },

  // Etats — tons de texte sur fond theme, avec encre dediee aux pastilles.
  { nom: "info", groupe: GROUPE_ETATS, sombre: "#7fb4c9", clair: "#0e6c86" },
  { nom: "success", groupe: GROUPE_ETATS, sombre: "#79d8a2", clair: "#15803d" },
  { nom: "warning", groupe: GROUPE_ETATS, sombre: "#e7b95a", clair: "#8d5d16" },
  { nom: "danger", groupe: GROUPE_ETATS, sombre: "#ff786f", clair: "#b8362b" },
  { nom: "danger-fonce", groupe: GROUPE_ETATS, sombre: "#ffb3aa", clair: "#7c2d12", note: "bordure danger au survol" },
  { nom: "neutral", groupe: GROUPE_ETATS, sombre: "#cfc8bb", clair: "#494034", note: "alias de --ink-doux" },
  { nom: "sur-succes", groupe: GROUPE_ETATS, sombre: "#14161c", clair: "#ffffff", note: "encre sur pastille verte" },
  { nom: "sur-danger", groupe: GROUPE_ETATS, sombre: "#14161c", clair: "#ffffff", note: "encre sur pastille rouge" },
  { nom: "sur-warning", groupe: GROUPE_ETATS, sombre: "#14161c", clair: "#ffffff", note: "encre sur pastille orange" },
  { nom: "focus", groupe: GROUPE_ETATS, sombre: "#ff6b00", clair: "#d94800", note: "alias de --primary", anneau: true },

  // Voiles et halos — decoratifs ou de superposition, sans autre information.
  { nom: "voile", groupe: GROUPE_VOILES, sombre: "rgba(3, 4, 6, 0.72)", clair: "rgba(40, 32, 18, 0.3)", note: "superposition derriere un tiroir" },
  { nom: "halo-page", groupe: GROUPE_VOILES, sombre: "transparent", clair: "transparent", note: "decor de fond, sans information" },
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
  { nom: "carte-rayon", valeur: "8px", usage: "rayon des cartes de la console" },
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
    sombre: "0 1px 2px rgba(0, 0, 0, 0.32)",
    clair: "0 1px 2px rgba(54, 42, 24, 0.07)",
    note: "repos des cartes",
  },
  {
    nom: "ombre",
    sombre: "0 2px 8px rgba(0, 0, 0, 0.22)",
    clair: "0 2px 8px rgba(54, 42, 24, 0.09)",
    note: "elevation discrete",
  },
  {
    nom: "ombre-forte",
    sombre: "0 16px 48px -24px rgba(0, 0, 0, 0.58)",
    clair: "0 16px 48px -24px rgba(54, 42, 24, 0.22)",
    note: "superpositions (tiroirs, dialogues) uniquement",
  },
  {
    nom: "lueur",
    sombre: "0 0 0 1px color-mix(in srgb, var(--primary) 28%, transparent)",
    clair: "0 0 0 1px color-mix(in srgb, var(--primary) 30%, transparent)",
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
