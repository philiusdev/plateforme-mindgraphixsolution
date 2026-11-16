import { z } from "zod";

/**
 * Lecture du journal d'administration : bornes, schema des filtres et
 * detection de secrets techniques dans la reponse.
 *
 * Pourquoi un module pur, sans `next/server` ni Supabase : les tests node
 * (`tests/admin-journal-lecture.test.mjs`) doivent prouver le comportement
 * des filtres et de la detection de fuites sans monter de serveur. La route
 * (`app/api/admin/journal/route.ts`) ne fait plus que composer ces pieces.
 *
 * ---------------------------------------------------------------------------
 * LE CONTRAT DE PAGINATION EST NUMEROTE, PAS KEYSET
 * ---------------------------------------------------------------------------
 * Le composant affiche « page N sur M », des boutons numerotes et un total.
 * Un keyset (curseur `at,id`) n'a pas de numero de page stable ni de total :
 * il faudrait changer le contrat consomme par le composant (parametre
 * `curseur` a la place de `page`), supprimer `pages` et `total`, et refaire
 * l'interface. Ce changement vaut d'etre fait si le journal devient
 * inabordable en offset ; il ne l'est pas a ce jour, parce que le journal
 * se parcourt par periodes. Keyset est donc REPORTE, pas oublie ; la borne
 * `PAGE_MAX_JOURNAL` est ce qui rend l'offset maitrise entre-temps.
 * ---------------------------------------------------------------------------
 */

/**
 * Borne haute absolue des pages.
 *
 * Au-dela de 1 000 pages, la requete `offset` parcourt un index pour rien
 * et l'ecran montre un total que `count: "planned"` n'a jamais compte. Une
 * page demandee au-dela est refusee (400), jamais silencieusement plafonnee.
 */
export const PAGE_MAX_JOURNAL = 1_000;
export const TAILLE_PAGE_MAX = 100;
export const TAILLE_PAGE_PAR_DEFAUT = 20;
export const FILTRE_MAX = 120;

/**
 * Une date `AAAA-MM-JJ` qui existe vraiment.
 *
 * La regex seule laisse passer le 2026-02-31, que Postgres renverrait donc
 * comme le 3 mars : l'operateur croirait filtrer sur une periode qui n'a
 * jamais eu lieu. Le aller-retour par Date.UTC est le seul test fiable sans
 * dependance de calendrier.
 */
export function dateIsoStricte(valeur: string): boolean {
  const correspondance = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valeur);
  if (!correspondance) return false;
  const annee = Number(correspondance[1]);
  const mois = Number(correspondance[2]);
  const jour = Number(correspondance[3]);
  if (mois < 1 || mois > 12 || jour < 1 || jour > 31) return false;
  const date = new Date(Date.UTC(annee, mois - 1, jour));
  return (
    date.getUTCFullYear() === annee &&
    date.getUTCMonth() === mois - 1 &&
    date.getUTCDate() === jour
  );
}

/** Le lendemain d'une date, en `AAAA-MM-JJ`, en UTC et sans locale. */
export function lendemainDe(date: string): string {
  const jour = new Date(`${date}T00:00:00.000Z`);
  jour.setUTCDate(jour.getUTCDate() + 1);
  return jour.toISOString().slice(0, 10);
}

/** Borne basse exclusive d'une journee, en UTC. */
export function borneBasseJour(date: string): string {
  return `${date}T00:00:00.000Z`;
}

const schemaDate = (libelle: string) =>
  z
    .string({ error: `${libelle} invalide.` })
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${libelle} invalide : utilisez le format AAAA-MM-JJ.`)
    .refine(dateIsoStricte, `${libelle} invalide : ce jour n’existe pas.`);

export const schemaFiltresJournal = z
  .object({
    id: z.coerce
      .number({ error: "Identifiant invalide." })
      .int("Identifiant invalide.")
      .min(1, "Identifiant invalide.")
      .max(Number.MAX_SAFE_INTEGER, "Identifiant invalide.")
      .optional(),
    acteur: z
      .string({ error: "Acteur invalide." })
      .trim()
      .toLowerCase()
      .max(FILTRE_MAX, "Acteur : 120 caractères au maximum.")
      .optional(),
    cible: z
      .string({ error: "Cible invalide." })
      .trim()
      .max(FILTRE_MAX, "Cible : 120 caractères au maximum.")
      .optional(),
    action: z
      .string({ error: "Action invalide." })
      .trim()
      .max(FILTRE_MAX, "Action : 120 caractères au maximum.")
      .optional(),
    // Recherche libre sur action, cible et acteur : PostgREST `or=` construit
    // cote serveur, jamais de filtrage cote client. Motif borne comme les
    // autres champs ; voir `echapperRechercheLike` pour les jokers.
    q: z
      .string({ error: "Recherche invalide." })
      .trim()
      .max(FILTRE_MAX, "Recherche : 120 caractères au maximum.")
      .optional(),
    depuis: schemaDate("Date de début").optional(),
    jusqua: schemaDate("Date de fin").optional(),
    page: z.coerce
      .number({ error: "Page invalide." })
      .int("Page invalide.")
      .min(1, "Page invalide.")
      .max(PAGE_MAX_JOURNAL, "Page invalide : 1 000 pages au maximum.")
      .default(1),
    taille: z.coerce
      .number({ error: "Taille de page invalide." })
      .int("Taille de page invalide.")
      .min(1, "Taille de page invalide.")
      .max(TAILLE_PAGE_MAX, `${TAILLE_PAGE_MAX} entrées au maximum par page.`)
      .default(TAILLE_PAGE_PAR_DEFAUT),
  })
  .refine((filtres) => !filtres.depuis || !filtres.jusqua || filtres.depuis <= filtres.jusqua, {
    error: "La période commence après sa fin.",
    path: ["depuis"],
  });

/**
 * Un fragment de recherche, rendu inoffensif pour un `or=(...)` PostgREST
 * et pour un `ilike`.
 *
 * Meme famille que `echapperRecherche` de `app/api/admin/route.ts`, dupliquee
 * volontairement : la recherche du journal est un `or` unique, donc seuls
 * les jokers LIKE (`%`, `_`) et les caracteres structurels d'un `or=`
 * (`, ( ) " ' \``) comptent. Ils sont neutralises, pas rejetes : un
 * operateur qui colle une phrase avec une parenthese reelle n'est pas puni.
 */
export function echapperRechercheLike(valeur: string): string {
  return valeur
    .replace(/[,()"'`\\]/g, " ")
    .replace(/[%_]/g, (caractere) => `\\${caractere}`);
}

/**
 * Sentinelle posee par `masquerValeursAudit` a l'ecriture et a la lecture.
 * Meme litteral que `lib/admin-audit-redaction.ts` ; duplique volontairement
 * pour que ce module reste autonome et importable par les tests.
 */
export const SENTINELLE = "[valeur masquée]";

/**
 * Cles dont la valeur est consideree technique sensible.
 *
 * Meme famille que la regex de `lib/admin-audit-redaction.ts`, dupliquee
 * volontairement : ce module verifie APRES masquage, pour attraper ce que
 * le masquage aurait rate — une cle inconnue, ou un champ stocke avant que
 * le masquage a l'ecriture soit en place. La duplication degrade grace : si
 * la regex de redaction s'elargit, elle masque davantage et ce module ne
 * signale plus rien ; l'inverse laisserait juste un signalement en plus.
 */
const CLE_SENSIBLE_LECTURE =
  /(?:secret|token|password|passwd|credential|authorization|cookie|jwt|session[_-]?id|service[_-]?role|cle[_-]?api|(?:api|access|auth|private|role|service[_-]?role|signing)[_-]?key|database[_-]?url|connection[_-]?string)/i;

/**
 * Formes de valeurs qui SONT un secret technique, quelle que soit la cle :
 * un jeton nu (JWT de service_role ou autre), un bloc de cle privee, un
 * jeton Bearer, une cle privee de paiement. Volontairement discriminant :
 * ni les emails, ni les slugs, ni les identifiants opaques n'y correspondent,
 * donc aucun faux positif sur le contenu metier du journal.
 */
const VALEUR_SECRET_TECHNIQUE: RegExp[] = [
  /^eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/,
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/,
  /^Bearer\s+[A-Za-z0-9._+\-/=]{8,}/i,
  /^(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{8,}/,
];

/**
 * Assainit une charge utile avant qu'elle ne sorte dans la reponse JSON.
 *
 * Deux fuites sont possibles apres le masquage par cle :
 *   - une cle sensible dont la valeur n'est pas la sentinelle (masquage
 *     contourne, cle ajoutee apres coup) : elle devient la sentinelle ;
 *   - une valeur au format de secret technique sous une cle neutre (un JWT
 *     colle dans une note) : elle devient la sentinelle.
 *
 * La fonction retourne la liste des chemins touches pour que la route les
 * journalise cote serveur — jamais dans la reponse, pour ne pas confirmer
 * au client ou se trouvait le secret.
 */
export function assainirFuitesAudit(valeur: unknown): { valeur: unknown; fuites: string[] } {
  const fuites: string[] = [];
  return { valeur: assainirNoeud(valeur, "$", fuites), fuites };
}

/** Chemins (notation `$.a.b[0]`) dont la charge contient encore un secret technique. */
export function trouverFuitesAudit(valeur: unknown): string[] {
  return assainirFuitesAudit(valeur).fuites;
}

function assainirNoeud(valeur: unknown, chemin: string, fuites: string[]): unknown {
  if (Array.isArray(valeur)) {
    return valeur.map((item, index) => assainirNoeud(item, `${chemin}[${index}]`, fuites));
  }
  if (valeur && typeof valeur === "object") {
    const sortie: Record<string, unknown> = {};
    for (const [cle, item] of Object.entries(valeur)) {
      const cheminCle = `${chemin}.${cle}`;
      if (CLE_SENSIBLE_LECTURE.test(cle)) {
        if (item !== SENTINELLE) {
          fuites.push(cheminCle);
          sortie[cle] = SENTINELLE;
        } else {
          sortie[cle] = item;
        }
        continue;
      }
      sortie[cle] = assainirNoeud(item, cheminCle, fuites);
    }
    return sortie;
  }
  if (
    typeof valeur === "string" &&
    valeur.length <= 4096 &&
    VALEUR_SECRET_TECHNIQUE.some((motif) => motif.test(valeur))
  ) {
    fuites.push(chemin);
    return SENTINELLE;
  }
  return valeur;
}
