"use client";

/* eslint-disable react-hooks/set-state-in-effect -- Voir la note sous l'effet
   de lecture : le reglage est le resultat d'une reponse Reseau, jamais d'un
   calcul de rendu. La regle React Compiler ne distingue pas les deux, et
   signale ce motif d'initialisation comme un changement sync d'etat. */

import { useCallback, useEffect, useMemo, useState } from "react";

import { Badge, Bouton, ChargementConsole, EtatVide, FileMessages, Pagination } from "@/components/ui";
import {
  LIBELLE_BOUTON_DEFAUT,
  NIVEAUX_URGENCE_BOUTON,
  POSITIONS_BOUTON,
  presenterBoutonFlottant,
  presenterPrestation,
  type BoutonFlottantAffiche,
  type LigneAgenceSettings,
  type LigneService,
  type NiveauUrgenceBouton,
  type PositionBouton,
} from "@/lib/agency-shared-contract";

import type { DemandeConfirmation } from "./admin/etats";
import { useFileMessages } from "./admin/etats";
import { estAnnulationStepUp, fetchAvecReauthentification, lienSiSessionExpiree, MESSAGE_SESSION_EXPIREE } from "./admin/reauthentification";
import styles from "./admin-agency-config.module.css";
import { PanneauConsole } from "./admin/console-ui";

/**
 * Configuration de l'agence : identite, bouton flottant, catalogue des
 * prestations.
 *
 * ---------------------------------------------------------------------------
 * UNE SEULE AGENCE, PAS UNE CONFIGURATION PAR SITE
 * ---------------------------------------------------------------------------
 * `agency_settings` porte une ligne unique, `id = true`. L'identite et le
 * bouton flottant de cet ecran s'appliquent donc a TOUS les sites : Royal
 * Shop, Faso Mode, la vitrine. Il n'y a pas de reglage « par boutique » et il
 * n'y en aura pas tant que la table n'en aura pas. La seule chose qui puisse
 * etre reservee a un espace est une PRESTATION, via son `tenant_id`.
 *
 * L'ecran le dit explicitement plutot que de le laisser deviner, parce qu'un
 * administrateur qui reglait un bouton « pour Faso Mode » croirait avoir reglé
 * une boutique, et decouvrirait que Royal Shop a change aussi.
 *
 * ---------------------------------------------------------------------------
 * CE QUE L'ECRAN REFUSE DE FAIRE
 * ---------------------------------------------------------------------------
 *  - afficher des valeurs par defaut avant la reponse : un formulaire vide
 *    pendant le chargement ferait croire que l'agence s'appelle « » ;
 *  - confondre panne et etat vide : le catalogue vide est un etat de depart
 *    reel, la panne est une absence d'information, et le dire « aucune donnee »
 *    dans les deux cas est un mensonge ;
 *  - inventer une ligne d'exemple pour remplir un tableau vide ;
 *  - supprimer sans avoir explique : la desactivation est proposee en premier,
 *    parce qu'elle repond au meme besoin — ne plus proposer la prestation — sans
 *    detruire l'historique.
 *
 * Contrat appele, celui de `app/api/admin/agency/config` :
 *
 *   GET    /api/admin/agency/config
 *          -> 200 { configuration, bouton, catalogue: { services,
 *                    demandes_par_service, comptage_tronque }, formules, espaces }
 *          `bouton` est deja passe par `presenterBoutonFlottant` : l'apercu de
 *          cet ecran et l'affichage des sites clients utilisent donc la meme
 *          fonction. Toute ecriture est suivie d'une relecture complete, pour
 *          n'afficher que ce que la base a reellement enregistre.
 *
 *   PATCH  /api/admin/agency/config
 *          -> { ok: true } ou { ok: true, demandes_orphelines: n }
 *          `kind` : `identite`, `bouton`, `prestation_creer`,
 *          `prestation_modifier`, `prestation_activer`, `prestation_ordonner`,
 *          `prestation_supprimer`. Le serveur refuse un code de modification
 *          inconnu ; le navigateur n'invente aucun champ d'etat.
 */

const URL_CONFIG = "/api/admin/agency/config";

/** Bornes de saisie, alignees sur la validation du serveur. */
const PRIX_MAX_CENTS = 100_000_000;
const DELAI_MAX_HEURES = 8760;

// ----------------------------------------------------------------------------
// Formes de la reponse
// ----------------------------------------------------------------------------

/**
 * Une formule d'abonnement (`billing_plans`), proposee dans le formulaire d'une
 * prestation. Deliberement pas « offre » : `/api/admin` gere de son cote les
 * offres marketing de `agency_offers`, et un seul mot pour deux tables aurait
 * fait croire qu'un abonnement dependait d'un texte publicitaire.
 */
type Formule = { id: string; code: string; name: string; is_active: boolean };
type Espace = { id: string; name: string; slug: string };

type Configuration = {
  agence: LigneAgenceSettings;
  bouton: BoutonFlottantAffiche;
  services: LigneService[];
  demandes_par_service: Record<string, number>;
  comptage_tronque: boolean;
  formules: Formule[];
};

type FormulaireIdentite = { name: string; whatsapp: string; email: string; website: string };

type FormulaireBouton = {
  actif: boolean;
  libelle: string;
  message: string;
  position: PositionBouton;
  urgence: NiveauUrgenceBouton;
};

/**
 * Brouillon d'une prestation.
 *
 * Les prix sont saisis en francs CFA, comme partout dans ce back-office : le
 * franc CFA n'a pas de sous-unite, et demander des centimes a l'administrateur
 * l'obligerait a taper deux zéros pour un montant rond. La conversion vers les
 * centimes stockes se fait a l'envoi.
 */
type Brouillon = {
  id: string | null;
  code: string;
  title: string;
  description: string;
  gratuit: boolean;
  prix: string;
  turnaround: string;
  tenant_id: string;
  tenant_name: string;
  billing_plan_id: string;
  is_site_creation: boolean;
  is_training: boolean;
};

const BROUILLON_VIDE: Brouillon = {
  id: null,
  code: "",
  title: "",
  description: "",
  gratuit: true,
  prix: "",
  turnaround: "",
  tenant_id: "",
  tenant_name: "",
  billing_plan_id: "",
  is_site_creation: false,
  is_training: false,
};

/** Un brouillon d'edition reprend la ligne telle qu'elle est en base. */
function brouillonDepuis(ligne: LigneService): Brouillon {
  return {
    id: ligne.id,
    code: ligne.code,
    title: ligne.title,
    description: ligne.description ?? "",
    gratuit: ligne.is_free === true,
    prix: ligne.price_cents === null || ligne.price_cents === undefined ? "" : String(Math.round(ligne.price_cents / 100)),
    turnaround: ligne.turnaround_hours === null || ligne.turnaround_hours === undefined ? "" : String(ligne.turnaround_hours),
    tenant_id: ligne.tenant_id ?? "",
    tenant_name: ligne.espace_nom ?? "",
    billing_plan_id: ligne.billing_plan_id ?? "",
    is_site_creation: ligne.is_site_creation === true,
    is_training: ligne.is_training === true,
  };
}

// ----------------------------------------------------------------------------
// Erreurs d'API
// ----------------------------------------------------------------------------

/**
 * Une erreur porte le champ qu'elle vise, quand le serveur l'a designe.
 *
 * C'est ce qui permet d'ecrire le message sous le bon champ plutot qu'en haut
 * d'un formulaire, ou l'administrateur ne sait pas ce qu'il doit corriger.
 */
class ErreurApi extends Error {
  constructor(
    readonly champ: string | null,
    message: string,
  ) {
    super(message);
    this.name = "ErreurApi";
  }
}

function raisonDe(erreur: unknown) {
  if (erreur instanceof Error && erreur.message) return erreur.message;
  return "La configuration n’a pas pu aboutir.";
}

/** Phrase francaise, jamais le message brut de la base. */
function erreurDeReponse(reponse: Response, corps: unknown) {
  if (reponse.status === 401) return new ErreurApi(null, MESSAGE_SESSION_EXPIREE);
  if (reponse.status === 403) return new ErreurApi(null, "Ce compte n’a pas les droits d’administration de la plateforme.");
  if (reponse.status === 404) {
    return new ErreurApi(null, `La route ${URL_CONFIG} n’existe pas sur ce déploiement. L’onglet ne peut rien enregistrer.`);
  }
  const enveloppe = corps && typeof corps === "object" ? (corps as Record<string, unknown>) : null;
  const message = enveloppe && typeof enveloppe.error === "string" ? enveloppe.error.trim() : "";
  const champ = enveloppe && typeof enveloppe.champ === "string" ? enveloppe.champ.trim() : "";
  return new ErreurApi(
    champ || null,
    message || `Le serveur a refusé la modification (code ${reponse.status}).`,
  );
}

// ----------------------------------------------------------------------------
// Lecture honnete de la reponse
// ----------------------------------------------------------------------------

function texte(valeur: unknown, defaut = "") {
  return typeof valeur === "string" && valeur.trim() ? valeur.trim() : defaut;
}

function nombre(valeur: unknown): number | null {
  if (typeof valeur === "number" && Number.isFinite(valeur)) return valeur;
  if (typeof valeur === "string" && valeur.trim() && Number.isFinite(Number(valeur))) return Number(valeur);
  return null;
}

/**
 * Une reponse illisible est refusee en entier.
 *
 * Afficher un catalogue ampute ferait croire a l'administrateur que des
 * prestations n'existent pas, alors que l'API n'a pas su les nommer. On
 * renvoie donc une panne explicite plutot qu'un ecran a moitie plein.
 */
function lireConfig(brut: unknown): { config: Configuration } | { erreur: string } {
  if (!brut || typeof brut !== "object") return { erreur: "Réponse vide ou illisible." };
  const enveloppe = brut as Record<string, unknown>;

  const agence = enveloppe.configuration;
  if (!agence || typeof agence !== "object") {
    return { erreur: "La réponse ne contient pas la configuration de l’agence." };
  }
  const ligne = agence as Record<string, unknown>;
  // `agency_settings` est un SINGULON : la ligne porte `id = true`. Une autre
  // valeur signifierait que la lecture a ramene autre chose, et appliquer des
  // reglages sur cette lecture serait faux.
  if (ligne.id !== true) {
    return { erreur: "La configuration renvoyée n’est pas la ligne unique de l’agence (id ≠ true). Rien n’est affiché plutôt qu’un réglage appliqué à la mauvaise ligne." };
  }
  const nom = texte(ligne.name);
  if (!nom) return { erreur: "Le nom de l’agence est absent de la réponse : les formulaires resteraient vides." };

  const enveloppeCatalogue = enveloppe.catalogue;
  const servicesBruts = enveloppeCatalogue && typeof enveloppeCatalogue === "object" ? (enveloppeCatalogue as Record<string, unknown>).services : null;
  if (!Array.isArray(servicesBruts)) {
    return { erreur: "La réponse ne contient pas de catalogue exploitable." };
  }

  const services: LigneService[] = [];
  for (const element of servicesBruts) {
    if (!element || typeof element !== "object") {
      return { erreur: "Une ligne du catalogue est illisible. Rien n’est affiché plutôt qu’une liste incomplète." };
    }
    const service = element as Record<string, unknown>;
    const id = texte(service.id);
    const code = texte(service.code);
    const titre = texte(service.title);
    if (!id || !code || !titre) {
      return { erreur: "Une prestation du catalogue n’a pas d’identifiant, de code ou de titre : elle ne peut être ni enregistrée ni affichée." };
    }
    services.push({
      id,
      tenant_id: texte(service.tenant_id) || null,
      espace_nom: texte(service.espace_nom) || null,
      code,
      title: titre,
      description: texte(service.description) || null,
      price_cents: nombre(service.price_cents),
      currency: texte(service.currency, "XOF"),
      is_free: service.is_free === true,
      billing_plan_id: texte(service.billing_plan_id) || null,
      is_site_creation: service.is_site_creation === true,
      is_training: service.is_training === true,
      turnaround_hours: nombre(service.turnaround_hours),
      is_active: service.is_active !== false,
      sort_order: nombre(service.sort_order) ?? 0,
      created_at: texte(service.created_at),
    });
  }
  services.sort((a, b) => a.sort_order - b.sort_order);

  const demandes: Record<string, number> = {};
  const source = enveloppeCatalogue && typeof enveloppeCatalogue === "object" ? (enveloppeCatalogue as Record<string, unknown>).demandes_par_service : null;
  if (source && typeof source === "object") {
    for (const [cle, valeur] of Object.entries(source as Record<string, unknown>)) {
      const compte = nombre(valeur);
      if (compte !== null) demandes[cle] = Math.max(0, Math.round(compte));
    }
  }

  const formules: Formule[] = [];
  for (const element of Array.isArray(enveloppe.formules) ? enveloppe.formules : []) {
    if (!element || typeof element !== "object") continue;
    const formule = element as Record<string, unknown>;
    const id = texte(formule.id);
    if (!id) continue;
    formules.push({ id, code: texte(formule.code), name: texte(formule.name, "Formule sans nom"), is_active: formule.is_active !== false });
  }

  const boutonBrut = enveloppe.bouton;
  const bouton = presenterBoutonFlottant(
    {
      actif: ligne.bouton_flottant_actif === true,
      libelle: texte(ligne.bouton_flottant_libelle) || null,
      message: texte(ligne.bouton_flottant_message) || null,
      position: texte(ligne.bouton_flottant_position) || null,
      urgence: texte(ligne.bouton_flottant_urgence) || null,
    },
    texte(ligne.whatsapp) || null,
  );

  return {
    config: {
      agence: {
        id: true,
        name: nom,
        whatsapp: texte(ligne.whatsapp) || null,
        email: texte(ligne.email) || null,
        website: texte(ligne.website) || null,
        updated_at: texte(ligne.updated_at),
        bouton_flottant_actif: ligne.bouton_flottant_actif === true,
        bouton_flottant_libelle: texte(ligne.bouton_flottant_libelle) || null,
        bouton_flottant_message: texte(ligne.bouton_flottant_message) || null,
        bouton_flottant_position: texte(ligne.bouton_flottant_position) || null,
        bouton_flottant_urgence: texte(ligne.bouton_flottant_urgence) || null,
      },
      // La presentation vient du contrat partage, mais la visibilite recalculee
      // ici : l'apercu doit dire la MEME chose que la reponse du serveur, sinon
      // l'ecran contredirait l'API qu'il appelle.
      bouton: boutonBrut && typeof boutonBrut === "object" ? { ...bouton, ...(boutonBrut as Partial<BoutonFlottantAffiche>) } : bouton,
      services,
      demandes_par_service: demandes,
      comptage_tronque:
        enveloppeCatalogue && typeof enveloppeCatalogue === "object" ? (enveloppeCatalogue as Record<string, unknown>).comptage_tronque === true : false,
      formules,
    },
  };
}

// ----------------------------------------------------------------------------
// Conversion des saisies
// ----------------------------------------------------------------------------

/** Francs CFA saisis -> centimes stockes. Le franc CFA n'a pas de sous-unite. */
function prixEnCents(saisie: string): number | null {
  const francs = Number(saisie);
  if (!saisie.trim() || !Number.isFinite(francs) || francs <= 0) return null;
  return Math.round(francs) * 100;
}

function delaiHeures(saisie: string): number | null {
  const heures = Number(saisie);
  if (!saisie.trim() || !Number.isFinite(heures) || !Number.isInteger(heures) || heures <= 0) return null;
  return heures;
}

// ----------------------------------------------------------------------------
// Apercu du bouton flottant
// ----------------------------------------------------------------------------

/**
 * Apercu du bouton, tel que le verra le visiteur du site.
 *
 * Ce qui est reproduit : la position, le libelle, la bulle d'accueil, l'etat
 * actif/inactif et la mise en avant. Ce qui ne l'est pas : les couleurs et la
 * typographie du site client, qui dependent de son modele. Le dire evite qu'un
 * administrateur croie avoir reglé un theme, alors qu'il a regle un contenu.
 *
 * L'urgence n'est jamais portee par la couleur seule : une pastille d'exclamation
 * et un libelle explicite l'accompagnent, pour qu'elle se lise aussi en daltonisme,
 * au niveau de contraste le plus bas, ou sur un site en contraste force.
 */
function ApercuBouton({ bouton, position, urgence }: { bouton: BoutonFlottantAffiche; position: PositionBouton; urgence: NiveauUrgenceBouton }) {
  const aGauche = position === "bas_gauche";
  const marque = urgence === "marque";
  const sansCible = bouton.lien_whatsapp === null;

  return (
    <div className={styles.apercu}>
      <p className={`eyebrow ${styles.apercuTitre}`}>APERÇU SUR LE SITE</p>
      <div className={styles.cadre}>
        <div className={styles.lignes} aria-hidden="true">
          <span />
          <span />
          <span />
        </div>

        <div className={`${styles.ancrage} ${aGauche ? styles.ancrageGauche : ""}`}>
          {bouton.bulle_libelle ? <span className={styles.bulle}>{bouton.bulle_libelle}</span> : null}

          <span
            className={[
              styles.pastille,
              marque ? styles.pastilleMarque : "",
              bouton.visible ? "" : styles.pastilleInactive,
            ]
              .filter(Boolean)
              .join(" ")}
          >
            {marque ? <span aria-hidden="true">!</span> : null}
            {bouton.visible ? bouton.libelle : "Bouton désactivé"}
          </span>
        </div>
      </div>

      <p className={`muted ${styles.note}`}>
        {bouton.visible ? null : (
          <>
            {sansCible
              ? "Le bouton n’apparaîtra sur aucun site : aucun numéro de WhatsApp n’est enregistré. Un bouton sans cible est une promesse que le site ne tient pas. "
              : "Le bouton est désactivé : aucun site ne l’affiche. "}
          </>
        )}
        {bouton.bulle_libelle
          ? "La bulle d’accueil s’affiche avant toute saisie, au-dessus du bouton. "
          : "Aucune bulle d’accueil n’est enregistrée : le visiteur voit seulement le bouton. "}
        {marque
          ? "Mise en avant : couleur d’accent, contour et point d’exclamation."
          : "Affichage sobre : la couleur d’accent du site."}
      </p>
      <p className={`muted ${styles.note}`}>
        Les couleurs et la typographie dépendent du modèle du site client : cet aperçu montre
        ce que vous réglez ici, pas l’habillage final.
      </p>
    </div>
  );
}

// ----------------------------------------------------------------------------
// Formulaire de prestation
// ----------------------------------------------------------------------------

/**
 * Saisie d'une prestation, creation ou modification.
 *
 * Les regles de coherence gratuit / prix / abonnement sont verifiees ici avant
 * l'envoi, parce qu'elles sont des consequences directes du bouton coche et non
 * des fautes de frappe : verrouille des que le prix est vide pour une prestation
 * payante, l'administrateur voit pourquoi avant de cliquer, et pas apres un
 * aller-retour serveur.
 */
function FormulairePrestation({
  brouillon,
  formules,
  nouveau,
  occupe,
  erreurs,
  onChange,
  onValider,
  onAnnuler,
}: {
  brouillon: Brouillon;
  formules: Formule[];
  nouveau: boolean;
  occupe: boolean;
  erreurs: Record<string, string>;
  onChange: (patch: Partial<Brouillon>) => void;
  onValider: () => void;
  onAnnuler: () => void;
}) {
  const [saisieEspace, setSaisieEspace] = useState("");
  const [rechercheEspace, setRechercheEspace] = useState("");
  const [pageEspace, setPageEspace] = useState(1);
  const [reessaiEspaces, setReessaiEspaces] = useState(0);
  const [resultatEspaces, setResultatEspaces] = useState<{
    cle: string;
    espaces: Espace[];
    page: { page: number; pages: number; total: number; taille: number };
    erreur: string | null;
  } | null>(null);
  const prixVide = brouillon.prix.trim() === "";
  const prixInvalide = !prixVide && (!Number.isFinite(Number(brouillon.prix)) || Number(brouillon.prix) <= 0);
  const prixTropGrand = !prixInvalide && Number.isFinite(Number(brouillon.prix)) && Math.round(Number(brouillon.prix)) * 100 > PRIX_MAX_CENTS;
  const delaiInvalide = brouillon.turnaround.trim() !== "" && (!Number.isInteger(Number(brouillon.turnaround)) || Number(brouillon.turnaround) <= 0);
  const delaiTropGrand = !delaiInvalide && Number(brouillon.turnaround) > DELAI_MAX_HEURES;

  const prixIncoherent = brouillon.gratuit
    ? !prixVide
    : brouillon.is_site_creation
      ? prixVide || prixInvalide || prixTropGrand
      : prixInvalide || prixTropGrand;
  const codeInvalide = brouillon.code.trim() !== "" && !/^[a-z0-9][a-z0-9_-]*$/.test(brouillon.code.trim());
  const bloqué =
    occupe ||
    brouillon.code.trim().length < 2 ||
    brouillon.title.trim().length < 3 ||
    codeInvalide ||
    prixIncoherent ||
    delaiInvalide ||
    delaiTropGrand;

  const formuleChoisie = formules.find((formule) => formule.id === brouillon.billing_plan_id) ?? null;
  const cleEspaces = `${rechercheEspace}|${pageEspace}`;
  const resultatEspacesAJour = resultatEspaces?.cle === cleEspaces ? resultatEspaces : null;
  const rechercheEspaceEnCours = saisieEspace.trim() !== rechercheEspace;
  const chargementEspaces = rechercheEspaceEnCours ||
    (Boolean(rechercheEspace) && !resultatEspacesAJour);

  useEffect(() => {
    const minuteur = window.setTimeout(() => {
      setRechercheEspace(saisieEspace.trim());
      setPageEspace(1);
    }, 250);
    return () => window.clearTimeout(minuteur);
  }, [saisieEspace]);

  useEffect(() => {
    if (!rechercheEspace) return;
    const controleur = new AbortController();
    const cle = cleEspaces;
    const parametres = new URLSearchParams({
      q: rechercheEspace,
      page: String(pageEspace),
    });
    void fetch(`/api/admin/agency/espaces?${parametres}`, {
      cache: "no-store",
      signal: controleur.signal,
    })
      .then(async (reponse) => {
        const corps = await reponse.json().catch(() => null);
        if (!reponse.ok) {
          throw new Error(
            typeof corps?.error === "string"
              ? corps.error
              : "Les espaces clients sont momentanément indisponibles.",
          );
        }
        const pagination = corps?.pagination;
        if (
          !Array.isArray(corps?.espaces)
          || !corps.espaces.every((espace: unknown): espace is Espace =>
            Boolean(
              espace
              && typeof espace === "object"
              && "id" in espace
              && typeof espace.id === "string"
              && "name" in espace
              && typeof espace.name === "string"
              && "slug" in espace
              && typeof espace.slug === "string",
            ))
          || typeof pagination?.page !== "number"
          || typeof pagination?.taille !== "number"
          || typeof pagination?.total !== "number"
          || typeof pagination?.pages !== "number"
        ) {
          throw new Error("La recherche des espaces a renvoyé une réponse illisible.");
        }
        return {
          espaces: corps.espaces as Espace[],
          page: pagination as { page: number; pages: number; total: number; taille: number },
        };
      })
      .then((donnees) => {
        if (controleur.signal.aborted) return;
        setResultatEspaces({ cle, ...donnees, erreur: null });
        if (donnees.page.page !== pageEspace) setPageEspace(donnees.page.page);
      })
      .catch((cause: unknown) => {
        if (controleur.signal.aborted) return;
        setResultatEspaces({
          cle,
          espaces: [],
          page: { page: pageEspace, pages: 1, total: 0, taille: 20 },
          erreur: cause instanceof Error
            ? cause.message
            : "Les espaces clients sont momentanément indisponibles.",
        });
      });
    return () => controleur.abort();
  }, [cleEspaces, pageEspace, rechercheEspace, reessaiEspaces]);

  function erreur(id: string) {
    return erreurs[id] ? (
      <p className={`notice warning ${styles.note}`} role="alert" id={`${id}-erreur`}>
        {erreurs[id]}
      </p>
    ) : null;
  }

  return (
    <form
      className="stack"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!bloqué) onValider();
      }}
    >
      {nouveau ? (
        <p className={`muted ${styles.note}`}>
          Une prestation sans espace réservé est proposée à tous les sites. Réservez-la à un
          espace pour qu’elle n’apparaisse que chez ce client.
        </p>
      ) : null}

      <label htmlFor="prestation-code">Code de la prestation</label>
      <input
        id="prestation-code"
        value={brouillon.code}
        // Le code entre dans les liens et dans l'API : le modifier apres coup
        // casserait des adresses deja distribuees.
        readOnly={!nouveau}
        aria-describedby={[
          "aide-code",
          codeInvalide ? "prestation-code-invalide" : null,
          erreurs.code ? "code-erreur" : null,
        ].filter(Boolean).join(" ")}
        aria-invalid={Boolean(erreurs.code) || codeInvalide}
        onChange={(event) => onChange({ code: event.target.value })}
      />
      <p className={`muted ${styles.note}`} id="aide-code">
        {nouveau
          ? "Minuscules, chiffres, tiret et souligné uniquement. Il sert d’adresse dans l’API et les liens."
          : "Le code n’est plus modifiable : il figure dans des liens déjà envoyés. Supprimez la prestation et recréez-la si le code doit changer."}
      </p>
      {codeInvalide ? (
        <p className={`notice warning ${styles.note}`} role="alert" id="prestation-code-invalide">
          Format de code invalide : minuscules, chiffres, tiret et souligné uniquement, en
          commençant par une lettre ou un chiffre.
        </p>
      ) : null}
      {erreur("code")}

      <label htmlFor="prestation-titre">Titre affiché au client</label>
      <input
        id="prestation-titre"
        value={brouillon.title}
        aria-describedby={erreurs.title ? "title-erreur" : undefined}
        aria-invalid={Boolean(erreurs.title)}
        onChange={(event) => onChange({ title: event.target.value })}
      />
      {erreur("title")}

      <label htmlFor="prestation-description">Description (facultative)</label>
      <textarea
        id="prestation-description"
        rows={3}
        value={brouillon.description}
        aria-describedby={erreurs.description ? "description-erreur" : undefined}
        aria-invalid={Boolean(erreurs.description)}
        onChange={(event) => onChange({ description: event.target.value })}
      />

      <label className="switch">
        <input type="checkbox" checked={brouillon.gratuit} disabled={occupe} onChange={(event) => onChange({ gratuit: event.target.checked, billing_plan_id: event.target.checked ? "" : brouillon.billing_plan_id, is_site_creation: event.target.checked ? false : brouillon.is_site_creation, is_training: event.target.checked ? false : brouillon.is_training })} />
        Prestation gratuite
      </label>

      <label htmlFor="prestation-prix">Prix en francs CFA</label>
      <input
        id="prestation-prix"
        type="number"
        min={0}
        step={1}
        inputMode="numeric"
        value={brouillon.prix}
        disabled={occupe || brouillon.gratuit}
        aria-describedby={[
          "aide-prix",
          prixIncoherent && !erreurs.prix_cents ? "prestation-prix-incoherent" : null,
          erreurs.prix_cents ? "prix_cents-erreur" : null,
        ].filter(Boolean).join(" ")}
        aria-invalid={Boolean(erreurs.prix_cents) || prixIncoherent}
        onChange={(event) => onChange({ prix: event.target.value })}
      />
      <p className={`muted ${styles.note}`} id="aide-prix">
        {brouillon.gratuit
          ? "Une prestation gratuite n’a pas de prix : la base refuse d’en enregistrer un."
          : "Montant en francs CFA, sans décimales. Laissez vide pour proposer cette prestation sur devis."}
      </p>
      {prixIncoherent && !erreurs.prix_cents ? (
        <p className={`notice warning ${styles.note}`} role="alert" id="prestation-prix-incoherent">
          {prixVide && brouillon.is_site_creation
            ? "La création d’un site exige un prix fixe."
            : prixVide && !brouillon.gratuit
              ? "Une prestation payante sans prix sera proposée sur devis."
            : "Prix invalide : saisissez un montant strictement positif, laissez-le vide pour un devis, ou cochez « prestation gratuite »."}
        </p>
      ) : null}
      {erreur("prix_cents")}

      <fieldset className={styles.groupeRegles}>
        <legend>Règles liées à l’achat du site</legend>
        <label className="switch">
          <input
            type="checkbox"
            checked={brouillon.is_site_creation}
            disabled={occupe || brouillon.gratuit}
            onChange={(event) =>
              onChange({
                is_site_creation: event.target.checked,
                is_training: event.target.checked ? false : brouillon.is_training,
                billing_plan_id: event.target.checked ? "" : brouillon.billing_plan_id,
              })
            }
          />
          Cette prestation correspond à la création payante d’un site
        </label>
        <label className="switch">
          <input
            type="checkbox"
            checked={brouillon.is_training}
            disabled={occupe || brouillon.gratuit}
            onChange={(event) =>
              onChange({
                is_training: event.target.checked,
                is_site_creation: event.target.checked ? false : brouillon.is_site_creation,
                billing_plan_id: event.target.checked ? "" : brouillon.billing_plan_id,
              })
            }
          />
          Cette prestation est une formation à la gestion du site
        </label>
        <p className={`muted ${styles.note}`}>
          Une formation est incluse une seule fois par site si l’espace a un abonnement actif.
          Les demandes suivantes sont facturées au tarif de renouvellement ci-dessus, ou sur devis
          si aucun montant n’est défini.
        </p>
      </fieldset>

      <label htmlFor="prestation-delai">Délai indicatif en heures (facultatif)</label>
      <input
        id="prestation-delai"
        type="number"
        min={1}
        step={1}
        inputMode="numeric"
        value={brouillon.turnaround}
        aria-describedby={[
          "aide-delai",
          delaiInvalide || delaiTropGrand ? "prestation-delai-invalide" : null,
          erreurs.turnaround_hours ? "turnaround_hours-erreur" : null,
        ].filter(Boolean).join(" ")}
        aria-invalid={Boolean(erreurs.turnaround_hours) || delaiInvalide || delaiTropGrand}
        onChange={(event) => onChange({ turnaround: event.target.value })}
      />
      <p className={`muted ${styles.note}`} id="aide-delai">
        Laissez vide pour une prestation sur rendez-vous. Le délai est indicatif et s’affiche chez
        le client.
      </p>
      {delaiInvalide || delaiTropGrand ? (
        <p className={`notice warning ${styles.note}`} role="alert" id="prestation-delai-invalide">
          Délai invalide : saisissez un nombre entier d’heures, entre 1 et 8 760, ou videz le champ.
        </p>
      ) : null}
      {erreur("turnaround_hours")}

      <label htmlFor="prestation-recherche-espace">Espace réservé</label>
      {brouillon.tenant_id ? (
        <p className="record" role="status">
          Réservée à {brouillon.tenant_name || `l’espace ${brouillon.tenant_id}`}
          <Bouton
            variante="text"
            type="button"
            disabled={occupe}
            onClick={() => onChange({ tenant_id: "", tenant_name: "" })}>
            Proposer à tous les espaces
          </Bouton>
        </p>
      ) : (
        <p className={`muted ${styles.note}`}>Proposée à tous les espaces.</p>
      )}
      <input
        id="prestation-recherche-espace"
        type="search"
        value={saisieEspace}
        disabled={occupe}
        maxLength={120}
        autoComplete="off"
        placeholder="Rechercher par nom ou identifiant"
        aria-describedby={erreurs.tenant_id ? "aide-espace tenant_id-erreur" : "aide-espace"}
        aria-invalid={Boolean(erreurs.tenant_id)}
        onChange={(event) => setSaisieEspace(event.target.value)}
      />
      <p className={`muted ${styles.note}`} id="aide-espace" role="status">
        {resultatEspacesAJour?.erreur
          ?? (chargementEspaces
            ? "Recherche des espaces…"
            : rechercheEspace
              ? `${resultatEspacesAJour?.page.total ?? 0} résultat(s) sur tous les espaces`
              : "Saisissez un nom ou un identifiant pour rechercher un espace.")}
      </p>
      {resultatEspacesAJour?.erreur ? (
        <Bouton
          variante="text"
          type="button"
          disabled={occupe}
          onClick={() => {
            setResultatEspaces(null);
            setReessaiEspaces((valeur) => valeur + 1);
          }}>
          Réessayer
        </Bouton>
      ) : null}
      {!chargementEspaces && rechercheEspace && !resultatEspacesAJour?.erreur ? (
        <div className="stack" aria-label="Résultats de la recherche d’espaces">
          {resultatEspacesAJour?.espaces.map((espace) => (
            <Bouton
              variante="secondary"
              type="button"
              key={espace.id}
              disabled={occupe}
              aria-pressed={brouillon.tenant_id === espace.id}
              onClick={() => onChange({ tenant_id: espace.id, tenant_name: espace.name })}>
              {espace.name} · {espace.slug}
            </Bouton>
          ))}
          {resultatEspacesAJour?.page.total === 0 ? (
            <p className="muted">Aucun espace ne correspond à cette recherche.</p>
          ) : null}
          {resultatEspacesAJour && resultatEspacesAJour.page.pages > 1 ? (
            <Pagination
              page={resultatEspacesAJour.page.page}
              pages={resultatEspacesAJour.page.pages}
              total={resultatEspacesAJour.page.total}
              taille={resultatEspacesAJour.page.taille}
              libelle="espaces"
              onPage={setPageEspace}
            />
          ) : null}
        </div>
      ) : null}
      {erreur("tenant_id")}

      <label htmlFor="prestation-abonnement">Couverte par un abonnement</label>
      <select
        id="prestation-abonnement"
        value={brouillon.billing_plan_id}
        disabled={occupe || brouillon.gratuit || brouillon.is_site_creation || brouillon.is_training || formules.length === 0}
        aria-describedby={erreurs.billing_plan_id ? "aide-abonnement billing_plan_id-erreur" : "aide-abonnement"}
        aria-invalid={Boolean(erreurs.billing_plan_id)}
        onChange={(event) => onChange({ billing_plan_id: event.target.value })}
      >
        <option value="">Facturée séparément</option>
        {formules.map((formule) => (
          <option key={formule.id} value={formule.id}>
            {formule.name}
            {formule.is_active ? "" : " — hors catalogue"}
          </option>
        ))}
      </select>
      <p className={`muted ${styles.note}`} id="aide-abonnement">
        {brouillon.gratuit
          ? "Seule une prestation payante peut être couverte par un abonnement : une prestation gratuite l’est déjà pour tout le monde."
          : brouillon.is_site_creation || brouillon.is_training
            ? "La création de site et la formation sont des prestations payantes à l’unité ; elles ne sont pas couvertes par un abonnement."
            : formules.length === 0
            ? "Aucune formule d’abonnement n’est enregistrée : la prestation sera facturée séparément."
            : formuleChoisie && !formuleChoisie.is_active
              ? "Cette formule n’est plus proposée à la vente. Réactivez-la dans « Argent » avant de l’enregistrer."
              : "Le prix reste affiché tel quel : la réduction dépend de l’abonnement du client, que cette fiche ne connaît pas."}
      </p>
      {erreur("billing_plan_id")}

      <div className="actions">
        <Bouton type="submit" chargement={occupe} disabled={bloqué}>
          {occupe ? "Enregistrement…" : nouveau ? "Ajouter la prestation" : "Enregistrer les modifications"}
        </Bouton>
        <Bouton variante="text" type="button" disabled={occupe} onClick={onAnnuler}>
          Annuler
        </Bouton>
      </div>
    </form>
  );
}

// ----------------------------------------------------------------------------
// Confirmation de suppression
// ----------------------------------------------------------------------------

/**
 * Suppression : la consequence, ecrite avant le clic.
 *
 * Trois etats, et ils ne se ressemblent pas :
 *
 *  - la desactivation, proposee en premier, repond au besoin (« ne plus
 *    proposer cette prestation ») sans detruire l'historique. C'est le bouton
 *    primaire ;
 *  - la suppression, qui retire la ligne du catalogue. Les demandes liees
 *    survivent : `agency_requests.service_id` est en `ON DELETE SET NULL`, et le
 *    libelle recopie au moment de la demande reste lisible dans le suivi. Ce
 *    qui se perd, c'est le lien — plus de fiche a partager, et la demande ne
 *    peut plus etre rattachee a rien ;
 *  - le nombre de demandes concernees, donne quand il est connu, et signale
 *    comme non exhaustif quand le serveur l'a tronque.
 */
function BlocSuppression({
  service,
  demandes,
  tronque,
  occupe,
  onDesactiver,
  onSupprimer,
  onAnnuler,
}: {
  service: LigneService;
  demandes: number;
  tronque: boolean;
  occupe: boolean;
  onDesactiver: () => void;
  onSupprimer: () => void;
  onAnnuler: () => void;
}) {
  return (
    <div className={`stack ${styles.margeHaute}`}>
      <p className={`notice warning ${styles.note}`}>
        <strong>Que se passe-t-il si « {service.title} » est supprimée ?</strong>
        <br />
        {demandes > 0 ? (
          <>
            {demandes} demande{demandes > 1 ? "s" : ""} de prestation {demandes > 1 ? "sont" : "est"} rattachée{demandes > 1 ? "s" : ""} à cette
            prestation. {tronque ? "Le compte communiqué n’est pas exhaustif. " : null}
          </>
        ) : (
          <>Aucune demande ne pointe vers cette prestation. </>
        )}
        Ces demandes ne sont pas supprimées et leur suivi reste lisible : le libellé de la
        prestation y a été recopié au moment de la demande. Ce qui disparaît, c’est le lien :
        la fiche ne peut plus être consultée depuis ces demandes, et la prestation ne peut plus
        être proposée à un client.
      </p>
      <p className={`muted ${styles.note}`}>
        La désactivation répond au même besoin — ne plus proposer cette prestation — sans rien
        perdre. Les demandes passées gardent leur lien complet.
      </p>
      <div className="actions">
        <Bouton type="button" disabled={occupe} onClick={onDesactiver}>
          Désactiver plutôt que supprimer
        </Bouton>
        <Bouton variante="text" danger type="button" disabled={occupe} onClick={onSupprimer}>
          {occupe ? "Suppression…" : "Supprimer définitivement"}
        </Bouton>
        <Bouton variante="text" type="button" disabled={occupe} onClick={onAnnuler}>
          Renoncer
        </Bouton>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------------------
// Ecran
// ----------------------------------------------------------------------------

export function AdminAgencyConfig({
  confirmer,
  peutGerer = true,
}: {
  confirmer: (demande: DemandeConfirmation) => void;
  /** Faux = lecture seule : la route d'écriture exige `agency.manage`. */
  peutGerer?: boolean;
}) {
  // `null` signifie « on ne sait pas encore ». Tant que la configuration n'est
  // pas lue, aucun formulaire n'affiche de valeur : un champ vide pendant le
  // chargement ferait croire que l'agence n'a pas de nom.
  const [config, setConfig] = useState<Configuration | null>(null);
  const [chargement, setChargement] = useState(true);
  const [panne, setPanne] = useState<string | null>(null);
  const [enCours, setEnCours] = useState<string | null>(null);
  const [erreurs, setErreurs] = useState<Record<string, string>>({});
  const [identite, setIdentite] = useState<FormulaireIdentite | null>(null);
  const [bouton, setBouton] = useState<FormulaireBouton | null>(null);
  const [brouillon, setBrouillon] = useState<Brouillon | null>(null);
  const [suppression, setSuppression] = useState<string | null>(null);

  // Les retours d'action passent par la file partagee : deux ecritures
  // successives ne s'ecrasent plus, et un echec reste lisible apres une
  // reussite — ce que le `notice` unique de ce panneau faisait disparaitre.
  const { messages, ajouter, retirer } = useFileMessages();

  const charger = useCallback(async () => {
    try {
      const parametres = new URLSearchParams({ espaces_taille: "1" });
      const reponse = await fetch(`${URL_CONFIG}?${parametres}`, { cache: "no-store" });
      const corps = await reponse.json().catch(() => null);
      if (!reponse.ok) throw erreurDeReponse(reponse, corps);
      const lecture = lireConfig(corps);
      if ("erreur" in lecture) throw new ErreurApi(null, lecture.erreur);
      setConfig(lecture.config);
      // Les formulaires suivent la lecture, et ne la devancent jamais : un
      // formulaire pré-rempli à partir d'une autre valeur afficherait un
      // réglage que la base ne porte pas.
      setIdentite({
        name: lecture.config.agence.name,
        whatsapp: lecture.config.agence.whatsapp ?? "",
        email: lecture.config.agence.email ?? "",
        website: lecture.config.agence.website ?? "",
      });
      setBouton({
        actif: lecture.config.agence.bouton_flottant_actif === true,
        libelle: lecture.config.agence.bouton_flottant_libelle ?? "",
        message: lecture.config.agence.bouton_flottant_message ?? "",
        position: (POSITIONS_BOUTON as readonly string[]).includes(lecture.config.bouton.position) ? lecture.config.bouton.position : "bas_droite",
        urgence: (NIVEAUX_URGENCE_BOUTON as readonly string[]).includes(lecture.config.bouton.urgence) ? lecture.config.bouton.urgence : "neutre",
      });
      setBrouillon(null);
      setSuppression(null);
      setErreurs({});
    } catch (erreur) {
      // La configuration retombe a `null` : garder la derniere lecture sous le
      // nez ferait croire que ces reglages sont encore exacts.
      setConfig(null);
      setIdentite(null);
      setBouton(null);
      throw erreur;
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => {
    void charger().catch((erreur) => setPanne(raisonDe(erreur)));
  }, [charger]);

  /** Relire en annonçant le chargement, pour un clic ou après une écriture. */
  function relireConfiguration(): Promise<void> {
    setChargement(true);
    setPanne(null);
    return charger().catch((erreur) => setPanne(raisonDe(erreur)));
  }

  // Meme comparaison que la relecture (« saisie modifiee ? ») : elle decide
  // aussi si les boutons Enregistrer sont actifs.
  const identiteModifiee = Boolean(
    config &&
      identite &&
      (identite.name !== config.agence.name ||
        identite.whatsapp !== (config.agence.whatsapp ?? "") ||
        identite.email !== (config.agence.email ?? "") ||
        identite.website !== (config.agence.website ?? "")),
  );
  const boutonModifie = Boolean(
    config &&
      bouton &&
      (bouton.actif !== (config.agence.bouton_flottant_actif === true) ||
        bouton.libelle !== (config.agence.bouton_flottant_libelle ?? "") ||
        bouton.message !== (config.agence.bouton_flottant_message ?? "") ||
        bouton.position !== config.bouton.position ||
        bouton.urgence !== config.bouton.urgence),
  );

  function relire() {
    const saisieModifiee = brouillon !== null || identiteModifiee || boutonModifie;

    if (!saisieModifiee) {
      void relireConfiguration();
      return;
    }

    confirmer({
      titre: "Abandonner les modifications non enregistrées ?",
      description: "La relecture remplacera les saisies en cours par les valeurs enregistrées.",
      libelleConfirmer: "Abandonner et actualiser",
      action: relireConfiguration,
    });
  }

  /**
   * Ecriture, puis relecture.
   *
   * On ne suppose jamais qu'une reponse `ok` signifie que l'ecran affiche
   * l'etat voulu : la base tranche, et c'est sa relecture qui est affichee. Une
   * modification qui n'aurait pas ete prise en compte se voit alors ici, plutot
   * que chez un client.
   */
  async function ecrire(corps: Record<string, unknown>, libelle: string, succes?: (resultat: Record<string, unknown>) => string) {
    setEnCours(libelle);
    setErreurs({});
    try {
      const reponse = await fetchAvecReauthentification(URL_CONFIG, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corps),
      });
      // Échap : l'utilisateur n'a pas confirmé. Les modifications en cours sont conservées, aucun message.
      if (estAnnulationStepUp(reponse)) return;
      const resultat = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        const erreur = erreurDeReponse(reponse, resultat);
        if (erreur.champ) setErreurs({ [erreur.champ]: erreur.message });
        throw erreur;
      }
      try {
        await charger();
      } catch (erreur) {
        setPanne(raisonDe(erreur));
        ajouter(
          "orange",
          `La modification est enregistrée, mais la relecture a échoué : ${raisonDe(erreur)}. L’écran a été vidé pour ne pas afficher d’anciennes valeurs ; utilisez « Actualiser ».`,
        );
        return;
      }
      ajouter("vert", succes?.((resultat ?? {}) as Record<string, unknown>) ?? "Modification enregistrée.");
    } catch (erreur) {
      if (erreur instanceof ErreurApi && !erreur.champ) setErreurs({});
      const raison = raisonDe(erreur);
      const texte = raison === MESSAGE_SESSION_EXPIREE ? raison : `Échec — ${raison}`;
      ajouter("rouge", texte, lienSiSessionExpiree(texte));
    } finally {
      setEnCours(null);
    }
  }

  // Apres un echec d'ecriture, le focus rejoint le premier champ vise par le
  // serveur (ordre visuel des trois formulaires de cette carte).
  useEffect(() => {
    const cibleParChamp: Record<string, string> = {
      code: "prestation-code",
      title: "prestation-titre",
      description: "prestation-description",
      prix_cents: "prestation-prix",
      turnaround_hours: "prestation-delai",
      tenant_id: "prestation-recherche-espace",
      billing_plan_id: "prestation-abonnement",
      name: "agence-nom",
      whatsapp: "agence-whatsapp",
      email: "agence-email",
      website: "agence-site",
      libelle: "bouton-libelle",
      message: "bouton-message",
      position: "bouton-position",
      urgence: "bouton-urgence",
    };
    for (const [champ, cible] of Object.entries(cibleParChamp)) {
      if (!erreurs[champ]) continue;
      const element = document.getElementById(cible);
      element?.focus();
      element?.scrollIntoView?.({ block: "center" });
      break;
    }
  }, [erreurs]);

  /** Apercu : c'est la saisie en cours qui decide, pas la valeur enregistree. */
  const apercu = useMemo(() => {
    if (!bouton || !identite) return null;
    return presenterBoutonFlottant(
      {
        actif: bouton.actif,
        libelle: bouton.libelle.trim() ? bouton.libelle : LIBELLE_BOUTON_DEFAUT,
        message: bouton.message,
        position: bouton.position,
        urgence: bouton.urgence,
      },
      identite.whatsapp,
    );
  }, [bouton, identite]);

  const enTraitement = enCours !== null;
  const affiche = config !== null && identite !== null && bouton !== null;

  function majIdentite(patch: Partial<FormulaireIdentite>) {
    setIdentite((current) => (current ? { ...current, ...patch } : current));
  }

  function majBouton(patch: Partial<FormulaireBouton>) {
    setBouton((current) => (current ? { ...current, ...patch } : current));
  }

  /** Champs du catalogue, dans l'ordre de la permutation voulue. */
  function envoyerOrdre(ordre: string[]) {
    void ecrire({ kind: "prestation_ordonner", ordre }, "ordre", () => "Ordre du catalogue enregistré.");
  }

  return (
    <>
      {!peutGerer ? (
        <p className="notice warning" role="note">
          Lecture seule : les modifications de la configuration exigent le droit de gestion de l’agence.
        </p>
      ) : null}
    <PanneauConsole
      id="configuration-agence"
      className={`pleine-largeur ${styles.panneau}`}
      titre="Identité, bouton flottant et prestations"
      description="Réglages communs à tous les sites de l’agence : identité et bouton flottant sont globaux, les prestations peuvent être réservées à un espace."
      actions={
        <Bouton
          variante="secondary"
          type="button"
          chargement={chargement}
          disabled={enTraitement}
          onClick={relire}
        >
          {chargement ? "Lecture en cours…" : "Actualiser"}
        </Bouton>
      }
    >

      <p className="muted">
        Ces réglages s’appliquent à <strong>tous les sites</strong> de l’agence : l’identité et le
        bouton flottant sont globaux, la base ne connaît qu’une seule ligne de configuration. Seules
        les prestations peuvent être réservées à un espace client.
      </p>
      {/* Retours d'action empiles. La primitive se monte et se demonte seule :
          le premier message est donc annonce sans conteneur a garder vide. */}
      <FileMessages messages={messages} onEffacer={retirer} />

      {panne ? (
        <>
          <p className="notice warning" role="alert">
            Configuration indisponible : {panne} Tant que la lecture n’aboutit pas, aucun réglage
            n’est affiché — ce n’est pas la même chose qu’une agence sans nom ni bouton.
          </p>
          <div className="actions">
            {panne === MESSAGE_SESSION_EXPIREE ? (
              <a className="button-secondary" href="/connexion">
                Se reconnecter
              </a>
            ) : null}
            <Bouton variante="text" type="button" disabled={chargement} onClick={relire}>
              Réessayer
            </Bouton>
          </div>
        </>
      ) : null}

      {/*
        Le fieldset ne couvre que les formulaires d'ecriture : « Actualiser »
        et le reessai apres panne restent des lectures (`agency.view`), donc
        actifs pour un role en lecture seule.
      */}
      <fieldset disabled={!peutGerer} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      {!affiche && !panne ? (
        <ChargementConsole
          variante="ligne"
          titre="Chargement de la configuration de l’agence"
          description="Lecture de l’identité, du bouton et des prestations…"
        />
      ) : null}

      {affiche && config && identite && bouton && apercu ? (
        <>
          <section aria-labelledby="titre-identite">
            <h3 id="titre-identite">Identité de l’agence</h3>
            <p className="muted">
              Nom, WhatsApp, email et site web. Ce sont les coordonnées qui figurent sur les
              factures, les devis et les messages envoyés aux clients.
            </p>
            <form
              className="stack"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                void ecrire(
                  {
                    kind: "identite",
                    name: identite.name,
                    whatsapp: identite.whatsapp,
                    email: identite.email,
                    website: identite.website,
                  },
                  "identite",
                  () => "Identité enregistrée. Les sites connectés afficheront la nouvelle valeur après l’actualisation de leur cache, sous quelques minutes.",
                );
              }}
            >
              <label htmlFor="agence-nom">Nom de l’agence</label>
              <input
                id="agence-nom"
                value={identite.name}
                required
                maxLength={80}
                aria-describedby={erreurs.name ? "agence-nom-erreur" : undefined}
                aria-invalid={Boolean(erreurs.name)}
                onChange={(event) => majIdentite({ name: event.target.value })}
              />
              {erreurs.name ? (
                <p className={`notice warning ${styles.note}`} role="alert" id="agence-nom-erreur">
                  {erreurs.name}
                </p>
              ) : null}

              <label htmlFor="agence-whatsapp">WhatsApp</label>
              <input
                id="agence-whatsapp"
                value={identite.whatsapp}
                inputMode="tel"
                placeholder="+226 55 12 34 56"
                aria-describedby={erreurs.whatsapp ? "aide-whatsapp agence-whatsapp-erreur" : "aide-whatsapp"}
                aria-invalid={Boolean(erreurs.whatsapp)}
                onChange={(event) => majIdentite({ whatsapp: event.target.value })}
              />
              <p className={`muted ${styles.note}`} id="aide-whatsapp">
                Numéro burkinabé, indicatif facultatif. C’est la cible du bouton flottant : sans
                numéro, le bouton n’apparaît sur aucun site, même s’il est actif.
              </p>
              {erreurs.whatsapp ? (
                <p className={`notice warning ${styles.note}`} role="alert" id="agence-whatsapp-erreur">
                  {erreurs.whatsapp}
                </p>
              ) : null}

              <label htmlFor="agence-email">Email</label>
              <input
                id="agence-email"
                type="email"
                value={identite.email}
                aria-describedby={erreurs.email ? "agence-email-erreur" : undefined}
                aria-invalid={Boolean(erreurs.email)}
                onChange={(event) => majIdentite({ email: event.target.value })}
              />
              {erreurs.email ? (
                <p className={`notice warning ${styles.note}`} role="alert" id="agence-email-erreur">
                  {erreurs.email}
                </p>
              ) : null}

              <label htmlFor="agence-site">Site web</label>
              <input
                id="agence-site"
                value={identite.website}
                placeholder="https://exemple.bf"
                aria-describedby={erreurs.website ? "aide-site agence-site-erreur" : "aide-site"}
                aria-invalid={Boolean(erreurs.website)}
                onChange={(event) => majIdentite({ website: event.target.value })}
              />
              <p className={`muted ${styles.note}`} id="aide-site">
                Ce lien est utilisé dans le crédit des sites clients connectés ; il ne change pas le domaine de déploiement de la vitrine. Les sites peuvent le garder en cache pendant quelques minutes. Le préfixe https est ajouté s’il manque.
              </p>
              {erreurs.website ? (
                <p className={`notice warning ${styles.note}`} role="alert" id="agence-site-erreur">
                  {erreurs.website}
                </p>
              ) : null}

              <div className="actions">
                <Bouton
                  type="submit"
                  chargement={enCours === "identite"}
                  disabled={enTraitement || identite.name.trim().length < 2 || !identiteModifiee}
                >
                  {enCours === "identite" ? "Enregistrement…" : "Enregistrer l’identité"}
                </Bouton>
              </div>
            </form>
          </section>

          <section aria-labelledby="titre-bouton" className={styles.section}>
            <h3 id="titre-bouton">Bouton flottant</h3>
            <p className="muted">
              Le bouton qui ouvre WhatsApp sur tous les sites. Son texte, sa position et sa mise en
              avant sont réglables ; son habillage suit le thème de chaque site.
            </p>
            <form
              className="stack"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                void ecrire(
                  {
                    kind: "bouton",
                    actif: bouton.actif,
                    libelle: bouton.libelle,
                    message: bouton.message,
                    position: bouton.position,
                    urgence: bouton.urgence,
                  },
                  "bouton",
                  () => "Bouton flottant enregistré. L’aperçu ci-dessous montre le résultat qui sera appliqué.",
                );
              }}
            >
              <label className="switch">
                <input type="checkbox" checked={bouton.actif} disabled={enTraitement} onChange={(event) => majBouton({ actif: event.target.checked })} />
                Afficher le bouton flottant
              </label>

              <label htmlFor="bouton-libelle">Texte du bouton</label>
              <input
                id="bouton-libelle"
                value={bouton.libelle}
                maxLength={60}
                aria-describedby={erreurs.libelle ? "aide-libelle bouton-libelle-erreur" : "aide-libelle"}
                aria-invalid={Boolean(erreurs.libelle) || (bouton.actif && bouton.libelle.trim() === "")}
                onChange={(event) => majBouton({ libelle: event.target.value })}
              />
              <p className={`muted ${styles.note}`} id="aide-libelle">
                {bouton.libelle.trim()
                  ? `${bouton.libelle.trim().length} caractère(s) sur 60. Le texte est aussi lu par les lecteurs d’écran.`
                  : bouton.actif
                    ? "Obligatoire tant que le bouton est affiché : sans texte, c’est une pastille sans nom pour un lecteur d’écran."
                    : `Vide, le bouton s’affiche sous le nom par défaut « ${LIBELLE_BOUTON_DEFAUT} ».`}
              </p>
              {erreurs.libelle ? (
                <p className={`notice warning ${styles.note}`} role="alert" id="bouton-libelle-erreur">
                  {erreurs.libelle}
                </p>
              ) : null}

              <label htmlFor="bouton-message">Message d’accueil (facultatif)</label>
              <textarea
                id="bouton-message"
                rows={2}
                maxLength={1000}
                value={bouton.message}
                aria-invalid={Boolean(erreurs.message)}
                aria-describedby={erreurs.message ? "aide-message bouton-message-erreur" : "aide-message"}
                onChange={(event) => majBouton({ message: event.target.value })}
              />
              <p className={`muted ${styles.note}`} id="aide-message">
                La bulle affichée au-dessus du bouton, avant toute saisie du visiteur. Vide, le
                visiteur voit seulement le bouton.
              </p>
              {erreurs.message ? (
                <p className={`notice warning ${styles.note}`} role="alert" id="bouton-message-erreur">
                  {erreurs.message}
                </p>
              ) : null}

              <label htmlFor="bouton-position">Position</label>
              <select id="bouton-position" value={bouton.position} disabled={enTraitement} aria-describedby={erreurs.position ? "bouton-position-erreur" : undefined} aria-invalid={Boolean(erreurs.position)} onChange={(event) => majBouton({ position: event.target.value as PositionBouton })}>
                <option value="bas_droite">En bas à droite</option>
                <option value="bas_gauche">En bas à gauche</option>
              </select>
              {erreurs.position ? (
                <p className={`notice warning ${styles.note}`} role="alert" id="bouton-position-erreur">
                  {erreurs.position}
                </p>
              ) : null}

              <label htmlFor="bouton-urgence">Mise en avant</label>
              <select id="bouton-urgence" value={bouton.urgence} disabled={enTraitement} aria-invalid={Boolean(erreurs.urgence)} aria-describedby={erreurs.urgence ? "aide-urgence bouton-urgence-erreur" : "aide-urgence"} onChange={(event) => majBouton({ urgence: event.target.value as NiveauUrgenceBouton })}>
                <option value="neutre">Sobre — couleur d’accent du site</option>
                <option value="marque">Mise en avant — couleur d’alerte, contour et point d’exclamation</option>
              </select>
              <p className={`muted ${styles.note}`} id="aide-urgence">
                La mise en avant ne repose pas sur la couleur seule : un point d’exclamation et ce
                libellé la signalent aussi aux lecteurs d’écran et aux visiteurs qui ne distinguent
                pas les couleurs.
              </p>
              {erreurs.urgence ? (
                <p className={`notice warning ${styles.note}`} role="alert" id="bouton-urgence-erreur">
                  {erreurs.urgence}
                </p>
              ) : null}

              <div className="actions">
                <Bouton
                  type="submit"
                  chargement={enCours === "bouton"}
                  disabled={enTraitement || (bouton.actif && bouton.libelle.trim() === "") || !boutonModifie}
                >
                  {enCours === "bouton" ? "Enregistrement…" : "Enregistrer le bouton"}
                </Bouton>
              </div>
            </form>

            <ApercuBouton bouton={apercu} position={bouton.position} urgence={bouton.urgence} />
          </section>

          <section aria-labelledby="titre-catalogue" className={styles.section}>
            <h3 id="titre-catalogue">Catalogue des prestations</h3>
            <p className="muted">
              Ce que les clients peuvent demander. Une prestation sans espace réservé est proposée à
              tous les sites ; une prestation réservée n’apparaît que chez ce client. L’ordre liste
              ci-dessous est celui des sites.
            </p>

            {config.comptage_tronque ? (
              <p className="notice warning" role="alert">
                Le nombre de demandes liées dépasse ce que l’API a compté : il est affiché comme un
                ordre de grandeur, jamais comme un compte exact.
              </p>
            ) : null}

            {config.services.length === 0 ? (
              <EtatVide
                titre="Le catalogue est vide"
                description="C’est un état de départ réel, pas une panne : aucun client ne peut encore demander de prestation, et l’onglet des demandes le dira sans transformer cet écran en information manquante."
              >
                <Bouton type="button" disabled={enTraitement} onClick={() => { setBrouillon(BROUILLON_VIDE); setSuppression(null); }}>
                  Ajouter une première prestation
                </Bouton>
              </EtatVide>
            ) : (
              <div className={`actions ${styles.actionsEspacees}`}>
                <Bouton type="button" disabled={enTraitement} onClick={() => { setBrouillon(BROUILLON_VIDE); setSuppression(null); }}>
                  Ajouter une prestation
                </Bouton>
                <span className="muted">
                  {config.services.length} prestation{config.services.length > 1 ? "s" : ""} ·{" "}
                  {config.services.filter((service) => service.is_active).length} active
                  {config.services.filter((service) => service.is_active).length > 1 ? "s" : ""}
                </span>
              </div>
            )}

            {brouillon ? (
              <div className={`record ${styles.recordEspace}`}>
                <FormulairePrestation
                  brouillon={brouillon}
                  formules={config.formules}
                  nouveau={brouillon.id === null}
                  occupe={enTraitement}
                  erreurs={erreurs}
                  onChange={(patch) => setBrouillon((current) => (current ? { ...current, ...patch } : current))}
                  onValider={() => {
                    const courant = brouillon;
                    if (courant.id === null) {
                      void ecrire(
                        {
                          kind: "prestation_creer",
                          code: courant.code,
                          title: courant.title,
                          description: courant.description,
                          gratuit: courant.gratuit,
                          prix_cents: courant.gratuit ? null : prixEnCents(courant.prix),
                          turnaround_hours: delaiHeures(courant.turnaround),
                          tenant_id: courant.tenant_id || null,
                          billing_plan_id: courant.gratuit || courant.is_site_creation || courant.is_training ? null : courant.billing_plan_id || null,
                          is_site_creation: courant.is_site_creation,
                          is_training: courant.is_training,
                        },
                        "prestation",
                        () => "Prestation ajoutée au catalogue. Elle est proposée aux clients immédiatement.",
                      );
                    } else {
                      void ecrire(
                        {
                          kind: "prestation_modifier",
                          id: courant.id,
                          code: courant.code,
                          title: courant.title,
                          description: courant.description,
                          gratuit: courant.gratuit,
                          prix_cents: courant.gratuit ? null : prixEnCents(courant.prix),
                          turnaround_hours: delaiHeures(courant.turnaround),
                          tenant_id: courant.tenant_id || null,
                          billing_plan_id: courant.gratuit || courant.is_site_creation || courant.is_training ? null : courant.billing_plan_id || null,
                          is_site_creation: courant.is_site_creation,
                          is_training: courant.is_training,
                        },
                        "prestation",
                        () => "Prestation enregistrée.",
                      );
                    }
                  }}
                  onAnnuler={() => { setBrouillon(null); setErreurs({}); }}
                />
              </div>
            ) : null}

            {config.services.length === 0 ? null : (
              <ul className="record-list">
                {config.services.map((service, position) => {
                  const fiche = presenterPrestation(service);
                  const demandesLiees = config.demandes_par_service[service.id] ?? 0;
                  const occupe = enCours === service.id;
                  const enSuppression = suppression === service.id;
                  const espaceNom = service.tenant_id
                    ? service.espace_nom ?? `espace ${service.tenant_id}`
                    : null;
                  const formule = service.billing_plan_id ? config.formules.find((element) => element.id === service.billing_plan_id) : null;

                  return (
                    <li className="record" key={service.id}>
                      <div className="record-title">
                        <strong>{fiche.titre}</strong>
                        <span className="badges">
                          {fiche.active ? <Badge ton="vert">Active</Badge> : <Badge>Désactivée</Badge>}
                          {fiche.gratuit ? <Badge ton="bleu">Gratuite</Badge> : <Badge>{fiche.prix.libelle}</Badge>}
                          {fiche.couverte_par_abonnement ? <Badge ton="orange">Abonnement</Badge> : null}
                          {service.is_site_creation ? <Badge ton="bleu">Création de site</Badge> : null}
                          {service.is_training ? <Badge ton="orange">Formation · une incluse par site</Badge> : null}
                        </span>
                      </div>

                      <p className="muted">
                        <code>{service.code}</code> ·{" "}
                        {service.tenant_id ? `réservée à ${espaceNom}` : "proposée à tous les espaces"} ·{" "}
                        {fiche.delai_libelle ? `délai ${fiche.delai_libelle}` : "délai non précisé"}
                        {formule ? ` · couverte par ${formule.name}` : ""}
                      </p>

                      {fiche.description ? <p>{fiche.description}</p> : null}

                      {demandesLiees > 0 || enSuppression ? (
                        <small>
                          {demandesLiees > 0
                            ? `${demandesLiees} demande${demandesLiees > 1 ? "s" : ""} liée${demandesLiees > 1 ? "s" : ""} à cette prestation.`
                            : "Aucune demande n’est liée à cette prestation."}
                          {config.comptage_tronque ? " Compte communiqué par l’API, non exhaustif." : ""}
                        </small>
                      ) : null}

                      <div className="actions">
                        <Bouton
                          variante="text"
                          type="button"
                          disabled={enTraitement || position === 0}
                          aria-label={`Monter « ${fiche.titre} » dans la liste`}
                          title={position === 0 ? "Première de la liste" : undefined}
                          onClick={() => {
                            const ordre = config.services.map((element) => element.id);
                            const cible = ordre[position - 1];
                            ordre[position - 1] = service.id;
                            ordre[position] = cible;
                            envoyerOrdre(ordre);
                          }}
                        >
                          Monter
                        </Bouton>
                        <Bouton
                          variante="text"
                          type="button"
                          disabled={enTraitement || position === config.services.length - 1}
                          aria-label={`Descendre « ${fiche.titre} » dans la liste`}
                          title={position === config.services.length - 1 ? "Dernière de la liste" : undefined}
                          onClick={() => {
                            const ordre = config.services.map((element) => element.id);
                            const cible = ordre[position + 1];
                            ordre[position + 1] = service.id;
                            ordre[position] = cible;
                            envoyerOrdre(ordre);
                          }}
                        >
                          Descendre
                        </Bouton>
                        <Bouton
                          variante="text"
                          type="button"
                          disabled={enTraitement}
                          onClick={() => {
                            void ecrire(
                              { kind: "prestation_activer", id: service.id, is_active: !service.is_active },
                              service.id,
                              () => (service.is_active ? "Prestation désactivée : elle n’est plus proposée, et son historique reste complet." : "Prestation réactivée : elle est de nouveau proposée aux clients."),
                            );
                          }}
                        >
                          {service.is_active ? "Désactiver" : "Réactiver"}
                        </Bouton>
                        <Bouton
                          variante="text"
                          type="button"
                          disabled={enTraitement}
                          onClick={() => { setBrouillon(brouillonDepuis(service)); setSuppression(null); }}
                        >
                          Modifier
                        </Bouton>
                        <Bouton
                          variante="text" danger
                          type="button"
                          disabled={enTraitement}
                          onClick={() => { setSuppression(enSuppression ? null : service.id); setBrouillon(null); }}
                        >
                          Supprimer
                        </Bouton>
                      </div>

                      {enSuppression && service ? (
                        <BlocSuppression
                          service={service}
                          demandes={demandesLiees}
                          tronque={config.comptage_tronque}
                          occupe={occupe}
                          onDesactiver={() => {
                            void ecrire(
                              { kind: "prestation_activer", id: service.id, is_active: false },
                              service.id,
                              () => "Prestation désactivée : elle n’est plus proposée à aucun client, et les demandes liées gardent leur lien.",
                            );
                          }}
                          onSupprimer={() => {
                            void ecrire(
                              { kind: "prestation_supprimer", id: service.id, confirme: true },
                              service.id,
                              (resultat) => {
                                const orphelines = typeof resultat.demandes_orphelines === "number" ? resultat.demandes_orphelines : demandesLiees;
                                return `Prestation supprimée du catalogue.${orphelines > 0 ? ` ${orphelines} demande${orphelines > 1 ? "s conservent" : " conserve"} son libellé recopié, mais ${orphelines > 1 ? "leur" : "son"} lien vers la prestation a disparu.` : ""}`;
                              },
                            );
                          }}
                          onAnnuler={() => setSuppression(null)}
                        />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      ) : null}
      </fieldset>
    </PanneauConsole>
    </>
  );
}
