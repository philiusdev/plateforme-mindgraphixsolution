"use client";

import { useEffect } from "react";

export function useMeta(nom: string, contenu: string) {
  useEffect(() => {
    let meta = document.querySelector<HTMLMetaElement>(`meta[name="${nom}"]`);
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = nom;
      document.head.appendChild(meta);
    }
    const precedent = meta.content;
    meta.content = contenu;
    return () => {
      meta!.content = precedent;
    };
  }, [nom, contenu]);
}