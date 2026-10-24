"use client";

import { useEffect, type RefObject } from "react";

export function usePiegeFocus(ref: RefObject<HTMLElement | null>, actif: boolean) {
  useEffect(() => {
    if (!actif || !ref.current) return;
    const el = ref.current;
    const focusables = el.querySelectorAll<HTMLElement>(
      'a, button, input, textarea, select, [tabindex]:not([tabindex="-1"])',
    );
    const premier = focusables[0];
    const dernier = focusables[focusables.length - 1];
    premier?.focus();
    function surTouche(e: KeyboardEvent) {
      if (e.key !== "Tab") return;
      if (e.shiftKey) {
        if (document.activeElement === premier) {
          e.preventDefault();
          dernier?.focus();
        }
      } else {
        if (document.activeElement === dernier) {
          e.preventDefault();
          premier?.focus();
        }
      }
    }
    el.addEventListener("keydown", surTouche);
    return () => el.removeEventListener("keydown", surTouche);
  }, [ref, actif]);
}