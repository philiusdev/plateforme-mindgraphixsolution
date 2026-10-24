"use client";

import type { ReactElement } from "react";

export function Avatar({ nom, src, taille = 32 }: { nom: string; src?: string; taille?: number }) {
  const initiales = nom
    .split(/\s+/)
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={nom}
        width={taille}
        height={taille}
        style={{ width: taille, height: taille, borderRadius: "50%", objectFit: "cover" }}
      />
    );
  }
  return (
    <span
      aria-label={nom}
      style={{
        width: taille,
        height: taille,
        borderRadius: "50%",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        background: "var(--primary)",
        color: "var(--primary-ink)",
        fontSize: taille * 0.4,
        fontWeight: 600,
      }}>
      {initiales}
    </span>
  );
}