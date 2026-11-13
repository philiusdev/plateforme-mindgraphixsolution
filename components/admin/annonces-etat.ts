import type { Announcement } from "./contrat";

type StatutAnnonce = {
  libelle: "À vérifier" | "Programmée" | "Terminée" | "En cours";
  ton: "vert" | "orange" | "neutre";
  enCours: boolean;
};

export function statutAnnonce(
  annonce: Pick<Announcement, "starts_at" | "ends_at">,
  maintenant: number,
): StatutAnnonce {
  const debut = Date.parse(annonce.starts_at);
  const fin = annonce.ends_at === null ? null : Date.parse(annonce.ends_at);

  if (!Number.isFinite(debut) || (fin !== null && !Number.isFinite(fin))) {
    return { libelle: "À vérifier", ton: "neutre", enCours: false };
  }
  if (debut > maintenant) return { libelle: "Programmée", ton: "orange", enCours: false };
  if (fin !== null && fin < maintenant) return { libelle: "Terminée", ton: "neutre", enCours: false };
  return { libelle: "En cours", ton: "vert", enCours: true };
}
