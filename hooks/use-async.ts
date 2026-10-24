"use client";

import { useCallback, useState } from "react";

export function useAsync<T>(fn: () => Promise<T>) {
  const [chargement, setChargement] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [donnees, setDonnees] = useState<T | null>(null);
  const executer = useCallback(async () => {
    setChargement(true);
    setErreur(null);
    try {
      const r = await fn();
      setDonnees(r);
      return r;
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur");
      throw e;
    } finally {
      setChargement(false);
    }
  }, [fn]);
  return { chargement, erreur, donnees, executer };
}