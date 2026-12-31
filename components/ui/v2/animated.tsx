"use client";

import { motion, HTMLMotionProps } from "motion/react";
import {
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
  springs,
  useReducedMotion,
  focusRing,
  collapseTransition,
  tooltipTransition,
} from "@/lib/animations";
import React from "react";

/* ==========================================================================
   Animated Primitives — Drop-in replacements with spring animations
   ========================================================================== */

// Animated div with fadeInUp entrance
export interface AnimatedDivProps extends HTMLMotionProps<"div"> {
  variant?: "fadeInUp" | "fadeInDown" | "fadeInRight" | "fadeInLeft" | "scaleIn" | "fade" | "page" | "tabPanel" | "toast" | "panel" | "kpiCard" | "tableRow" | "navItem" | "commandPalette" | "notificationDrawer" | "userMenu" | "searchResult";
  delay?: number;
  stagger?: boolean;
  staggerDelay?: number;
}

export function AnimatedDiv({
  variant = "fadeInUp",
  delay = 0,
  stagger = false,
  staggerDelay = 0,
  children,
  className,
  style,
  ...props
}: AnimatedDivProps) {
  const reduced = useReducedMotion();

  const variants = {
    fadeInUp,
    fadeInDown,
    fadeInRight,
    fadeInLeft,
    scaleIn,
    fade,
    page: pageTransition,
    tabPanel: tabPanelTransition,
    toast: toastTransition,
    panel: componentAnimations.panel,
    kpiCard: componentAnimations.kpiCard,
    tableRow: componentAnimations.tableRow,
    navItem: componentAnimations.navItem,
    commandPalette: componentAnimations.commandPalette,
    notificationDrawer: componentAnimations.notificationDrawer,
    userMenu: componentAnimations.userMenu,
    searchResult: componentAnimations.searchResult,
  }[variant];

  const initial = reduced ? false : "hidden";
  const animate = reduced ? false : "visible";

  const delayTotal = stagger ? delay + staggerDelay : delay;
  const delayString = reduced ? "0ms" : `${delayTotal}ms`;
  const customStyle = { ...style, transitionDelay: delayString };

  return (
    <motion.div
      className={className}
      style={customStyle}
      variants={variants}
      initial={initial}
      animate={animate}
      exit={reduced ? undefined : "exit"}
      {...props}
    >
      {children}
    </motion.div>
  );
}

// Animated span
export function AnimatedSpan({
  variant = "fadeInUp",
  delay = 0,
  children,
  className,
  style,
  ...props
}: Omit<AnimatedDivProps, "stagger" | "staggerDelay">) {
  const reduced = useReducedMotion();

  const variants = {
    fadeInUp,
    fadeInDown,
    fadeInRight,
    fadeInLeft,
    scaleIn,
    fade,
    page: pageTransition,
    tabPanel: tabPanelTransition,
    toast: toastTransition,
    panel: componentAnimations.panel,
    kpiCard: componentAnimations.kpiCard,
    tableRow: componentAnimations.tableRow,
    navItem: componentAnimations.navItem,
    commandPalette: componentAnimations.commandPalette,
    notificationDrawer: componentAnimations.notificationDrawer,
    userMenu: componentAnimations.userMenu,
    searchResult: componentAnimations.searchResult,
  }[variant];

  const delayString = reduced ? "0ms" : `${delay}ms`;

  return (
    <motion.span
      className={className}
      style={{ ...style, transitionDelay: delayString }}
      variants={variants}
      initial={reduced ? false : "hidden"}
      animate={reduced ? false : "visible"}
      exit={reduced ? undefined : "exit"}
      {...props}
    >
      {children}
    </motion.span>
  );
}

// Staggered list container
export interface StaggerContainerProps extends HTMLMotionProps<"div"> {
  staggerChildren?: number;
  delayChildren?: number;
  staggerDirection?: 1 | -1;
}

export function StaggerContainer({
  staggerChildren = 0.05,
  delayChildren = 0.05,
  staggerDirection = 1,
  children,
  className,
  style,
  ...props
}: StaggerContainerProps) {
  const reduced = useReducedMotion();

  return (
    <motion.div
      className={className}
      style={style}
      variants={staggerContainer}
      initial={reduced ? false : "hidden"}
      animate={reduced ? false : "visible"}
      exit={reduced ? undefined : "exit"}
      custom={{ staggerChildren, delayChildren, staggerDirection }}
      {...props}
    >
      {children}
    </motion.div>
  );
}

// Staggered item (child of StaggerContainer)
export interface StaggerItemProps extends HTMLMotionProps<"div"> {
  variant?: "default" | "card" | "row";
}

export function StaggerItem({
  variant = "default",
  children,
  className,
  style,
  ...props
}: StaggerItemProps) {
  const reduced = useReducedMotion();

  const variants = {
    default: staggerItem,
    card: componentAnimations.kpiCard,
    row: componentAnimations.tableRow,
  }[variant];

  return (
    <motion.div
      className={className}
      style={style}
      variants={variants}
      {...props}
    >
      {children}
    </motion.div>
  );
}

// Animated button with tap/hover feedback
export interface AnimatedButtonProps extends HTMLMotionProps<"button"> {
  variant?: "default" | "ghost" | "danger";
  disableTap?: boolean;
  disableHover?: boolean;
}

export function AnimatedButton({
  variant = "default",
  disableTap = false,
  disableHover = false,
  children,
  className,
  style,
  whileTap,
  whileHover,
  ...props
}: AnimatedButtonProps) {
  const reduced = useReducedMotion();

  const tapVariant = disableTap || reduced
    ? undefined
    : { scale: 0.97, transition: { ...springs.snappy, duration: 0.08 } };

  const hoverVariant = disableHover || reduced
    ? undefined
    : { scale: 1.01, transition: springs.gentle };

  return (
    <motion.button
      className={className}
      style={style}
      whileTap={tapVariant}
      whileHover={hoverVariant}
      {...props}
    >
      {children}
    </motion.button>
  );
}

// Animated link with tap/hover feedback
export interface AnimatedLinkProps extends HTMLMotionProps<"a"> {
  disableTap?: boolean;
  disableHover?: boolean;
}

export function AnimatedLink({
  disableTap = false,
  disableHover = false,
  children,
  className,
  style,
  ...props
}: AnimatedLinkProps) {
  const reduced = useReducedMotion();

  return (
    <motion.a
      className={className}
      style={style}
      whileTap={disableTap || reduced ? undefined : { scale: 0.98, transition: { ...springs.snappy, duration: 0.08 } }}
      whileHover={disableHover || reduced ? undefined : { scale: 1.01, transition: springs.gentle }}
      {...props}
    >
      {children}
    </motion.a>
  );
}

// Skeleton loader with shimmer animation
export interface SkeletonProps extends HTMLMotionProps<"div"> {
  variant?: "text" | "circular" | "rectangular" | "card";
  lines?: number;
}

export function Skeleton({
  variant = "text",
  lines = 1,
  className,
  style,
  ...props
}: SkeletonProps) {
  const reduced = useReducedMotion();

  const baseStyle = {
    background: "linear-gradient(90deg, var(--console-surface-2) 25%, var(--console-surface-3) 50%, var(--console-surface-2) 75%)",
    backgroundSize: "200% 100%",
    borderRadius: variant === "circular" ? "9999px" : variant === "text" ? "4px" : "8px",
    ...style,
  };

  if (variant === "text") {
    return (
      <motion.div
        className={className}
        style={baseStyle}
        variants={shimmerTransition}
        animate={reduced ? undefined : "visible"}
        {...props}
      />
    );
  }

  if (variant === "card") {
    return (
      <motion.div className={className} style={style} {...props}>
        <motion.div
          style={{ ...baseStyle, height: "120px", width: "100%", borderRadius: "12px", marginBottom: "12px" }}
          variants={shimmerTransition}
          animate={reduced ? undefined : "visible"}
        />
        {Array.from({ length: lines }).map((_, i) => (
          <motion.div
            key={i}
            style={{ ...baseStyle, height: "16px", width: i === lines - 1 ? "60%" : "100%", marginBottom: "8px", borderRadius: "4px" }}
            variants={shimmerTransition}
            animate={reduced ? undefined : "visible"}
          />
        ))}
      </motion.div>
    );
  }

  const height = variant === "circular" ? "40px" : "16px";
  const width = variant === "circular" ? "40px" : "100%";

  return (
    <motion.div
      className={className}
      style={{ ...baseStyle, height, width }}
      variants={shimmerTransition}
      animate={reduced ? undefined : "visible"}
      {...props}
    />
  );
}

// Animated presence (for conditional rendering with exit animations)
export interface AnimatedPresenceProps {
  children: React.ReactNode;
  mode?: "wait" | "popLayout";
  initial?: boolean;
}

export function AnimatedPresence({ children, mode = "wait", initial = false }: AnimatedPresenceProps) {
  const reduced = useReducedMotion();

  if (reduced) {
    return <>{children}</>;
  }

  // Dynamic import to avoid SSR issues
  const { AnimatePresence } = require("motion/react");

  return (
    <AnimatePresence mode={mode} initial={initial}>
      {children}
    </AnimatePresence>
  );
}

// Page transition wrapper
export interface PageTransitionProps {
  children: React.ReactNode;
  className?: string;
}

export function PageTransition({ children, className }: PageTransitionProps) {
  const reduced = useReducedMotion();

  return (
    <motion.div
      className={className}
      variants={pageTransition}
      initial={reduced ? false : "initial"}
      animate={reduced ? false : "animate"}
      exit={reduced ? undefined : "exit"}
    >
      {children}
    </motion.div>
  );
}

// Tab panel with smooth transition
export interface AnimatedTabPanelProps extends HTMLMotionProps<"div"> {
  isActive: boolean;
}

export function AnimatedTabPanel({ isActive, children, className, style, ...props }: AnimatedTabPanelProps) {
  const reduced = useReducedMotion();

  return (
    <motion.div
      className={className}
      style={style}
      variants={tabPanelTransition}
      initial={reduced ? false : "hidden"}
      animate={isActive ? "visible" : "hidden"}
      {...props}
    >
      {isActive || !reduced ? children : null}
    </motion.div>
  );
}

// Toast notification with slide animation
export interface AnimatedToastProps extends HTMLMotionProps<"div"> {
  onExitComplete?: () => void;
}

export function AnimatedToast({ onExitComplete, children, className, style, ...props }: AnimatedToastProps) {
  const reduced = useReducedMotion();

  return (
    <motion.div
      className={className}
      style={style}
      variants={toastTransition}
      initial={reduced ? false : "hidden"}
      animate={reduced ? false : "visible"}
      exit={reduced ? undefined : "exit"}
      onAnimationComplete={(animation) => {
        if (animation === "exit" && onExitComplete) {
          onExitComplete();
        }
      }}
      {...props}
    >
      {children}
    </motion.div>
  );
}

// Loading spinner
export interface SpinnerProps extends HTMLMotionProps<"div"> {
  size?: "sm" | "md" | "lg";
}

export function Spinner({ size = "md", className, style, ...props }: SpinnerProps) {
  const reduced = useReducedMotion();

  const sizes = { sm: 16, md: 24, lg: 32 };
  const diameter = sizes[size];

  return (
    <motion.div
      className={className}
      style={{
        width: diameter,
        height: diameter,
        border: "2px solid var(--console-bord)",
        borderTopColor: "var(--console-accent-texte)",
        borderRadius: "50%",
        ...style,
      }}
      animate={reduced ? undefined : { rotate: 360 }}
      transition={reduced ? undefined : { duration: 1, repeat: Infinity, ease: "linear" }}
      {...props}
    />
  );
}

// Focus ring wrapper for accessible focus styles
export interface FocusRingProps extends HTMLMotionProps<"div"> {
  isFocused: boolean;
}

export function FocusRing({ isFocused, children, className, style, ...props }: FocusRingProps) {
  const reduced = useReducedMotion();

  return (
    <motion.div
      className={className}
      style={style}
      variants={focusRing}
      initial={reduced ? false : "initial"}
      animate={isFocused ? "focus" : "initial"}
      {...props}
    >
      {children}
    </motion.div>
  );
}

// Collapse/expand animation
export interface CollapseProps extends HTMLMotionProps<"div"> {
  isOpen: boolean;
}

export function Collapse({ isOpen, children, className, style, ...props }: CollapseProps) {
  const reduced = useReducedMotion();

  return (
    <motion.div
      className={className}
      style={{ overflow: "hidden", ...style }}
      variants={collapseTransition}
      initial={reduced ? false : "closed"}
      animate={isOpen ? "open" : "closed"}
      {...props}
    >
      {children}
    </motion.div>
  );
}

// Tooltip/popover animation
export interface TooltipProps extends HTMLMotionProps<"div"> {
  isOpen: boolean;
}

export function Tooltip({ isOpen, children, className, style, ...props }: TooltipProps) {
  const reduced = useReducedMotion();

  return (
    <motion.div
      className={className}
      style={style}
      variants={tooltipTransition}
      initial={reduced ? false : "hidden"}
      animate={isOpen ? "visible" : "hidden"}
      {...props}
    >
      {children}
    </motion.div>
  );
}

// Export all variants for advanced usage
export {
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
  springs,
  useReducedMotion,
} from "@/lib/animations";