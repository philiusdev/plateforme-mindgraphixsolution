import { masquerValeursAudit } from "./admin-audit-redaction.ts";

/**
 * Client minimal attendu pour l'ecriture du journal.
 *
 * `mgs-vps` expose une lecture `/v1/admin/journal`, mais aucune route
 * d'ecriture : la seule porte reste `journaliserAction()` cote API. Les routes
 * de la console qui ne sont pas encore portees continuent donc d'ecrire dans
 * Supabase via ce client injecte. Le type structurel evite d'importer le SDK
 * Supabase ici, sans changer le contrat des appelants existants.
 */
type ClientJournal = {
  rpc: (...args: any[]) => PromiseLike<{ error: { message: string } | null }>;
};

/**
 * Journal des modifications d'etat de la console d'administration.
 *
 * ---------------------------------------------------------------------------
 * LE MANQUE QUE CE MODULE COMBLE
 * ---------------------------------------------------------------------------
 * Suspendre un espace, encaisser une facture, renommer un site ou nommer un
 * membre ne laissait aucune trace : la reponse a « qui a fait cela ? » etait
 * « personne ne sait ». Le seul journal ecrit en base couvrait les demandes de
 * prestations de l'agence, et rien d'autre. Une console d'exploitation qui
 * modifie des abonnements et des encaissements doit pouvoir repondre six mois
 * plus tard ; c'est une piece comptable, pas une ease de debogage.
 *
 * ---------------------------------------------------------------------------
 * UNE SEULE PORTE D'ECRITURE
 * ---------------------------------------------------------------------------
 * La table `admin_audit_log` n'est jamais inseree directement : elle passe par
 * `journaliser_action()`. Une table d'audit dont l'application ecrit librement
 * se remplit de lignes a moitie vides au premier bug de construction d'appel,
 * et un journal plein de faux evenements ne vaut pas mieux que pas de journal.
 * La fonction est `security definer`, `revoke`ee a `anon` et `authenticated` :
 * elle n'ajoute donc aucun droit a ce que la cle de service avait deja.
 *
 * ---------------------------------------------------------------------------
 * UN ECHEC DE JOURNAL NE DOIT JAMAIS ANNULER UNE ECRITURE METIER
 * ---------------------------------------------------------------------------
 * C'est le choix le plus discutable du module, et il est volontaire. Une
 * suspension de client, un encaissement et une radiation sont des actes
 * reels : les executer, puis echouer a les tracer, vaut infiniment mieux que
 * les annuler parce que le journal etait indisponible. Une trace perdue est
 * regrettable ; un client qui n'a pas ete suspendu ne l'est pas. L'echec part
 * donc dans le journal du serveur, ou il se voit, et la reponse HTTP reste
 * celle de l'ecriture reussie.
 *
 * ---------------------------------------------------------------------------
 * RIEN N'EST PERSISTE EN CLAIR
 * ---------------------------------------------------------------------------
 * Le masquage `masquerValeursAudit` etait applique a la relecture uniquement :
 * un mot de passe ou un jeton dans `detail` dormait en clair dans la
 * table jusqu'au premier ecran qui l'affichait. Il est desormais applique a
 * l'ECRITURE, ici, avant l'appel RPC : ce qui entre dans `admin_audit_log`
 * sort deja expurgee, quelle que soit la porte de lecture. Voir
 * `masquerValeurAudit` pour la regle appliquee aux valeurs non-objets.
 *
 * ---------------------------------------------------------------------------
 * CE QUI N'Y FIGURE PAS
 * ---------------------------------------------------------------------------
 * Les lectures ordinaires. Une trace ne dit rien d'un `GET` quelconque, et un
 * journal rempli de lectures cesse d'etre lisible le jour ou l'on a besoin de
 * le lire. Les lectures de DONNEES PERSONNELLES (membres, messages, factures)
 * font exception : `journaliserAccesDonnees` en trace le qui / quoi / quand /
 * cible, sans le contenu, precisement pour qu'une extraction massive ne passe
 * pas en silence.
 */

/** Une ligne de journal, avant d'etre confiee a `journaliser_action`. */
export type EntreeAudit = {
  /** Verbe explicite, en francais, sans accents : `facture_payee`, `espace_suspendu`. */
  action: string;
  /** Table concernee, ou domaine logique : `tenants`, `billing_invoices`, `reglages_facturation`. */
  cible: string;
  /** Cle de la ligne modifiee. `null` quand la cible n'a pas d'identifiant. */
  cible_id?: string | null;
  /** Etat de la ligne avant l'ecriture, lu AVANT. `null` pour une creation. */
  avant?: unknown;
  /** Etat de la ligne apres l'ecriture. `null` pour une suppression. */
  apres?: unknown;
  /** Precision libre : nom du site renomme, periode facturee, code du service. */
  detail?: Record<string, unknown> | null;
};

/**
 * Masque une valeur d'audit AVANT persistence.
 *
 * Regles, dans l'ordre :
 *   - `null` et `undefined` restent une absence (creation ou suppression) :
 *     l'information est utile, elle n'est pas un secret.
 *   - les nombres et booleens passent tels quels : ils ne portent pas de jeton.
 *   - les objets et tableaux passent dans `masquerValeursAudit` : masquage
 *     recursif par cle (secret, token, password, ...) et paires
 *     { name/key/variable + valeur }.
 *   - toute autre primitive - typiquement une chaine nue - devient
 *     "[valeur non masquable]" : sans cle a inspecter, rien ne prouve que la
 *     chaine n'EST pas le secret (un jeton JWT est une chaine). Regle la plus
 *     sure : on refuse de persister ce qu'on ne sait pas inspecter.
 *
 * Les chaines imbriquees dans un objet passent sous `masquerValeursAudit`
 * comme a la relecture ; le refus ne porte que sur le niveau racine, la ou
 * une valeur nue ne peut rien etre d'autre que le secret lui-meme.
 */
export function masquerValeurAudit(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "object") return masquerValeursAudit(value);
  return "[valeur non masquable]";
}

/**
 * Ecrit une ligne du journal d'administration, sans jamais faire echouer
 * l'appelant.
 *
 * L'exception est absorbee ici et non laissee remonter : une route dont l'ecriture
 * metier a reussi doit repondre « enregistre », meme si la trace n'a pas pu
 * etre posee. C'est aussi pour cela que la fonction ne renvoie rien et ne
 * transforme aucun code de reponse.
 *
 * L'appel n'attend pas non plus la reponse quand l'ecriture metier vient de
 * reussir : l'operateur a attendu le resultat de son action, pas la trace de
 * celle-ci. Le journal part en arriere-plan et l'echec est signale quand il
 * survient. Une ecriture annulee pour cause de journal indisponible est une
 * ecriture qui n'a pas eu lieu.
 */
export async function journaliserAction(
  supabase: ClientJournal,
  acteur: string,
  entree: EntreeAudit,
): Promise<void> {
  try {
    const { error } = await supabase.rpc("journaliser_action", {
      p_acteur: acteur,
      p_action: entree.action,
      p_cible: entree.cible,
      p_cible_id: entree.cible_id ?? null,
      p_avant: masquerValeurAudit(entree.avant),
      p_apres: masquerValeurAudit(entree.apres),
      p_detail: masquerValeurAudit(entree.detail),
    });
    if (error) {
      console.error("[mgs-admin] Journalisation impossible.", { action: entree.action, erreur: error.message });
    }
  } catch (erreur) {
    console.error("[mgs-admin] Journalisation impossible.", { action: entree.action, erreur });
  }
}

/** Categories de donnees personnelles couvertes par le journal d'acces. */
export type CategorieAccesDonnees = "membres" | "messages" | "factures";

/**
 * Trace la LECTURE d'une donnee personnelle.
 *
 * Le journal d'actions couvre les ecritures ; la lecture d'une liste de
 * membres, d'une conversation ou d'une facture laissait la meme porte
 * ouverte : une extraction massive passait en silence. La trace est
 * minimale — qui (l'acteur, comme toute ligne du journal), quoi
 * (`acces_donnees_personnelles`), quand (l'horodatage de la ligne), quelle
 * cible (`cible` + `cible_id`) — et volontairement muette sur le contenu :
 * ni adresse, ni message, ni montant. `detail` ne porte que la categorie et
 * le perimetre (`liste`, `export`, `detail`).
 *
 * Meme contrat que `journaliserAction` : aucun echec ne remonte a l'appelant.
 */
export async function journaliserAccesDonnees(
  supabase: ClientJournal,
  acteur: string,
  acces: {
    categorie: CategorieAccesDonnees;
    /** Table ou domaine logique lu : `tenant_memberships`, `agency_request_messages`, ... */
    cible: string;
    /** Identifiant de l'enregistrement lu, ou null pour une liste. */
    cibleId?: string | null;
    perimetre: "liste" | "recherche" | "export" | "detail";
  },
): Promise<void> {
  await journaliserAction(supabase, acteur, {
    action: "acces_donnees_personnelles",
    cible: acces.cible,
    cible_id: acces.cibleId ?? null,
    avant: null,
    apres: null,
    detail: { categorie: acces.categorie, perimetre: acces.perimetre },
  });
}
