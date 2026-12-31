"use client";

import { Variants, Transition } from "motion";

/* ==========================================================================
   MGS Animation System — Spring-based, Meta-grade animations
   ==========================================================================
   Inspired by Claude's fluid, physics-based motion. All animations respect
   prefers-reduced-motion.
   ========================================================================== */

// Spring configurations for different feels
export const springs = {
  // Gentle, responsive - for UI elements (buttons, tabs, hover)
  gentle: { type: "spring", stiffness: 400, damping: 25, mass: 0.8 } as Transition,
  // Smooth, natural - for panels, drawers, modals
  smooth: { type: "spring", stiffness: 300, damping: 30, mass: 1 } as Transition,
  // Snappy, quick - for small elements (badges, icons, toggles)
  snappy: { type: "spring", stiffness: 500, damping: 28, mass: 0.5 } as Transition,
  // Bouncy, playful - for success states, celebrations
  bouncy: { type: "spring", stiffness: 450, damping: 22, mass: 0.9 } as Transition,
  // Slow, deliberate - for page transitions, large panels
  deliberate: { type: "spring", stiffness: 200, damping: 25, mass: 1.5 } as Transition,
} as const;

// Duration-based transitions (fallback for reduced motion)
export const durations = {
  instant: 0,
  fast: 80,
  normal: 150,
  slow: 250,
  slower: 400,
} as const;

// Easing curves
export const easings = {
  easeOut: [0.2, 0.65, 0.3, 1] as const,       // Standard ease-out
  easeInOut: [0.4, 0, 0.2, 1] as const,        // Material-style
  easeOutExpo: [0.16, 1, 0.3, 1] as const,     // Exponential ease-out
  easeInExpo: [0.7, 0, 0.84, 0] as const,      // Exponential ease-in
  sharp: [0.4, 0, 0.6, 1] as const,            // Sharp transitions
} as const;

// Stagger configurations
export const stagger = {
  fast: 0.03,
  normal: 0.05,
  slow: 0.08,
  slower: 0.12,
} as const;

/* ---------------------------------------------------------------------------
   Variants for common patterns
   --------------------------------------------------------------------------- */

// Fade + slide up (entrance)
export const fadeInUp: Variants = {
  hidden: { opacity: 0, y: 16 },
  visible: {
    opacity: 1,
    y: 0,
    transition: springs.smooth,
  },
  exit: {
    opacity: 0,
    y: -12,
    transition: { ...springs.gentle, duration: durations.fast / 1000 },
  },
};

// Fade + slide down (for dropdowns, drawers from top)
export const fadeInDown: Variants = {
  hidden: { opacity: 0, y: -16 },
  visible: {
    opacity: 1,
    y: 0,
    transition: springs.smooth,
  },
  exit: {
    opacity: 0,
    y: 12,
    transition: { ...springs.gentle, duration: durations.fast / 1000 },
  },
};

// Fade + slide right (for drawers from left, sidebar)
export const fadeInRight: Variants = {
  hidden: { opacity: 0, x: -20 },
  visible: {
    opacity: 1,
    x: 0,
    transition: springs.smooth,
  },
  exit: {
    opacity: 0,
    x: -20,
    transition: { ...springs.gentle, duration: durations.fast / 1000 },
  },
};

// Fade + slide left (for drawers from right)
export const fadeInLeft: Variants = {
  hidden: { opacity: 0, x: 20 },
  visible: {
    opacity: 1,
    x: 0,
    transition: springs.smooth,
  },
  exit: {
    opacity: 0,
    x: 20,
    transition: { ...springs.gentle, duration: durations.fast / 1000 },
  },
};

// Scale + fade (for modals, popovers, tooltips)
export const scaleIn: Variants = {
  hidden: { opacity: 0, scale: 0.94 },
  visible: {
    opacity: 1,
    scale: 1,
    transition: springs.snappy,
  },
  exit: {
    opacity: 0,
    scale: 0.96,
    transition: { ...springs.gentle, duration: durations.fast / 1000 },
  },
};

// Pure fade (for overlays, toasts)
export const fade: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: durations.normal / 1000 } },
  exit: { opacity: 0, transition: { duration: durations.fast / 1000 } },
};

// Stagger container for lists
export const staggerContainer: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: stagger.normal,
      delayChildren: 0.05,
    },
  },
  exit: {
    opacity: 0,
    transition: {
      staggerChildren: stagger.fast,
      staggerDirection: -1,
    },
  },
};

// Stagger item (child of staggerContainer)
export const staggerItem: Variants = {
  hidden: { opacity: 0, y: 12 },
  visible: {
    opacity: 1,
    y: 0,
    transition: springs.smooth,
  },
  exit: {
    opacity: 0,
    y: -8,
    transition: { ...springs.gentle, duration: durations.fast / 1000 },
  },
};

// Page transition variants
export const pageTransition: Variants = {
  initial: { opacity: 0, y: 8 },
  animate: {
    opacity: 1,
    y: 0,
    transition: {
      type: "spring",
      stiffness: 250,
      damping: 30,
      mass: 1,
    },
  },
  exit: {
    opacity: 0,
    y: -8,
    transition: { duration: durations.fast / 1000, ease: easings.easeOut },
  },
};

// Tab panel transition
export const tabPanelTransition: Variants = {
  hidden: { opacity: 0, y: 8, filter: "blur(4px)" },
  visible: {
    opacity: 1,
    y: 0,
    filter: "blur(0px)",
    transition: {
      type: "spring",
      stiffness: 350,
      damping: 30,
      mass: 0.8,
    },
  },
  exit: {
    opacity: 0,
    y: -8,
    filter: "blur(4px)",
    transition: { duration: durations.fast / 1000 },
  },
};

// Toast notification
export const toastTransition: Variants = {
  hidden: { opacity: 0, x: 40, scale: 0.95 },
  visible: {
    opacity: 1,
    x: 0,
    scale: 1,
    transition: springs.bouncy,
  },
  exit: {
    opacity: 0,
    x: 40,
    scale: 0.95,
    transition: { ...springs.gentle, duration: durations.fast / 1000 },
  },
};

// Badge/pill count animation
export const countTransition: Variants = {
  hidden: { opacity: 0, scale: 0.5 },
  visible: {
    opacity: 1,
    scale: 1,
    transition: springs.bouncy,
  },
};

// Skeleton shimmer
export const shimmerTransition: Variants = {
  hidden: { backgroundPosition: "200% 0" },
  visible: {
    backgroundPosition: "-200% 0",
    transition: {
      duration: 1.5,
      repeat: Infinity,
      ease: "linear",
    },
  },
};

// Loading spinner
export const spinnerTransition: Variants = {
  animate: {
    rotate: 360,
    transition: { duration: 1, repeat: Infinity, ease: "linear" },
  },
};

// Button press/tap feedback
export const tapTransition: Variants = {
  tap: { scale: 0.97, transition: { ...springs.snappy, duration: 0.08 } },
  hover: { scale: 1.01, transition: springs.gentle },
};

// Focus ring animation
export const focusRing: Variants = {
  initial: { scale: 1, boxShadow: "0 0 0 0 transparent" },
  focus: {
    scale: 1,
    boxShadow: "0 0 0 3px var(--console-focus-glow)",
    transition: { ...springs.gentle, duration: 0.15 },
  },
};

// Accordion/collapse height animation
export const collapseTransition: Variants = {
  closed: { height: 0, opacity: 0, overflow: "hidden" },
  open: {
    height: "auto",
    opacity: 1,
    overflow: "visible",
    transition: springs.smooth,
  },
};

// Tooltip/popover
export const tooltipTransition: Variants = {
  hidden: { opacity: 0, scale: 0.9, y: 8 },
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: springs.snappy,
  },
};

/* ---------------------------------------------------------------------------
   Utility functions
   --------------------------------------------------------------------------- */

// Check if user prefers reduced motion (client-side)
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Get transition respecting reduced motion
export function getTransition(spring: Transition, fallbackDuration = durations.normal): Transition {
  if (prefersReducedMotion()) {
    return { duration: 0.001 };
  }
  return spring;
}

// Create staggered delay for index
export function staggerDelay(index: number, baseDelay = 0, step = stagger.normal): number {
  return baseDelay + index * step;
}

// Spring config for custom values
export function createSpring(
  stiffness: number,
  damping: number,
  mass = 1
): Transition {
  return { type: "spring", stiffness, damping, mass };
}

/* ---------------------------------------------------------------------------
   Hook for reduced motion
   --------------------------------------------------------------------------- */

import { useSyncExternalStore, useEffect } from "react";

function getReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function subscribe(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  mediaQuery.addEventListener("change", callback);
  return () => mediaQuery.removeEventListener("change", callback);
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, getReducedMotion, getReducedMotion);
}

/* ---------------------------------------------------------------------------
   Motion value helpers (for advanced use)
   --------------------------------------------------------------------------- */

import { useMotionValue, useSpring, useTransform } from "motion/react";

// Hook for spring-based value following another value
export function useSpringValue(source: number, config = springs.smooth) {
  const value = useMotionValue(source);
  const sprung = useSpring(value, config);
  return sprung;
}

// Hook for transform output based on input range
export function useMotionTransform(
  input: number,
  inputRange: number[],
  outputRange: number[]
) {
  const value = useMotionValue(input);
  return useTransform(value, inputRange, outputRange);
}

export function useMotionTransformString(
  input: number,
  inputRange: number[],
  outputRange: string[]
) {
  const value = useMotionValue(input);
  return useTransform(value, inputRange, outputRange);
}

/* ---------------------------------------------------------------------------
   Presets for common components
   --------------------------------------------------------------------------- */

export const componentAnimations = {
  // Panel/Card entrance
  panel: {
    hidden: { opacity: 0, y: 16 },
    visible: { opacity: 1, y: 0, transition: springs.smooth },
  } as Variants,

  // KPI card entrance with stagger
  kpiCard: {
    hidden: { opacity: 0, y: 20, scale: 0.98 },
    visible: { opacity: 1, y: 0, scale: 1, transition: springs.smooth },
  } as Variants,

  // Table row entrance
  tableRow: {
    hidden: { opacity: 0, x: -16 },
    visible: { opacity: 1, x: 0, transition: springs.gentle },
  } as Variants,

  // Sidebar navigation item
  navItem: {
    hidden: { opacity: 0, x: -12 },
    visible: { opacity: 1, x: 0, transition: springs.gentle },
  } as Variants,

  // Command palette
  commandPalette: {
    hidden: { opacity: 0, scale: 0.96, y: 8 },
    visible: { opacity: 1, scale: 1, y: 0, transition: springs.snappy },
  } as Variants,

  // Notification drawer
  notificationDrawer: {
    hidden: { opacity: 0, x: 24 },
    visible: { opacity: 1, x: 0, transition: springs.smooth },
  } as Variants,

  // User menu dropdown
  userMenu: {
    hidden: { opacity: 0, y: -8, scale: 0.98 },
    visible: { opacity: 1, y: 0, scale: 1, transition: springs.snappy },
  } as Variants,

  // Search results
  searchResult: {
    hidden: { opacity: 0, y: 8 },
    visible: { opacity: 1, y: 0, transition: springs.gentle },
  } as Variants,
} as const;