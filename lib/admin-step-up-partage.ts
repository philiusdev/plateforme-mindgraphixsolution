/**
 * Contrat commun de la confirmation recente, lisible par le serveur et le
 * navigateur.
 *
 * `admin-step-up.ts` signe et verifie le cookie avec `node:crypto` ; il ne peut
 * donc pas etre importe dans un composant client. Ce module ne contient que les
 * deux chaines que les deux cotes doivent connaitre : la route les renvoie, le
 * navigateur les reconnait pour ouvrir la demande de code et rejouer la
 * requete. Une seule definition, deux executions.
 */

export const MESSAGE_REAUTHENTIFICATION_REQUISE =
  "Cette action est sensible. Confirmez votre identité avec le code reçu par e-mail, puis votre code personnel de 8 caractères ou le code maître du propriétaire Philippe.";

export const CODE_REAUTHENTIFICATION_REQUISE = "AUTH_RECENTE_REQUISE";
export const CODE_PHRASE_SECURITE_REQUISE = "PHRASE_SECURITE_REQUISE";
export const CODE_PHRASE_SECURITE_A_CONFIGURER = "PHRASE_SECURITE_A_CONFIGURER";
export const CODE_PHRASE_SECURITE_INCORRECTE = "PHRASE_SECURITE_INCORRECTE";
