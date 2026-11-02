import {
  cheminSensible,
  cheminValide,
  masquerSecrets,
} from "../lib/github-source-safety.ts";

export const FICHIERS_COMMIT_MAX = 5;
export const TAILLE_COMMIT_TOTAL_MAX = 512 * 1024;
const TAILLE_FICHIER_COMMIT_MAX = 512 * 1024;

export type FichierCommit = {
  path: string;
  content: string;
  sha: string | null;
};

export type ResultatValidationCommit =
  | { valid: true; totalBytes: number }
  | { valid: false; status: 400 | 403 | 422; message: string };

export function verifierFichiersCommit(files: FichierCommit[]): ResultatValidationCommit {
  if (!files.length || files.length > FICHIERS_COMMIT_MAX) {
    return { valid: false, status: 400, message: "Le commit groupé accepte de un à cinq fichiers." };
  }

  const paths = new Set<string>();
  let totalBytes = 0;
  for (const file of files) {
    if (file.sha !== null && !/^[a-f0-9]{40}$/i.test(file.sha)) {
      return { valid: false, status: 400, message: "Un fichier n’a pas de version Git vérifiable." };
    }
    if (!cheminValide(file.path)) {
      return { valid: false, status: 400, message: "Un chemin de fichier est invalide." };
    }
    if (cheminSensible(file.path)) {
      return { valid: false, status: 403, message: "Les fichiers sensibles ne peuvent pas être enregistrés depuis cet éditeur." };
    }
    if (paths.has(file.path)) {
      return { valid: false, status: 400, message: "Le lot contient plusieurs fois le même chemin." };
    }
    paths.add(file.path);

    const taille = Buffer.byteLength(file.content, "utf8");
    totalBytes += taille;
    if (
      taille > TAILLE_FICHIER_COMMIT_MAX ||
      totalBytes > TAILLE_COMMIT_TOTAL_MAX ||
      file.content.includes("\0") ||
      masquerSecrets(file.content).masquages > 0
    ) {
      return {
        valid: false,
        status: 422,
        message: "Le lot dépasse 512 Kio ou contient un fichier binaire ou un secret probable.",
      };
    }
  }

  for (const path of paths) {
    const segments = path.split("/");
    for (let index = 1; index < segments.length; index += 1) {
      if (paths.has(segments.slice(0, index).join("/"))) {
        return { valid: false, status: 400, message: "Un chemin de fichier entre en conflit avec un dossier du lot." };
      }
    }
  }
  return { valid: true, totalBytes };
}

export function creerEntreesArbreCommit(files: FichierCommit[]) {
  return files.map(({ path, content }) => ({
    path,
    mode: "100644" as const,
    type: "blob" as const,
    content,
  }));
}
