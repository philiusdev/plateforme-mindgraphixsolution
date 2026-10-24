"use client";

import { useEffect, useState } from "react";

export function useFetch<T>(url: string, options?: RequestInit) {
  const [donnees, setDonnees] = useState<T | null>(null);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  useEffect(() => {
    const controleur = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setChargement(true);
    fetch(url, { ...options, signal: controleur.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d) => setDonnees(d as T))
      .catch((e) => {
        if (e?.name !== "AbortError") setErreur(e?.message ?? "Erreur");
      })
      .finally(() => setChargement(false));
    return () => controleur.abort();
  }, [url, options]);
  return { donnees, chargement, erreur };
}