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
export { ChargementConsole } from "./chargement-console";
export type { ChargementConsoleProps } from "./chargement-console";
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
export { ToastProvider, useToast } from "./toast-provider";

export { Drawer } from "./drawer";
export { BoutonCopie } from "./bouton-copie";
export { BoutonCopie as CopyButton } from "./bouton-copie";
export { Bouton } from "./bouton";
export type { ButtonHTMLAttributes } from "react";
export { ImageLazy } from "./image-lazy";
export { Champ } from "./champ";
export { Champ as Field } from "./champ";
export { Note } from "./note";
export { Note as Rating } from "./note";
export { Etape } from "./etape";
export { Etape as Stepper } from "./etape";
export { Carte } from "./carte";
export { Carte as Card } from "./carte";
export { Alerte } from "./alerte";
export { Alerte as Alert } from "./alerte";
export { Popover } from "./popover";
export { Accordeon } from "./accordeon";
export { Accordeon as Accordion } from "./accordeon";
export { FilAriane } from "./fil-ariane";
export { FilAriane as Breadcrumb } from "./fil-ariane";
export { ListeDeroulante } from "./liste-deroulante";
export { ListeDeroulante as Select } from "./liste-deroulante";
export { Interrupteur } from "./interrupteur";
export { Interrupteur as Switch } from "./interrupteur";
export { Avatar } from "./avatar";
export { Puce } from "./puce";
export { Puce as Chip } from "./puce";
export { Separateur } from "./separateur";
export { Separateur as Divider } from "./separateur";
export { Progression } from "./progression";
export { Progression as Progress } from "./progression";
export { Spinner } from "./spinner";
export { Infobulle } from "./infobulle";
export { Infobulle as Tooltip } from "./infobulle";