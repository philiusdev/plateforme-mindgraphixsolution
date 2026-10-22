import {
  estNiveauAdministration,
  type NiveauAdministration,
} from "./niveaux-administration.ts";

/** Roles ecrits par le schema courant du registre. */
export const ROLES_REGISTRE_DISPONIBLES = [
  "owner",
  "administrator",
  "support",
  "developer",
  "accounting",
  "read_only",
] as const satisfies readonly NiveauAdministration[];

const ROLES_HISTORIQUES: Record<string, NiveauAdministration> = {
  superadmin: "owner",
  admin: "administrator",
  lecture: "read_only",
};

const ROLES_VERS_REGISTRE: Record<NiveauAdministration, string> = {
  owner: "owner",
  administrator: "administrator",
  support: "support",
  developer: "developer",
  accounting: "accounting",
  read_only: "read_only",
};

/** Traduit les roles historiques du registre sans attribuer de droit par defaut. */
export function roleDepuisRegistre(valeur: unknown): NiveauAdministration | null {
  if (estNiveauAdministration(valeur)) return valeur;
  if (typeof valeur !== "string") return null;
  return ROLES_HISTORIQUES[valeur] ?? null;
}

/** Traduit le role fonctionnel vers sa valeur stockee dans le registre. */
export function roleVersRegistre(role: NiveauAdministration): string {
  return ROLES_VERS_REGISTRE[role];
}
