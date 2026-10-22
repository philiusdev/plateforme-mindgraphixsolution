/**
 * Compatibilite des imports historiques des niveaux d'administration.
 *
 * La definition canonique des roles et de leurs rangs vit avec la matrice de
 * permissions pour que navigation et API partagent la meme source.
 */
export {
  estNiveauAdministration,
  niveauAtteint,
  NIVEAUX_ADMINISTRATION,
  RANG_DES_NIVEAUX,
  roleAutoriseNiveau,
  type NiveauAdministration,
} from "./permissions-administration.ts";
