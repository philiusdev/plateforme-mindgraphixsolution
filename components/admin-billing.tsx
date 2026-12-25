"use client";

import { LIBELLES_TYPE_SITE } from "./admin/type-site";
import { useEffect, useRef, useState } from "react";

import {
  Badge,
  ChampRecherche,
  Confirmation,
  EtatVide,
  FileMessages,
  Pagination,
  Squelette,
  Bouton,
  TableauDonnees,
  SelecteurModeAffichage,
  type LienBandeau,
  type ModeAffichage,
  type Ton,
} from "@/components/ui";
import styles from "./admin-billing.module.css";
import { PanneauConsole } from "./admin/console-ui";
import { AdminBillingFormules } from "./admin-billing-formules";
import { SelecteurSuivi, SuiviDossiers } from "./admin/suivi-dossiers";
import { construireParametresFactures, normaliserRechercheFactures } from "./admin/recherche-factures";
import {
  construireUrlRelanceFacture,
  messageRefusRelance,
  messageRelanceEnvoyee,
} from "./admin/relance-facture";
import { estAnnulationStepUp, fetchAvecReauthentification, lienSiSessionExpiree, MESSAGE_SESSION_EXPIREE } from "./admin/reauthentification";
import { PanneauPreuvesPaiement } from "./admin-preuves-paiement";
import { decrireStatutAbonnement, formaterMontant } from "@/lib/agency-shared-contract";
import { serialiserCsv } from "@/lib/admin-csv";
import { addCalendarMonth, dateInputValue } from "@/lib/billing/dates";

/**
 * Onglet « Facturation ».
 *
 * Trois regles tenues dans tout ce fichier :
 *  - aucun montant n'est calcule par le navigateur, il vient de l'API ;
 *  - aucune ecriture directe : tout passe par onAction, cote serveur ;
 *  - un compteur annonce le nombre de lignes de la base, jamais la longueur du
 *    tableau affiche.
 *
 * La troisieme regle est celle que cet onglet ne respecte pas. Les factures
 * impayees sont devenues paginees cote serveur : la reponse ne porte plus qu'une
 * page, et le compteur « N facture(s) » lisait `factures_impayees.length`. Il
 * annoncait 20 impayes dans une base qui en compte 300 — un defaut de VALEUR,
 * pas de mise en page. Le nombre vient donc de `factures_impayees_pagination`,
 * et la somme de la dette de `total_impaye_cents`, qui est exacte pour TOUTE la
 * dette et non pour la page affichee.
 *
 * Deux lectures supplementaires sont faites ici, et seulement des lectures :
 *
 *   GET /api/admin?sections=billing&billing_page&billing_taille[&factures_q]
 *       La page de factures demandee, filtree par numero ou nom d'espace
 *       quand `factures_q` est pose. Elle ne remplace que la liste des
 *       impayes : une relecture ciblee ne peut pas changer la page des espaces
 *       affichee, donc ni les abonnements ni le revenu mensuel, qui en
 *       dependent, ne sont pas relus. C'est dit dans le rendu, pas suppose.
 *
 *   GET /api/admin/agency/config?espaces_page&espaces_taille&espaces_q
 *       Le selecteur d'espace. `tenants` est la seule table de la console qui
 *       grossit comme le nombre de clients : elle etait rendue en entier, et
 *       quatre listes deroulantes de la console la recueillaient. Elle est donc
 *       une page, plus une recherche. Les deux selects d'espace de cet ecran
 *       passent par le meme composant local, `SelecteurEspace`.
 *
 * Les operations sensibles (resilier, encaisser, couper l'acces) demandent
 * confirmation dans le composant `Confirmation`, qui nomme la facture ou
 * l'abonnement concerne : une confirmation qui ne dit pas sur quoi elle porte
 * n'est pas une confirmation.
 */

/**
 * Une formule, telle que `/api/admin?sections=billing` la renvoie.
 *
 * Local a cet onglet : le panneau des formules lit la meme table par une autre
 * route, qui renvoie la forme du contrat — voir `admin-billing-formules.tsx`.
 */
type PlanFacturation = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  price_cents: number;
  currency: string;
  billing_interval: "month" | "year";
  features: string[];
  trial_days: number;
  is_active: boolean;
  sort_order: number;
  compatible_site_types: ("boutique" | "vitrine" | "application" | "custom")[];
};

type Abonnement = {
  id: string;
  tenant_id: string;
  status: string;
  provider: string;
  current_period_start: string;
  current_period_end: string;
  cancel_at_period_end: boolean;
  plan: { code: string; name: string; price_cents: number; currency: string; billing_interval: string } | null;
  tenant: { slug: string; name: string } | null;
};

type Facture = {
  id: string;
  tenant_id: string;
  number: string;
  status: string;
  amount_cents: number;
  currency: string;
  issued_at: string;
  due_at: string | null;
  tenant: { slug: string; name: string } | null;
};

/** Ce que dit la reponse de la section `billing` sur les factures impayees. */
type PaginationFactures = { page: number; taille: number; total: number; pages: number };

export type Facturation = {
  disponible: boolean;
  situation: { configure: boolean; prestataire: string; message: string } | null;
  reglage: { require_active_subscription: boolean; default_currency: string } | null;
  plans: PlanFacturation[];
  abonnements: Abonnement[];
  /**
   * La PAGE courante des factures impayees, pas la liste entiere. Son
   * longueur ne veut plus rien dire : le compte est `…_pagination.total`.
   */
  factures_impayees: Facture[];
  factures_impayees_pagination: PaginationFactures;
  revenu_mensuel_cents: number;
  /** Somme EXACTE de toute la dette, pages comprises : c'est le montant reel. */
  total_impaye_cents: number;
};

type Espace = { id: string; name: string; slug?: string };

/**
 * Bornes relues dans le code serveur, jamais devinees.
 *
 * `TAILLE_PAGE_MAX` de `app/api/admin/route.ts` borne `billing_taille` a 100
 * lignes, `TAILLE_ESPACES_MAX` de `app/api/admin/agency/config/route.ts` borne
 * `espaces_taille` a 200, et `espaces_page` a 10 000. Les valeurs proposees
 * ci-dessous sont donc toutes dans l'intervalle accepte, et une valeur hors
 * intervalle serait refusee par la route en 400.
 */
const TAILLES_FACTURES = [20, 50, 100];
const TAILLES_ESPACES = [20, 50, 100, 200];

/**
 * Taille d'une page de selecteur d'espace.
 *
 * Cinquante lignes suffisent a remplir la liste, et c'est la liste qui porte le
 * cout : cinquante boutons valent mieux que deux cents dans un panneau de
 * formulaire. Le selecteur propose les quatre tailles acceptees par le serveur,
 * pour qu'un administrateur qui connait le nom exact passe a 200.
 */
const TAILLE_ESPACES_DEFAUT = 50;

/** Delai avant d'interroger la base sur une recherche d'espace. */
const DELAI_RECHERCHE_MS = 300;

/**
 * Une tranche d'espace servie par le selecteur.
 *
 * `total` est le compte exact des espaces qui correspondent a la recherche, et
 * `total_hors_recherche` le nombre d'espaces ignores par elle. C'est ce second
 * chiffre qui permet d'ecrire « 3 espaces sur 1 000 » au lieu de « 3 espaces »,
 * qui ferait croire que la base en compte trois.
 */
type PageEspaces = {
  lignes: Espace[];
  total: number;
  pages: number;
  recherche: string | null;
  totalHorsRecherche: number | null;
};

const PAGE_ESPACES_VIDE: PageEspaces = {
  lignes: [],
  total: 0,
  pages: 1,
  recherche: null,
  totalHorsRecherche: null,
};

/**
 * Statuts de facture, en deux maps separees — jamais une map melangee.
 *
 * Une facture d'abonnement (`billing_invoices`) et une facture de prestation
 * (`agency_invoices`) ne partagent ni les memes valeurs ni les memes mots :
 * les melanger dans une seule map faisait lire « Ouverte » pour une dette
 * impayee et « Payee » pour deux choses differentes. L'abonnement, lui, ne
 * se traduit pas ici : `decrireStatutAbonnement` du contrat partage est la
 * seule porte, comme sur les sites clients.
 *
 * Repli commun : « Statut à vérifier », jamais le code brut recu.
 */
export const LIBELLES_FACTURE_ABONNEMENT: Record<string, string> = {
  draft: "Brouillon",
  open: "Impayée",
  paid: "Payée",
  void: "Annulée",
  uncollectible: "Irrécouvrable",
};

export function libelleFactureAbonnement(statut: string | null | undefined): string {
  return (typeof statut === "string" && LIBELLES_FACTURE_ABONNEMENT[statut]) || "Statut à vérifier";
}

export const LIBELLES_FACTURE_PRESTATION: Record<string, string> = {
  emise: "Émise",
  payee: "Payée",
  annulee: "Annulée",
};

export function libelleFacturePrestation(statut: string | null | undefined): string {
  return (typeof statut === "string" && LIBELLES_FACTURE_PRESTATION[statut]) || "Statut à vérifier";
}

/** Statuts qui rapportent de l'argent ou bloquent l'acces du client. */
const EN_RETARD = new Set(["past_due", "unpaid", "incomplete"]);
const ACTIF = new Set(["active", "trialing"]);

/**
 * Couleur d'un statut.
 *
 * Le MOT porte l'information, jamais la pastille : une couleur seule est
 * illisible pour qui distingue mal les couleurs, et l'ecran ne demande
 * jamais a une couleur de dire « active ».
 */
const TON_STATUT_FACTURE_ABONNEMENT: Record<string, Ton> = {
  uncollectible: "orange",
  open: "orange",
  draft: "neutre",
  paid: "vert",
  void: "neutre",
};

/**
 * La ligne de reglage est unique, et son identifiant vaut `true`.
 *
 * Le tableau de bord choisit PATCH quand le corps porte un `id`, POST sinon.
 * `billing_settings` est la seule ecriture qui n'a pas d'identifiant a
 * fournir et qui doit pourtant partir en PATCH : le serveur n'accepte ce `kind`
 * que dans son schema de modification, et la bascule ne peut donc jamais
 * fonctionner. En portant l'identifiant de la ligne dans le corps, l'envoi part
 * enfin du bon cote ; le schema serveur ignore la cle ajoutee. Le jour ou le
 * dispatch se fait sur le `kind` — ce qu'il faut faire —, ce `id` devient
 * superflu mais reste sans effet.
 */
const ID_LIGNE_REGLAGES = true;

/** Opérations d'écriture qui passent par une confirmation explicite. */
type Operation =
  | { genre: "resilier"; id: string; nom: string; offre: string }
  | { genre: "encaisser"; id: string; numero: string; montant: string }
  | { genre: "relancer"; facture: Facture }
  | { genre: "couper_acces" };

/**
 * Montant formate, sous le nom qu'attendent les autres ecrans.
 *
 * `admin-agency-requests.tsx` importe `montant` d'ici. Le corps de la fonction
 * est celui du contrat partage, pas une deuxieme implementation : la console
 * et les sites clients affichaient les memes euros avec deux arrondis
 * differents — l'un gardait les centimes, l'autre les effacait.
 */
export const montant = formaterMontant;

function date(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(value));
}

function aujourdhui() {
  return dateInputValue(new Date());
}

function dansUnMois() {
  return dateInputValue(addCalendarMonth(new Date()));
}

function perimetre(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("fr-FR", { month: "short", year: "numeric" }).format(new Date(value));
}

function echue(value: string | null) {
  if (!value) return false;
  const fin = Date.parse(value);
  return Number.isFinite(fin) && fin < Date.now();
}

/* ========================================================================= *
 * Selecteur d'espace
 *
 * Un composant local, utilise par les DEUX formulaires de cet ecran. Les quatre
 * listes deroulantes de la console ne temoignaient pas d'un goût : elles
 * recevaient la meme liste de tous les espaces, rendue en entier. Un selecteur
 * par ecriture aurait laisse quatre fois la meme recherche a ecrire, donc quatre
 * fois les memes forgets.
 *
 * Il lit `espaces` et `espaces_page` de `/api/admin/agency/config`, et n'affiche
 * jamais une ligne venue d'ailleurs : le nom d'un espace selectionne hors page
 * courante est memorise par l'ecran, parce qu'un selecteur qui oublie le choix
 * qu'il porte fait perdre le formulaire deja saisi.
 * ========================================================================= */

function SelecteurEspace({
  id,
  nom,
  valeur,
  nomValeur,
  onChange,
  desactive,
  aScroller,
  invalide = false,
  idErreur,
}: {
  /** Identifiant du libelle, et racine des identifiants de la zone. */
  id: string;
  /** Ce qu'on cherche : « espace a abonner », « espace a facturer ». */
  nom: string;
  valeur: string;
  /** Nom connu de l'espace choisi, meme s'il n'est pas dans la page affichee. */
  nomValeur: string | null;
  onChange: (id: string, nom: string) => void;
  desactive: boolean;
  /** Amene le formulaire a l'ecran quand le choix vient d'une autre liste. */
  aScroller: boolean;
  /** Erreur de validation du formulaire parent, reliee au champ de recherche. */
  invalide?: boolean;
  idErreur?: string;
}) {
  const [saisie, setSaisie] = useState("");
  const [recherche, setRecherche] = useState("");
  const [pageDemandee, setPageDemandee] = useState(1);
  const [taille, setTaille] = useState(TAILLE_ESPACES_DEFAUT);
  /** Derniere lecture ACCOMPLIE, avec la cle de requete qui l'a produite. */
  const [etat, setEtat] = useState<{ cle: string; page: PageEspaces; panne: string | null } | null>(null);

  /**
   * Numero de sequence des lectures.
   *
   * Deux recherches peuvent partir a 300 ms d'ecart et revenir dans l'ordre
   * inverse : sans ce garde, la liste afficherait le resultat d'un terme que
   * l'administrateur a deja remplace, et il choisirait un espace en croyant
   * lire l'autre. Le tableau de bord a le meme garde pour la meme raison.
   */
  const sequence = useRef(0);

  useEffect(() => {
    const minuteur = setTimeout(() => {
      // Toute recherche repart de la premiere page : la page 3 d'un terme
      // n'existe pas, et l'afficher laisserait croire que la recherche n'a rien
      // trouve. Le serveur borne a 10 000 pages, pas le navigateur.
      setPageDemandee(1);
      setRecherche(saisie.trim());
    }, DELAI_RECHERCHE_MS);
    return () => clearTimeout(minuteur);
  }, [saisie]);

  /**
   * La page a lire, et non celle demandee.
   *
   * Une page au-dela du total ne peut pas servir a choisir un espace : elle est
   * vide alors que des espaces existent, et l'ecran dirait « aucun espace » —
   * un vide qui serait celui du resultat, pas celui de la base. La borne est
   * donc appliquee ICI, au moment de construire la cle, plutot que par un effet
   * qui remettrait la page a un apres avoir affiche le vide.
   *
   * Elle ne s'applique qu'a une lecture deja revenue : avant cela, on ne connait
   * que la page demandee, et la borner sur elle-meme ne changerait rien.
   */
  const pagesConnues = etat?.page.pages ?? 1;
  const page = Math.min(pageDemandee, Math.max(1, pagesConnues));

  /**
   * La cle qui identifie ce qu'on lit.
   *
   * L'etat porte la cle de la lecture qui l'a produit, donc « chargement » se
   * DEDUIT de la comparaison des deux : aucun drapeau a poser avant la requete,
   * et pas de second rendu en cascade a chaque changement de page. C'est la
   * seule maniere honnete de savoir si l'ecran est ajour — un `chargement`
   * pose a l'avance afficherait « chargement » sur une liste deja lue.
   */
  const cle = `${page}|${taille}|${recherche}`;
  const ajour = etat !== null && etat.cle === cle;
  const espaces = ajour ? etat.page : PAGE_ESPACES_VIDE;
  const panne = ajour ? etat.panne : null;
  const chargement = !ajour;

  useEffect(() => {
    if (!recherche) {
      sequence.current += 1;
      return;
    }

    const maCle = cle;
    const maSequence = ++sequence.current;
    const parametres = new URLSearchParams();
    parametres.set("espaces_page", String(page));
    parametres.set("espaces_taille", String(taille));
    if (recherche) parametres.set("espaces_q", recherche);
    void (async () => {
      try {
        const reponse = await fetch(`/api/admin/agency/config?${parametres.toString()}`, {
          cache: "no-store",
        });
        const corps = await reponse.json().catch(() => null);
        if (maSequence !== sequence.current) return;
        if (reponse.status === 401) {
          setEtat({ cle: maCle, page: PAGE_ESPACES_VIDE, panne: MESSAGE_SESSION_EXPIREE });
          return;
        }
        if (!reponse.ok) {
          setEtat({
            cle: maCle,
            page: PAGE_ESPACES_VIDE,
            panne:
              typeof corps?.error === "string" && corps.error.trim()
                ? corps.error
                : `Les espaces clients sont momentanément indisponibles (code ${reponse.status}).`,
          });
          return;
        }
        const brut = (Array.isArray(corps?.espaces) ? corps.espaces : []) as Espace[];
        const pageLue = (corps?.espaces_page ?? {}) as Partial<PageEspaces> & {
          total_hors_recherche?: number;
        };
        setEtat({
          cle: maCle,
          page: {
            lignes: brut.filter((espace) => espace && typeof espace.id === "string" && typeof espace.name === "string"),
            total: typeof pageLue.total === "number" ? pageLue.total : brut.length,
            pages: typeof pageLue.pages === "number" ? pageLue.pages : 1,
            recherche: typeof pageLue.recherche === "string" ? pageLue.recherche : null,
            totalHorsRecherche:
              typeof (pageLue as any).total_hors_recherche === "number"
                ? (pageLue as any).total_hors_recherche
                : typeof (pageLue as any).totalHorsRecherche === "number"
                  ? (pageLue as any).totalHorsRecherche
                  : null,
          },
          panne: null,
        });
      } catch {
        if (maSequence === sequence.current) {
          setEtat({
            cle: maCle,
            page: PAGE_ESPACES_VIDE,
            panne: "Les espaces clients n’ont pas pu être lus. Vérifiez la connexion, puis réessayez.",
          });
        }
      }
    })();
  }, [cle, page, taille, recherche]);

  useEffect(() => {
    if (aScroller && valeur) {
      document.getElementById(id)?.scrollIntoView({ block: "center" });
    }
    // `valeur` n'a pas besoin d'etre une dependance ici : le defilement n'a de
    // sens qu'au moment ou l'ecran demande de mettre le formulaire en vue, et le
    // redemander a chaque relecture de l'ecran ferait sauter la page sous les
    // doigts de l'administrateur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aScroller]);

  const filtrage = recherche !== "";
  const trouve = espaces.lignes.length > 0;

  return (
    <div className={styles.selecteur}>
      {/* Le libelle du champ est rendu par `ChampRecherche`, qui le masque
          visuellement : il ne peut pas y avoir deux libelles pour une meme
          saisie. */}
      <p className="muted">
        Recherche sur tous les espaces par nom ou identifiant. Les résultats
        sont chargés par pages pour garder la liste rapide, même avec beaucoup
        de clients.
      </p>
      <ChampRecherche
        id={id}
        valeur={saisie}
        onChange={setSaisie}
        libelle={`Trouver un ${nom}`}
        placeholder="Nom ou identifiant de l’espace"
        ariaInvalid={invalide}
        ariaDescribedby={[`${id}-aide`, invalide && idErreur ? idErreur : null].filter(Boolean).join(" ")}
        onClear={() => setSaisie("")}
      />

      {valeur && nomValeur ? (
        <p className={styles.selection}>
          <span>
            {nomValeur}
            <small>
              {trouve && espaces.lignes.some((espace) => espace.id === valeur)
                ? "espace sélectionné"
                : "espace sélectionné, hors de cette page de résultats"}
            </small>
          </span>
          <Bouton variante="text" type="button" disabled={desactive} onClick={() => onChange("", "")}>
            Changer d’espace
          </Bouton>
        </p>
      ) : null}

      <p className={`muted ${styles.aide}`} id={`${id}-aide`} role="status">
        {panne ??
          (filtrage
            ? resumeEspaces(espaces, chargement)
            : "Saisissez un nom ou un identifiant pour rechercher et sélectionner un espace.")}
        {panne === MESSAGE_SESSION_EXPIREE ? (
          <>
            {" Puis rouvrez cet onglet. "}
            <a className="button-secondary" href="/connexion">
              Se reconnecter
            </a>
          </>
        ) : null}
      </p>

      {filtrage && chargement ? (
        <Squelette lignes={4} colonnes={2} />
      ) : filtrage ? (
        <div className={styles.lignes}>
          {espaces.lignes.map((espace) => (
            <Bouton
              className={
                styles.ligne +
                (espace.id === valeur ? ` ${styles.ligneActive}` : "")
              }
              key={espace.id}
              type="button"
              aria-pressed={espace.id === valeur}
              disabled={desactive}
              onClick={() => onChange(espace.id, espace.name)}
            >
              <span className={styles.ligneNom}>{espace.name}</span>
              <span className={styles.ligneSlug}>{espace.slug}</span>
            </Bouton>
          ))}
        </div>
      ) : null}

      {filtrage && !chargement && !trouve && !panne ? (
        <EtatVide
          titre={
            "Aucun espace ne porte ce nom dans les résultats affichés."
          }
          description="Vérifiez l’orthographe, ou effacez la recherche pour saisir un autre nom ou identifiant. La recherche porte sur le nom et l’identifiant de l’espace, pas sur son adresse de boutique."
        />
      ) : null}

      {filtrage && !chargement && !trouve && !panne ? (
        <div className="actions">
          <Bouton variante="text" type="button" onClick={() => setSaisie("")}>
            Effacer la recherche
          </Bouton>
        </div>
      ) : null}

      {filtrage && !chargement && espaces.pages > 1 ? (
        <Pagination
          page={page}
          pages={espaces.pages}
          total={espaces.total}
          taille={taille}
          libelle="espaces"
          onPage={setPageDemandee}
          onTaille={(valeur) => {
            setTaille(valeur);
            setPageDemandee(1);
          }}
          tailles={TAILLES_ESPACES}
        />
      ) : null}
    </div>
  );
}

/**
 * « 50 espaces sur 1 000 », et non « 50 espaces ».
 *
 * Le second chiffre vient de `total_hors_recherche` : sans lui, un compte
 * filtre a trois espaces ferait croire que la base en compte trois, et
 * l'administrateur croirait avoir vu toute la liste.
 */
function resumeEspaces(espaces: PageEspaces, chargement: boolean) {
  if (chargement) return "Lecture des espaces…";
  if (!espaces.total) return "Aucun espace ne correspond.";
  const trouves = `${espaces.total.toLocaleString("fr-FR")} espace${espaces.total > 1 ? "s" : ""}`;
  if (espaces.recherche && typeof espaces.totalHorsRecherche === "number") {
    return `${trouves} sur ${espaces.totalHorsRecherche.toLocaleString("fr-FR")} pour « ${espaces.recherche} ».`;
  }
  return `${trouves} au total.`;
}

/* ========================================================================= *
 * Confirmation d'une ecriture
 * ========================================================================= */

const TEXTES_OPERATION: Record<Operation["genre"], { titre: string; description: string; valider: string }> = {
  resilier: {
    titre: "Résilier un abonnement",
    description:
      "L’abonnement sera résilié immédiatement et sa période courante sera effacée. Vérifiez qu’aucune facture en attente ne reste sans suivi.",
    valider: "Résilier l’abonnement",
  },
  encaisser: {
    titre: "Enregistrer un encaissement",
    description:
      "La facture sera marquée payée, avec la date du jour. L’encaissement sera inscrit au registre d’administration : il vaut déclaration de l’administrateur, pas preuve bancaire.",
    valider: "Marquer la facture payée",
  },
  relancer: {
    titre: "Relancer le paiement d’une facture",
    description:
      "Un e-mail de relance sera envoyé au client pour cette facture. Vérifiez que le règlement n’a pas déjà été reçu avant de confirmer.",
    valider: "Envoyer la relance",
  },
  couper_acces: {
    titre: "Bloquer l’accès des espaces sans abonnement",
    description:
      "Un espace qui n’a pas d’abonnement actif perdra l’accès à ses données. Les espaces à jour, eux, ne sont pas touchés. Désactiver ce réglage plus tard ne rend pas l’accès à ceux qui l’ont perdu.",
    valider: "Activer la coupure d’accès",
  },
};

export function AdminBillingPanel({
  billing,
  espaces,
  rechercheEspace = "",
  busy,
  peutGerer = false,
  onAction,
  onActionCorps,
  onReessayer,
  factureEpingleeId = null,
  rechercheFacturesEpinglee = null,
}: {
  billing: Facturation;
  espaces: Espace[];
  /** Filtre global de l’onglet, utilisé pour éviter d’afficher tous les espaces par défaut. */
  rechercheEspace?: string;
  busy: boolean;
  peutGerer?: boolean;
  onReessayer?: () => void;
  onAction: (body: Record<string, unknown>) => Promise<boolean>;
  /**
   * Meme ecriture, avec le corps de la reponse.
   *
   * Reserve a l'emission de facture : le serveur renvoie `{ id, number }`, et le
   * numero est la seule preuve qu'un administrateur peut consigner apres coup.
   * `onAction` rend un booleen et perdrait cette information.
   */
  onActionCorps: (
    body: Record<string, unknown>,
  ) => Promise<{ ok: true; corps: Record<string, unknown> | null } | { ok: false; corps: null }>;
  /** Facture designee par la recherche globale, quand elle est dans la page affichee. */
  factureEpingleeId?: string | null;
  /** Numero de la facture epinglee par la recherche globale : il amorce la recherche serveur des impayees. */
  rechercheFacturesEpinglee?: string | null;
}) {
  const [modeFactures, setModeFactures] = useState<ModeAffichage>("grille");
  const [modeAbonnements, setModeAbonnements] = useState<ModeAffichage>("grille");
  const [espaceChoisi, setEspaceChoisi] = useState<{ id: string; nom: string } | null>(null);
  const [planId, setPlanId] = useState("");
  const [grace, setGrace] = useState("0");
  const [debut, setDebut] = useState(aujourdhui());
  const [fin, setFin] = useState(dansUnMois());
  const [messages, setMessages] = useState<{ id: number; ton: Ton; texte: string; lien?: LienBandeau }[]>([]);
  const [erreurAbonnement, setErreurAbonnement] = useState<{ champ: "espace" | "plan"; texte: string } | null>(null);
  const [erreurFacture, setErreurFacture] = useState<{ champ: "espace" | "plan" | "fin"; texte: string } | null>(null);
  const [operation, setOperation] = useState<Operation | null>(null);
  const [enCours, setEnCours] = useState(false);
  /** Facture dont la relance est en cours : un second clic ne repart pas. */
  const [relanceEnCoursId, setRelanceEnCoursId] = useState<string | null>(null);
  // Le selecteur d'espace est ramene devant la personne, pas devant la machine.
  const [amene, setAmene] = useState(false);

  /* ------------------------------------------------------------------ *
   * La page de factures, lue a part
   * ------------------------------------------------------------------ */

  const [facturesDemandees, setFacturesDemandees] = useState({
    page: billing.factures_impayees_pagination.page,
    taille: billing.factures_impayees_pagination.taille,
  });
  /**
   * La recherche des factures impayees, en deux temps comme celle des sites.
   *
   * `saisieFactures` est ce que le champ montre, `rechercheFactures` ce que
   * la derniere lecture reussie a effectivement filtre. La seconde n'avance
   * que dans `demanderFactures`, avec la page lue : pendant une lecture,
   * l'ecran garde donc les resultats de la recherche precedente au lieu de
   * retomber sur la page non filtree du tableau de bord.
   */
  const [saisieFactures, setSaisieFactures] = useState(rechercheFacturesEpinglee ?? "");
  const [rechercheFactures, setRechercheFactures] = useState("");
  // Une facture epinglee apres le montage (recherche globale alors que
  // l'onglet Facturation est deja ouvert) amorce a nouveau la saisie : le
  // debounce existant en fait la recherche serveur, au lieu du seul
  // surlignage de la page courante.
  const epingleePrecedente = useRef<string | null>(null);
  useEffect(() => {
    if (rechercheFacturesEpinglee && epingleePrecedente.current !== rechercheFacturesEpinglee) {
      epingleePrecedente.current = rechercheFacturesEpinglee;
      setSaisieFactures(rechercheFacturesEpinglee);
    }
  }, [rechercheFacturesEpinglee]);
  const rechercheFacturesActive =
    normaliserRechercheFactures(saisieFactures) !== "" || rechercheFactures !== "";
  /**
   * La page lue par cet ecran, ou `null` si c'est celle du tableau de bord.
   *
* Elle est annulee SANS effet : la page affichee vaut `pageLue` seulement si la
   * pagination que le tableau de bord vient de rapporter est celle qu'elle
   * remplacait. Une relecture du tableau de bord rend donc la page locale
   * caduque d'elle-meme, et un effet qui surveillerait cette pagination ferait
   * le meme travail en un rendu de plus.
   */
  const [pageLue, setPageLue] = useState<{
    /** Pagination du tableau de bord au moment de la lecture. */
    reference: string;
    /** Recherche appliquee par cette lecture, vide sans filtre. */
    recherche: string;
    page: number;
    taille: number;
    lignes: Facture[];
    total: number;
    pages: number;
  } | null>(null);
  const [lectureEnCours, setLectureEnCours] = useState(false);
  const [panneFactures, setPanneFactures] = useState<string | null>(null);
  /** Meme raison que dans le selecteur : la reponse la plus lente ne gagne pas. */
  const sequenceFactures = useRef(0);
  /**
   * Derniere recherche DEMANDEE, avant meme son retour.
   *
   * L'effacement immediat demande la liste non filtree avant que la recherche
   * appliquee ait avance : sans ce repere, le debounce verrait encore
   * l'ancien filtre et relancerait la meme lecture une fois le delai passe.
   */
  const derniereRechercheFactures = useRef("");

  /**
   * La page du tableau de bord qui a servi de reference, et non de simple
   * decoration : c'est elle qui decide si la page locale tient encore.
   */
  const referenceTableau = `${billing.factures_impayees_pagination.page}|${billing.factures_impayees_pagination.taille}`;

  const pageCourante =
    pageLue && pageLue.reference === referenceTableau && pageLue.recherche === rechercheFactures
      ? pageLue
      : {
          page: facturesDemandees.page,
          taille: facturesDemandees.taille,
          lignes: billing.factures_impayees,
          total: billing.factures_impayees_pagination.total,
          pages: Math.max(1, billing.factures_impayees_pagination.pages),
        };
  /** Vrai quand la page affichee n'est pas celle qu'a demandee le tableau de bord. */
  const pageLocale =
    pageLue !== null && pageLue.reference === referenceTableau && pageLue.recherche === rechercheFactures;

  async function demanderFactures(page: number, taille: number, recherche: string = rechercheFactures) {
    const reference = referenceTableau;
    const rechercheNormalisee = normaliserRechercheFactures(recherche);
    derniereRechercheFactures.current = rechercheNormalisee;
    const maSequence = ++sequenceFactures.current;
    setLectureEnCours(true);
    setPanneFactures(null);
    try {
      const parametres = construireParametresFactures({ page, taille, recherche: rechercheNormalisee });
      const reponse = await fetch(`/api/admin?${parametres.toString()}`, { cache: "no-store" });
      const corps = await reponse.json().catch(() => null);
      if (maSequence !== sequenceFactures.current) return;
      if (reponse.status === 401) {
        setPanneFactures(MESSAGE_SESSION_EXPIREE);
        return;
      }
      if (!reponse.ok || !corps?.billing || typeof corps.billing !== "object") {
        setPanneFactures(
          typeof corps?.error === "string" && corps.error.trim()
            ? corps.error
            : `Cette page de factures n’a pas pu être lue (code ${reponse.status}).`,
        );
        return;
      }
      const relu = corps.billing as Partial<Facturation>;
      const pagination = relu.factures_impayees_pagination ?? billing.factures_impayees_pagination;
      setPageLue({
        // La pagination du tableau de bord ne change pas pendant cette lecture :
        // c'est celle-ci qu'on remplace, et elle vaut donc la reference a lire.
        reference,
        // La recherche avance avec la page lue, pas avant : tant que la
        // lecture est en cours, c'est encore l'ancien filtre qui est affiche.
        recherche: rechercheNormalisee,
        page: pagination.page,
        taille: pagination.taille,
        lignes: Array.isArray(relu.factures_impayees) ? relu.factures_impayees : [],
        total: pagination.total,
        // `pages` peut valoir 0 quand la dette est vide ; la borne basse est
        // faite ici plutot que laisse a la primitive afficher « page 1 sur 0 ».
        pages: Math.max(1, pagination.pages),
      });
      setRechercheFactures(rechercheNormalisee);
      setFacturesDemandees({ page, taille });
    } catch {
      if (maSequence === sequenceFactures.current) {
        setPanneFactures("Cette page de factures n’a pas pu être lue. Vérifiez la connexion, puis réessayez.");
      }
    } finally {
      if (maSequence === sequenceFactures.current) setLectureEnCours(false);
    }
  }

  /**
   * La saisie ne part jamais directement : elle attend `DELAI_RECHERCHE_MS`
   * sans mouvement, comme la recherche d'espace de cet ecran et celle des
   * sites du tableau de bord. Toute nouvelle recherche repart de la premiere
   * page — la page 3 d'un terme ne contient rien, et l'afficher ferait croire
   * que la recherche n'a rien trouve.
   */
  useEffect(() => {
    const minuteur = setTimeout(() => {
      const normalisee = normaliserRechercheFactures(saisieFactures);
      // Ne relance pas une lecture deja demandee : l'effacement immediat
      // ci-dessous a deja pose la recherche vide avant ce delai.
      if (normalisee === derniereRechercheFactures.current) return;
      void demanderFactures(1, pageCourante.taille, normalisee);
    }, DELAI_RECHERCHE_MS);
    return () => clearTimeout(minuteur);
    // Seule la saisie relance le debounce ; `rechercheFactures` et la taille
    // sont lus comme la valeur precedente, pas comme un declencheur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saisieFactures]);

  /**
   * Effacer rend immediatement la liste non filtree, sans attendre le delai :
   * renoncer a filtrer ne doit pas laisser l'ancien filtre a l'ecran.
   */
  function effacerRechercheFactures() {
    setSaisieFactures("");
    void demanderFactures(1, pageCourante.taille, "");
  }

  /**
   * Relire les factures de la page courante.
   *
   * Pas de boucle d'effet : une lecture declenchee par un clic ne peut pas
   * dependre d'un rendu, sinon un simple changement de propriete de la
   * reponse du tableau de bord relancerait une requete. Le tableau de bord
   * recharge ses sections a chaque ecriture, et la page de factures suit
   * l'ecran : c'est lui qui decide, pas ce composant.
   */
  function revaliderFactures() {
    if (!pageLocale) {
      // L'ecran affiche deja la page du tableau de bord : le panneau vient de la
      // relire, donc la relecture est faite. Inutile d'en poser une seconde.
      return;
    }
    const { page, taille } = pageCourante;
    void demanderFactures(page, taille, rechercheFactures);
  }

  /* ------------------------------------------------------------------ *
   * Messages
   * ------------------------------------------------------------------ */

  const prochainId = useRef(1);

  /**
   * La derniere facture EMISE, telle que le serveur l'a nommee.
   *
   * Elle porte son numero, et c'est le seul endroit de la console ou un
   * administrateur peut le noter : le panneau n'affiche que la page courante des
   * impayes, et l'identifiant technique n'est lisible par personne. Le dire est
   * aussi la seule maniere de verifier l'ecriture apres coup — le bandeau de
   * messages, lui, ne repond que « operation non effectuee » ou « parametres
   * invalides ».
   *
   * Le montant est celui de l'offre facturee, formate ici : le serveur ne renvoie
   * pas le montant d'une facture qu'il vient de creer, et le lire dans la liste
   * relue supposerait que la nouvelle facture y figure deja.
   */
  const [factureEmise, setFactureEmise] = useState<{ numero: string; montant: string; devise: string } | null>(null);

  function avertir(texte: string, ton: Ton = "orange", lien?: LienBandeau) {
    const id = prochainId.current++;
    setMessages((current) => [...current, { id, ton, texte, lien }]);
  }

  function oublier(id: number) {
    setMessages((current) => current.filter((message) => message.id !== id));
  }

  function exporterPageFactures() {
    if (!factures.length) return;
    const contenu = serialiserCsv(
      ["Numéro", "Type", "Espace", "Statut", "Montant (centimes)", "Devise", "Émise le", "Échéance"],
      factures.map((facture) => [
        facture.number,
        "Facture d’abonnement",
        facture.tenant?.name ?? nomDe(facture.tenant_id),
        libelleFactureAbonnement(facture.status),
        facture.amount_cents,
        facture.currency,
        facture.issued_at,
        facture.due_at,
      ]),
    );
    const url = URL.createObjectURL(new Blob([contenu], { type: "text/csv;charset=utf-8" }));
    const lien = document.createElement("a");
    lien.href = url;
    lien.download = `factures-impayees-page-${pageCourante.page}.csv`;
    lien.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  /**
   * Une ecriture, son resultat, et rien de plus.
   *
   * `onAction` affiche deja le motif serveur dans le bandeau global. Ne pas
   * repeter un deuxieme message local : plusieurs alertes identiques masquent
   * l'erreur utile au lieu de la clarifier.
   */
  async function ecrire(body: Record<string, unknown>) {
    return onAction(body);
  }

  /**
   * Relance d'une facture impayee, par le relais console.
   *
   * Le rejeu step-up demande le code personnel sur le 428 du relais, comme
   * les preuves de paiement : dialogue ferme sans code, rien n'est affiche
   * et rien n'est envoye. Un refus du service (deja relancee, adresse
   * introuvable, service e-mail absent...) montre son motif tel quel ; le
   * succes n'est annonce qu'avec les destinataires renvoyes par le backend,
   * puis la page des factures est relue par le mecanisme existant.
   */
  async function relancerFacture(facture: Facture) {
    if (!peutGerer || relanceEnCoursId !== null) return;
    setRelanceEnCoursId(facture.id);
    try {
      const reponse = await fetchAvecReauthentification(construireUrlRelanceFacture(facture.id), {
        method: "POST",
      });
      if (estAnnulationStepUp(reponse)) return;
      const corps = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        const motif = messageRefusRelance(corps, reponse.status);
        avertir(motif, "rouge", lienSiSessionExpiree(motif));
        return;
      }
      const message = messageRelanceEnvoyee(corps);
      if (!message) {
        const motif = messageRefusRelance(corps, reponse.status);
        avertir(motif, "rouge", lienSiSessionExpiree(motif));
        return;
      }
      avertir(message, "vert");
      revaliderFactures();
    } catch {
      avertir("Connexion impossible. La relance n’a pas été envoyée.", "rouge");
    } finally {
      setRelanceEnCoursId(null);
    }
  }

  /** Remplace un choix d'espace par un autre, et se montre si personne ne le voit. */
  function choisirEspace(id: string, nom: string) {
    setEspaceChoisi(id ? { id, nom } : null);
    if (id) setAmene(false);
  }

  if (!billing.disponible) {
    return (
      <PanneauConsole
        titre="Argent indisponible"
        description="La configuration de facturation ne peut pas être lue pour le moment.">
        <div className="notice warning" role="alert">
          <p>Les données de facturation sont indisponibles. La configuration peut être absente ou la lecture temporairement impossible.</p>
          {onReessayer ? (
            <Bouton variante="secondary" type="button" desactive={busy} onClick={onReessayer}>
              Réessayer la lecture
            </Bouton>
          ) : null}
        </div>
      </PanneauConsole>
    );
  }

  const devise = billing.reglage?.default_currency ?? "XOF";
  const offres = billing.plans.filter((p) => p.is_active);
  const nomDe = (id: string) => espaces.find((e) => e.id === id)?.name ?? "Espace";

  const abonnements = billing.abonnements;
  const espaceAbonnementUnique =
    new Set(abonnements.map((abonnement) => abonnement.tenant_id)).size === 1
      ? abonnements[0]
      : null;
  const nomEspaceAbonnement = espaceAbonnementUnique
    ? espaceAbonnementUnique.tenant?.name ?? nomDe(espaceAbonnementUnique.tenant_id)
    : null;

  // L'offre choisie est-elle encore au catalogue ? Le selecteur ne propose que
  // les offres actives, mais le choix reste memorise d'un formulaire a l'autre :
  // on ne souscrit ni ne facture jamais une offre sortie du catalogue.
  const offreChoisie = billing.plans.find((p) => p.id === planId) ?? null;
  const offreObsolete = planId !== "" && (!offreChoisie || !offreChoisie.is_active);

  const factures = pageCourante.lignes;
  const premiere = pageCourante.total ? (pageCourante.page - 1) * pageCourante.taille + 1 : 0;
  const derniere = pageCourante.total
    ? Math.min(pageCourante.page * pageCourante.taille, pageCourante.total)
    : 0;

  /* ------------------------------------------------------------------ *
   * Ecriture confirmee
   * ------------------------------------------------------------------ */

  async function confirmerOperation() {
    if (!operation) return;
    setEnCours(true);
    try {
      if (operation.genre === "resilier") {
        await ecrire({
          kind: "billing_subscription",
          id: operation.id,
          status: "canceled",
          current_period_end: null,
        });
      }
      if (operation.genre === "encaisser") {
        await ecrire({
          kind: "billing_invoice",
          id: operation.id,
          status: "paid",
          paid_at: new Date().toISOString(),
        });
      }
      if (operation.genre === "relancer") {
        await relancerFacture(operation.facture);
      }
      if (operation.genre === "couper_acces") {
        await ecrire({ kind: "billing_settings", id: ID_LIGNE_REGLAGES, require_active_subscription: true });
      }
    } finally {
      setEnCours(false);
      setOperation(null);
    }
  }

  return (
    <div className={`console-page ${styles.page}`}>
      <FileMessages messages={messages} onEffacer={oublier} />

      <PanneauConsole
        id="factures-impayees"
        titre="Factures d’abonnement impayées"
        description="Registre des dettes, trié par ancienneté d’échéance. Consultez-les page par page, exportez cette page en CSV et, avec le droit de gestion, marquez une facture comme payée. Le montant ci-dessus est la somme exacte de toute la dette, y compris les factures qui ne sont pas sur cette page."
        actions={
          <>
            <SelecteurModeAffichage value={modeFactures} onChange={setModeFactures} />
            <Bouton
              variante="ghost"
              type="button"
              disabled={!factures.length || lectureEnCours}
              onClick={exporterPageFactures}>
              Exporter cette page en CSV ({factures.length})
            </Bouton>
          </>
        }>
        <div className={styles.rechercheFactures}>
          <div className={styles.rechercheFacturesChamp}>
            <ChampRecherche
              valeur={saisieFactures}
              onChange={setSaisieFactures}
              onClear={effacerRechercheFactures}
              libelle="Rechercher une facture impayée par numéro ou par espace"
              placeholder="Rechercher par numéro ou espace…"
            />
          </div>
          {rechercheFacturesActive ? (
            <Bouton variante="ghost" type="button" onClick={effacerRechercheFactures}>
              Effacer
            </Bouton>
          ) : null}
        </div>

        <p className={styles.dette}>
          Dette globale :{" "}
          <strong>{montant(billing.total_impaye_cents, devise)}</strong> — somme exacte de
          toutes les factures impayées, toutes pages comprises
          {rechercheFacturesActive ? ", hors recherche, toute la base" : ""}.
        </p>

        {panneFactures ? (
          <>
            <p className="notice warning" role="alert">
              Factures illisibles : {panneFactures} La liste ci-dessous reste celle de la
              dernière lecture réussie : elle ne correspond peut-être plus à la base.
            </p>
            <div className="actions">
              {panneFactures === MESSAGE_SESSION_EXPIREE ? (
                <a className="button-secondary" href="/connexion">
                  Se reconnecter
                </a>
              ) : null}
              <Bouton
                variante="text"
                type="button"
                disabled={lectureEnCours}
                onClick={() => void demanderFactures(pageCourante.page, pageCourante.taille)}
              >
                Réessayer de lire cette page
              </Bouton>
            </div>
          </>
        ) : null}

        {lectureEnCours && !factures.length ? <Squelette lignes={6} colonnes={4} /> : null}

        {!lectureEnCours && factures.length === 0 ? (
          <EtatVide
            titre={
              rechercheFactures && pageCourante.total === 0
                ? "Aucune facture impayée pour cette recherche."
                : billing.factures_impayees_pagination.total
                  ? "Aucune facture sur cette page."
                  : "Aucune facture en attente."
            }
            description={
              rechercheFactures && pageCourante.total === 0
                ? `Aucune facture impayée ne correspond à « ${rechercheFactures} ». Vérifiez le numéro ou le nom de l’espace, ou effacez la recherche.`
                : billing.factures_impayees_pagination.total
                  ? `Les ${billing.factures_impayees_pagination.total} factures impayées existent : la page demandée n’en rapporte aucune. Revenez à la première page.`
                  : "Aucune facture ouverte ni irrécouvrable n’est enregistrée dans la base."
            }
          >
            {rechercheFactures && pageCourante.total === 0 ? (
              <div className="actions">
                <Bouton variante="text" type="button" onClick={effacerRechercheFactures}>
                  Effacer la recherche
                </Bouton>
              </div>
            ) : billing.factures_impayees_pagination.total ? (
              <div className="actions">
                <Bouton
                  variante="text"
                  type="button"
                  onClick={() => void demanderFactures(1, pageCourante.taille)}
                >
                  Revenir à la première page
                </Bouton>
              </div>
            ) : null}
          </EtatVide>
        ) : (
          <SuiviDossiers type="billing_invoice" ids={factures.map((facture) => facture.id)}>
          <TableauDonnees
            lignes={factures}
            cleLigne={(f) => f.id}
            resume={
              pageCourante.total
                ? `Factures impayées ${premiere} à ${derniere} sur ${pageCourante.total.toLocaleString("fr-FR")}${rechercheFactures ? ` pour « ${rechercheFactures} »` : ""}, de la plus ancienne échéance à la plus récente.`
                : "Aucune facture en attente."
            }
            modeAffichage={modeFactures}
            carteMobile={{ titre: (f) => f.number, colonnes: ["espace", "emise", "echeance", "statut", "montant", "actions"] }}
            colonnes={[
              {
                cle: "numero",
                titre: "Numéro",
                rendu: (f) => (
                  <>
                    <strong className={styles.numero}>{f.number}</strong>
                    {factureEpingleeId === f.id ? <small>Facture cherchée depuis la recherche globale</small> : null}
                  </>
                ),
              },
              {
                cle: "espace",
                titre: "Espace",
                rendu: (f) => f.tenant?.name ?? nomDe(f.tenant_id),
              },
              {
                cle: "emise",
                titre: "Émise",
                rendu: (f) => date(f.issued_at),
              },
              {
                cle: "echeance",
                titre: "Échéance",
                rendu: (f) => {
                  const depassee = echue(f.due_at);
                  return (
                    <>
                      {date(f.due_at)}
                      {depassee ? <small className={styles.echue}>échue</small> : null}
                    </>
                  );
                },
              },
              {
                cle: "statut",
                titre: "Statut",
                rendu: (f) => (
                  <>
                    <Badge ton={TON_STATUT_FACTURE_ABONNEMENT[f.status] ?? "neutre"}>{libelleFactureAbonnement(f.status)}</Badge>
                    <SelecteurSuivi id={f.id} libelle={`la facture ${f.number}`} lectureSeule={!peutGerer} />
                  </>
                ),
              },
              {
                cle: "montant",
                titre: "Montant",
                aligne: "droite",
                rendu: (f) => <strong className={styles.montant}>{montant(f.amount_cents, f.currency)}</strong>,
              },
              {
                cle: "actions",
                titre: "Actions",
                rendu: (f) => (
                  <div className="actions">
                    <Bouton
                      variante="text"
                      disabled={!peutGerer || busy || relanceEnCoursId !== null || f.status !== "open"}
                      chargement={relanceEnCoursId === f.id}
                      title={
                        f.status !== "open"
                          ? "Relance réservée aux factures ouvertes (impayées)."
                          : peutGerer
                            ? undefined
                            : "Lecture seule : la relance exige le droit de facturation."
                      }
                      onClick={() => setOperation({ genre: "relancer", facture: f })}
                    >
                      {relanceEnCoursId === f.id ? "Relance en cours…" : "Relancer"}
                    </Bouton>
                    {peutGerer ? (
                      <Bouton
                        variante="secondary"
                        disabled={busy}
                        onClick={() =>
                          setOperation({
                            genre: "encaisser",
                            id: f.id,
                            numero: f.number,
                            montant: montant(f.amount_cents, f.currency),
                          })
                        }
                      >
                        Marquer payée
                      </Bouton>
                    ) : (
                      <span className="muted" aria-label="Aucune action disponible">—</span>
                    )}
                  </div>
                ),
              },
            ]}
          />
          </SuiviDossiers>
        )}

        <div className={styles.barre}>
          <Pagination
            page={pageCourante.page}
            pages={pageCourante.pages}
            total={pageCourante.total}
            taille={pageCourante.taille}
            libelle="factures"
            onPage={(page) => void demanderFactures(page, pageCourante.taille)}
            onTaille={(taille) => void demanderFactures(1, taille)}
            tailles={TAILLES_FACTURES}
            /* `pages` vaut 0 quand la dette est vide ; une borne basse a 1 evite
               d'annoncer « page 1 sur 0 » sur un registre vide. */
            totalApproximatif={false}
          />
          <p className="muted">
            {pageLocale ? (
              <>
                Page lue par cet écran, en dehors du décompte global : les abonnements
                et le revenu mensuel restent ceux des espaces affichés par le
                tableau de bord.
              </>
            ) : (
              <>
                Ces factures sont le registre des dettes de la base entière ; la liste
                ci-dessus n’en montre qu’une page, et le montant total n’est jamais
                tronqué.
              </>
            )}
          </p>
        </div>
      </PanneauConsole>

      <div className="panel-grid">
      {/* Ordre par tache : apres les impayees, l'encaissement. Le selecteur
          du comptoir (`PanneauPreuvesPaiement`) part de la page courante mais
          cherche aussi dans toute la base via `factures_q` (meme lecture que
          la liste ci-dessus), donc une facture hors page reste encaissable. */}
      <PanneauPreuvesPaiement peutGerer={peutGerer} facturesImpayees={factures} />

      <PanneauConsole titre="Encaissement" description={billing.situation?.message}>
        {billing.situation && !billing.situation.configure ? (
          <p className="notice">
            Aucun prestataire de paiement n’est branché. Les factures sont
            enregistrées puis réglées à la main. Rien n’est simulé : tant qu’un
            prestataire n’est pas configuré, le système ne dira jamais qu’un
            paiement a abouti.
          </p>
        ) : null}
      </PanneauConsole>

      <PanneauConsole
        titre="Coupure d’accès"
        description="Si ce réglage est activé, les routes métier sont suspendues uniquement après l’échéance d’une facture impayée. Une facture encore dans son délai de règlement ne coupe pas l’accès.">
        {peutGerer ? <label className="switch">
          <input
            type="checkbox"
            checked={billing.reglage?.require_active_subscription ?? false}
            disabled={busy}
            onChange={(event) => {
              // Couper l'acces a des donnees n'est pas un réglage que l'on
              // decoche en passant : la consequence est nommee, et la
              // confirmation existe. De/reactiver, en revanche, redonne ce qui
              // manque — ce n'est pas destructeur, et une confirmation pour
              // rendre un service serait un obstacle.
              if (event.target.checked) {
                setOperation({ genre: "couper_acces" });
                return;
              }
              void onAction({ kind: "billing_settings", id: ID_LIGNE_REGLAGES, require_active_subscription: false });
            }}
          />
          Suspendre les espaces après une facture échue impayée
        </label> : (
          <p className="muted">
            Coupure d’accès : {billing.reglage?.require_active_subscription ? "activée" : "désactivée"}.
          </p>
        )}
      </PanneauConsole>
      </div>

      <PanneauConsole
        titre={rechercheEspace && nomEspaceAbonnement ? `Abonnements · ${nomEspaceAbonnement}` : "Abonnements"}
        description="Recherchez un espace dans le champ au-dessus pour consulter son abonnement. À l’échéance, le renouvellement émet une facture ; aucun prélèvement récurrent n’est lancé automatiquement."
        actions={<SelecteurModeAffichage value={modeAbonnements} onChange={setModeAbonnements} />}>
        {!rechercheEspace ? (
          <EtatVide
            titre="Recherchez un espace pour afficher son abonnement."
            description="Utilisez la recherche d’espace au-dessus de cette page : les abonnements des autres espaces ne seront plus affichés en liste."
          />
        ) : abonnements.length === 0 ? (
          <EtatVide
            titre="Aucun abonnement pour les espaces correspondant à cette recherche."
            description="Essayez un autre nom ou identifiant d’espace."
          />
        ) : (
          <SuiviDossiers type="subscription" ids={abonnements.map((abonnement) => abonnement.id)}>
          <TableauDonnees
            lignes={abonnements}
            cleLigne={(a) => a.id}
            modeAffichage={modeAbonnements}
            carteMobile={{ titre: (a) => a.tenant?.name ?? nomDe(a.tenant_id) }}
            resume={`${abonnements.length} ${abonnements.length === 1 ? "abonnement" : "abonnements"} pour la recherche « ${rechercheEspace} »`}
            colonnes={[
              {
                cle: "espace",
                titre: "Espace",
                rendu: (a) => (
                  <>
                    <strong>{a.tenant?.name ?? nomDe(a.tenant_id)}</strong>
                    <small>{a.tenant?.slug ?? ""}</small>
                  </>
                ),
              },
              {
                cle: "offre",
                titre: "Forfait",
                rendu: (a) =>
                  a.plan ? (
                    <>
                      <strong>{a.plan.name}</strong>
                      <small>
                        {perimetre(a.current_period_start)} → {perimetre(a.current_period_end)}
                      </small>
                    </>
                  ) : (
                    <span className="muted">Aucun forfait</span>
                  ),
              },
              {
                cle: "statut",
                titre: "Statut",
                rendu: (a) => {
                  const echueApres = echue(a.current_period_end);
                  return (
                    <>
                      <Badge ton={ACTIF.has(a.status) ? "vert" : EN_RETARD.has(a.status) ? "orange" : "neutre"}>
                        {decrireStatutAbonnement(a.status)}
                      </Badge>
                      <SelecteurSuivi
                        id={a.id}
                        libelle={`l’abonnement de ${a.tenant?.name ?? nomDe(a.tenant_id)}`}
                        lectureSeule={!peutGerer}
                      />
                      {echueApres && ACTIF.has(a.status) ? <small>période échue</small> : null}
                    </>
                  );
                },
              },
              {
                cle: "montant",
                titre: "Montant",
                aligne: "droite",
                rendu: (a) =>
                  a.plan ? (
                    <>
                      <strong>{montant(a.plan.price_cents, a.plan.currency)}</strong>
                      <small>{a.plan.billing_interval === "year" ? "par an" : "par mois"}</small>
                    </>
                  ) : (
                    "—"
                  ),
              },
              {
                cle: "renouvellement",
                titre: "Renouvellement",
                rendu: (a) => {
                  const echueApres = echue(a.current_period_end);
                  return (
                    <>
                      {date(a.current_period_end)}
                      {echueApres ? <small className={styles.echue}>échue</small> : null}
                    </>
                  );
                },
              },
              {
                cle: "prochain",
                titre: "Prochaine facture",
                aligne: "droite",
                rendu: (a) =>
                  a.status !== "canceled" && !a.cancel_at_period_end && a.plan ? (
                    <>
                      <strong>{montant(a.plan.price_cents, a.plan.currency)}</strong>
                      <small>à partir du {date(a.current_period_end)}</small>
                    </>
                  ) : (
                    <span className="muted">
                      {a.status === "canceled"
                        ? "Abonnement résilié"
                        : a.cancel_at_period_end
                          ? "Résiliation programmée"
                          : "Aucun débit"}
                    </span>
                  ),
              },
              {
                cle: "actions",
                titre: "Actions",
                rendu: (a) => {
                  if (!peutGerer) return <span className="muted" aria-label="Aucune action disponible">—</span>;
                  const nom = a.tenant?.name ?? nomDe(a.tenant_id);
                  return (
                    <div className="actions">
                      {a.status !== "active" && a.status !== "trialing" && a.status !== "incomplete" ? (
                        <Bouton
                          variante="secondary"
                          disabled={busy}
                          onClick={() =>
                            void onAction({
                              kind: "billing_subscription",
                              id: a.id,
                              status: "active",
                              current_period_end: null,
                            })
                          }
                        >
                          Réactiver
                        </Bouton>
                      ) : null}
                      {a.status === "incomplete" ? (
                        <span className="muted">En attente du règlement initial</span>
                      ) : null}
                      {a.status !== "canceled" ? (
                        <Bouton
                          variante="text" danger
                          disabled={busy}
                          onClick={() => setOperation({ genre: "resilier", id: a.id, nom, offre: a.plan?.name ?? "abonnement" })}
                        >
                          Résilier
                        </Bouton>
                      ) : null}
                    </div>
                  );
                },
              },
            ]}
          />
          </SuiviDossiers>
        )}
      </PanneauConsole>

      <AdminBillingFormules peutGerer={peutGerer} />

      {peutGerer ? <div className="panel-grid">
      <PanneauConsole
        titre="Souscrire un espace"
        description="Recherchez un espace par son nom ou son identifiant. La liste est paginée côté serveur : les grands espaces clients restent faciles à parcourir sans charger tous les résultats d’un coup.">
        <form
          className="stack"
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            if (offreObsolete) {
              setErreurAbonnement({ champ: "plan", texte: "Ce forfait n’est plus au catalogue. Choisissez un forfait actif." });
              document.getElementById("billing-plan")?.focus();
              return;
            }
            if (!espaceChoisi) {
              setErreurAbonnement({ champ: "espace", texte: "Choisissez un espace et un forfait." });
              document.getElementById("billing-espace")?.focus();
              return;
            }
            if (!planId) {
              setErreurAbonnement({ champ: "plan", texte: "Choisissez un espace et un forfait." });
              document.getElementById("billing-plan")?.focus();
              return;
            }
            setErreurAbonnement(null);
            const ok = await ecrire({
              kind: "billing_subscription",
              tenant_id: espaceChoisi.id,
              plan_id: planId,
              grace_days: Number(grace) || 0,
              status: "active",
            });
            if (ok) {
              setPlanId("");
              setGrace("0");
            } else {
              setErreurAbonnement({ champ: "espace", texte: "L’abonnement n’a pas pu être créé. Le message du serveur est affiché en haut de la console." });
              document.getElementById("billing-espace")?.focus();
            }
          }}
        >
          <label htmlFor="billing-espace">Espace</label>
          <SelecteurEspace
            id="billing-espace"
            nom="espace à abonner"
            valeur={espaceChoisi?.id ?? ""}
            nomValeur={espaceChoisi?.nom ?? null}
            onChange={choisirEspace}
            desactive={busy}
            aScroller={amene}
            invalide={erreurAbonnement?.champ === "espace"}
            idErreur="abonnement-erreur"
          />

          <label htmlFor="billing-plan">Forfait</label>
          <select id="billing-plan" required value={planId} aria-invalid={erreurAbonnement?.champ === "plan"} aria-describedby={erreurAbonnement?.champ === "plan" ? "abonnement-erreur" : undefined} onChange={(e) => setPlanId(e.target.value)}>
            <option value="">—</option>
            {offres.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {montant(p.price_cents, p.currency)} ({p.compatible_site_types?.map((t) => LIBELLES_TYPE_SITE[t] ?? t).join(", ") ?? "tous les types"})
              </option>
            ))}
          </select>

          <label htmlFor="billing-grace">Période de grâce (jours)</label>
          <input
            id="billing-grace"
            type="number"
            inputMode="numeric"
            min={0}
            max={90}
            aria-describedby="billing-grace-aide"
            value={grace}
            onChange={(e) => setGrace(e.target.value)}
          />
          <p className="muted" id="billing-grace-aide">
            La grâce prolonge l’accès après échéance, au lieu de le couper
            brutalement.
          </p>
          {erreurAbonnement ? <p className="notice warning" role="alert" id="abonnement-erreur">{erreurAbonnement.texte}</p> : null}
          <Bouton variante="secondary" chargement={busy} disabled={busy} type="submit">{busy ? "Création…" : "Créer l’abonnement"}</Bouton>
        </form>
      </PanneauConsole>

      <PanneauConsole
        titre="Émettre une facture"
        description="La facture, son numéro et sa ligne de détail sont écrits par la base, en une transaction. Le serveur renvoie le numéro : s’il est affiché ici, la facture existe.">
        <form
          className="stack"
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            if (offreObsolete) {
              setErreurFacture({ champ: "plan", texte: "Ce forfait n’est plus au catalogue. Choisissez un forfait actif." });
              document.getElementById("invoice-plan")?.focus();
              return;
            }
            if (!espaceChoisi) {
              setErreurFacture({ champ: "espace", texte: "Choisissez un espace et un forfait à facturer." });
              document.getElementById("invoice-espace")?.focus();
              return;
            }
            if (!planId) {
              setErreurFacture({ champ: "plan", texte: "Choisissez un espace et un forfait à facturer." });
              document.getElementById("invoice-plan")?.focus();
              return;
            }
            if (fin < debut) {
              setErreurFacture({ champ: "fin", texte: "La fin de période doit suivre le début." });
              document.getElementById("invoice-fin")?.focus();
              return;
            }
            setErreurFacture(null);
            /* L'ecriture passe par `onActionCorps`, pas par `ecrire` : c'est la
               seule des deux qui rende le numero renvoye par `creer_facture()`.
               L'echec est traite de la meme facon que partout ailleurs dans cet
               ecran, pour que le bandeau reste le meme quel que soit le chemin. */
            const reponse = await onActionCorps({
              kind: "billing_invoice",
              tenant_id: espaceChoisi.id,
              plan_id: planId,
              period_start: debut,
              period_end: fin,
              due_days: 15,
            });
            if (!reponse.ok) {
              setErreurFacture({ champ: "espace", texte: "L’émission de la facture n’a pas abouti. Le message du serveur est affiché en haut de la console." });
              document.getElementById("invoice-espace")?.focus();
              return;
            }
            const numero = reponse.corps?.number;
            const deviseFacture = offreChoisie?.currency ?? devise;
            if (typeof numero === "string" && numero.trim()) {
              setFactureEmise({
                numero,
                montant: montant(offreChoisie?.price_cents ?? 0, deviseFacture),
                devise: deviseFacture,
              });
            }
            revaliderFactures();
            setPlanId("");
          }}
        >
          <label htmlFor="invoice-espace">Espace</label>
          <SelecteurEspace
            id="invoice-espace"
            nom="espace à facturer"
            valeur={espaceChoisi?.id ?? ""}
            nomValeur={espaceChoisi?.nom ?? null}
            onChange={choisirEspace}
            desactive={busy}
            aScroller={false}
            invalide={erreurFacture?.champ === "espace"}
            idErreur="facture-erreur"
          />

          <label htmlFor="invoice-plan">Forfait facturé</label>
          <select id="invoice-plan" required value={planId} aria-invalid={erreurFacture?.champ === "plan"} aria-describedby={erreurFacture?.champ === "plan" ? "facture-erreur" : undefined} onChange={(e) => setPlanId(e.target.value)}>
            <option value="">—</option>
            {offres.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {montant(p.price_cents, p.currency)}
              </option>
            ))}
          </select>

          <label htmlFor="invoice-debut">Début de période</label>
          <input
            id="invoice-debut"
            type="date" lang="fr"
            required
            value={debut}
            onChange={(e) => setDebut(e.target.value)}
          />
          <label htmlFor="invoice-fin">Fin de période</label>
          <input id="invoice-fin" type="date" lang="fr" required aria-invalid={erreurFacture?.champ === "fin"} aria-describedby={erreurFacture?.champ === "fin" ? "facture-erreur" : undefined} value={fin} onChange={(e) => setFin(e.target.value)} />

          {erreurFacture ? <p className="notice warning" role="alert" id="facture-erreur">{erreurFacture.texte}</p> : null}
          <Bouton variante="secondary" chargement={busy} disabled={busy} type="submit">{busy ? "Émission…" : "Émettre la facture"}</Bouton>
        </form>
      </PanneauConsole>
      </div> : null}

      {factureEmise ? (
        <div className={styles.annonce}>
          <p>
              Facture {factureEmise.numero} enregistrée pour {factureEmise.montant}. Elle est à
              régler avant son échéance.
          </p>
          <small>
            Le numéro vient de la base, pas d’un compteur du navigateur : c’est la preuve que
            la facture existe. En cas de doublon, c’est ce numéro qu’il faut citer.
          </small>
        </div>
      ) : null}


      <Confirmation
        ouvert={operation !== null}
        titre={operation?.genre === "resilier"
          ? `Résilier l’abonnement de « ${operation.nom} » ?`
          : operation?.genre === "relancer"
            ? `Relancer la facture « ${operation.facture.number} » ?`
            : operation ? TEXTES_OPERATION[operation.genre].titre : ""}
        description={operation?.genre === "resilier"
          ? `${operation.offre} · ${TEXTES_OPERATION.resilier.description}`
          : operation?.genre === "relancer"
            ? `${operation.facture.tenant?.name ?? nomDe(operation.facture.tenant_id)} · ${montant(operation.facture.amount_cents, operation.facture.currency)} · ${TEXTES_OPERATION.relancer.description}`
            : operation ? TEXTES_OPERATION[operation.genre].description : undefined}
        libelleConfirmer={operation ? TEXTES_OPERATION[operation.genre].valider : undefined}
        ton="rouge"
        enCours={enCours || busy}
        onConfirmer={() => void confirmerOperation()}
        onAnnuler={() => setOperation(null)}
      />
    </div>
  );
}
