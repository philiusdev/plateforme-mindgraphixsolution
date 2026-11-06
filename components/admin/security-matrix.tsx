"use client";

import { createPortal } from "react-dom";
import { useSyncExternalStore } from "react";

const FLUX = [
  "010101100101101001011010010110100101101001011010",
  "101001011010010110101001011010010101100101101001",
  "011010010110100101011001011010100101101001011010",
  "110100101001011010010110100101011001011010010101",
  "010110100101101001011010100101100101101001011010",
  "101101001011010010101100101101001011010010110100",
  "001011010100101101001011010010101100101101001011",
  "110010101001011010010110100101100101101001011010",
  "010101100101101001011010010110100101101001011010",
  "101001011010010110101001011010010101100101101001",
];

const suivreDisponibiliteDuNavigateur = () => () => {};
const navigateurDisponible = () => typeof document !== "undefined";
const navigateurIndisponible = () => false;

function MatrixBackground() {
  return (
    <div className="security-matrix" aria-hidden="true">
      {FLUX.map((flux, index) => <span key={index}>{flux}</span>)}
    </div>
  );
}

export function SecurityMatrix({ inline = false }: { inline?: boolean } = {}) {
  const navigateurMonte = useSyncExternalStore(
    suivreDisponibiliteDuNavigateur,
    navigateurDisponible,
    navigateurIndisponible,
  );
  const cible = navigateurMonte ? document.querySelector<HTMLElement>("main.auth-shell") : null;

  if (inline) return <MatrixBackground />;
  if (!cible) return null;

  return createPortal(<MatrixBackground />, cible);
}
