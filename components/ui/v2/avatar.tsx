"use client";

import Image from "next/image";
import type { ReactElement } from "react";

import "./tokens.css";
import "./avatar.css";
import { initiales } from "@/lib/agency-shared-contract";

export type AvatarTaille = "small" | "default" | "large" | "xlarge";

interface AvatarProps {
  /** Nom pour générer les initiales */
  nom?: string | null;
  /** Image de l'avatar */
  src?: string | null;
  /** Texte alternatif pour l'image */
  alt?: string;
  /** Taille de l'avatar */
  taille?: AvatarTaille;
  /** Forme */
  forme?: "cercle" | "carre";
  /** Classes CSS additionnelles */
  className?: string;
}

/**
 * Avatar — cercle avec initiales ou image.
 *
 * Tailles : small (28px), default (40px), large (48px), xlarge (64px)
 * Génère automatiquement les initiales depuis le nom.
 * Fallback : image → initiales → "?".
 */
export function Avatar({ nom, src, alt, taille = "default", forme = "cercle", className }: AvatarProps): ReactElement {
  const classes = [
    "ui-avatar",
    `ui-avatar--${taille}`,
    forme === "carre" ? "ui-avatar--carre" : null,
    className,
  ].filter(Boolean).join(" ");

  const aImage = Boolean(src);
  const texteFallback = nom ? initiales(nom) : "?";

  return (
    <div className={classes} role="img" aria-label={nom ? `Avatar de ${nom}` : "Avatar"}>
      {aImage && src ? (
        <Image src={src} alt={alt ?? nom ?? "Avatar"} className="ui-avatar-image" fill sizes="40px" />
      ) : (
        <span className="ui-avatar-initiales" aria-hidden="true">{texteFallback}</span>
      )}
    </div>
  );
}

/** Groupe d'avatars empilés (chevauchants) */
export function GroupeAvatars({
  avatars,
  max = 5,
  taille = "default",
  className,
}: {
  avatars: Array<{ nom?: string | null; src?: string | null }>;
  max?: number;
  taille?: AvatarTaille;
  className?: string;
}): ReactElement {
  const visibles = avatars.slice(0, max);
  const restants = avatars.length - max;

  return (
    <div className={`ui-groupe-avatars ${className ?? ""}`} role="group" aria-label={`${avatars.length} personnes`}>
      {visibles.map((avatar, index) => (
        <Avatar
          key={index}
          nom={avatar.nom}
          src={avatar.src}
          taille={taille}
          className="ui-groupe-avatars-item"
        />
      ))}
      {restants > 0 && (
        <div className={`ui-avatar ui-avatar--${taille} ui-groupe-avatars-plus`} aria-label={`${restants} autres personnes`}>
          <span className="ui-avatar-initiales">+{restants}</span>
        </div>
      )}
    </div>
  );
}