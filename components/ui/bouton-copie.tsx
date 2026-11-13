"use client";

import { useState, type ReactElement } from "react";

import { useToast } from "./toast-provider";

export function BoutonCopie({ texte, libelle = "Copier" }: { texte: string; libelle?: string }): ReactElement {
  const [copie, setCopie] = useState(false);
  const { toast } = useToast();

  async function copier() {
    if (!navigator.clipboard?.writeText) {
      toast("La copie n’est pas disponible dans ce navigateur.", "rouge");
      return;
    }

    try {
      await navigator.clipboard.writeText(texte);
      setCopie(true);
      window.setTimeout(() => setCopie(false), 1500);
    } catch {
      toast("La copie a échoué. Vérifiez les permissions du navigateur.", "rouge");
    }
  }

  return (
    <button
      type="button"
      className="button-secondary ui-bouton-copie"
      onClick={() => void copier()}>
      <span aria-live="polite">{copie ? "Copié" : libelle}</span>
    </button>
  );
}