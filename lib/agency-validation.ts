import { z } from "zod";

import {
  STATUTS_DEMANDE,
  STATUTS_TERMINAUX_DEMANDE,
  TYPES_ACTEUR,
  TYPES_EVENEMENT,
  type CodeStatutDemande,
  type CodeTypeActeur,
  type CodeTypeEvenement,
} from "@/lib/agency-shared-contract";

/**
 * Validation des entrees des demandes de prestation, cote boutique comme cote
 * agence.
 *
 * Regle tenue ici : rien de ce qui vient d'un client n'atteint la base sans
 * avoir ete nettoye puis borne. Le nettoyage retire les caracteres de controle
 * invisibles, le bornage empeche une chaine enorme, et les balises sont
 * refusees : le suivi d'une demande est relu dans plusieurs tableaux de bord,
 * dont aucun n'a besoin de recevoir du code.
 *
 * `z.object` retire les cles inconnues. C'est ce qui rend le `PATCH` de
 * l'agence sur : un corps qui contient `status` ou `is_paid` a cote de
 * `action` voit ces champs ignores, jamais appliques.
 */

/* ========================================================================= *
 * Le vocabulaire n'est pas ecrit ici.
 *
 * Les statuts, la nature des evenements et leurs acteurs sont dans le contrat
 * partage, qui en est le seul redacteur : les reexports ci-dessous gardent les
 * noms utilises par le reste du module, mais ils ne peuvent plus diverger de
 * ceux que Presentent l'API et les sites clients. Une liste recopiee ici
 * finirait un jour par accepter un statut que la base refuse, ou par refuser un
 * statut qu'elle accepte — et l'erreur n'apparaitrait qu'en production.
 * ========================================================================= */

/** Statuts d'avancement, dans l'ordre du vocabulaire de la table. */
export const STATUTS = STATUTS_DEMANDE;

export type Statut = CodeStatutDemande;

/** Les trois etats terminaux : une demande close ne revient pas en file. */
export const STATUTS_TERMINAUX = STATUTS_TERMINAUX_DEMANDE;

/** Nature des evenements de suivi, vocabulaire ferme de la table. */
export type TypeEvenement = CodeTypeEvenement;

/** Acteurs d'un evenement de suivi. */
export type TypeActeur = CodeTypeActeur;

export { TYPES_ACTEUR, TYPES_EVENEMENT };

/**
 * Champ texte nettoye puis borne.
 *
 * L'ordre compte : le nettoyage d'abord, les longueurs ensuite. Mesurer une
 * chaine pleine de caractere de controle avant de les avoir retires donnerait
 * une longueur qui ne correspond plus a ce qui sera enregistre.
 *
 * `multiligne` conserve les retours a la ligne (description d'une demande) et
 * ne corrige que les espaces de remplissage ; sinon tout est mis sur une ligne,
 * ce qui evite qu'un sujet presente dix lignes dans un tableau de bord.
 */
export function texteSaisi(
  longueurMin: number,
  longueurMax: number,
  libelle: string,
  multiligne = false,
) {
  return z
    .string({ error: `${libelle} est obligatoire.` })
    .transform((valeur) => {
      const sansControle = valeur.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
      if (multiligne) {
        return sansControle
          .replace(/[^\S\r\n]+/g, " ")
          .replace(/[ \t]*\r?\n[ \t]*/g, "\n")
          .replace(/\n{3,}/g, "\n\n")
          .trim();
      }
      return sansControle.replace(/\s+/g, " ").trim();
    })
    .pipe(
      z
        .string()
        .min(longueurMin, `${libelle} : ${longueurMin} caractères minimum.`)
        .max(longueurMax, `${libelle} : ${longueurMax} caractères au maximum.`)
        .refine(
          (valeur) => !/<[a-zA-Z!/?]/.test(valeur),
          `${libelle} : les balises ne sont pas acceptées.`,
        ),
    );
}

/**
 * Normalise un telephone burkinabe en `+226 XX XX XX XX`.
 *
 * Le Burkina Faso numrote en huit chiffres, a commencer par 2 (fixe) ou 5, 6
 * et 7 (mobile). L'indicatif est facultatif a la saisie, national avec ou
 * sans zero initial ; c'est la forme normalisee qui est stockee, pour qu'une
 * meme demande ne se presente pas de six facons dans l'historique.
 *
 * Renvoie `null` si le numero n'est pas burkinabe : on prefere refuser une
 * saisie plutot que d'enregistrer un numero qu'on ne saura pas relire.
 */
export function normaliserTelephoneBurkinabe(valeur: string): string | null {
  if (!/^[+\d][\d\s.-]{7,23}$/.test(valeur)) return null;
  let chiffres = valeur.replace(/\D/g, "");
  if (chiffres.startsWith("00226")) chiffres = chiffres.slice(5);
  else if (chiffres.length === 11 && chiffres.startsWith("226")) chiffres = chiffres.slice(3);
  else if (chiffres.length === 9 && chiffres.startsWith("0")) chiffres = chiffres.slice(1);
  if (!/^[2567]\d{7}$/.test(chiffres)) return null;
  return `+226 ${chiffres.slice(0, 2)} ${chiffres.slice(2, 4)} ${chiffres.slice(4, 6)} ${chiffres.slice(6, 8)}`;
}

const telephone = z
  .string({ error: "Numéro de téléphone invalide." })
  .trim()
  .max(24, "Numéro de téléphone trop long.")
  .transform(normaliserTelephoneBurkinabe)
  .refine(
    (valeur): valeur is string => valeur !== null,
    "Numéro invalide : utilisez le format +226 55 12 34 56.",
  );

/** Demande soumise par le client d'une boutique. */
export const schemaDemande = z.object({
  service_id: z
    .string({ error: "Choisissez une prestation." })
    .uuid("Prestation inconnue."),
  requester_name: texteSaisi(2, 120, "Le nom"),
  requester_email: z
    .string({ error: "L’adresse email est obligatoire." })
    .trim()
    .toLowerCase()
    .max(254, "Adresse email trop longue.")
    .email("Adresse email invalide."),
  requester_phone: telephone.optional(),
  subject: texteSaisi(3, 160, "L'objet"),
  description: texteSaisi(10, 4000, "La description", true),
});

export type Demande = z.infer<typeof schemaDemande>;

const montantCents = z.coerce
  .number({ error: "Le montant doit être un nombre entier de centimes." })
  .int("Le montant doit être un nombre entier de centimes.")
  .min(0, "Le montant ne peut pas être négatif.")
  .max(100_000_000, "Montant trop élevé.");

const echeance = z
  .string({ error: "Date d’échéance invalide." })
  .datetime("Date d'échéance invalide.")
  .refine(
    (valeur) => Date.parse(valeur) > Date.now(),
    "L’échéance doit être postérieure à maintenant.",
  );

const listeIds = z
  .array(z.string().uuid("Identifiant de demande invalide."), {
    error: "Liste de demandes invalide.",
  })
  .min(1, "Indiquez au moins une demande.")
  .max(50, "50 demandes au maximum par appel.");

/**
 * Corps d'une action d'agent, sans la liste des demandes concernees.
 *
 * Le nom de l'action est la seule chose qui pilote la transition ; tout le
 * reste est la precision de l'action. Aucun champ d'etat n'est accepte ici :
 * ni `status`, ni `is_paid`, ni `paid_at`. Ce sont les consequences des
 * regles de transition, jamais une saisie libre.
 */
const corpsChiffrer = {
  action: z.literal("chiffrer"),
  montant_cents: montantCents,
  echeance: echeance.optional(),
} as const;

const corpsAccepter = { action: z.literal("accepter") } as const;

const corpsMettreEnCours = { action: z.literal("mettre_en_cours") } as const;

const corpsRefuser = {
  action: z.literal("refuser"),
  motif: texteSaisi(3, 280, "Le motif du refus"),
} as const;

const corpsLivrer = { action: z.literal("livrer") } as const;

const corpsAnnuler = {
  action: z.literal("annuler"),
  motif: texteSaisi(3, 280, "Le motif de l'annulation").optional(),
} as const;

const corpsMarquerPayee = { action: z.literal("marquer_payee") } as const;

const corpsNote = {
  action: z.literal("note"),
  texte: texteSaisi(3, 280, "La note"),
} as const;

/** Action d'agent seule, telle qu'envoyee sur une demande identifiee. */
export const schemaAction = z.discriminatedUnion(
  "action",
  [
    z.object(corpsChiffrer),
    z.object(corpsAccepter),
    z.object(corpsMettreEnCours),
    z.object(corpsRefuser),
    z.object(corpsLivrer),
    z.object(corpsAnnuler),
    z.object(corpsMarquerPayee),
    z.object(corpsNote),
  ],
  { error: "Action inconnue." },
);

/**
 * Meme action, accompagnee de la liste des demandes visees.
 *
 * `ids` est facultif ici parce que les deux routes d'agent servent le meme
 * schema : la route sur un identifiant impose l'identifiant de l'URL, la route
 * de collection l'exige dans le corps. Sans cela, chaque action serait
 * decrite deux fois, et les deux descriptions divergeraient.
 */
export const schemaActions = z.discriminatedUnion(
  "action",
  [
    z.object({ ...corpsChiffrer, ids: listeIds.optional() }),
    z.object({ ...corpsAccepter, ids: listeIds.optional() }),
    z.object({ ...corpsMettreEnCours, ids: listeIds.optional() }),
    z.object({ ...corpsRefuser, ids: listeIds.optional() }),
    z.object({ ...corpsLivrer, ids: listeIds.optional() }),
    z.object({ ...corpsAnnuler, ids: listeIds.optional() }),
    z.object({ ...corpsMarquerPayee, ids: listeIds.optional() }),
    z.object({ ...corpsNote, ids: listeIds.optional() }),
  ],
  { error: "Action inconnue." },
);

export type ActionCharge = z.infer<typeof schemaAction>;
export type Action = ActionCharge["action"];

/**
 * Reponse d'un client a une demande : il accepte le devis, ou il le refuse.
 *
 * Ce n'est **pas** `schemaAction`, et la difference n'est pas de forme :
 *
 *  - le client ne nomme pas d'action. Il ne dit pas « accepter », il appuie sur
 *    un bouton dont le libelle est deja « Accepter le devis ». Envoyer
 *    `action: "chiffrer"` depuis une boutique aurait ouvert le metier d'agent a
 *    la cle du site, ce que la table des routes interdit par ailleurs ;
 *  - le client ne choisit pas son etat de depart, n'envoie aucun montant et
 *    aucune echeance. Il ne peut donc pas faire ce que fait un agent ;
 *  - le motif est facultatif des l'acceptation et demande des lors du refus :
 *    accepter un devis sans avoir rien a ajouter est le cas ordinaire, et un
 *    refus sans motif ne se comprend pas.
 *
 * `motif` est nettoye et borne par `texteSaisi` comme tous les autres textes
 * saisis : c'est ce qui sera affiche dans le suivi, devant l'agent.
 */
export const schemaReponseClient = z
  .object({
    reponse: z.enum(["accepte", "refuse"], { error: "Réponse inconnue." }),
    motif: texteSaisi(3, 280, "Le motif").optional(),
  })
  .refine(
    (saisie) => saisie.reponse !== "refuse" || Boolean(saisie.motif),
    "Dites-nous pourquoi vous refusez : l’agence en a besoin pour vous répondre.",
  );

export type ReponseClientSaisie = z.infer<typeof schemaReponseClient>;

/** Filtres de la liste cote agence. */
export const schemaFiltres = z.object({
  statut: z.enum(STATUTS, { error: "Statut inconnu." }).optional(),
  tenant: z
    .string({ error: "Espace inconnu." })
    .uuid("Espace inconnu.")
    .optional(),
  page: z.coerce
    .number({ error: "Page invalide." })
    .int("Page invalide.")
    .min(1, "Page invalide.")
    .max(10_000, "Page invalide.")
    .default(1),
  taille: z.coerce
    .number({ error: "Taille de page invalide." })
    .int("Taille de page invalide.")
    .min(1, "Taille de page invalide.")
    .max(100, "100 demandes au maximum par page.")
    .default(20),
});

export type Filtres = z.infer<typeof schemaFiltres>;

/**
 * Actions d'une demande qui engagent un montant.
 *
 * `chiffrer` fixe le prix, `accepter` engage le client sur ce prix, et
 * `marquer_payee` atteste d'un encaissement. Les autres transitions changent
 * l'avancement du dossier, pas l'argent : les soumettre au meme code
 * ralentirait le suivi sans rien proteger de plus.
 */
export const ACTIONS_ENGAGEANT_UN_MONTANT = ["chiffrer", "accepter", "marquer_payee"] as const;

export function actionEngageUnMontant(action: string): boolean {
  return (ACTIONS_ENGAGEANT_UN_MONTANT as readonly string[]).includes(action);
}

/**
 * Premier message d'erreur, en francais.
 *
 * Tous nos schemas portent leurs messages ; le repli couvre le cas d'une
 * contrainte ajoutee plus tard sans message, pour qu'aucun texte anglais ne
 * parte vers un client.
 */
export function premierMessage(erreur: z.ZodError, repli: string): string {
  return erreur.issues[0]?.message ?? repli;
}

/** Champs en erreur, pour que le formulaire surligne ce qui doit l'etre. */
export function champsEnErreur(erreur: z.ZodError): string[] {
  const champs = erreur.issues.map((issue) => issue.path.join(".")).filter(Boolean);
  return [...new Set(champs)];
}
