/**
 * Barrel export for admin components
 * Meta-grade Control Center components
 */

// Layout shell
export { PageShell } from "./layout/PageShell";
export { TopBar } from "./layout/TopBar";
export { Sidebar } from "./layout/Sidebar";
export { CommandPalette } from "./layout/CommandPalette";
export { NotificationCenter } from "./layout/NotificationCenter";
export { UserMenu } from "./layout/UserMenu";

// Panel building blocks
export { SectionHeader, type SectionHeaderProps } from "./section-header";
export { Panel, type PanelProps } from "./panel";
export { KpiGrid, KpiCard, type KpiGridProps, type KpiCardProps, type TonKpi } from "./kpi-grid";
export { DataTable, DataTableToolbar, type DataTableProps, type DataTableToolbarProps } from "./data-table";
export { CardGrid, DataCard, CompactCard, type CardGridProps, type DataCardProps, type CompactCardProps } from "./card-grid";
export { EmptyState, type EmptyStateProps, EmptyStateAucunSite, EmptyStateAucunClient, EmptyStateAucuneFacture, EmptyStateRecherche, EmptyStateErreur, EmptyStateChargement } from "./empty-state";

// Legacy console-ui (to be deprecated)
export {
  IconeConsole,
  EnTeteConsole,
  GrilleKpi,
  KpiConsole,
  PanneauConsole,
  BarreFiltres,
  GrilleCartes,
  CarteConsole,
  classesConsole,
  // Named icons
  IconeMaison,
  IconeTableau,
  IconeUtilisateurs,
  IconeEtoile,
  IconeFacture,
  IconeBouclier,
  IconeCode,
  IconeParametres,
  IconeCle,
  IconeAide,
  IconeDocumentation,
  IconeSupport,
  IconeChevronBas,
  IconeChevronHaut,
  IconeX,
  IconeLoupe,
  IconeCloche,
  IconePlus,
  IconeActualiser,
  IconeTheme,
  IconeDeconnexion,
  IconeCoche,
  IconeAlerte,
  IconeHorloge,
  IconeInfo,
  IconeMenu,
  IconeUtilisateur,
  type NomIcone,
} from "./console-ui";