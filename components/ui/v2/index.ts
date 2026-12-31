// UI Primitives v2 — Barrel exports
export { Bouton, GroupeBoutons } from "./bouton";
export type { BoutonVariante, BoutonTaille } from "./bouton";

export { Champ, ChampSelect, ChampTextarea, GroupeChamps, GrilleChamps } from "./champ";
export type { ChampTaille } from "./champ";

export { Badge, BadgeAvecPoint, BadgeCompteur } from "./badge";

export { Carte, KpiCarte, DonneeCarte } from "./carte";

export { Avatar, GroupeAvatars } from "./avatar";
export type { AvatarTaille } from "./avatar";

export { Interrupteur, Checkbox, Radio } from "./interrupteur";

export { TableauDonnees } from "./tableau";
export type { ColonneTableau, OptionsCarteMobile, TonCellule, AlignementCellule } from "./tableau";

export { Modal, ModalConfirmation } from "./modal";

export { Drawer } from "./drawer";
export type { DrawerCote } from "./drawer";

export { ToastProvider, useToast, toast } from "./toast";
export type { ToastTon } from "./toast";

export { Tabs, TabList, Tab, TabPanels, TabPanel } from "./tabs";
export type { TabsProps, TabListProps, TabProps, TabPanelsProps, TabPanelProps } from "./tabs";

// Animated components
export {
  AnimatedDiv,
  AnimatedSpan,
  StaggerContainer,
  StaggerItem,
  AnimatedButton,
  AnimatedLink,
  Skeleton,
  AnimatedPresence,
  PageTransition,
  AnimatedTabPanel,
  AnimatedToast,
  Spinner,
  FocusRing,
  Collapse,
  Tooltip,
} from "./animated";
export type {
  AnimatedDivProps,
  StaggerContainerProps,
  StaggerItemProps,
  AnimatedButtonProps,
  AnimatedLinkProps,
  SkeletonProps,
  AnimatedPresenceProps,
  PageTransitionProps,
  AnimatedTabPanelProps,
  AnimatedToastProps,
  SpinnerProps,
  FocusRingProps,
  CollapseProps,
  TooltipProps,
} from "./animated";

// Animation utilities
export {
  springs,
  durations,
  easings,
  stagger,
  fadeInUp,
  fadeInDown,
  fadeInRight,
  fadeInLeft,
  scaleIn,
  fade,
  staggerContainer,
  staggerItem,
  pageTransition,
  tabPanelTransition,
  toastTransition,
  shimmerTransition,
  tapTransition,
  componentAnimations,
  prefersReducedMotion,
  getTransition,
  staggerDelay,
  createSpring,
  useReducedMotion,
  useSpringValue,
  useMotionTransform,
} from "@/lib/animations";