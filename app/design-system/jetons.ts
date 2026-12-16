/**
 * Valeurs recopiees de `app/globals.css` (`:root` clair et `html[data-theme="sombre"]`)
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
  /** Valeur effective recopiee du bloc sombre (`html[data-theme="sombre"]`). */
  sombre: string;
  /** Valeur effective recopiee de `:root` (theme clair), ou `null` si herite. */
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
  // Jetons de marque --console-* : la source. Les noms historiques plus bas
  // sont leurs alias, recopies tels que globals.css les resout.
  { nom: "console-fond", groupe: GROUPE_FONDS, sombre: "#14161c", clair: "#f5efe5", note: "fond de la marque vitrine" },
  { nom: "console-surface", groupe: GROUPE_FONDS, sombre: "#1b1e26", clair: "#ece4d6" },
  { nom: "console-surface-2", groupe: GROUPE_FONDS, sombre: "#232733", clair: "#e2d8c6" },
  { nom: "console-marque-fond", groupe: GROUPE_FONDS, sombre: "#f5efe5", clair: "#f5efe5", note: "panneau de marque de la connexion, toujours creme ; logo encre lisible dans les deux themes" },
  { nom: "console-encre", groupe: GROUPE_TEXTE, sombre: "#ece4d6", clair: "#14161c" },
  { nom: "console-doux", groupe: GROUPE_TEXTE, sombre: "#a9a498", clair: "#55534c", note: "texte secondaire" },
  { nom: "console-accent", groupe: GROUPE_ACCENT, sombre: "#ff6b00", clair: "#ff6b00", note: "orange de la marque, inchange entre themes" },
  { nom: "console-accent-texte", groupe: GROUPE_ACCENT, sombre: "#ff8c42", clair: "#a63600", note: "accent lisible en texte et au focus" },
  { nom: "console-bord", groupe: GROUPE_FILETS, sombre: "rgb(236 228 214/.14)", clair: "rgb(20 22 28/.14)" },
  { nom: "console-succes", groupe: GROUPE_ETATS, sombre: "color-mix(in srgb, #177245 42%, #ece4d6)", clair: "#177245", note: "eclairci en sombre pour le petit texte et ses teintes sur surface-2" },
  { nom: "console-danger", groupe: GROUPE_ETATS, sombre: "color-mix(in srgb, #b3261e 40%, #ece4d6)", clair: "#b3261e", note: "eclairci en sombre pour le petit texte et ses teintes sur surface-2" },

  // Fonds et surfaces : alias historiques des jetons --console-* ci-dessus.
  { nom: "fond", groupe: GROUPE_FONDS, sombre: "#14161c", clair: "#f5efe5" },
  { nom: "surface", groupe: GROUPE_FONDS, sombre: "#1b1e26", clair: "#ece4d6" },
  { nom: "surface-2", groupe: GROUPE_FONDS, sombre: "#232733", clair: "#e2d8c6" },
  { nom: "surface-3", groupe: GROUPE_FONDS, sombre: "color-mix(in srgb, var(--console-surface-2), var(--console-encre) 10%)", clair: "color-mix(in srgb, var(--console-surface-2), var(--console-encre) 8%)", note: "un cran sous surface-2, derive de la marque" },
  { nom: "carte", groupe: GROUPE_FONDS, sombre: "#1b1e26", clair: "#ece4d6", note: "alias de surface ; ombre --console-ombre" },

  // Texte : alias historiques.
  { nom: "ink", groupe: GROUPE_TEXTE, sombre: "#ece4d6", clair: "#14161c" },
  { nom: "ink-doux", groupe: GROUPE_TEXTE, sombre: "color-mix(in srgb, var(--console-encre) 84%, var(--console-fond))", clair: "color-mix(in srgb, var(--console-encre) 84%, var(--console-fond))", note: "entre encre et doux" },
  { nom: "muted", groupe: GROUPE_TEXTE, sombre: "#a9a498", clair: "#55534c" },

  // Filets : alias historiques.
  { nom: "line", groupe: GROUPE_FILETS, sombre: "rgb(236 228 214/.14)", clair: "rgb(20 22 28/.14)" },
  { nom: "line-fort", groupe: GROUPE_FILETS, sombre: "color-mix(in srgb, var(--console-encre) 26%, transparent)", clair: "color-mix(in srgb, var(--console-encre) 22%, transparent)" },
  { nom: "carte-border", groupe: GROUPE_FILETS, sombre: "rgb(236 228 214/.14)", clair: "rgb(20 22 28/.14)" },

  // Accent : primaire = encre (btn-ink de la vitrine), survol = orange.
  { nom: "primary", groupe: GROUPE_ACCENT, sombre: "#ece4d6", clair: "#14161c", note: "alias de --console-encre" },
  { nom: "primary-vif", groupe: GROUPE_ACCENT, sombre: "#ff6b00", clair: "#ff6b00", note: "survol des boutons principaux" },
  { nom: "primary-texte", groupe: GROUPE_ACCENT, sombre: "#ff8c42", clair: "#a63600", note: "alias de --console-accent-texte" },
  { nom: "primary-profond", groupe: GROUPE_ACCENT, sombre: "#ff8c42", clair: "#a63600" },
  { nom: "sur-accent", groupe: GROUPE_ACCENT, sombre: "#14161c", clair: "#f5efe5", note: "texte sur fond encre" },
  { nom: "corail", groupe: GROUPE_ACCENT, sombre: "#ff8c42", clair: "#a63600", note: "alias de --console-accent-texte" },

  // Etats : alias historiques, eclaircis en sombre pour le petit texte.
  { nom: "info", groupe: GROUPE_ETATS, sombre: "color-mix(in srgb, var(--console-encre) 70%, var(--console-fond))", clair: "color-mix(in srgb, var(--console-encre) 70%, var(--console-fond))", note: "derive de l'encre ; le libelle porte le sens" },
  { nom: "success", groupe: GROUPE_ETATS, sombre: "color-mix(in srgb, #177245 42%, #ece4d6)", clair: "#177245", note: "alias --console-succes eclairci en sombre" },
  { nom: "warning", groupe: GROUPE_ETATS, sombre: "#ff8c42", clair: "#a63600", note: "alias de --console-accent-texte" },
  { nom: "danger", groupe: GROUPE_ETATS, sombre: "color-mix(in srgb, #b3261e 40%, #ece4d6)", clair: "#b3261e", note: "alias --console-danger eclairci en sombre" },
  { nom: "danger-fonce", groupe: GROUPE_ETATS, sombre: "color-mix(in srgb, #b3261e 34%, #ece4d6)", clair: "color-mix(in srgb, var(--console-danger), var(--console-encre) 16%)", note: "survol danger" },
  { nom: "neutral", groupe: GROUPE_ETATS, sombre: "color-mix(in srgb, var(--console-encre) 84%, var(--console-fond))", clair: "color-mix(in srgb, var(--console-encre) 84%, var(--console-fond))", note: "alias de --ink-doux" },
  { nom: "sur-succes", groupe: GROUPE_ETATS, sombre: "#14161c", clair: "#f5efe5", note: "texte sur aplat succes" },
  { nom: "sur-danger", groupe: GROUPE_ETATS, sombre: "#14161c", clair: "#f5efe5", note: "texte sur aplat danger" },
  { nom: "sur-warning", groupe: GROUPE_ETATS, sombre: "#14161c", clair: "#f5efe5", note: "texte sur aplat warning" },
  { nom: "focus", groupe: GROUPE_ETATS, sombre: "#ff8c42", clair: "#a63600", note: "alias de --console-accent-texte", anneau: true },

  // Voiles et halos : superposition ; les halos decoratifs sont transparents.
  { nom: "voile", groupe: GROUPE_VOILES, sombre: "rgba(0, 0, 0, 0.7)", clair: "rgba(21, 22, 27, 0.32)", note: "superposition derriere un tiroir" },
  { nom: "halo-page", groupe: GROUPE_VOILES, sombre: "transparent", clair: "transparent", note: "decor retire" },
  { nom: "halo-violet", groupe: GROUPE_VOILES, sombre: "transparent", clair: "transparent", note: "decor retire" },
  { nom: "halo-corail", groupe: GROUPE_VOILES, sombre: "transparent", clair: "transparent", note: "decor retire" },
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
  { nom: "console-hauteur-entete", valeur: "60px", usage: "hauteur de l'entete de la console (topbar)" },
  { nom: "console-degagement-barre-basse", valeur: "80px", usage: "degagement bas reserve a la barre de navigation mobile" },
  { nom: "largeur", valeur: "1200px", usage: "largeur maximale du contenu centre" },
];

export const RAYONS: readonly JetonEspacement[] = [
  { nom: "rayon", valeur: "8px", usage: "rayon courant (boutons, champs, panneaux)", doublonUi: true },
  { nom: "rayon-lg", valeur: "16px", usage: "rayon des superpositions ; alias de --console-rayon", doublonUi: true },
  { nom: "carte-rayon", valeur: "16px", usage: "rayon des cartes de la console ; alias de --console-rayon" },
  { nom: "console-rayon", valeur: "16px", usage: "rayon des cartes de la marque" },
  { nom: "puce", valeur: "999px", usage: "pastilles entierement arrondies" },
];

export const DIMENSIONS_CARTES: readonly JetonEspacement[] = [
  { nom: "ui-card-min-width", valeur: "15rem", usage: "components/ui/tokens.css — largeur minimale de carte" },
  { nom: "ui-card-min-height", valeur: "10rem", usage: "components/ui/tokens.css — hauteur minimale de carte" },
];

export type JetonOmbre = {
  nom: string;
  sombre: string;
  /** Valeur du theme clair (`:root`), ou `null` si elle herite. */
  clair: string | null;
  note?: string;
};

export const OMBRES: readonly JetonOmbre[] = [
  {
    nom: "carte-ombre",
    sombre: "0 8px 20px -10px rgb(0 0 0/.55)",
    clair: "0 6px 16px -10px rgb(21 22 27/.18)",
    note: "repos des cartes : alias de --console-ombre",
  },
  {
    nom: "console-ombre",
    sombre: "0 8px 20px -10px rgb(0 0 0/.55)",
    clair: "0 6px 16px -10px rgb(21 22 27/.18)",
    note: "ombre douce des cartes de la marque",
  },
  {
    nom: "ombre",
    sombre: "0 8px 20px -10px rgb(0 0 0/.55)",
    clair: "0 6px 16px -10px rgb(21 22 27/.18)",
    note: "elevation discrete",
  },
  {
    nom: "ombre-forte",
    sombre: "0 16px 48px -24px rgba(0, 0, 0, 0.62)",
    clair: "0 16px 48px -24px rgba(21, 22, 27, 0.35)",
    note: "superpositions (tiroirs, dialogues) uniquement",
  },
  {
    nom: "lueur",
    sombre: "0 0 0 1px var(--line-fort)",
    clair: "0 0 0 1px var(--line-fort)",
    note: "anneau neutre ; suit --line-fort du theme",
  },
  {
    nom: "ui-focus-glow",
    sombre: "color-mix(in srgb, var(--console-accent-texte) 35%, transparent)",
    clair: null,
    note: "components/ui/tokens.css — halo de focus accent-texte",
  },
  {
    nom: "transition",
    sombre: "120ms",
    clair: "120ms",
    note: "duree de transition commune (survol et focus)",
  },
  {
    nom: "ease",
    sombre: "cubic-bezier(0.2, 0.65, 0.3, 1)",
    clair: "cubic-bezier(0.2, 0.65, 0.3, 1)",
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
