/**
 * Point d'entree des briques d'interface de la console.
 *
 * Un ecran importe tout depuis ici, jamais un fichier interne : le surface
 * publique de `components/ui/` est ce fichier, ce qui permet de deplacer une
 * primitive sans faire toucher les six ecrans qui l'utilisent.
 */

export { TableauDonnees } from "./tableau";
export type { ColonneTableau, Ton } from "./tableau";

export { Pagination } from "./pagination";
export { ChampRecherche } from "./recherche";
export { EtatVide } from "./etat-vide";
export { Squelette } from "./squelette";
export { Badge } from "./badge";
export { FileMessages } from "./bandeau";
export type { MessageBandeau } from "./bandeau";
export { Confirmation } from "./confirmation";
export { Statistique } from "./statistique";

export { Statistique as KpiCard } from "./statistique";
export { Badge as StatusBadge } from "./badge";
export { TableauDonnees as DataTable } from "./tableau";
export { FileMessages as Toast } from "./bandeau";
export { Squelette as Skeleton } from "./squelette";
export { EtatVide as EmptyState } from "./etat-vide";
export { Confirmation as Modal } from "./confirmation";
export { Tabs } from "./tabs";
export { Timeline } from "./timeline";
export type { EntreeTimeline } from "./timeline";
export { Drawer } from "./drawer";