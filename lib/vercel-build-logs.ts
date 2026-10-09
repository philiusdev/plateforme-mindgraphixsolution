/**
 * Normalise les evenements Vercel avant leur affichage dans la console.
 *
 * Les logs de build sont du contenu externe et peuvent contenir des credentials
 * imprimees par le projet. Cette couche ne garantit pas leur absence, mais
 * limite le volume et masque les motifs sensibles reconnus avant transmission.
 */

import { masquerSecrets } from "./github-source-safety.ts";

const LIGNES_MAX = 50;
const CARACTERES_PAR_LIGNE_MAX = 4_000;

export type LigneLogBuild = {
  type: string;
  created_at: number | null;
  text: string | null;
};

type EvenementBuild = {
  created?: unknown;
  type?: unknown;
  payload?: { text?: unknown; date?: unknown } | null;
};

function texteJournal(valeur: unknown): string | null {
  if (typeof valeur !== "string") return null;
  return masquerSecrets(valeur)
    .contenu
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [SECRET MASQUE]")
    .slice(0, CARACTERES_PAR_LIGNE_MAX);
}

export function normaliserEvenementsBuild(valeur: unknown): LigneLogBuild[] | null {
  if (!Array.isArray(valeur)) return null;

  return (valeur as EvenementBuild[]).slice(0, LIGNES_MAX).flatMap((evenement) => {
    if (!evenement || typeof evenement !== "object") return [];
    const createdAt = typeof evenement.payload?.date === "number"
      ? evenement.payload.date
      : typeof evenement.created === "number" ? evenement.created : null;
    return [{
      type: typeof evenement.type === "string" ? evenement.type.slice(0, 40) : "event",
      created_at: createdAt !== null && Number.isFinite(createdAt) ? createdAt : null,
      text: texteJournal(evenement.payload?.text),
    }];
  });
}
