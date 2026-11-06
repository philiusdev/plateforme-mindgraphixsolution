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
      <svg className="security-circuit-lines" viewBox="0 0 1440 900" preserveAspectRatio="none">
        <path className="security-circuit-base" d="M0 332H205L270 397H535L585 447H855L905 397H1170L1235 332H1440" />
        <path className="security-circuit-base" d="M0 568H205L270 503H535L585 453H855L905 503H1170L1235 568H1440" />
        <path className="security-circuit-branch" d="M0 250H154L225 321M1440 650H1286L1215 579M0 650H154L225 579M1440 250H1286L1215 321" />
        <path className="security-circuit-pulse" d="M0 332H205L270 397H535L585 447H855L905 397H1170L1235 332H1440" />
        <path className="security-circuit-pulse security-circuit-pulse--reverse" d="M0 568H205L270 503H535L585 453H855L905 503H1170L1235 568H1440" />
      </svg>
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
