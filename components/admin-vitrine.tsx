"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";

import { Badge, Bouton, ChargementConsole, FileMessages, Interrupteur, Tabs, type Ton } from "@/components/ui";
import {
  avecChemin,
  estObjet,
  normaliserContenuVitrine,
  type ContenuVitrine,
  type CreationVitrine,
  type EtudeDeCasVitrine,
  type MembreVitrine,
  type OffreCarteVitrine,
  type ProjetVitrine,
  type ServiceVitrine,
  type TextesVitrine,
  type TitreHeroVitrine,
} from "@/lib/vitrine-content";
import { urlHttpExterne } from "@/lib/http-url";
import {
  diagnostiquerContenuVitrine,
  type DiagnosticVitrine,
  type RapportVitrine,
} from "@/lib/vitrine-diagnostic";
import type { VersionVitrine } from "@/lib/vitrine-historique";
import { sectionsModifiees } from "@/lib/vitrine-historique";
import type { DimensionsImage } from "@/lib/image-dimensions";
import type { MediaVitrine } from "@/lib/vitrine-medias";

import { useFileMessages } from "./admin/etats";
import type { DemandeConfirmation } from "./admin/etats";
import { estAnnulationStepUp, fetchAvecReauthentification, lienSiSessionExpiree, MESSAGE_SESSION_EXPIREE } from "./admin/reauthentification";
import styles from "./admin-vitrine.module.css";
import { EnTeteConsole, PanneauConsole } from "./admin/console-ui";

/**
 * Contenu public de la vitrine MGS.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI UN EDITEUR PAR SECTIONS
 * ---------------------------------------------------------------------------
 * Cette route a d'abord ete un simple champ JSON. Il permettait de tout
 * modifier, mais il demandait a l'administrateur de connaitre la forme exacte
 * du document, ses tableaux imbriques et ses cles optionnelles. Une virgule
 * oubliee faisait perdre la publication, et une section absente ne se voyait
 * qu'apres avoir ouvert le site public.
 *
 * L'editeur garde le JSON comme onglet « avance », mais le travail courant se
 * fait par sections : agence, hero, services, tarifs, realisations, equipe,
 * FAQ, navigation et pied de page. Les champs sont les memes que ceux lus par
 * le site ; aucun libelle n'est invente ici.
 *
 * ---------------------------------------------------------------------------
 * CE QUE L'ECRAN NE FAIT PAS
 * ---------------------------------------------------------------------------
 *  - il ne publie pas a chaque frappe : le brouillon reste local, puis est
 *    enregistre cote serveur (bouton « Enregistrer brouillon ») ; le site
 *    public n'affiche la vitrine qu'apres « Publier » ;
 *  - il ne remplace pas un document par un formulaire vide : la lecture part
 *    du brouillon enregistre (ou du publie), complete par les valeurs publiques du site ;
 *  - il ne perd pas les cles qu'il ne connait pas : la route fusionne le
 *    document saisi avec l'ancien, et le JSON avance les conserve ;
 *  - il ne pretend pas previsualiser le theme du site : l'apercu montre le
 *    contenu et sa hierarchie, pas les couleurs ni la typographie finales ;
 *  - il ne dit jamais « publie et verifie » sans preuve : la publication
 *    relit la route publique cote serveur et compare le contenu ; sans cette
 *    preuve, l'ecran affiche « Publication non verifiee » avec le delai de
 *    propagation, jamais un faux vert.
 */

const URL_VITRINE = "/api/admin/agency/vitrine";
const URL_CONFIG_AGENCE = "/api/admin/agency/config?espaces_taille=1";
const URL_MEDIA = "/api/admin/agency/vitrine/media";
const URL_MEDIAS = "/api/admin/agency/vitrine/medias";
const URL_HISTORIQUE = "/api/admin/agency/vitrine/historique";
type ReponseContenu = {
  content?: unknown;
  updated_at?: unknown;
  updated_by?: unknown;
  source?: unknown;
  defaults?: unknown;
  publie?: unknown;
  brouillon?: unknown;
  brouillon_disponible?: unknown;
  error?: unknown;
};

/** Verification post-publication renvoyee par la route. */
type VerificationVitrine =
  | { etat: "verifiee"; verifie_a: string | null }
  | { etat: "non_verifiee"; message: string };

type ReponsePublication = {
  ok?: boolean;
  error?: unknown;
  details?: unknown;
  assainissements?: unknown;
  chemins_assainis?: unknown;
  verification?: unknown;
  historique_consigne?: unknown;
  brouillon_disponible?: unknown;
  publie?: unknown;
};

/** Erreur de validation lisible renvoyee par la route (chemin + message). */
type ErreurValidation = { chemin: string; message: string };

/** Reglage de maintenance du site vitrine, tel que relu depuis la configuration agence. */
type ReglageMaintenance = { actif: boolean; message: string };

/**
 * Lit `maintenance_enabled` / `maintenance_message` dans la reponse de
 * configuration agence (`configuration` ou racine selon le backend). Sans
 * booleen explicite, on renvoie null plutot qu'un etat invente : la carte
 * s'affiche alors indisponible, jamais avec un faux interrupteur.
 */
function analyserMaintenance(reponse: unknown): ReglageMaintenance | null {
  if (!estObjet(reponse)) return null;
  const configuration = estObjet(reponse.configuration) ? reponse.configuration : null;
  const actifBrut = configuration?.maintenance_enabled ?? reponse.maintenance_enabled;
  if (typeof actifBrut !== "boolean") return null;
  const messageBrut = configuration?.maintenance_message ?? reponse.maintenance_message;
  if (messageBrut !== null && messageBrut !== undefined && typeof messageBrut !== "string") return null;
  return { actif: actifBrut, message: typeof messageBrut === "string" ? messageBrut : "" };
}

/** Occupations exclusives de l'editeur. */
type ActionVitrine = "brouillon" | "publication" | "abandon" | "restauration";

/**
 * Les quatre etats de publication affiches dans la barre d'etat :
 * a_jour (rien en attente), brouillon (travail non publie), publication
 * (en cours, preuve en route), resultat (verification post-publication,
 * successe ou delai de propagation).
 */
type EtatVitrine = "a_jour" | "brouillon" | "publication" | "resultat";

/** Miroir de MESSAGE_PROPAGATION_VITRINE (lib/vitrine-publication.ts). */
const MESSAGE_PROPAGATION_DEFAUT =
  "La vitrine publique n’a pas encore reflété le changement (délai de propagation). Réessayez dans quelques minutes.";

function analyserVerification(valeur: unknown): VerificationVitrine {
  if (estObjet(valeur) && valeur.etat === "verifiee") {
    return {
      etat: "verifiee",
      verifie_a: typeof valeur.verifie_a === "string" ? valeur.verifie_a : null,
    };
  }
  if (estObjet(valeur) && valeur.etat === "non_verifiee" && typeof valeur.message === "string") {
    return { etat: "non_verifiee", message: valeur.message };
  }
  return { etat: "non_verifiee", message: MESSAGE_PROPAGATION_DEFAUT };
}

function analyserDetails(valeur: unknown): ErreurValidation[] {
  if (!Array.isArray(valeur)) return [];
  return valeur.flatMap((entree): ErreurValidation[] =>
    estObjet(entree) && typeof entree.chemin === "string" && typeof entree.message === "string"
      ? [{ chemin: entree.chemin, message: entree.message }]
      : []);
}

type ChampTexte = {
  cle: string;
  libelle: string;
  aide?: string;
  zone?: boolean;
};

const CHAMPS_HERO: ChampTexte[] = [
  { cle: "heroEyebrow", libelle: "Sur-titre du hero" },
  { cle: "heroIntro", libelle: "Introduction du hero", zone: true },
  { cle: "heroWorkLink", libelle: "Lien « découvrir le travail »" },
  { cle: "heroContactLink", libelle: "Lien « parler du projet »" },
  { cle: "heroPrimaryCta", libelle: "Bouton principal" },
  { cle: "heroServiceLink", libelle: "Raccourci « services »" },
  { cle: "heroMethodLink", libelle: "Raccourci « méthode »" },
  { cle: "heroAgencyLink", libelle: "Raccourci « agence »" },
  { cle: "heroRingLabel", libelle: "Libellé de l’anneau" },
  { cle: "heroResponse", libelle: "Promesse de réponse", zone: true },
  { cle: "heroSignature", libelle: "Signature", aide: "Le texte {city} est remplacé par la ville de l’agence." },
  { cle: "manifestePhrase", libelle: "Phrase du manifeste", zone: true },
  { cle: "manifesteReponse", libelle: "Réponse du manifeste" },
];

const CHAMPS_TARIFS: ChampTexte[] = [
  { cle: "tariffsEyebrow", libelle: "Sur-titre des tarifs" },
  { cle: "tariffsTitle", libelle: "Titre des tarifs", zone: true },
  { cle: "tariffsIntro", libelle: "Introduction des tarifs", zone: true },
  { cle: "tariffsCreateLabel", libelle: "Libellé « création »" },
  { cle: "tariffsIncludedLabel", libelle: "Libellé « incluse »" },
  { cle: "tariffsMonthLabel", libelle: "Libellé du mois" },
  { cle: "tariffsTalkLabel", libelle: "Bouton « parler du projet »" },
  { cle: "tariffsNoneLabel", libelle: "Aucune formule publiée", zone: true },
  { cle: "tariffsUnavailableLabel", libelle: "Tarifs indisponibles", zone: true },
  { cle: "tariffsMoreLabel", libelle: "Autres formules", zone: true },
  { cle: "tariffsDetails", libelle: "Détails sous les tarifs", zone: true },
];

const CHAMPS_NAVIGATION: ChampTexte[] = [
  { cle: "navigationClient", libelle: "Lien « se connecter »" },
  { cle: "navigationEspaceClient", libelle: "Lien « espace client »" },
  { cle: "navigationMenu", libelle: "Bouton du menu" },
  { cle: "navigationClose", libelle: "Bouton de fermeture" },
  { cle: "navigationDialogTitle", libelle: "Titre du menu plein écran" },
];

const CHAMPS_CONTACT: ChampTexte[] = [
  { cle: "contactEyebrow", libelle: "Sur-titre du contact" },
  { cle: "contactTitle", libelle: "Titre du contact" },
  { cle: "contactIntro", libelle: "Introduction du contact", zone: true },
  { cle: "contactEyebrowOld", libelle: "Ancien sur-titre du contact" },
  { cle: "contactTitleOld", libelle: "Ancien titre du contact" },
  { cle: "contactIntroOld", libelle: "Ancienne introduction du contact", zone: true },
  { cle: "contactPhoneLabel", libelle: "Libellé téléphone" },
  { cle: "contactEmailLabel", libelle: "Libellé e-mail" },
  { cle: "contactAddressLabel", libelle: "Libellé adresse" },
  { cle: "contactHoursLabel", libelle: "Libellé horaires" },
  { cle: "contactWhatsAppLabel", libelle: "Libellé WhatsApp" },
  { cle: "contactTitre", libelle: "Titre de la section contact" },
  { cle: "contactTexte", libelle: "Texte de la section contact", zone: true },
  { cle: "contactLabelWhatsApp", libelle: "Libellé WhatsApp (section)" },
  { cle: "contactLabelAdresse", libelle: "Libellé adresse (section)" },
  { cle: "contactAdresseValeur", libelle: "Adresse affichée" },
  { cle: "contactLabelSuivre", libelle: "Libellé « suivre »" },
  { cle: "contactBriefTitle", libelle: "Titre de la carte brief" },
  { cle: "contactBriefIntro", libelle: "Introduction de la carte brief", zone: true },
  { cle: "contactBriefButton", libelle: "Bouton de la carte brief" },
  { cle: "contactBriefNote", libelle: "Note de la carte brief", zone: true },
  { cle: "contactBriefSeparator", libelle: "Séparateur du brief" },
  { cle: "contactBriefWhatsApp", libelle: "Lien WhatsApp du brief" },
];

const CHAMPS_PIED: ChampTexte[] = [
  { cle: "footerAddress", libelle: "Titre « adresse » du pied" },
  { cle: "footerHours", libelle: "Titre « horaires » du pied" },
  { cle: "footerContact", libelle: "Titre « contact » du pied" },
  { cle: "footerSocial", libelle: "Titre « réseaux » du pied" },
  { cle: "piedAppel", libelle: "Appel du pied de page" },
  { cle: "piedDroits", libelle: "Mention des droits" },
];

const CHAMPS_CTA: ChampTexte[] = [
  { cle: "ctaEyebrow", libelle: "Sur-titre de l’appel final" },
  { cle: "ctaTitle", libelle: "Titre de l’appel final" },
  { cle: "ctaIntro", libelle: "Introduction de l’appel final", zone: true },
  { cle: "ctaPrimary", libelle: "Bouton principal de l’appel final" },
  { cle: "ctaSecondary", libelle: "Bouton secondaire de l’appel final" },
];

const GROUPES_AUTRES_TEXTES: { titre: string; description?: string; champs: ChampTexte[] }[] = [
  {
    titre: "Services",
    champs: [
      { cle: "servicesEyebrow", libelle: "Sur-titre" },
      { cle: "servicesTitle", libelle: "Titre", zone: true },
      { cle: "servicesIntro", libelle: "Introduction", zone: true },
      { cle: "servicesMore", libelle: "Lien « en savoir plus »" },
      { cle: "servicesDevis", libelle: "Bouton « demander un devis »" },
      { cle: "servicesEyebrowOld", libelle: "Ancien sur-titre" },
      { cle: "servicesTitleOld", libelle: "Ancien titre" },
      { cle: "servicesIntroOld", libelle: "Ancienne introduction", zone: true },
    ],
  },
  {
    titre: "Réalisations",
    champs: [
      { cle: "projectsEyebrow", libelle: "Sur-titre" },
      { cle: "projectsTitle", libelle: "Titre" },
      { cle: "projectsIntro", libelle: "Introduction", zone: true },
      { cle: "projectsTitleOld", libelle: "Ancien titre" },
      { cle: "projectsIntroOld", libelle: "Ancienne introduction", zone: true },
      { cle: "portfolioLabel", libelle: "Lien portfolio" },
      { cle: "creationsTitle", libelle: "Titre des créations" },
      { cle: "creationsIntro", libelle: "Introduction des créations", zone: true },
      { cle: "creationsVoir", libelle: "Lien « voir le projet »" },
    ],
  },
  {
    titre: "Méthode",
    champs: [
      { cle: "methodEyebrow", libelle: "Sur-titre" },
      { cle: "methodTitle", libelle: "Titre" },
      { cle: "methodIntro", libelle: "Introduction", zone: true },
      { cle: "methodEyebrowOld", libelle: "Ancien sur-titre" },
      { cle: "methodTitleOld", libelle: "Ancien titre" },
      { cle: "methodeTitle", libelle: "Titre de la méthode" },
    ],
  },
  {
    titre: "Agence",
    champs: [
      { cle: "agencyEyebrow", libelle: "Sur-titre" },
      { cle: "agencyTitle", libelle: "Titre" },
      { cle: "agencyIntro", libelle: "Introduction", zone: true },
      { cle: "agencyEyebrowOld", libelle: "Ancien sur-titre" },
      { cle: "agencyTitleOld", libelle: "Ancien titre" },
      { cle: "agencyIntroOld", libelle: "Ancienne introduction", zone: true },
      { cle: "agenceTitre", libelle: "Titre de la section agence" },
      { cle: "agenceTexte", libelle: "Premier paragraphe", zone: true },
      { cle: "agenceTexteSuite", libelle: "Second paragraphe", zone: true },
      { cle: "agenceRepereBase", libelle: "Repère « basée à »" },
      { cle: "agenceRepereBaseValeur", libelle: "Valeur « basée à »" },
      { cle: "agenceRepereClients", libelle: "Repère « clients »" },
      { cle: "agenceRepereClientsValeur", libelle: "Valeur « clients »" },
      { cle: "agenceRepereFondateur", libelle: "Repère « fondateurs »" },
      { cle: "agenceRepereFondateurValeur", libelle: "Valeur « fondateurs »" },
    ],
  },
  {
    titre: "FAQ",
    champs: [
      { cle: "faqEyebrow", libelle: "Sur-titre" },
      { cle: "faqTitle", libelle: "Titre" },
      { cle: "faqEyebrowOld", libelle: "Ancien sur-titre" },
      { cle: "faqTitleOld", libelle: "Ancien titre" },
      { cle: "questionsTitle", libelle: "Titre de la section questions" },
    ],
  },
  {
    titre: "Confiance, avantages et conseils",
    champs: [
      { cle: "trustEyebrow", libelle: "Sur-titre « ils nous font confiance »" },
      { cle: "trustIntro", libelle: "Introduction « ils nous font confiance »", zone: true },
      { cle: "trustClientsLabel", libelle: "Libellé « nos clients »" },
      { cle: "advantagesEyebrow", libelle: "Sur-titre des avantages" },
      { cle: "advantagesTitle", libelle: "Titre des avantages" },
      { cle: "advantagesIntro", libelle: "Introduction des avantages", zone: true },
      { cle: "tipsEyebrow", libelle: "Sur-titre des conseils" },
      { cle: "tipsTitle", libelle: "Titre des conseils" },
      { cle: "tipsIntro", libelle: "Introduction des conseils", zone: true },
      { cle: "detailsEyebrow", libelle: "Sur-titre du détail" },
      { cle: "detailsTitle", libelle: "Titre du détail" },
      { cle: "detailsIntro", libelle: "Introduction du détail", zone: true },
    ],
  },
];

function texteDe(textes: TextesVitrine, cle: string): string {
  const valeur = textes[cle];
  return typeof valeur === "string" ? valeur : "";
}

function formaterPrix(prix: number): string {
  return `${new Intl.NumberFormat("fr-FR").format(prix)} FCFA`;
}

function Champ({
  libelle,
  valeur,
  onChange,
  aide,
  erreur,
  zone = false,
  type = "text",
  placeholder,
}: {
  libelle: string;
  valeur: string;
  onChange: (valeur: string) => void;
  aide?: string;
  /** Erreur du champ : affichee en role alert et reliee par aria-describedby avec l'aide. */
  erreur?: string;
  zone?: boolean;
  type?: "text" | "email" | "url" | "number" | "tel";
  placeholder?: string;
}) {
  const id = useId();
  const aideId = `${id}-aide`;
  const erreurId = `${id}-erreur`;
  const decritPar = [aide ? aideId : null, erreur ? erreurId : null].filter(Boolean).join(" ") || undefined;
  return (
    <label className={styles.champ} htmlFor={id}>
      <span>{libelle}</span>
      {zone ? (
        <textarea
          id={id}
          rows={3}
          value={valeur}
          placeholder={placeholder}
          aria-invalid={erreur !== undefined}
          aria-describedby={decritPar}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <input
          id={id}
          type={type}
          inputMode={type === "tel" ? "tel" : type === "number" ? "numeric" : undefined}
          value={valeur}
          placeholder={placeholder}
          aria-invalid={erreur !== undefined}
          aria-describedby={decritPar}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {aide ? (
        <small id={aideId} className="muted">
          {aide}
        </small>
      ) : null}
      {erreur ? (
        <small id={erreurId} role="alert" className="notice warning">
          {erreur}
        </small>
      ) : null}
    </label>
  );
}

function ChampNombre({
  libelle,
  valeur,
  onChange,
  aide,
}: {
  libelle: string;
  valeur: number;
  onChange: (valeur: number) => void;
  aide?: string;
}) {
  return (
    <Champ
      libelle={libelle}
      type="number"
      valeur={String(valeur)}
      aide={aide}
      onChange={(texte) => {
        const nombre = Number(texte);
        onChange(texte.trim() === "" || !Number.isFinite(nombre) ? 0 : Math.max(0, nombre));
      }}
    />
  );
}

/** Resultat d'un envoi : l'URL stockee, et les dimensions reelles relevees par le serveur de la console quand il a pu les lire. */
type TeleversementImage = {
  url: string;
  dimensionsImage: DimensionsImage | null;
};

/** Dimensions renvoyees par l'envoi : entiers positifs seulement, sinon absentes. */
function dimensionsImageValides(valeur: unknown): DimensionsImage | null {
  if (!estObjet(valeur)) return null;
  const { largeur, hauteur } = valeur;
  return typeof largeur === "number" &&
    typeof hauteur === "number" &&
    Number.isInteger(largeur) &&
    Number.isInteger(hauteur) &&
    largeur > 0 &&
    hauteur > 0
    ? { largeur, hauteur }
    : null;
}

function ChampImage({
  libelle,
  valeur,
  onChange,
  onTeleverser,
  onDimensionsImage,
  onOuvrirBibliotheque,
  onMessage,
  envoi,
  aide,
  placeholder,
}: {
  libelle: string;
  valeur: string;
  onChange: (valeur: string) => void;
  onTeleverser: (fichier: File) => Promise<TeleversementImage | null>;
  /** Appele apres `onChange` quand un fichier vient d'etre envoye (dimensions reelles ou null). */
  onDimensionsImage?: (dimensions: DimensionsImage | null) => void;
  onOuvrirBibliotheque: (appliquer: (url: string) => void) => void;
  onMessage: (ton: Ton, texte: string) => void;
  envoi: boolean;
  aide?: string;
  placeholder?: string;
}) {
  const id = useId();
  const aideId = `${id}-aide`;
  const fichierId = `${id}-fichier`;

  async function choisirFichier(event: ChangeEvent<HTMLInputElement>) {
    const fichier = event.target.files?.[0];
    event.target.value = "";
    if (!fichier) return;
    const televersement = await onTeleverser(fichier);
    if (!televersement) return;
    onChange(televersement.url);
    onDimensionsImage?.(televersement.dimensionsImage);
    onMessage("vert", "Image envoyée et associée au champ.");
  }

  return (
    <div className={`${styles.champ} ${styles.champImage}`}>
      <label htmlFor={id}>
        <span>{libelle}</span>
        <input
          id={id}
          value={valeur}
          placeholder={placeholder}
          aria-describedby={aide ? aideId : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      <div className={styles.champImageActions}>
        <label className={styles.boutonFichier} htmlFor={fichierId}>
          {envoi ? "Envoi…" : "Envoyer une image"}
          <input
            id={fichierId}
            type="file" lang="fr"
            accept="image/jpeg,image/png,image/webp,image/avif"
            disabled={envoi}
            onChange={(event) => void choisirFichier(event)}
          />
        </label>
        <Bouton variante="text" type="button" onClick={() => onOuvrirBibliotheque(onChange)}>
          Choisir dans la bibliothèque
        </Bouton>
        {valeur ? (
          <Bouton variante="text" danger type="button" onClick={() => onChange("")}>
            Retirer
          </Bouton>
        ) : null}
      </div>
      {valeur ? (
        <div className={styles.vignette}>
          {/* eslint-disable-next-line @next/next/no-img-element -- image distante du stockage Supabase, domaine configure a l'execution */}
          <img src={valeur} alt="" loading="lazy" width={800} height={220} />
        </div>
      ) : null}
      {aide ? (
        <small id={aideId} className="muted">
          {aide}
        </small>
      ) : null}
    </div>
  );
}

function ListeChaines({
  libelle,
  valeurs,
  onChange,
  ajout = "Ajouter une ligne",
  aide,
}: {
  libelle: string;
  valeurs: string[];
  onChange: (valeurs: string[]) => void;
  ajout?: string;
  aide?: string;
}) {
  return (
    <div className={`stack ${styles.listeChaines}`}>
      <div className={styles.enteteSousListe}>
        <span>{libelle}</span>
        <Bouton variante="text" type="button" onClick={() => onChange([...valeurs, ""])}>
          {ajout}
        </Bouton>
      </div>
      {valeurs.length === 0 ? <p className="muted">Aucune valeur.</p> : null}
      {valeurs.map((valeur, index) => (
        <div className={styles.ligneChaine} key={index}>
          <input
            value={valeur}
            onChange={(event) =>
              onChange(valeurs.map((element, position) => (position === index ? event.target.value : element)))
            }
          />
          <Bouton
            variante="text" danger
            type="button"
            onClick={() => onChange(valeurs.filter((_, position) => position !== index))}
          >
            Retirer
          </Bouton>
        </div>
      ))}
      {aide ? <small className="muted">{aide}</small> : null}
    </div>
  );
}

function BlocListe<T>({
  titre,
  description,
  elements,
  onChange,
  creer,
  rendu,
  libelleAjout,
}: {
  titre: string;
  description?: string;
  elements: T[];
  onChange: (elements: T[]) => void;
  creer: () => T;
  rendu: (element: T, index: number, changer: (patch: Partial<T>) => void) => ReactNode;
  libelleAjout: string;
}) {
  function deplacer(index: number, direction: -1 | 1) {
    const cible = index + direction;
    if (cible < 0 || cible >= elements.length) return;
    const copie = elements.slice();
    [copie[index], copie[cible]] = [copie[cible], copie[index]];
    onChange(copie);
  }

  /**
   * Duplique une entree juste apres elle. La copie est profonde : modifier les
   * points forts ou les offres du double ne doit pas toucher l'original.
   */
  function dupliquer(index: number) {
    const copie = JSON.parse(JSON.stringify(elements[index])) as T;
    onChange([
      ...elements.slice(0, index + 1),
      copie,
      ...elements.slice(index + 1),
    ]);
  }

  return (
    <section className="panel-subsection">
      <div className={styles.enteteListe}>
        <div>
          <h4>{titre}</h4>
          {description ? <p className="muted">{description}</p> : null}
        </div>
        <Bouton type="button" onClick={() => onChange([...elements, creer()])}>
          + {libelleAjout}
        </Bouton>
      </div>

      {elements.length === 0 ? <p className="muted">Aucun élément.</p> : null}

      {elements.map((element, index) => (
        <article className={styles.fiche} key={index}>
          <div className={styles.ficheActions}>
            <span className={styles.ficheNumero}>{index + 1}</span>
            <div className="actions">
              <Bouton
                variante="text"
                type="button"
                disabled={index === 0}
                onClick={() => deplacer(index, -1)}
              >
                Monter
              </Bouton>
              <Bouton
                variante="text"
                type="button"
                disabled={index === elements.length - 1}
                onClick={() => deplacer(index, 1)}
              >
                Descendre
              </Bouton>
              <Bouton variante="text" type="button" onClick={() => dupliquer(index)}>
                Dupliquer
              </Bouton>
              <Bouton
                variante="text" danger
                type="button"
                onClick={() => onChange(elements.filter((_, position) => position !== index))}
              >
                Supprimer
              </Bouton>
            </div>
          </div>
          <div className="stack">
            {rendu(element, index, (patch) =>
              onChange(elements.map((courant, position) => (position === index ? { ...courant, ...patch } : courant))),
            )}
          </div>
        </article>
      ))}
    </section>
  );
}

function GroupeTextes({
  textes,
  champs,
  onChange,
}: {
  textes: TextesVitrine;
  champs: ChampTexte[];
  onChange: (cle: string, valeur: string) => void;
}) {
  return (
    <>
      {champs.map((champ) => (
        <Champ
          key={champ.cle}
          libelle={champ.libelle}
          valeur={texteDe(textes, champ.cle)}
          aide={champ.aide}
          zone={champ.zone}
          onChange={(valeur) => onChange(champ.cle, valeur)}
        />
      ))}
    </>
  );
}

function Section({
  titre,
  description,
  children,
}: {
  titre: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="panel-subsection">
      <div>
        <h4>{titre}</h4>
        {description ? <p className="muted">{description}</p> : null}
      </div>
      <div className="stack">{children}</div>
    </section>
  );
}

function EditeurJson({
  contenu,
  onAppliquer,
  onMessage,
}: {
  contenu: ContenuVitrine;
  onAppliquer: (contenu: ContenuVitrine) => void;
  onMessage: (ton: Ton, texte: string) => void;
}) {
  const [texte, setTexte] = useState(() => JSON.stringify(contenu, null, 2));
  const [erreur, setErreur] = useState<string | null>(null);
  const fichierId = useId();

  function appliquer() {
    let brut: unknown;
    try {
      brut = JSON.parse(texte);
    } catch {
      setErreur("Le document contient une erreur JSON. Corrigez-la avant de l’appliquer.");
      document.getElementById("vitrine-json")?.focus();
      return;
    }
    if (!estObjet(brut)) {
      setErreur("Le document complet doit être un objet JSON.");
      document.getElementById("vitrine-json")?.focus();
      return;
    }
    setErreur(null);
    onAppliquer(normaliserContenuVitrine(brut));
  }

  function telecharger() {
    const blob = new Blob([JSON.stringify(contenu, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const lien = document.createElement("a");
    lien.href = url;
    lien.download = `vitrine-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(lien);
    lien.click();
    lien.remove();
    URL.revokeObjectURL(url);
    onMessage("vert", "Le brouillon a été téléchargé au format JSON.");
  }

  async function importer(event: ChangeEvent<HTMLInputElement>) {
    const fichier = event.target.files?.[0];
    event.target.value = "";
    if (!fichier) return;
    try {
      const brut: unknown = JSON.parse(await fichier.text());
      if (!estObjet(brut)) {
        setErreur("Le fichier importé doit contenir un objet JSON.");
        globalThis.document.getElementById("vitrine-json")?.focus();
        return;
      }
      const document = normaliserContenuVitrine(brut);
      onAppliquer(document);
      setTexte(JSON.stringify(document, null, 2));
      setErreur(null);
      onMessage("vert", "Le fichier JSON a été chargé dans le brouillon. Vérifiez-le avant de publier.");
    } catch {
      setErreur("Le fichier n’est pas un document JSON lisible.");
      // `document` designe ici le contenu importe, pas le DOM global.
      globalThis.document.getElementById("vitrine-json")?.focus();
    }
  }

  return (
    <div className="stack">
      <p className="muted">
        Le JSON brut reste disponible pour les modifications ponctuelles. Il conserve toutes les
        sections et les clés inconnues. « Appliquer » met le document dans le brouillon ; il faut
        ensuite cliquer sur « Enregistrer brouillon » puis « Publier ».
      </p>
      {erreur ? (
        <p className="notice warning" role="alert" id="vitrine-json-erreur">
          {erreur}
        </p>
      ) : null}
      <label className={styles.editeur} htmlFor="vitrine-json">
        <span>Document de contenu (JSON)</span>
        <textarea
          id="vitrine-json"
          rows={28}
          spellCheck={false}
          aria-invalid={erreur !== null}
          aria-describedby={erreur ? "vitrine-json-erreur" : undefined}
          value={texte}
          onChange={(event) => setTexte(event.target.value)}
        />
      </label>
      <div className="actions">
        <Bouton type="button" onClick={appliquer}>
          Appliquer au brouillon
        </Bouton>
        <Bouton
          variante="text"
          type="button"
          onClick={() => {
            try {
              setTexte(JSON.stringify(JSON.parse(texte), null, 2));
              setErreur(null);
            } catch {
              setErreur("Le document contient une erreur JSON : il ne peut pas être formaté.");
              document.getElementById("vitrine-json")?.focus();
            }
          }}
        >
          Formater
        </Bouton>
        <Bouton variante="text" type="button" onClick={() => setTexte(JSON.stringify(contenu, null, 2))}>
          Recharger le brouillon
        </Bouton>
        <Bouton variante="text" type="button" onClick={telecharger}>
          Télécharger le brouillon
        </Bouton>
        <label className={`${styles.boutonFichier} text-button`} htmlFor={fichierId}>
          Importer un fichier
          <input
            id={fichierId}
            type="file" lang="fr"
            accept="application/json,.json"
            onChange={(event) => void importer(event)}
          />
        </label>
      </div>
    </div>
  );
}

const LIBELLES_SECTIONS_HISTORIQUE: Record<string, string> = {
  agency: "Agence",
  services: "Services",
  processSteps: "Processus",
  etapesProjet: "Méthode",
  offresCartes: "Cartes métiers",
  creations: "Créations",
  statistiques: "Chiffres clés",
  avantages: "Avantages",
  conseils: "Conseils",
  projects: "Réalisations",
  team: "Équipe",
  timeline: "Chronologie",
  faqs: "FAQ",
  navigation: "Navigation",
  textes: "Textes",
  seo: "Référencement",
};

function formaterDateHistorique(valeur: string): string {
  const date = new Date(valeur);
  if (Number.isNaN(date.getTime())) return valeur;
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function HistoriqueVitrine({
  onRestaurer,
  enregistrement,
  confirmer,
}: {
  onRestaurer: (id: number) => Promise<boolean>;
  enregistrement: boolean;
  confirmer: (demande: DemandeConfirmation) => void;
}) {
  const [versions, setVersions] = useState<VersionVitrine[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);
  const [restauration, setRestauration] = useState<number | null>(null);

  const charger = useCallback(async () => {
    setChargement(true);
    setErreur(null);
    try {
      const response = await fetch(URL_HISTORIQUE, { cache: "no-store" });
      const resultat = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(resultat?.versions)) {
        setErreur(
          response.status === 401
            ? MESSAGE_SESSION_EXPIREE
            : typeof resultat?.error === "string"
              ? resultat.error
              : "L’historique de la vitrine n’a pas pu être chargé.",
        );
        return;
      }
      setVersions(resultat.versions as VersionVitrine[]);
    } catch {
      setErreur("L’historique de la vitrine n’a pas pu être joint.");
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => {
    const initialisation = window.setTimeout(() => void charger(), 0);
    return () => window.clearTimeout(initialisation);
  }, [charger]);

  function restaurer(version: VersionVitrine) {
    confirmer({
      titre: `Restaurer la version du ${formaterDateHistorique(version.at)} ?`,
      description: "Son contenu sera copié dans le brouillon ; le site public reste inchangé jusqu’à votre publication.",
      libelleConfirmer: "Restaurer cette version",
      action: async () => {
        setRestauration(version.id);
        const reussie = await onRestaurer(version.id);
        setRestauration(null);
        if (reussie) await charger();
      },
    });
  }

  return (
    <div className="stack">
      <p className="muted">
        Chaque publication laisse une version restaurable. Restaurer une version copie ce qu’elle
        contient dans <strong>le brouillon</strong> — jamais publié directement ; le site public reste
        inchangé jusqu’à votre publication. Les clés ajoutées plus tard par le site sont conservées.
      </p>
      <div className="actions">
        <Bouton variante="text" type="button" onClick={() => void charger()} chargement={chargement}>
          {chargement ? "Lecture…" : erreur && !versions ? "Réessayer l’historique" : "Actualiser l’historique"}
        </Bouton>
      </div>
      {erreur ? (
        <p className="notice warning" role="alert">
          {erreur} {versions !== null ? "La liste affichée provient de la dernière lecture réussie." : ""}
          {erreur === MESSAGE_SESSION_EXPIREE ? (
            <>
              {" "}
              <a className="button-secondary" href="/connexion">
                Se reconnecter
              </a>
            </>
          ) : null}
        </p>
      ) : null}
      {chargement && !versions ? (
        <ChargementConsole
          variante="ligne"
          titre="Chargement de l’historique"
          description="Lecture des publications de la vitrine…"
        />
      ) : null}
      {versions && versions.length === 0 && !chargement ? (
        <p className="muted">Aucune publication enregistrée pour le moment.</p>
      ) : null}
      {versions?.map((version) => (
        <article className={styles.fiche} key={version.id}>
          <div className={styles.ficheActions}>
            <div>
              <strong>{formaterDateHistorique(version.at)}</strong>
              <p className="muted">Par {version.acteur || "administrateur inconnu"}</p>
            </div>
            <Bouton
              variante="text"
              type="button"
              disabled={enregistrement || restauration !== null}
              onClick={() => restaurer(version)}
            >
              {restauration === version.id ? "Restauration…" : "Restaurer cette version"}
            </Bouton>
          </div>
          <div className={styles.etiquettes}>
            {version.sections.length === 0 ? (
              <Badge ton="neutre">Document complet</Badge>
            ) : (
              version.sections.map((section) => (
                <Badge ton="bleu" key={section}>
                  {LIBELLES_SECTIONS_HISTORIQUE[section] ?? section}
                </Badge>
              ))
            )}
          </div>
        </article>
      ))}
    </div>
  );
}

const TON_DIAGNOSTIC: Record<DiagnosticVitrine["niveau"], Ton> = {
  erreur: "rouge",
  avertissement: "orange",
  conseil: "bleu",
};

const TITRE_DIAGNOSTIC: Record<DiagnosticVitrine["niveau"], string> = {
  erreur: "Erreurs",
  avertissement: "Avertissements",
  conseil: "Conseils",
};

function ControlesVitrine({
  rapport,
  onOuvrirOnglet,
}: {
  rapport: RapportVitrine;
  onOuvrirOnglet: (onglet: string) => void;
}) {
  const groupes: DiagnosticVitrine["niveau"][] = ["erreur", "avertissement", "conseil"];

  return (
    <div className="stack">
      <p className="muted">
        Ces contrôles ne remplacent pas la relecture : ils signalent les incohérences qui cassent
        une page ou une navigation. Les erreurs bloquent la publication ; les avertissements et les
        conseils restent informatifs.
      </p>
      {rapport.diagnostics.length === 0 ? (
        <p className="notice success">Aucun problème détecté dans le contenu.</p>
      ) : null}
      {groupes.map((niveau) => {
        const diagnostics = rapport.diagnostics.filter((diagnostic) => diagnostic.niveau === niveau);
        if (diagnostics.length === 0) return null;
        return (
          <Section key={niveau} titre={`${TITRE_DIAGNOSTIC[niveau]} (${diagnostics.length})`}>
            {diagnostics.map((diagnostic) => (
              <div className={styles.diagnostic} key={`${diagnostic.code}-${diagnostic.message}`}>
                <Badge ton={TON_DIAGNOSTIC[niveau]}>{diagnostic.code}</Badge>
                <p>{diagnostic.message}</p>
                <Bouton variante="text" type="button" onClick={() => onOuvrirOnglet(diagnostic.onglet)}>
                  Modifier
                </Bouton>
              </div>
            ))}
          </Section>
        );
      })}
    </div>
  );
}

function BibliothequeMedias({
  onChoisir,
  onFermer,
  onMessage,
  confirmer,
}: {
  onChoisir: (url: string) => void;
  onFermer: () => void;
  onMessage: (ton: Ton, texte: string) => void;
  confirmer: (demande: DemandeConfirmation) => void;
}) {
  const [medias, setMedias] = useState<MediaVitrine[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);
  const [suppression, setSuppression] = useState<string | null>(null);
  const [partiel, setPartiel] = useState(false);

  const charger = useCallback(async () => {
    setChargement(true);
    setErreur(null);
    setPartiel(false);
    try {
      const response = await fetch(`${URL_MEDIAS}?jours=30`, { cache: "no-store" });
      const resultat = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(resultat?.medias)) {
        setErreur(
          response.status === 401
            ? MESSAGE_SESSION_EXPIREE
            : typeof resultat?.error === "string"
              ? resultat.error
              : "La bibliothèque d’images n’a pas pu être chargée.",
        );
        setMedias([]);
        return;
      }
      setMedias(resultat.medias as MediaVitrine[]);
      setPartiel(resultat.partiel === true);
    } catch {
      setErreur("La bibliothèque d’images n’a pas pu être jointe.");
      setMedias([]);
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => {
    const initialisation = window.setTimeout(() => void charger(), 0);
    return () => window.clearTimeout(initialisation);
  }, [charger]);

  function supprimer(media: MediaVitrine) {
    confirmer({
      titre: `Supprimer définitivement « ${media.nom} » ?`,
      description: "Vérifiez qu’aucune page ne l’utilise. Cette suppression est définitive.",
      libelleConfirmer: `Supprimer définitivement « ${media.nom} »`,
      ton: "rouge",
      action: () => executerSuppression(media),
    });
  }

  async function executerSuppression(media: MediaVitrine) {
    setSuppression(media.chemin);
    try {
      const response = await fetchAvecReauthentification(URL_MEDIAS, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chemin: media.chemin }),
      });
      // Échap : aucun code saisi, l'image n'est ni supprimée ni signalée.
      if (estAnnulationStepUp(response)) return;
      const resultat = await response.json().catch(() => null);
      if (!response.ok || resultat?.ok !== true) {
        onMessage(
          "rouge",
          typeof resultat?.error === "string" ? resultat.error : "L’image n’a pas pu être supprimée.",
        );
        return;
      }
      onMessage("vert", "L’image a été supprimée du stockage.");
      await charger();
    } catch {
      onMessage("rouge", "La suppression de l’image a échoué.");
    } finally {
      setSuppression(null);
    }
  }

  return (
    <div
      className={styles.surcouche}
      role="dialog"
      aria-modal="true"
      aria-labelledby="vitrine-bibliotheque-titre"
      onKeyDown={(event) => {
        if (event.key === "Escape") onFermer();
      }}
    >
      <div className={styles.fenetre}>
        <header className={styles.fenetreEntete}>
          <div>
            <h3 id="vitrine-bibliotheque-titre">Bibliothèque d’images</h3>
            <p className="muted">Images envoyées ces trente derniers jours. Choisissez-en une pour le champ courant.</p>
          </div>
          <Bouton variante="text" type="button" onClick={onFermer}>
            Fermer
          </Bouton>
        </header>
        {erreur ? (
          <>
            <p className="notice warning" role="alert">
              {erreur}
              {erreur === MESSAGE_SESSION_EXPIREE ? (
                <>
                  {" "}
                  <a className="button-secondary" href="/connexion">
                    Se reconnecter
                  </a>
                </>
              ) : null}
            </p>
            <div className="actions">
              <Bouton variante="text" type="button" onClick={() => void charger()}>
                Réessayer
              </Bouton>
            </div>
          </>
        ) : null}
        {partiel ? (
          <p className="notice warning" role="note">
            Certains dossiers d’images n’ont pas pu être lus. La liste peut être incomplète ;
            l’envoi d’une nouvelle image reste disponible.
          </p>
        ) : null}
        {chargement && !medias ? (
          <ChargementConsole
            variante="ligne"
            titre="Chargement des images"
            description="Lecture des médias récemment envoyés…"
          />
        ) : null}
        {medias && medias.length === 0 && !chargement && !erreur ? (
          <p className="muted">Aucune image envoyée récemment. Utilisez « Envoyer une image » dans un champ.</p>
        ) : null}
        <div className={styles.grilleMedias}>
          {medias?.map((media) => (
            <figure className={styles.media} key={media.chemin}>
              <Bouton className={styles.mediaChoix} type="button" onClick={() => onChoisir(media.url)}>
                {/* eslint-disable-next-line @next/next/no-img-element -- image distante du stockage Supabase */}
                <img src={media.url} alt="" loading="lazy" width={400} height={300} />
                <span>Utiliser cette image</span>
              </Bouton>
              <figcaption>
                <span title={media.chemin}>{media.nom}</span>
                <Bouton
                  variante="text" danger
                  type="button"
                  disabled={suppression !== null}
                  onClick={() => supprimer(media)}
                >
                  {suppression === media.chemin ? "Suppression…" : "Supprimer"}
                </Bouton>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </div>
  );
}

function ApercuVitrine({ contenu }: { contenu: ContenuVitrine }) {
  const titre = contenu.textes.heroTitle;
  return (
    <div className={styles.apercu}>
      <p className="muted">
        Aperçu de contenu, pas du thème : la mise en page reprend la hiérarchie des sections, les
        couleurs et la typographie finales restent celles du site.
      </p>

      <div className={styles.apercuCadre}>
        <header className={styles.apercuEntete}>
          <strong>{contenu.agency.short || contenu.agency.name}</strong>
          <nav aria-label="Navigation de l’aperçu">
            {contenu.navigation.slice(0, 6).map((lien) => (
              <span key={`${lien.label}-${lien.href}`}>{lien.label}</span>
            ))}
          </nav>
        </header>

        <section className={styles.apercuHero}>
          <p className="eyebrow">{texteDe(contenu.textes, "heroEyebrow")}</p>
          <h2>
            {titre.length === 0
              ? "Titre du hero à compléter"
              : titre.map((ligne, index) => (
                  <span className={ligne.accent ? styles.apercuAccent : undefined} key={index}>
                    {ligne.texte}{" "}
                  </span>
                ))}
          </h2>
          <p>{texteDe(contenu.textes, "heroIntro")}</p>
          <div className={styles.apercuActions}>
            <span className={styles.apercuBouton}>{texteDe(contenu.textes, "heroPrimaryCta") || "Démarrer"}</span>
            <span className={styles.apercuLien}>{texteDe(contenu.textes, "heroWorkLink")}</span>
          </div>
        </section>

        <section className={styles.apercuSection}>
          <p className="eyebrow">{texteDe(contenu.textes, "servicesEyebrow")}</p>
          <h3>{texteDe(contenu.textes, "servicesTitle") || "Services"}</h3>
          <div className={styles.apercuGrille}>
            {contenu.offresCartes.length > 0
              ? contenu.offresCartes.map((carte) => (
                  <article className={styles.apercuCarte} key={carte.id || carte.titre}>
                    <h4>{carte.titre}</h4>
                    <p>{carte.description}</p>
                    <ul>
                      {carte.prestations.slice(0, 3).map((prestation) => (
                        <li key={prestation}>{prestation}</li>
                      ))}
                    </ul>
                    {carte.offres[0] ? <strong>à partir de {formaterPrix(carte.offres[0].prix)}</strong> : null}
                  </article>
                ))
              : contenu.services.map((service) => (
                  <article className={styles.apercuCarte} key={service.id || service.title}>
                    <h4>{service.title}</h4>
                    <p>{service.description}</p>
                    <strong>{formaterPrix(service.fromPrice)}</strong>
                  </article>
                ))}
          </div>
        </section>

        <section className={styles.apercuSection}>
          <p className="eyebrow">{texteDe(contenu.textes, "projectsEyebrow")}</p>
          <h3>{texteDe(contenu.textes, "projectsTitle") || "Réalisations"}</h3>
          <div className={styles.apercuGrille}>
            {contenu.projects.slice(0, 4).map((projet) => (
              <article className={styles.apercuCarte} key={projet.slug || projet.title}>
                <h4>{projet.title}</h4>
                <p>{projet.description}</p>
                <small>{projet.category}</small>
              </article>
            ))}
          </div>
        </section>

        <section className={styles.apercuSection}>
          <p className="eyebrow">{texteDe(contenu.textes, "agencyEyebrow")}</p>
          <h3>{texteDe(contenu.textes, "agencyTitle") || "Équipe"}</h3>
          <div className={styles.apercuGrille}>
            {contenu.team.map((membre) => (
              <article className={styles.apercuCarte} key={membre.name}>
                <h4>{membre.name}</h4>
                <p>{membre.role}</p>
              </article>
            ))}
          </div>
        </section>

        <section className={styles.apercuSection}>
          <p className="eyebrow">{texteDe(contenu.textes, "faqEyebrow")}</p>
          <h3>{texteDe(contenu.textes, "faqTitle") || "Questions"}</h3>
          <ul className={styles.apercuFaq}>
            {contenu.faqs.slice(0, 5).map((faq) => (
              <li key={faq.q}>{faq.q}</li>
            ))}
          </ul>
        </section>

        <section className={styles.apercuSection}>
          <p className="eyebrow">{texteDe(contenu.textes, "heroEyebrow")}</p>
          <h3>Aperçu dans les résultats de recherche</h3>
          <article className={styles.apercuSeo}>
            <span className={styles.apercuSeoUrl}>
              {contenu.agency.domain || "mindgraphix.vercel.app"}
            </span>
            <strong>{contenu.seo.title || "Titre par défaut du site"}</strong>
            <p>{contenu.seo.description || "Description par défaut du site."}</p>
            {contenu.seo.noindex ? <Badge ton="orange">Page non indexée</Badge> : null}
          </article>
        </section>

        <footer className={styles.apercuPied}>
          <span>{contenu.agency.name}</span>
          <span>{contenu.agency.address}</span>
          <span>{contenu.agency.phone}</span>
        </footer>
      </div>
    </div>
  );
}

function EditeurVitrine({
  contenu,
  modifie,
  modifications,
  brouillonServeur,
  brouillonDisponible,
  actionEnCours,
  verification,
  erreursValidation,
  onEnregistrerBrouillon,
  onPublier,
  onAbandonner,
  onRestaurerVersion,
  onMessage,
  confirmer,
  maj,
}: {
  contenu: ContenuVitrine;
  modifie: boolean;
  modifications: number | null;
  brouillonServeur: boolean;
  brouillonDisponible: boolean;
  actionEnCours: ActionVitrine | null;
  verification: VerificationVitrine | null;
  erreursValidation: ErreurValidation[];
  onEnregistrerBrouillon: () => void;
  onPublier: () => void;
  onAbandonner: () => void;
  onRestaurerVersion: (id: number) => Promise<boolean>;
  onMessage: (ton: Ton, texte: string) => void;
  confirmer: (demande: DemandeConfirmation) => void;
  maj: (chemin: readonly (string | number)[], valeur: unknown) => void;
}) {
  const [onglet, setOnglet] = useState("agence");
  const [urlImage, setUrlImage] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [bibliotheque, setBibliotheque] = useState<((url: string) => void) | null>(null);
  const rapport = useMemo(() => diagnostiquerContenuVitrine(contenu), [contenu]);
  const enregistrement = actionEnCours !== null;

  // Les quatre etats de publication affiches dans la barre d'etat. Une
  // modification locale fait repasser le badge sur « Brouillon non publie »
  // meme si une verification vient d'etre rendue : elle ne decrit plus l'etat.
  const etatVitrine: EtatVitrine = actionEnCours === "publication"
    ? "publication"
    : modifie || brouillonServeur
      ? "brouillon"
      : verification
        ? "resultat"
        : "a_jour";

  const modificationsTexte = modifications === null
    ? ""
    : ` (${modifications} modification${modifications > 1 ? "s" : ""})`;

  const BADGE_ETAT: Record<EtatVitrine, { ton: Ton; texte: string }> = {
    a_jour: { ton: "vert", texte: "À jour" },
    brouillon: { ton: "orange", texte: `Brouillon non publié${modificationsTexte}` },
    publication: { ton: "bleu", texte: "Publication…" },
    resultat: verification?.etat === "verifiee"
      ? { ton: "vert", texte: "Publié et vérifié" }
      : { ton: "orange", texte: "Publication non vérifiée" },
  };

  const TEXTE_ETAT: Record<EtatVitrine, string> = {
    a_jour: "Le contenu affiché est celui qui est publié.",
    brouillon: "Le brouillon n’est pas encore visible sur le site public.",
    publication: "Validation, écriture puis vérification du contenu public…",
    resultat: verification?.etat === "verifiee"
      ? `Vérifié${verification.verifie_a ? ` à ${new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(verification.verifie_a))}` : ""} : le site public renvoie le contenu publié.`
      : (verification?.etat === "non_verifiee" ? verification.message : MESSAGE_PROPAGATION_DEFAUT),
  };

  function changerTexte(cle: string, valeur: string) {
    maj(["textes", cle], valeur);
  }

  async function televerserImage(fichier: File): Promise<TeleversementImage | null> {
    setEnvoi(true);
    const donnees = new FormData();
    donnees.set("fichier", fichier);
    try {
      const response = await fetchAvecReauthentification(URL_MEDIA, { method: "POST", body: donnees });
      // Échap : aucun code saisi. `null` = rien à afficher.
      if (estAnnulationStepUp(response)) return null;
      const resultat = await response.json().catch(() => null);
      if (!response.ok || typeof resultat?.url !== "string") {
        onMessage(
          "rouge",
          typeof resultat?.error === "string" ? resultat.error : "L’image n’a pas été envoyée.",
        );
        return null;
      }
      setUrlImage(resultat.url);
      return { url: resultat.url, dimensionsImage: dimensionsImageValides(resultat.dimensionsImage) };
    } catch {
      onMessage("rouge", "L’envoi de l’image a échoué. Vérifiez la connexion puis réessayez.");
      return null;
    } finally {
      setEnvoi(false);
    }
  }

  async function envoyerImage(event: ChangeEvent<HTMLInputElement>) {
    const fichier = event.target.files?.[0];
    event.target.value = "";
    if (!fichier) return;
    const televersement = await televerserImage(fichier);
    if (televersement) onMessage("vert", "Image envoyée. Copiez son URL dans le champ image ou couverture voulu.");
  }

  function ouvrirBibliotheque(appliquer: (url: string) => void) {
    setBibliotheque(() => (url: string) => {
      appliquer(url);
      setBibliotheque(null);
      onMessage("vert", "Image choisie dans la bibliothèque.");
    });
  }

  async function copierUrl() {
    try {
      await navigator.clipboard.writeText(urlImage);
      onMessage("vert", "URL de l’image copiée.");
    } catch {
      onMessage("orange", "La copie automatique est refusée par le navigateur. Sélectionnez et copiez l’URL.");
    }
  }

  const onglets = [
    {
      id: "agence",
      label: "Agence",
      content: (
        <div className="stack">
          <p className="muted">
            Ces coordonnées sont celles affichées sur le site public. L’identité de facturation
            (nom légal, WhatsApp des devis) reste réglée dans « Mon agence ».
          </p>
          <Section titre="Identité & marque" description="Nom, ville, pays et adresse publics de l’agence.">
            <Champ libelle="Nom complet" valeur={contenu.agency.name} onChange={(valeur) => maj(["agency", "name"], valeur)} />
            <Champ libelle="Nom court" valeur={contenu.agency.short} onChange={(valeur) => maj(["agency", "short"], valeur)} />
            <Champ libelle="Ville" valeur={contenu.agency.city} onChange={(valeur) => maj(["agency", "city"], valeur)} />
            <Champ libelle="Pays" valeur={contenu.agency.country} onChange={(valeur) => maj(["agency", "country"], valeur)} />
            <Champ libelle="Adresse" valeur={contenu.agency.address} onChange={(valeur) => maj(["agency", "address"], valeur)} />
            <Champ libelle="Horaires" valeur={contenu.agency.hours} onChange={(valeur) => maj(["agency", "hours"], valeur)} />
          </Section>
          <Section titre="Coordonnées publiques" description="E-mail et téléphone affichés sur le site public.">
            <Champ libelle="E-mail public" type="email" valeur={contenu.agency.email} onChange={(valeur) => maj(["agency", "email"], valeur)} />
            <Champ libelle="Téléphone public" type="tel" valeur={contenu.agency.phone} onChange={(valeur) => maj(["agency", "phone"], valeur)} />
          </Section>
          <Section titre="Domaine public" description="Domaine utilisé par le site vitrine public.">
            <Champ libelle="Domaine" valeur={contenu.agency.domain} onChange={(valeur) => maj(["agency", "domain"], valeur)} />
          </Section>
          <Section titre="Réseaux sociaux" description="Laissez vide ou « # » pour masquer un réseau.">
            <Champ libelle="Facebook" type="url" valeur={contenu.agency.social.facebook} onChange={(valeur) => maj(["agency", "social", "facebook"], valeur)} />
            <Champ libelle="Instagram" type="url" valeur={contenu.agency.social.instagram} onChange={(valeur) => maj(["agency", "social", "instagram"], valeur)} />
            <Champ libelle="LinkedIn" type="url" valeur={contenu.agency.social.linkedin} onChange={(valeur) => maj(["agency", "social", "linkedin"], valeur)} />
            <Champ libelle="X (Twitter)" type="url" valeur={contenu.agency.social.x} onChange={(valeur) => maj(["agency", "social", "x"], valeur)} />
          </Section>
        </div>
      ),
    },
    {
      id: "hero",
      label: "Hero",
      content: (
        <div className="stack">
          <BlocListe
            titre="Titre du hero"
            description="Chaque ligne est un fragment du grand titre. Une ligne accentuée reçoit la couleur du site."
            elements={contenu.textes.heroTitle}
            onChange={(lignes) => maj(["textes", "heroTitle"], lignes)}
            creer={() => ({ texte: "", accent: false })}
            libelleAjout="une ligne"
            rendu={(ligne: TitreHeroVitrine, _index, changer) => (
              <>
                <Champ libelle="Texte" valeur={ligne.texte} onChange={(valeur) => changer({ texte: valeur })} />
                <label className="switch">
                  <input
                    type="checkbox"
                    checked={ligne.accent === true}
                    onChange={(event) => changer({ accent: event.target.checked })}
                  />
                  Ligne accentuée
                </label>
              </>
            )}
          />
          <Section titre="Textes du hero" description="Les liens et promesses affichés sous le titre.">
            <GroupeTextes textes={contenu.textes} champs={CHAMPS_HERO} onChange={changerTexte} />
          </Section>
        </div>
      ),
    },
    {
      id: "services",
      label: "Services",
      content: (
        <div className="stack">
          <BlocListe
            titre="Catalogue de services"
            description="Les prestations présentées dans la section services et dans l’espace agence."
            elements={contenu.services}
            onChange={(services) => maj(["services"], services)}
            creer={() => ({ id: "", title: "", tagline: "", description: "", features: [], fromPrice: 0 })}
            libelleAjout="un service"
            rendu={(service: ServiceVitrine, _index, changer) => (
              <>
                <Champ libelle="Identifiant" valeur={service.id} onChange={(valeur) => changer({ id: valeur })} aide="Minuscules, chiffres, tiret et souligné." />
                <Champ libelle="Titre" valeur={service.title} onChange={(valeur) => changer({ title: valeur })} />
                <Champ libelle="Accroche" valeur={service.tagline} onChange={(valeur) => changer({ tagline: valeur })} />
                <Champ libelle="Description" zone valeur={service.description} onChange={(valeur) => changer({ description: valeur })} />
                <ChampNombre libelle="Prix de départ (FCFA)" valeur={service.fromPrice} onChange={(valeur) => changer({ fromPrice: valeur })} />
                <ListeChaines libelle="Points forts" valeurs={service.features} onChange={(features) => changer({ features })} />
              </>
            )}
          />

          <BlocListe
            titre="Cartes métiers"
            description="Les trois grandes cartes de l’accueil, avec leurs prestations et leurs prix de départ."
            elements={contenu.offresCartes}
            onChange={(cartes) => maj(["offresCartes"], cartes)}
            creer={(): OffreCarteVitrine => ({
              id: "",
              titre: "",
              description: "",
              prestations: [],
              offres: [],
              dessin: "navigateur",
              preset: "",
            })}
            libelleAjout="une carte"
            rendu={(carte: OffreCarteVitrine, _index, changer) => (
              <>
                <Champ libelle="Identifiant" valeur={carte.id} onChange={(valeur) => changer({ id: valeur })} />
                <Champ libelle="Titre" valeur={carte.titre} onChange={(valeur) => changer({ titre: valeur })} />
                <Champ libelle="Description" zone valeur={carte.description} onChange={(valeur) => changer({ description: valeur })} />
                <ListeChaines libelle="Prestations" valeurs={carte.prestations} onChange={(prestations) => changer({ prestations })} />
                <label className={styles.champ}>
                  <span>Dessin</span>
                  <select
                    value={carte.dessin}
                    onChange={(event) => changer({ dessin: event.target.value as OffreCarteVitrine["dessin"] })}
                  >
                    <option value="navigateur">Navigateur</option>
                    <option value="application">Application</option>
                    <option value="affiches">Affiches</option>
                  </select>
                </label>
                <Champ libelle="Preset du brief" valeur={carte.preset} onChange={(valeur) => changer({ preset: valeur })} />
                <BlocListe
                  titre="Offres chiffrées"
                  elements={carte.offres}
                  onChange={(offres) => changer({ offres })}
                  creer={() => ({ label: "", prix: 0 })}
                  libelleAjout="une offre"
                  rendu={(offre, _position, changerOffre) => (
                    <>
                      <Champ libelle="Libellé" valeur={offre.label} onChange={(valeur) => changerOffre({ label: valeur })} />
                      <ChampNombre libelle="Prix (FCFA)" valeur={offre.prix} onChange={(valeur) => changerOffre({ prix: valeur })} />
                    </>
                  )}
                />
              </>
            )}
          />

          <BlocListe
            titre="Étapes de la méthode"
            description="Les quatre étapes vécues par le client."
            elements={contenu.etapesProjet}
            onChange={(etapes) => maj(["etapesProjet"], etapes)}
            creer={() => ({ num: "", title: "", description: "" })}
            libelleAjout="une étape"
            rendu={(etape, _index, changer) => (
              <>
                <Champ libelle="Numéro" valeur={etape.num} onChange={(valeur) => changer({ num: valeur })} />
                <Champ libelle="Titre" valeur={etape.title} onChange={(valeur) => changer({ title: valeur })} />
                <Champ libelle="Description" zone valeur={etape.description} onChange={(valeur) => changer({ description: valeur })} />
              </>
            )}
          />

          <BlocListe
            titre="Processus interne"
            description="Les jalons du travail de l’agence (analyse, design, développement)."
            elements={contenu.processSteps}
            onChange={(etapes) => maj(["processSteps"], etapes)}
            creer={() => ({ num: "", title: "", desc: "" })}
            libelleAjout="un jalon"
            rendu={(etape, _index, changer) => (
              <>
                <Champ libelle="Numéro" valeur={etape.num} onChange={(valeur) => changer({ num: valeur })} />
                <Champ libelle="Titre" valeur={etape.title} onChange={(valeur) => changer({ title: valeur })} />
                <Champ libelle="Description" zone valeur={etape.desc} onChange={(valeur) => changer({ desc: valeur })} />
              </>
            )}
          />

          <BlocListe
            titre="Conseils"
            description="Les onglets « bien démarrer » de la page d’accueil."
            elements={contenu.conseils}
            onChange={(conseils) => maj(["conseils"], conseils)}
            creer={() => ({ id: "", label: "", title: "", description: "", points: [] })}
            libelleAjout="un conseil"
            rendu={(conseil, _index, changer) => (
              <>
                <Champ libelle="Identifiant" valeur={conseil.id} onChange={(valeur) => changer({ id: valeur })} />
                <Champ libelle="Étiquette" valeur={conseil.label} onChange={(valeur) => changer({ label: valeur })} />
                <Champ libelle="Titre" valeur={conseil.title} onChange={(valeur) => changer({ title: valeur })} />
                <Champ libelle="Description" zone valeur={conseil.description} onChange={(valeur) => changer({ description: valeur })} />
                <ListeChaines libelle="Points" valeurs={conseil.points} onChange={(points) => changer({ points })} />
              </>
            )}
          />
        </div>
      ),
    },
    {
      id: "tarifs",
      label: "Tarifs",
      content: (
        <div className="stack">
          <p className="notice">
            Les cartes de formules et leurs montants sont lus depuis la facturation de la
            plateforme. Cet onglet règle les textes qui les entourent et les prix de départ des
            cartes métiers (onglet Services).
          </p>
          <Section titre="Textes des tarifs">
            <GroupeTextes textes={contenu.textes} champs={CHAMPS_TARIFS} onChange={changerTexte} />
          </Section>
        </div>
      ),
    },
    {
      id: "realisations",
      label: "Réalisations",
      content: (
        <div className="stack">
          <Section titre="Images" description="Chaque champ image ci-dessous permet d’envoyer un visuel ou d’en choisir un dans la bibliothèque.">
            <div className="actions">
              <label className={styles.boutonFichier}>
                {envoi ? "Envoi…" : "Ajouter une image"}
                <input
                  type="file" lang="fr"
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  onChange={(event) => void envoyerImage(event)}
                  disabled={envoi}
                />
              </label>
              <Bouton
                variante="text"
                type="button"
                onClick={() => ouvrirBibliotheque((url) => setUrlImage(url))}
              >
                Parcourir la bibliothèque
              </Bouton>
            </div>
            <small className="muted">JPEG, PNG, WebP ou AVIF, maximum 5 Mo.</small>
            {envoi ? <ChargementConsole variante="mini" titre="Envoi de l’image" /> : null}
            {urlImage ? (
              <div className={styles.urlImage}>
                <label htmlFor="vitrine-image-url">URL de l’image envoyée</label>
                <input id="vitrine-image-url" value={urlImage} readOnly onFocus={(event) => event.currentTarget.select()} />
                <Bouton type="button" onClick={() => void copierUrl()}>
                  Copier l’URL
                </Bouton>
              </div>
            ) : null}
          </Section>

          <BlocListe
            titre="Projets"
            description="Les réalisations listées sur l’accueil et leurs pages d’étude de cas."
            elements={contenu.projects}
            onChange={(projets) => maj(["projects"], projets)}
            creer={() => ({ slug: "", title: "", category: "", description: "", tags: [], link: "" })}
            libelleAjout="un projet"
            rendu={(projet: ProjetVitrine, _index, changer) => (
              <>
                <Champ libelle="Adresse courte (dans l’URL)" valeur={projet.slug} onChange={(valeur) => changer({ slug: valeur })} aide="Identifiant de l’URL, stable dans le temps." />
                <Champ libelle="Titre" valeur={projet.title} onChange={(valeur) => changer({ title: valeur })} />
                <Champ libelle="Catégorie" valeur={projet.category} onChange={(valeur) => changer({ category: valeur })} />
                <Champ libelle="Description" zone valeur={projet.description} onChange={(valeur) => changer({ description: valeur })} />
                <Champ libelle="Lien" type="url" valeur={projet.link} onChange={(valeur) => changer({ link: valeur })} />
                <ListeChaines libelle="Technologies / étiquettes" valeurs={projet.tags} onChange={(tags) => changer({ tags })} />
                {projet.caseStudy ? (
                  <div className={styles.sousBloc}>
                    <div className={styles.enteteSousListe}>
                      <strong>Étude de cas</strong>
                      <Bouton variante="text" danger type="button" onClick={() => changer({ caseStudy: undefined })}>
                        Retirer l’étude
                      </Bouton>
                    </div>
                    <ChampImage
                      libelle="Couverture"
                      valeur={projet.caseStudy.cover}
                      onChange={(valeur) => changer({ caseStudy: { ...projet.caseStudy!, cover: valeur } })}
                      onTeleverser={televerserImage}
                      onOuvrirBibliotheque={ouvrirBibliotheque}
                      onMessage={onMessage}
                      envoi={envoi}
                      aide="URL de l’image envoyée, ou chemin local du site."
                    />
                    <Champ libelle="Texte alternatif de la couverture" valeur={projet.caseStudy.coverAlt} onChange={(valeur) => changer({ caseStudy: { ...projet.caseStudy!, coverAlt: valeur } })} aide="Décrit l’image pour les lecteurs d’écran et les moteurs de recherche." />
                    <Champ libelle="Introduction" zone valeur={projet.caseStudy.introduction} onChange={(valeur) => changer({ caseStudy: { ...projet.caseStudy!, introduction: valeur } })} />
                    <BlocListe
                      titre="Faits"
                      elements={projet.caseStudy.facts}
                      onChange={(facts) => changer({ caseStudy: { ...projet.caseStudy!, facts } })}
                      creer={() => ({ label: "", value: "" })}
                      libelleAjout="un fait"
                      rendu={(fait, _position, changerFait) => (
                        <>
                          <Champ libelle="Libellé" valeur={fait.label} onChange={(valeur) => changerFait({ label: valeur })} />
                          <Champ libelle="Valeur" valeur={fait.value} onChange={(valeur) => changerFait({ value: valeur })} />
                        </>
                      )}
                    />
                    <BlocListe
                      titre="Sections"
                      elements={projet.caseStudy.sections}
                      onChange={(sections) => changer({ caseStudy: { ...projet.caseStudy!, sections } })}
                      creer={() => ({ title: "", description: "" })}
                      libelleAjout="une section"
                      rendu={(section, _position, changerSection) => (
                        <>
                          <Champ libelle="Titre" valeur={section.title} onChange={(valeur) => changerSection({ title: valeur })} />
                          <Champ libelle="Description" zone valeur={section.description} onChange={(valeur) => changerSection({ description: valeur })} />
                        </>
                      )}
                    />
                  </div>
                ) : (
                  <Bouton
                    variante="text"
                    type="button"
                    onClick={() =>
                      changer({
                        caseStudy: {
                          cover: "",
                          coverAlt: "",
                          introduction: "",
                          facts: [],
                          sections: [],
                        } satisfies EtudeDeCasVitrine,
                      })
                    }
                  >
                    Ajouter une étude de cas
                  </Bouton>
                )}
              </>
            )}
          />

          <BlocListe
            titre="Créations"
            description="Les affiches et les outils présentés dans le bandeau des créations."
            elements={contenu.creations}
            onChange={(creations) => maj(["creations"], creations)}
            creer={(): CreationVitrine => ({ titre: "", legende: "" })}
            libelleAjout="une création"
            rendu={(creation: CreationVitrine, _index, changer) => (
              <>
                <Champ libelle="Titre" valeur={creation.titre} onChange={(valeur) => changer({ titre: valeur })} />
                <Champ libelle="Légende" valeur={creation.legende} onChange={(valeur) => changer({ legende: valeur })} />
                <ChampImage
                  libelle="Image"
                  valeur={creation.image ?? ""}
                  onChange={(valeur) => changer({ image: valeur })}
                  onTeleverser={televerserImage}
                  onOuvrirBibliotheque={ouvrirBibliotheque}
                  onMessage={onMessage}
                  envoi={envoi}
                  aide="URL renvoyée par l’envoi d’image, ou chemin local du site."
                />
                <Champ libelle="Texte alternatif" valeur={creation.alt ?? ""} onChange={(valeur) => changer({ alt: valeur })} aide="Décrit l’image pour les lecteurs d’écran et les moteurs de recherche." />
                <Champ libelle="Description" zone valeur={creation.description ?? ""} onChange={(valeur) => changer({ description: valeur })} />
                <Champ libelle="Lien" valeur={creation.lien ?? ""} onChange={(valeur) => changer({ lien: valeur })} />
                <ListeChaines libelle="Étiquettes" valeurs={creation.tags ?? []} onChange={(tags) => changer({ tags })} />
              </>
            )}
          />

          <BlocListe
            titre="Chiffres clés"
            description="Les repères affichés en grand sur l’accueil."
            elements={contenu.statistiques}
            onChange={(statistiques) => maj(["statistiques"], statistiques)}
            creer={() => ({ value: "", label: "" })}
            libelleAjout="un chiffre"
            rendu={(statistique, _index, changer) => (
              <>
                <Champ libelle="Valeur" valeur={statistique.value} onChange={(valeur) => changer({ value: valeur })} />
                <Champ libelle="Libellé" valeur={statistique.label} onChange={(valeur) => changer({ label: valeur })} />
              </>
            )}
          />
        </div>
      ),
    },
    {
      id: "equipe",
      label: "Équipe",
      content: (
        <div className="stack">
          <BlocListe
            titre="Membres de l’équipe"
            description="Les personnes présentées dans la section agence."
            elements={contenu.team}
            onChange={(team) => maj(["team"], team)}
            creer={() => ({ name: "", role: "", bio: "", skills: [] })}
            libelleAjout="un membre"
            rendu={(membre: MembreVitrine, _index, changer) => (
              <>
                <Champ libelle="Nom" valeur={membre.name} onChange={(valeur) => changer({ name: valeur })} />
                <Champ libelle="Rôle" valeur={membre.role} onChange={(valeur) => changer({ role: valeur })} />
                <Champ libelle="Biographie" zone valeur={membre.bio} onChange={(valeur) => changer({ bio: valeur })} />
                <Champ libelle="Portfolio" type="url" valeur={membre.portfolio ?? ""} onChange={(valeur) => changer({ portfolio: valeur })} />
                <ListeChaines libelle="Compétences" valeurs={membre.skills} onChange={(skills) => changer({ skills })} />
              </>
            )}
          />
          <BlocListe
            titre="Chronologie"
            description="Les étapes de l’histoire de l’agence."
            elements={contenu.timeline}
            onChange={(timeline) => maj(["timeline"], timeline)}
            creer={() => ({ year: "", event: "" })}
            libelleAjout="une entrée"
            rendu={(entree, _index, changer) => (
              <>
                <Champ libelle="Année" valeur={entree.year} onChange={(valeur) => changer({ year: valeur })} />
                <Champ libelle="Événement" zone valeur={entree.event} onChange={(valeur) => changer({ event: valeur })} />
              </>
            )}
          />
          <BlocListe
            titre="Avantages"
            description="Les raisons de travailler avec l’agence."
            elements={contenu.avantages}
            onChange={(avantages) => maj(["avantages"], avantages)}
            creer={() => ({ title: "", description: "" })}
            libelleAjout="un avantage"
            rendu={(avantage, _index, changer) => (
              <>
                <Champ libelle="Titre" valeur={avantage.title} onChange={(valeur) => changer({ title: valeur })} />
                <Champ libelle="Description" zone valeur={avantage.description} onChange={(valeur) => changer({ description: valeur })} />
              </>
            )}
          />
        </div>
      ),
    },
    {
      id: "faq",
      label: "FAQ",
      content: (
        <div className="stack">
          <BlocListe
            titre="Questions fréquentes"
            description="Les questions affichées sur l’accueil. L’ordre est celui du site."
            elements={contenu.faqs}
            onChange={(faqs) => maj(["faqs"], faqs)}
            creer={() => ({ q: "", a: "" })}
            libelleAjout="une question"
            rendu={(faq, _index, changer) => (
              <>
                <Champ libelle="Question" valeur={faq.q} onChange={(valeur) => changer({ q: valeur })} />
                <Champ libelle="Réponse" zone valeur={faq.a} onChange={(valeur) => changer({ a: valeur })} />
              </>
            )}
          />
          <Section titre="Textes de la FAQ">
            <GroupeTextes
              textes={contenu.textes}
              champs={[
                { cle: "faqEyebrow", libelle: "Sur-titre" },
                { cle: "faqTitle", libelle: "Titre" },
                { cle: "questionsTitle", libelle: "Titre de la section questions" },
              ]}
              onChange={changerTexte}
            />
          </Section>
        </div>
      ),
    },
    {
      id: "navigation",
      label: "Navigation & pied",
      content: (
        <div className="stack">
          <BlocListe
            titre="Liens de navigation"
            description="Le plan du site, repris dans l’en-tête, le menu plein écran et le pied de page."
            elements={contenu.navigation}
            onChange={(navigation) => maj(["navigation"], navigation)}
            creer={() => ({ label: "", href: "" })}
            libelleAjout="un lien"
            rendu={(lien, _index, changer) => (
              <>
                <Champ libelle="Libellé" valeur={lien.label} onChange={(valeur) => changer({ label: valeur })} />
                <Champ libelle="Destination" valeur={lien.href} onChange={(valeur) => changer({ href: valeur })} aide="Une ancre (#services) ou une URL complète." />
              </>
            )}
          />
          <Section titre="Libellés de navigation">
            <GroupeTextes textes={contenu.textes} champs={CHAMPS_NAVIGATION} onChange={changerTexte} />
          </Section>
          <Section titre="Contact">
            <GroupeTextes textes={contenu.textes} champs={CHAMPS_CONTACT} onChange={changerTexte} />
          </Section>
          <Section titre="Pied de page">
            <GroupeTextes textes={contenu.textes} champs={CHAMPS_PIED} onChange={changerTexte} />
          </Section>
          <Section titre="Appel final">
            <GroupeTextes textes={contenu.textes} champs={CHAMPS_CTA} onChange={changerTexte} />
          </Section>
        </div>
      ),
    },
    {
      id: "textes",
      label: "Autres textes",
      content: (
        <div className="stack">
          <p className="muted">
            Les titres et introductions des sections qui ne sont pas couvertes par les onglets
            précédents. Les champs vides gardent la valeur du site.
          </p>
          {GROUPES_AUTRES_TEXTES.map((groupe) => (
            <Section key={groupe.titre} titre={groupe.titre} description={groupe.description}>
              <GroupeTextes textes={contenu.textes} champs={groupe.champs} onChange={changerTexte} />
            </Section>
          ))}
        </div>
      ),
    },
    {
      id: "seo",
      label: "Référencement",
      content: (
        <div className="stack">
          <p className="muted">
            Ces valeurs composent le titre, la description et l’aperçu de partage de la page
            d’accueil. Un champ vide garde la valeur par défaut du site ; les pages légales restent
            hors de cet éditeur.
          </p>
          <Section titre="Métadonnées de l’accueil" description="Ce que voient les moteurs de recherche et les réseaux sociaux.">
            <Champ
              libelle="Titre de la page"
              valeur={contenu.seo.title}
              onChange={(valeur) => maj(["seo", "title"], valeur)}
              aide="Idéalement moins de 60 caractères."
            />
            <Champ
              libelle="Description"
              zone
              valeur={contenu.seo.description}
              onChange={(valeur) => maj(["seo", "description"], valeur)}
              aide="Idéalement moins de 160 caractères."
            />
            <Champ
              libelle="Titre de partage"
              valeur={contenu.seo.ogTitle}
              onChange={(valeur) => maj(["seo", "ogTitle"], valeur)}
              aide="Utilisé par les réseaux sociaux quand il est renseigné."
            />
            <Champ
              libelle="Description de partage"
              zone
              valeur={contenu.seo.ogDescription}
              onChange={(valeur) => maj(["seo", "ogDescription"], valeur)}
            />
            <ChampImage
              libelle="Image de partage"
              valeur={contenu.seo.ogImage}
              // Toute URL fixee hors envoi (saisie, bibliotheque, retrait)
              // efface les dimensions : elles decrivaient l'image precedente.
              // L'envoi les reecrit ensuite via onDimensionsImage.
              onChange={(valeur) => {
                maj(["seo", "ogImage"], valeur);
                maj(["seo", "ogImageWidth"], undefined);
                maj(["seo", "ogImageHeight"], undefined);
              }}
              onDimensionsImage={(dimensions) => {
                maj(["seo", "ogImageWidth"], dimensions?.largeur);
                maj(["seo", "ogImageHeight"], dimensions?.hauteur);
              }}
              onTeleverser={televerserImage}
              onOuvrirBibliotheque={ouvrirBibliotheque}
              onMessage={onMessage}
              envoi={envoi}
              aide="Chemin local du site (/og-image.jpg) ou URL https. Format paysage conseillé."
            />
            <ListeChaines
              libelle="Mots-clés"
              valeurs={contenu.seo.keywords}
              onChange={(keywords) => maj(["seo", "keywords"], keywords)}
              ajout="Ajouter un mot-clé"
            />
            <label className="switch">
              <input
                type="checkbox"
                checked={contenu.seo.noindex === true}
                onChange={(event) => maj(["seo", "noindex"], event.target.checked)}
              />
              Demander aux moteurs de recherche de ne pas indexer la page
            </label>
          </Section>
        </div>
      ),
    },
    {
      id: "controles",
      label:
        rapport.compteurs.erreurs > 0
          ? `Contrôles (${rapport.compteurs.erreurs})`
          : "Contrôles",
      content: <ControlesVitrine rapport={rapport} onOuvrirOnglet={setOnglet} />,
    },
    {
      id: "historique",
      label: "Historique",
      content: (
        <HistoriqueVitrine
          onRestaurer={onRestaurerVersion}
          enregistrement={actionEnCours !== null}
          confirmer={confirmer}
        />
      ),
    },
    {
      id: "apercu",
      label: "Aperçu",
      content: <ApercuVitrine contenu={contenu} />,
    },
    {
      id: "avance",
      label: "JSON avancé",
      content: <EditeurJson
        contenu={contenu}
        onAppliquer={(document) => maj([], document)}
        onMessage={onMessage}
      />,
    },
  ];

  return (
    <>
      <div className={styles.barreEtat}>
        <Badge ton={BADGE_ETAT[etatVitrine].ton}>{BADGE_ETAT[etatVitrine].texte}</Badge>
        <span className="muted">{TEXTE_ETAT[etatVitrine]}</span>
      </div>

      {verification ? (
        <p
          className={verification.etat === "verifiee" ? "notice success" : "notice warning"}
          role="status"
        >
          {verification.etat === "verifiee"
            ? "Publié et vérifié — la lecture publique renvoie bien le contenu publié."
            : verification.message}
        </p>
      ) : null}

      {erreursValidation.length > 0 ? (
        <div className="notice error" role="alert">
          <p>Le document n’est pas valide :</p>
          <ul className={styles.listeErreurs}>
            {erreursValidation.slice(0, 8).map((entree) => (
              <li key={`${entree.chemin}-${entree.message}`}>
                <code>{entree.chemin}</code> — {entree.message}
              </li>
            ))}
            {erreursValidation.length > 8 ? (
              <li>… et {erreursValidation.length - 8} autre{erreursValidation.length - 8 > 1 ? "s" : ""} erreur{erreursValidation.length - 8 > 1 ? "s" : ""}.</li>
            ) : null}
          </ul>
        </div>
      ) : null}

      {!brouillonDisponible ? (
        <p className="notice warning" role="status">
          Le brouillon serveur n’est pas disponible (migration 202611160008 non appliquée) :
          l’enregistrement du brouillon est refusé et « Publier » écrase directement le site public.
        </p>
      ) : null}

      {rapport.compteurs.erreurs > 0 ? (
        <p className="notice error" role="alert">
          La publication est bloquée par {rapport.compteurs.erreurs}{" "}
          {rapport.compteurs.erreurs === 1 ? "erreur" : "erreurs"}. Ouvrez l’onglet Contrôles pour
          les corriger.
        </p>
      ) : null}

      <Tabs items={onglets} selectedId={onglet} onChange={setOnglet} label="Sections du contenu de la vitrine" />

      <div className={styles.pied}>
        <span className="muted">
          {modifie
            ? "Des modifications locales ne sont pas encore enregistrées sur le serveur."
            : brouillonServeur
              ? "Brouillon enregistré sur le serveur, non publié."
              : "Aucune modification en attente."}
          {rapport.compteurs.avertissements > 0
            ? ` ${rapport.compteurs.avertissements} avertissement${rapport.compteurs.avertissements === 1 ? "" : "s"} à relire.`
            : ""}
        </span>
        <div className="actions">
          <Bouton
            variante="text"
            type="button"
            disabled={enregistrement || (!modifie && !brouillonServeur)}
            onClick={onAbandonner}
          >
            Abandonner les changements
          </Bouton>
          <Bouton
            variante="secondary"
            type="button"
            chargement={actionEnCours === "brouillon"}
            disabled={enregistrement || !modifie}
            onClick={onEnregistrerBrouillon}
          >
            {actionEnCours === "brouillon" ? "Enregistrement…" : "Enregistrer brouillon"}
          </Bouton>
          <Bouton
            type="button"
            chargement={actionEnCours === "publication"}
            disabled={
              enregistrement
              || rapport.compteurs.erreurs > 0
              || (!modifie && !brouillonServeur && (modifications ?? 0) === 0)
            }
            onClick={onPublier}
          >
            {actionEnCours === "publication" ? "Publication…" : "Publier"}
          </Bouton>
        </div>
      </div>

      {bibliotheque ? (
        <BibliothequeMedias
          onChoisir={bibliotheque}
          onFermer={() => setBibliotheque(null)}
          onMessage={onMessage}
          confirmer={confirmer}
        />
      ) : null}
    </>
  );
}

/**
 * Carte « Mode maintenance du site vitrine ».
 *
 * Posee hors de l'editeur de contenu : elle pilote les reglages agence
 * (relus/relayes par `/api/admin/agency/config`), s'applique des
 * l'enregistrement et ne passe ni par le brouillon ni par la publication.
 * Sans les champs au contrat (backend pas encore a jour), elle s'affiche
 * indisponible et desactivee : aucun interrupteur n'y reflete un etat invente.
 */
function CarteMaintenanceVitrine({
  chargee,
  serveur,
  actif,
  message,
  enregistrement,
  erreur,
  onActifChange,
  onMessageChange,
  onEnregistrer,
}: {
  chargee: boolean;
  serveur: ReglageMaintenance | null;
  actif: boolean;
  message: string;
  enregistrement: boolean;
  erreur: string | null;
  onActifChange: (actif: boolean) => void;
  onMessageChange: (message: string) => void;
  onEnregistrer: () => void;
}) {
  const idMessage = useId();
  const compteurId = `${idMessage}-compteur`;
  const indisponible = chargee && !serveur;

  return (
    <PanneauConsole
      titre="Mode maintenance du site vitrine"
      description="Quand il est activé, les visiteurs voient la page de maintenance du site vitrine ; le centre de contrôle et l’API restent actifs."
      className={serveur?.actif ? styles.carteMaintenanceActive : undefined}
    >
      {!chargee ? <p className="muted">Lecture des réglages…</p> : null}
      {indisponible ? (
        <p className="notice warning" role="note">
          Indisponible tant que le backend n’est pas à jour.
        </p>
      ) : null}
      {erreur ? (
        <p className="notice error" role="alert">
          {erreur}
          {erreur === MESSAGE_SESSION_EXPIREE ? (
            <>
              {" "}
              <a className="button-secondary" href="/connexion">
                Se reconnecter
              </a>
            </>
          ) : null}
        </p>
      ) : null}
      {serveur ? (
        <fieldset disabled={enregistrement} className={styles.editeurVerrouille}>
          <div className="stack">
            <div className={styles.maintenanceLigne}>
              <Interrupteur
                coche={actif}
                onChange={onActifChange}
                libelle="Activer le mode maintenance"
              />
              <Badge ton={serveur.actif ? "orange" : "vert"}>
                {serveur.actif ? "Maintenance activée" : "Site ouvert aux visiteurs"}
              </Badge>
            </div>
            <p className="muted">
              S’applique dès l’enregistrement, sans passer par le brouillon ni la publication du
              contenu de la vitrine.
            </p>
            <label className={styles.champ} htmlFor={idMessage}>
              <span>Message affiché aux visiteurs</span>
              <input
                id={idMessage}
                type="text"
                value={message}
                maxLength={280}
                placeholder="Nous revenons très vite. Merci de votre patience."
                aria-describedby={compteurId}
                onChange={(event) => onMessageChange(event.target.value)}
              />
              <small id={compteurId} className="muted">
                {message.length} / 280 caractères
              </small>
            </label>
            <div className="actions">
              <Bouton
                type="button"
                disabled={
                  enregistrement ||
                  (actif === serveur.actif && message.trim() === serveur.message.trim())
                }
                chargement={enregistrement}
                onClick={onEnregistrer}
              >
                {enregistrement ? "Enregistrement…" : "Enregistrer"}
              </Bouton>
            </div>
          </div>
        </fieldset>
      ) : null}
    </PanneauConsole>
  );
}

export function AdminVitrine({
  confirmer,
  peutGerer = true,
  relecture = 0,
}: {
  confirmer: (demande: DemandeConfirmation) => void;
  /** Faux = lecture seule : les écritures vitrine exigent `agency.manage`. */
  peutGerer?: boolean;
  /** Compteur du bouton « Actualiser » global : passe par `recharger()` ci-dessous. */
  relecture?: number;
}) {
  const [contenu, setContenu] = useState<ContenuVitrine | null>(null);
  const [initial, setInitial] = useState("");
  const [chargement, setChargement] = useState(true);
  const [lectureBloquee, setLectureBloquee] = useState(true);
  const [actionEnCours, setActionEnCours] = useState<ActionVitrine | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [contenuPublie, setContenuPublie] = useState<ContenuVitrine | null>(null);
  const [brouillonServeur, setBrouillonServeur] = useState(false);
  const [brouillonDisponible, setBrouillonDisponible] = useState(true);
  const [verification, setVerification] = useState<VerificationVitrine | null>(null);
  const [erreursValidation, setErreursValidation] = useState<ErreurValidation[]>([]);
  const [urlPublique, setUrlPublique] = useState<string | null>(null);
  const [chargementLien, setChargementLien] = useState(true);
  const [erreurLien, setErreurLien] = useState<string | null>(null);
  const [relectureLien, setRelectureLien] = useState(0);
  const [maintenanceServeur, setMaintenanceServeur] = useState<ReglageMaintenance | null>(null);
  const [maintenanceLue, setMaintenanceLue] = useState(false);
  const [maintenanceActif, setMaintenanceActif] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState("");
  const [enregistrementMaintenance, setEnregistrementMaintenance] = useState(false);
  const [erreurMaintenance, setErreurMaintenance] = useState<string | null>(null);
  const maintenanceSynchroniseeRef = useRef(false);
  const { messages, ajouter, retirer } = useFileMessages();

  const reessayerLien = useCallback(() => {
    setChargementLien(true);
    setErreurLien(null);
    setRelectureLien((valeur) => valeur + 1);
  }, []);

  const charger = useCallback(async (actualiser = false) => {
    setChargement(true);
    setLectureBloquee(true);
    setErreur(null);
    try {
      const response = await fetch(
        actualiser ? `${URL_VITRINE}?actualiser=1` : URL_VITRINE,
        { cache: "no-store" },
      );
      const resultat = (await response.json().catch(() => null)) as ReponseContenu | null;
      if (!response.ok || !estObjet(resultat?.content)) {
        setErreur(
          response.status === 401
            ? MESSAGE_SESSION_EXPIREE
            : typeof resultat?.error === "string"
              ? resultat.error
              : "Le contenu actuel de la vitrine n’a pas pu être chargé.",
        );
        return;
      }
      const normalise = normaliserContenuVitrine(resultat.content);
      setContenu(normalise);
      setInitial(JSON.stringify(normalise));
      // Base de comparaison du brouillon avec la version publiee.
      const contenuPublieBrut = estObjet(resultat.publie) ? resultat.publie.content : undefined;
      setContenuPublie(estObjet(contenuPublieBrut) ? normaliserContenuVitrine(contenuPublieBrut) : null);
      setBrouillonServeur(estObjet(resultat.brouillon));
      setBrouillonDisponible(resultat.brouillon_disponible !== false);
      setVerification(null);
      setErreursValidation([]);
      setLectureBloquee(false);
      setSource(
        estObjet(resultat.brouillon)
          ? "Brouillon enregistré sur le serveur (non publié)"
          : resultat.source === "enregistre"
            ? resultat.defaults === true
              ? "Contenu publié enregistré, complété par les valeurs actuelles du site"
              : "Contenu publié enregistré"
            : "Valeurs actuelles du site",
      );
    } catch {
      setErreur("La vitrine n’a pas pu être jointe. Vérifiez la connexion puis réessayez.");
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => {
    const initialisation = window.setTimeout(() => void charger(), 0);
    return () => window.clearTimeout(initialisation);
  }, [charger]);

  useEffect(() => {
    const controller = new AbortController();

    void (async () => {
      try {
        const response = await fetch(URL_CONFIG_AGENCE, {
          cache: "no-store",
          signal: controller.signal,
        });
        const resultat = await response.json().catch(() => null);
        const configuration =
          estObjet(resultat) && estObjet(resultat.configuration)
            ? resultat.configuration
            : null;
        if (!response.ok || !configuration || configuration.id !== true) {
          const message = response.status === 401
            ? MESSAGE_SESSION_EXPIREE
            : estObjet(resultat) && typeof resultat.error === "string"
              ? resultat.error
              : "Le lien du site web de Mon agence n’a pas pu être vérifié.";
          throw new Error(message);
        }

        // Meme lecture que le lien public : les reglages de maintenance y
        // vivent des que le backend les expose. La premiere lecture exploitable
        // synchronise les brouillons locaux ; les relectures suivantes ne
        // touchent pas un message en cours de saisie.
        const maintenanceLue = analyserMaintenance(resultat);
        setMaintenanceServeur(maintenanceLue);
        setMaintenanceLue(true);
        if (maintenanceLue && !maintenanceSynchroniseeRef.current) {
          maintenanceSynchroniseeRef.current = true;
          setMaintenanceActif(maintenanceLue.actif);
          setMaintenanceMessage(maintenanceLue.message);
        }

        const siteWeb = typeof configuration.website === "string"
          ? configuration.website.trim()
          : "";
        if (!siteWeb) {
          setUrlPublique(null);
          setErreurLien("Aucun site web n’est configuré dans Mon agence.");
          return;
        }

        const lienSecurise = urlHttpExterne(siteWeb);
        if (!lienSecurise) {
          setUrlPublique(null);
          setErreurLien("Le site web configuré dans Mon agence n’est pas une URL HTTP(S) valide.");
          return;
        }
        setUrlPublique(lienSecurise);
      } catch (error) {
        if (controller.signal.aborted) return;
        setUrlPublique(null);
        setErreurLien(
          error instanceof Error
            ? error.message
            : "Le lien du site web de Mon agence n’a pas pu être chargé.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setChargementLien(false);
          // Lecture terminee sans champs exploitables : la carte passe
          // indisponible plutot que de rester en attente indefinie.
          setMaintenanceLue(true);
        }
      }
    })();

    return () => controller.abort();
  }, [relectureLien]);

  useEffect(() => {
    window.addEventListener("focus", reessayerLien);
    return () => window.removeEventListener("focus", reessayerLien);
  }, [reessayerLien]);

  const modifie = contenu !== null && JSON.stringify(contenu) !== initial;

  // Sections qui different entre le brouillon affiche et la version publiee :
  // l'indication « Brouillon non publie (X modifications) » repose dessus.
  const modifications = useMemo(() => {
    if (!contenu || !contenuPublie) return null;
    return sectionsModifiees(contenuPublie, contenu).length;
  }, [contenu, contenuPublie]);

  // Un brouillon non publie ne doit pas disparaitre a la fermeture de l'onglet
  // ni a un rechargement : le navigateur demande confirmation avant de partir.
  useEffect(() => {
    if (!modifie) return;
    function avantFermeture(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", avantFermeture);
    return () => window.removeEventListener("beforeunload", avantFermeture);
  }, [modifie]);

  function recharger() {
    if (!modifie) {
      void charger(true);
      return;
    }

    confirmer({
      titre: "Recharger le contenu ?",
      description: "Les modifications locales non enregistrées seront perdues. Le brouillon enregistré sur le serveur sera relu.",
      libelleConfirmer: "Recharger",
      action: () => charger(true),
    });
  }

  // « Actualiser » global : meme chemin que le bouton « Recharger » interne,
  // confirmation comprise quand une saisie locale n'est pas enregistree. La
  // reference ignore le premier rendu : le montage charge deja le contenu.
  const relecturePrecedente = useRef(relecture);
  useEffect(() => {
    if (relecturePrecedente.current === relecture) return;
    relecturePrecedente.current = relecture;
    recharger();
  });

  function maj(chemin: readonly (string | number)[], valeur: unknown) {
    setContenu((courant) => (courant ? avecChemin(courant, chemin, valeur) : courant));
    // Toute modification invalide la verification precedente : elle ne decrit
    // plus le document affiche.
    setVerification(null);
  }

  async function restaurerVersion(id: number): Promise<boolean> {
    setActionEnCours("restauration");
    setErreur(null);
    setErreursValidation([]);
    try {
      const response = await fetchAvecReauthentification(URL_HISTORIQUE, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id }),
      });
      // Échap : aucun code saisi, la version n'est pas restaurée.
      if (estAnnulationStepUp(response)) return false;
      const resultat = await response.json().catch(() => null);
      if (!response.ok || resultat?.ok !== true || !estObjet(resultat?.content)) {
        setErreur(
          typeof resultat?.error === "string"
            ? resultat.error
            : "La version choisie n’a pas pu être restaurée.",
        );
        return false;
      }
      const normalise = normaliserContenuVitrine(resultat.content);
      setContenu(normalise);
      setInitial(JSON.stringify(normalise));
      setBrouillonServeur(true);
      setVerification(null);
      setSource("Version restaurée dans le brouillon");
      ajouter(
        "vert",
        "Version copiée dans le brouillon. Relisez-la puis publiez pour la mettre en ligne.",
      );
      return true;
    } catch {
      setErreur("La restauration a échoué. Vérifiez la connexion avant de réessayer.");
      return false;
    } finally {
      setActionEnCours(null);
    }
  }

  // Relecture complete apres ecriture (patron de « Mon agence ») : seule la
  // valeur relue fait foi. Une lecture en echec ne touche pas le dernier etat
  // serveur connu ; une reponse sans les champs bascule la carte indisponible.
  // Un 401 porte la phrase session expiree dans la carte (patron erreurLien
  // du chargement initial) ; les autres echecs gardent le toast des appelants.
  const relireMaintenance = useCallback(async (): Promise<ReglageMaintenance | null> => {
    try {
      const response = await fetch(URL_CONFIG_AGENCE, { cache: "no-store" });
      if (response.status === 401) {
        setErreurMaintenance(MESSAGE_SESSION_EXPIREE);
        return null;
      }
      if (!response.ok) return null;
      const resultat: unknown = await response.json().catch(() => null);
      const lue = analyserMaintenance(resultat);
      setMaintenanceServeur(lue);
      setMaintenanceLue(true);
      return lue;
    } catch {
      return null;
    }
  }, []);

  async function enregistrerMaintenance() {
    if (!maintenanceServeur || enregistrementMaintenance) return;
    setEnregistrementMaintenance(true);
    setErreurMaintenance(null);
    try {
      const messageNettoye = maintenanceMessage.trim();
      // Meme patron step-up que les autres ecritures du panneau : la route
      // agency/config exige le code personnel cote serveur, le relais relaie.
      const response = await fetchAvecReauthentification("/api/admin/agency/config", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          maintenance_enabled: maintenanceActif,
          maintenance_message: messageNettoye === "" ? null : messageNettoye,
        }),
      });
      // Echap : aucun code saisi, l'interrupteur revient a l'etat relu et le
      // message saisi est conserve, comme les autres gestes du panneau.
      if (estAnnulationStepUp(response)) {
        setMaintenanceActif(maintenanceServeur.actif);
        return;
      }
      const resultat = await response.json().catch(() => null);
      if (!response.ok || resultat?.ok === false) {
        const lue = await relireMaintenance();
        setMaintenanceActif(lue?.actif ?? maintenanceServeur.actif);
        const texteAlerte =
          typeof resultat?.error === "string"
            ? resultat.error
            : "Le mode maintenance n’a pas été enregistré. Vérifiez la connexion puis réessayez.";
        ajouter("rouge", texteAlerte, lienSiSessionExpiree(texteAlerte));
        return;
      }
      // Relecture avant le toast : le succes annonce la valeur relue, jamais
      // celle demande-e. Une valeur relue divergente (ou illisible) est un
      // avertissement orange, pas un succes vert.
      const lue = await relireMaintenance();
      if (lue) {
        setMaintenanceActif(lue.actif);
        setMaintenanceMessage(lue.message);
      }
      if (!lue || lue.actif !== maintenanceActif) {
        ajouter(
          "orange",
          lue
            ? `La valeur relue diffère de la demande : le site est ${lue.actif ? "en maintenance" : "ouvert aux visiteurs"}. Vérifiez le réglage ci-dessus.`
            : "Réglage envoyé, mais la relecture a échoué : vérifiez l’état réel du site avant de conclure.",
        );
      } else {
        ajouter(
          "vert",
          lue.actif
            ? "Mode maintenance activé : les visiteurs voient la page de maintenance, le centre et l’API restent actifs."
            : "Mode maintenance désactivé : le site vitrine est de nouveau ouvert aux visiteurs.",
        );
      }
    } catch {
      const lue = await relireMaintenance();
      setMaintenanceActif(lue?.actif ?? maintenanceServeur.actif);
      ajouter(
        "rouge",
        "Le mode maintenance n’a pas été enregistré. Vérifiez la connexion puis réessayez.",
      );
    } finally {
      setEnregistrementMaintenance(false);
    }
  }

  async function enregistrerBrouillon() {
    if (!contenu) return;
    setActionEnCours("brouillon");
    setErreur(null);
    setErreursValidation([]);
    try {
      const response = await fetchAvecReauthentification(URL_VITRINE, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: contenu }),
      });
      // Échap : aucun code saisi, le brouillon n'est pas enregistré.
      if (estAnnulationStepUp(response)) return;
      const resultat = await response.json().catch(() => null);
      if (!response.ok || resultat?.ok !== true) {
        const details = analyserDetails(resultat?.details);
        if (details.length > 0) setErreursValidation(details);
        setErreur(
          typeof resultat?.error === "string"
            ? resultat.error
            : "Le brouillon n’a pas été enregistré.",
        );
        return;
      }
      setInitial(JSON.stringify(contenu));
      setBrouillonServeur(true);
      setVerification(null);
      setSource("Brouillon enregistré sur le serveur (non publié)");
      ajouter("vert", "Brouillon enregistré. Le site public affiche toujours la version publiée.");
    } catch {
      setErreur("L’enregistrement du brouillon a échoué. Vérifiez la connexion avant de réessayer.");
    } finally {
      setActionEnCours(null);
    }
  }

  async function publier() {
    if (!contenu) return;
    setActionEnCours("publication");
    setErreur(null);
    setErreursValidation([]);
    try {
      const response = await fetchAvecReauthentification(URL_VITRINE, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: contenu }),
      });
      // Échap : aucun code saisi, le contenu n'est pas publié.
      if (estAnnulationStepUp(response)) return;
      const resultat = (await response.json().catch(() => null)) as ReponsePublication | null;
      if (!response.ok || resultat?.ok !== true) {
        const details = analyserDetails(resultat?.details);
        if (details.length > 0) setErreursValidation(details);
        setErreur(
          typeof resultat?.error === "string"
            ? resultat.error
            : "Le contenu n’a pas été publié.",
        );
        return;
      }
      const verif = analyserVerification(resultat?.verification);
      setVerification(verif);
      // Base exacte : la version qui vient d'etre publiee (corrigee des
      // assainissements), pour que l'ecart brouillon/publie soit juste.
      const publieBrut = estObjet(resultat?.publie) ? resultat.publie.content : undefined;
      const publie = estObjet(publieBrut) ? normaliserContenuVitrine(publieBrut) : null;
      if (publie) {
        setContenu(publie);
        setContenuPublie(publie);
        setInitial(JSON.stringify(publie));
      } else {
        setInitial(JSON.stringify(contenu));
        setContenuPublie(contenu);
      }
      setBrouillonServeur(false);
      setSource("Contenu publié enregistré");
      const assainissements = typeof resultat?.assainissements === "number" ? resultat.assainissements : 0;
      if (assainissements > 0) {
        ajouter(
          "neutre",
          `${assainissements} champ${assainissements > 1 ? "s" : ""} assaini${assainissements > 1 ? "s" : ""} avant publication (balises ou schémas retirés).`,
        );
      }
      if (resultat?.historique_consigne === false) {
        ajouter(
          "orange",
          "Publication faite, mais la version n’a pas été consignée dans l’historique (table des versions absente ? migration 202611160008 non appliquée).",
        );
      }
      ajouter(
        verif.etat === "verifiee" ? "vert" : "orange",
        verif.etat === "verifiee"
          ? "Publié et vérifié — le site public renvoie le contenu publié."
          : verif.message,
      );
    } catch {
      setErreur("La publication a échoué. Vérifiez la connexion avant de réessayer.");
    } finally {
      setActionEnCours(null);
    }
  }

  function abandonner() {
    confirmer({
      titre: "Abandonner le brouillon ?",
      description: "Le brouillon enregistré sur le serveur et les modifications locales seront supprimés. La version publiée reste inchangée et sera relue.",
      libelleConfirmer: "Abandonner le brouillon",
      action: () => {
        void (async () => {
          setActionEnCours("abandon");
          setErreur(null);
          setErreursValidation([]);
          try {
            const response = await fetchAvecReauthentification(URL_VITRINE, { method: "DELETE" });
            // Échap : aucun code saisi, le brouillon n'est pas abandonné.
            if (estAnnulationStepUp(response)) return;
            const resultat = await response.json().catch(() => null);
            if (!response.ok || resultat?.ok !== true) {
              setErreur(
                typeof resultat?.error === "string"
                  ? resultat.error
                  : "Le brouillon n’a pas pu être abandonné.",
              );
              return;
            }
            setVerification(null);
            ajouter("neutre", "Brouillon abandonné. Le contenu affiché est la version publiée.");
            await charger(false);
          } catch {
            setErreur("L’abandon du brouillon a échoué. Vérifiez la connexion avant de réessayer.");
          } finally {
            setActionEnCours(null);
          }
        })();
      },
    });
  }

  return (
    <div className={`console-page ${styles.racine}`}>
      {!peutGerer ? (
        <p className="notice warning" role="note">
          Lecture seule : les modifications de la vitrine exigent le droit de gestion de l’agence.
        </p>
      ) : null}
      <fieldset disabled={!peutGerer} className={styles.editeurVerrouille}>
      <EnTeteConsole
        surtitre="CONSOLE · RÉGLAGES"
        titre="Votre vitrine"
        description="Modifiez les textes, coordonnées, services, tarifs, projets, équipe, questions, navigation et pied de page. Les pages légales restent inchangées ; les formules facturées viennent de « Argent »."
        actions={
          <>
            {urlPublique ? (
              <Bouton variante="secondary" className={styles.boutonEnteteVitrine} href={urlPublique} target="_blank" rel="noopener noreferrer">
                Ouvrir le site
              </Bouton>
            ) : (
              <>
                <Bouton variante="secondary" className={styles.boutonEnteteVitrine} type="button" disabled chargement={chargementLien}>
                  {chargementLien ? "Lecture du lien…" : "Lien vitrine indisponible"}
                </Bouton>
                {!chargementLien && erreurLien ? (
                  <Bouton
                    variante="ghost"
                    className={styles.boutonEnteteVitrine}
                    type="button"
                    onClick={reessayerLien}>
                    Réessayer le lien
                  </Bouton>
                ) : null}
              </>
            )}
            {contenu ? (
              <Bouton
                variante="ghost"
                className={styles.boutonEnteteVitrine}
                type="button"
                onClick={recharger}
                chargement={chargement}
                disabled={actionEnCours !== null}>
                {chargement ? "Lecture…" : "Recharger"}
              </Bouton>
            ) : null}
          </>
        }
      />
      <FileMessages messages={messages} onEffacer={retirer} />

      {erreurLien ? (
        <p className="notice warning" role="status">
          {erreurLien} Le bouton utilise la même valeur que le crédit des sites clients ; modifiez-la dans Mon agence.
          {erreurLien === MESSAGE_SESSION_EXPIREE ? (
            <>
              {" "}
              <a className="button-secondary" href="/connexion">
                Se reconnecter
              </a>
            </>
          ) : null}
        </p>
      ) : null}

      {source ? <p className={styles.source}>{source}</p> : null}
      {erreur ? (
        <p
          id="vitrine-erreur-lecture"
          className={lectureBloquee ? "notice warning" : "notice error"}
          role="alert"
        >
          {erreur}
          {erreur === MESSAGE_SESSION_EXPIREE ? (
            <>
              {" "}
              <a className="button-secondary" href="/connexion">
                Se reconnecter
              </a>
            </>
          ) : null}
          {contenu && lectureBloquee
            ? " Les dernières valeurs chargées restent visibles en lecture seule. Réessayez la lecture avant de les modifier ou de les publier."
            : ""}
        </p>
      ) : null}

      {chargement && !contenu ? (
        <ChargementConsole
          variante="ligne"
          titre="Chargement du contenu de la vitrine"
          description="Lecture des textes, offres et études de cas…"
        />
      ) : null}

      {!chargement && !contenu ? (
        <section className={styles.etatIndisponible} role="alert" aria-labelledby="titre-vitrine-indisponible">
          <div className={styles.etatIndisponibleIcone} aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">
              <path d="M12 8v5m0 3h.01M10.3 3.9 1.9 18.4A1.8 1.8 0 0 0 3.5 21h17a1.8 1.8 0 0 0 1.6-2.6L13.7 3.9a2 2 0 0 0-3.4 0Z" />
            </svg>
          </div>
          <div className={styles.etatIndisponibleContenu}>
            <Badge ton="orange">Source indisponible</Badge>
            <h2 id="titre-vitrine-indisponible">Le contenu de la vitrine n’a pas pu être chargé</h2>
            <p>{erreur ?? "Les valeurs actuelles du site ne sont pas disponibles pour le moment."}</p>
            <p className={styles.etatIndisponibleAide}>
              L’éditeur reste fermé tant que la lecture échoue, afin d’éviter de remplacer le contenu public par un brouillon vide.
            </p>
            <p className={styles.etatIndisponibleAide}>
              Les valeurs initiales viennent de la source configurée au déploiement (`MGS_AGENCY_SHOWCASE_URL`), distincte du lien « Site web » de Mon agence.
            </p>
          </div>
          <div className={styles.etatIndisponibleActions}>
            <Bouton type="button" onClick={recharger} disabled={chargement}>
              Réessayer
            </Bouton>
          </div>
        </section>
      ) : null}

      <CarteMaintenanceVitrine
        chargee={maintenanceLue}
        serveur={maintenanceServeur}
        actif={maintenanceActif}
        message={maintenanceMessage}
        enregistrement={enregistrementMaintenance}
        erreur={erreurMaintenance}
        onActifChange={setMaintenanceActif}
        onMessageChange={setMaintenanceMessage}
        onEnregistrer={() => void enregistrerMaintenance()}
      />

      {contenu ? (
        <fieldset
          className={styles.editeurVerrouille}
          disabled={lectureBloquee || chargement || actionEnCours !== null}
          aria-describedby={lectureBloquee && erreur ? "vitrine-erreur-lecture" : undefined}
          aria-label="Éditeur du contenu de la vitrine"
        >
          <EditeurVitrine
            contenu={contenu}
            modifie={modifie}
            modifications={modifications}
            brouillonServeur={brouillonServeur}
            brouillonDisponible={brouillonDisponible}
            actionEnCours={actionEnCours}
            verification={verification}
            erreursValidation={erreursValidation}
            onEnregistrerBrouillon={() => void enregistrerBrouillon()}
            onPublier={() => void publier()}
            onAbandonner={abandonner}
            onRestaurerVersion={restaurerVersion}
            onMessage={ajouter}
            confirmer={confirmer}
            maj={maj}
          />
        </fieldset>
      ) : null}
      </fieldset>
    </div>
  );
}
