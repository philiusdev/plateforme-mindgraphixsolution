"use client";

import { useEffect, useRef, useState } from "react";
import { Badge, Bouton, EtatVide, Pagination, Squelette, type Ton } from "@/components/ui";
import styles from "./admin-activite-clients.module.css";
import { exporterListeCsv } from "./admin/export-csv";
import { EnTeteConsole, GrilleKpi, KpiConsole, PanneauConsole } from "./admin/console-ui";
import { formaterMontant } from "@/lib/agency-shared-contract";

/**
 * Historique des achats et changements metier, distinct du journal de la console MGS.
 */
type Boutique = {
  id: string;
  slug: string;
  name: string;
};
type Article = { nom: string; quantite: number };
type Achat = {
  tenant_id: string;
  boutique: string;
  commande_id: string;
  acheteur: string;
  contact: string | null;
  statut: string;
  montant: number;
  created_at: string;
  articles: Article[];
};
type Activite = {
  id: number;
  created_at: string;
  tenant_id: string | null;
  actor_label: string;
  actor_kind: "client" | "equipe" | "systeme";
  action: string;
  resource: string;
  resource_id: string | null;
  details: Record<string, unknown>;
};
type Page = { page: number; taille: number; total: number; pages: number; total_exact: boolean };
type Statistiques = {
  periode_jours: number;
  actions: number;
  clients: number;
  commandes: number;
  achats: number;
  montant: number;
  panier_moyen: number;
  boutiques_actives: number;
};
type Periode = { jours: number; debut: string; fin: string; appliquee: boolean };
type LigneAgregatEspace = {
  tenant_id: string;
  slug: string;
  name: string;
  actions: number;
  achats: number;
  montant: number;
  derniere_activite: string | null;
};
type AgregatEspace = {
  lignes: LigneAgregatEspace[];
  total_espaces: number;
  tronquee: boolean;
  achats: number;
  montant: number;
  actions: number;
  panier_moyen: number;
};
type Inscription = {
  profil_id: string;
  email: string;
  nom: string | null;
  created_at: string;
  tenant_id: string;
  boutique_slug: string | null;
  boutique_name: string | null;
};

type Resultat = {
  type: "actions" | "achats" | "inscriptions";
  lignes: (Achat | Activite | Inscription)[];
  pagination: Page;
  boutiques: Boutique[];
  boutiquesPagination: { page: number; taille: number; total: number; pages: number };
  retention_jours?: number;
  statistiques: Statistiques;
  periode: Periode;
  agregatAutorise: boolean;
  agregatIndisponible: boolean;
  agregat: AgregatEspace | null;
  achatsPeriodeAppliquee: boolean;
};

const TAILLE_DEFAUT = 20;
const PERIODE_PAR_DEFAUT = 30;
const OPTIONS_PERIODE = [
  { valeur: 7, libelle: "7 derniers jours" },
  { valeur: 30, libelle: "30 derniers jours" },
  { valeur: 90, libelle: "90 derniers jours (maximum)" },
] as const;

const LIBELLES_PAIEMENT_PREUVE: Record<string, string> = {
  none: "Aucun",
  requested: "Demandé",
  submitted: "Soumis",
  approved: "Approuvé",
  rejected: "Refusé",
};

const LIBELLES_STATUT_COMMANDE: Record<string, { libelle: string; ton: Ton }> = {
  awaiting_payment: { libelle: "En attente de paiement", ton: "orange" },
  pending_payment: { libelle: "En attente de paiement", ton: "orange" },
  pending: { libelle: "En attente", ton: "orange" },
  payment_review: { libelle: "Paiement à vérifier", ton: "orange" },
  pending_verification: { libelle: "Paiement à vérifier", ton: "orange" },
  confirmed: { libelle: "Confirmée", ton: "bleu" },
  verified: { libelle: "Paiement vérifié", ton: "vert" },
  preparing: { libelle: "En préparation", ton: "bleu" },
  ready_for_pickup: { libelle: "Prête à retirer", ton: "vert" },
  shipped: { libelle: "Expédiée", ton: "bleu" },
  delivered: { libelle: "Livrée", ton: "vert" },
  rejected: { libelle: "Refusée", ton: "rouge" },
  cancelled: { libelle: "Annulée", ton: "neutre" },
};

function estAchat(ligne: Achat | Activite | Inscription): ligne is Achat {
  return "commande_id" in ligne;
}

function estInscription(ligne: Achat | Activite | Inscription): ligne is Inscription {
  return "profil_id" in ligne;
}

function statutCommande(statut: string) {
  const resultat = LIBELLES_STATUT_COMMANDE[statut];
  return resultat
    ? <Badge ton={resultat.ton}>{resultat.libelle}</Badge>
    : <Badge>Statut à vérifier</Badge>;
}

function lireResultat(corps: unknown, type: "actions" | "achats" | "inscriptions"): Resultat | null {
  if (!corps || typeof corps !== "object") return null;
  const enveloppe = corps as Record<string, unknown>;
  if (!Array.isArray(enveloppe.lignes) || !Array.isArray(enveloppe.boutiques)
    || !enveloppe.pagination || typeof enveloppe.pagination !== "object"
    || !enveloppe.boutiques_pagination || typeof enveloppe.boutiques_pagination !== "object"
    || !enveloppe.statistiques || typeof enveloppe.statistiques !== "object") return null;

  const lignes: (Achat | Activite | Inscription)[] = [];
  for (const brut of enveloppe.lignes) {
    if (!brut || typeof brut !== "object") return null;
    const ligne = brut as Record<string, unknown>;
    if (type === "achats") {
      if (
        typeof ligne.tenant_id !== "string" || typeof ligne.boutique !== "string"
        || typeof ligne.commande_id !== "string" || typeof ligne.acheteur !== "string"
        || (ligne.contact !== null && typeof ligne.contact !== "string")
        || typeof ligne.statut !== "string" || typeof ligne.montant !== "number"
        || typeof ligne.created_at !== "string" || !Array.isArray(ligne.articles)
      ) return null;
      const articles: Article[] = [];
      for (const articleBrut of ligne.articles) {
        if (!articleBrut || typeof articleBrut !== "object") return null;
        const article = articleBrut as Record<string, unknown>;
        if (typeof article.nom !== "string" || typeof article.quantite !== "number") return null;
        articles.push({ nom: article.nom, quantite: article.quantite });
      }
      lignes.push({
        tenant_id: ligne.tenant_id,
        boutique: ligne.boutique,
        commande_id: ligne.commande_id,
        acheteur: ligne.acheteur,
        contact: typeof ligne.contact === "string" ? ligne.contact : null,
        statut: ligne.statut,
        montant: ligne.montant,
        created_at: ligne.created_at,
        articles,
      });
    } else if (type === "inscriptions") {
      if (
        typeof ligne.profil_id !== "string" || typeof ligne.email !== "string"
        || (ligne.nom !== null && typeof ligne.nom !== "string")
        || typeof ligne.created_at !== "string" || typeof ligne.tenant_id !== "string"
        || (ligne.boutique_slug !== null && typeof ligne.boutique_slug !== "string")
        || (ligne.boutique_name !== null && typeof ligne.boutique_name !== "string")
      ) return null;
      lignes.push({
        profil_id: ligne.profil_id,
        email: ligne.email,
        nom: typeof ligne.nom === "string" ? ligne.nom : null,
        created_at: ligne.created_at,
        tenant_id: ligne.tenant_id,
        boutique_slug: typeof ligne.boutique_slug === "string" ? ligne.boutique_slug : null,
        boutique_name: typeof ligne.boutique_name === "string" ? ligne.boutique_name : null,
      });
    } else {
      if (
        typeof ligne.id !== "number" || typeof ligne.created_at !== "string"
        || typeof ligne.actor_label !== "string" || typeof ligne.action !== "string"
        || typeof ligne.resource !== "string"
        || (ligne.actor_kind !== "client" && ligne.actor_kind !== "equipe" && ligne.actor_kind !== "systeme")
        || (ligne.tenant_id !== null && typeof ligne.tenant_id !== "string")
        || (ligne.resource_id !== null && typeof ligne.resource_id !== "string")
      ) return null;
      const details = ligne.details && typeof ligne.details === "object" && !Array.isArray(ligne.details)
        ? ligne.details as Record<string, unknown>
        : {};
      lignes.push({
        id: ligne.id,
        created_at: ligne.created_at,
        tenant_id: typeof ligne.tenant_id === "string" ? ligne.tenant_id : null,
        actor_label: ligne.actor_label,
        actor_kind: ligne.actor_kind,
        action: ligne.action,
        resource: ligne.resource,
        resource_id: typeof ligne.resource_id === "string" ? ligne.resource_id : null,
        details,
      });
    }
  }

  const pagination = enveloppe.pagination as Record<string, unknown>;
  const paginationBoutiques = enveloppe.boutiques_pagination as Record<string, unknown>;
  const statistiquesBrutes = enveloppe.statistiques as Record<string, unknown>;
  const boutiques = enveloppe.boutiques
    .filter((boutique): boutique is Record<string, unknown> =>
      Boolean(boutique && typeof boutique === "object"))
    .filter((boutique) =>
      typeof boutique.id === "string" && typeof boutique.slug === "string" && typeof boutique.name === "string")
    .map((boutique) => ({
      id: boutique.id as string,
      slug: boutique.slug as string,
      name: boutique.name as string,
    }));

  if (
    typeof pagination.page !== "number" || typeof pagination.taille !== "number"
    || typeof pagination.total !== "number" || typeof pagination.pages !== "number"
    || typeof pagination.total_exact !== "boolean"
    || typeof paginationBoutiques.page !== "number" || typeof paginationBoutiques.taille !== "number"
    || typeof paginationBoutiques.total !== "number" || typeof paginationBoutiques.pages !== "number"
  ) return null;

  const periodeBrute = enveloppe.periode;
  if (!periodeBrute || typeof periodeBrute !== "object" || Array.isArray(periodeBrute)) return null;
  const periodeObj = periodeBrute as Record<string, unknown>;
  if (
    typeof periodeObj.jours !== "number" || !Number.isFinite(periodeObj.jours) || periodeObj.jours < 1
    || typeof periodeObj.debut !== "string" || Number.isNaN(Date.parse(periodeObj.debut))
    || typeof periodeObj.fin !== "string" || Number.isNaN(Date.parse(periodeObj.fin))
    || typeof periodeObj.appliquee !== "boolean"
  ) return null;

  if (typeof statistiquesBrutes.periode_jours !== "number"
    || typeof statistiquesBrutes.actions !== "number"
    || typeof statistiquesBrutes.clients !== "number"
    || typeof statistiquesBrutes.commandes !== "number"
    || typeof statistiquesBrutes.montant !== "number"
    || typeof statistiquesBrutes.boutiques_actives !== "number"
  ) return null;
  const achatsStats = typeof statistiquesBrutes.achats === "number" && Number.isFinite(statistiquesBrutes.achats)
    ? Math.max(0, Math.floor(statistiquesBrutes.achats))
    : Math.max(0, Math.floor(statistiquesBrutes.commandes));
  const montantStats = Math.round(statistiquesBrutes.montant);
  const panierMoyen = typeof statistiquesBrutes.panier_moyen === "number" && Number.isFinite(statistiquesBrutes.panier_moyen)
    ? Math.round(statistiquesBrutes.panier_moyen)
    : achatsStats > 0 ? Math.round(montantStats / achatsStats) : 0;

  const agregatAutorise = typeof enveloppe.agregat_autorise === "boolean" ? enveloppe.agregat_autorise : false;
  const agregatIndisponible = enveloppe.agregat_indisponible === true;
  let agregat: AgregatEspace | null = null;
  if (agregatIndisponible || !agregatAutorise) {
    if (enveloppe.agregat !== undefined) return null; // etat incoherent : rien ne s'affiche
  } else if (enveloppe.agregat !== undefined) {
    const brutAgregat = enveloppe.agregat;
    if (!brutAgregat || typeof brutAgregat !== "object" || Array.isArray(brutAgregat)) return null;
    const objetAgregat = brutAgregat as Record<string, unknown>;
    if (!Array.isArray(objetAgregat.lignes)
      || typeof objetAgregat.achats !== "number"
      || typeof objetAgregat.montant !== "number"
      || typeof objetAgregat.actions !== "number"
      || typeof objetAgregat.panier_moyen !== "number"
      || typeof objetAgregat.total_espaces !== "number"
      || typeof objetAgregat.tronquee !== "boolean"
    ) return null;
    const lignesAgregees: LigneAgregatEspace[] = [];
    for (const brutLigne of objetAgregat.lignes) {
      if (!brutLigne || typeof brutLigne !== "object" || Array.isArray(brutLigne)) return null;
      const ligne = brutLigne as Record<string, unknown>;
      if (
        typeof ligne.tenant_id !== "string" || typeof ligne.slug !== "string" || typeof ligne.name !== "string"
        || typeof ligne.actions !== "number" || typeof ligne.achats !== "number" || typeof ligne.montant !== "number"
        || (ligne.derniere_activite !== null && typeof ligne.derniere_activite !== "string")
      ) return null;
      lignesAgregees.push({
        tenant_id: ligne.tenant_id,
        slug: ligne.slug,
        name: ligne.name,
        actions: Math.max(0, Math.floor(ligne.actions)),
        achats: Math.max(0, Math.floor(ligne.achats)),
        montant: Math.round(ligne.montant),
        derniere_activite: typeof ligne.derniere_activite === "string" ? ligne.derniere_activite : null,
      });
    }
    agregat = {
      lignes: lignesAgregees,
      total_espaces: Math.max(0, Math.floor(objetAgregat.total_espaces)),
      tronquee: objetAgregat.tronquee,
      achats: Math.max(0, Math.floor(objetAgregat.achats)),
      montant: Math.round(objetAgregat.montant),
      actions: Math.max(0, Math.floor(objetAgregat.actions)),
      panier_moyen: Math.round(objetAgregat.panier_moyen),
    };
  }

  const achatsPeriodeAppliquee = typeof enveloppe.achats_periode_appliquee === "boolean"
    ? enveloppe.achats_periode_appliquee
    : true;

  return {
    type,
    lignes,
    boutiques,
    boutiquesPagination: {
      page: paginationBoutiques.page,
      taille: paginationBoutiques.taille,
      total: paginationBoutiques.total,
      pages: paginationBoutiques.pages,
    },
    statistiques: {
      periode_jours: periodeObj.jours,
      actions: statistiquesBrutes.actions,
      clients: statistiquesBrutes.clients,
      commandes: achatsStats,
      achats: achatsStats,
      montant: montantStats,
      panier_moyen: panierMoyen,
      boutiques_actives: statistiquesBrutes.boutiques_actives,
    },
    periode: {
      jours: periodeObj.jours,
      debut: periodeObj.debut,
      fin: periodeObj.fin,
      appliquee: periodeObj.appliquee,
    },
    agregatAutorise,
    agregatIndisponible,
    agregat,
    achatsPeriodeAppliquee,
    pagination: {
      page: pagination.page,
      taille: pagination.taille,
      total: pagination.total,
      pages: pagination.pages,
      total_exact: pagination.total_exact,
    },
    ...(typeof enveloppe.retention_jours === "number" ? { retention_jours: enveloppe.retention_jours } : {}),
  };
}

function dateLisible(valeur: string) {
  const date = new Date(valeur);
  return Number.isNaN(date.getTime())
    ? valeur
    : new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

/** Montant affiche en entier de francs, par le formateur du contrat partage. */
function montantLisible(valeur: number) {
  return formaterMontant(Math.round(valeur) * 100, "XOF");
}

function datePeriodeLisible(valeur: string) {
  const date = new Date(valeur);
  return Number.isNaN(date.getTime())
    ? valeur
    : new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(date);
}

function libelleAction(ligne: Activite) {
  if (ligne.action === "connexion") return "Connexion réussie";
  if (ligne.action === "deconnexion") return "Déconnexion";
  const noms: Record<string, Record<string, string>> = {
    addresses: { creation: "Adresse ajoutée", modification: "Adresses modifiées", suppression: "Adresse supprimée" },
    cart_items: { creation: "Article ajouté au panier", modification: "Panier modifié", suppression: "Article retiré du panier" },
    messages: { creation: "Message envoyé", modification: "Message modifié", suppression: "Message supprimé" },
    orders: { creation: "Commande créée", modification: "Commande modifiée", suppression: "Commande supprimée", paiement_envoye: "Paiement transmis" },
    order_items: { creation: "Article acheté", modification: "Article de commande modifié", suppression: "Article retiré de la commande" },
    payment_proofs: { paiement_envoye: "Preuve de paiement transmise" },
    profiles: { creation: "Profil créé", modification: "Profil modifié", suppression: "Profil supprimé" },
    rfqs: { creation: "Demande de devis créée", modification: "Demande de devis modifiée", suppression: "Demande de devis supprimée" },
    "faso_mode.addresses": { creation: "Adresse ajoutée", modification: "Adresse modifiée", suppression: "Adresse supprimée" },
    "faso_mode.cart_items": { creation: "Article ajouté au panier", modification: "Panier modifié", suppression: "Article retiré du panier" },
    "faso_mode.messages": { creation: "Message envoyé", modification: "Message modifié", suppression: "Message supprimé" },
    "faso_mode.orders": { creation: "Commande créée", modification: "Commande modifiée", suppression: "Commande supprimée" },
    "faso_mode.order_items": { creation: "Article ajouté à la commande", modification: "Article modifié", suppression: "Article retiré de la commande" },
    "faso_mode.profiles": { creation: "Profil client créé", modification: "Profil client modifié", suppression: "Profil client supprimé" },
    "faso_mode.rfqs": { creation: "Demande de devis créée", modification: "Demande de devis modifiée", suppression: "Demande de devis supprimée" },
    "royal_shop.orders": { creation: "Commande créée", modification: "Commande modifiée", suppression: "Commande supprimée" },
    "royal_shop.order_items": { creation: "Article ajouté à la commande", modification: "Article modifié", suppression: "Article retiré de la commande" },
    "royal_shop.payment_proofs": { creation: "Preuve de paiement transmise", modification: "Paiement vérifié", suppression: "Preuve de paiement supprimée" },
    "royal_shop.profiles": { creation: "Profil client créé", modification: "Profil client modifié", suppression: "Profil client supprimé" },
  };
  return noms[ligne.resource]?.[ligne.action] ?? "Action enregistrée";
}

function texteDetail(ligne: Activite) {
  const details = ligne.details ?? {};
  const article = typeof details.article === "string" ? details.article : null;
  const quantite = details.quantite;
  const montant = details.montant;
  const avant = details.statut_avant;
  const apres = details.statut_apres;
  const paiementAvant = details.paiement_avant;
  const paiementApres = details.paiement_apres;
  const commande = details.commande;
  const parties = [
    article ? `${article}${typeof quantite === "string" || typeof quantite === "number" ? ` × ${quantite}` : ""}` : null,
    typeof montant === "string" && montant && Number.isFinite(Number(montant)) ? montantLisible(Number(montant)) : null,
    typeof avant === "string" && avant && typeof apres === "string" && apres && avant !== apres
      ? `${LIBELLES_STATUT_COMMANDE[avant]?.libelle ?? "Statut à vérifier"} → ${LIBELLES_STATUT_COMMANDE[apres]?.libelle ?? "Statut à vérifier"}`
      : typeof apres === "string" && apres ? `Statut : ${LIBELLES_STATUT_COMMANDE[apres]?.libelle ?? "Statut à vérifier"}` : null,
    typeof paiementAvant === "string" && paiementAvant
      && typeof paiementApres === "string" && paiementApres && paiementAvant !== paiementApres
      ? `Paiement : ${LIBELLES_PAIEMENT_PREUVE[paiementAvant] ?? "Statut à vérifier"} → ${LIBELLES_PAIEMENT_PREUVE[paiementApres] ?? "Statut à vérifier"}`
      : typeof paiementApres === "string" && paiementApres ? `Paiement : ${LIBELLES_PAIEMENT_PREUVE[paiementApres] ?? "Statut à vérifier"}` : null,
    typeof commande === "string" && commande ? `Commande ${commande}` : null,
  ].filter((partie): partie is string => partie !== null);
  return parties.length ? parties.join(" · ") : ligne.resource_id ? `Référence ${ligne.resource_id}` : "Détail non conservé";
}

/** Telecharge les lignes de la page courante telles qu'elles sont affichees. */
function exporterActivite(resultat: Resultat) {
  if (resultat.type === "achats") {
    exporterListeCsv(
      `achats-page-${resultat.pagination.page}`,
      ["Date", "Boutique", "Acheteur", "Contact", "Commande", "Articles", "Montant", "Statut"],
      resultat.lignes.filter(estAchat).map((achat) => [
        dateLisible(achat.created_at),
        achat.boutique,
        achat.acheteur,
        achat.contact ?? "",
        achat.commande_id,
        achat.articles.map((article) => `${article.nom} × ${article.quantite}`).join(" · "),
        montantLisible(achat.montant),
        LIBELLES_STATUT_COMMANDE[achat.statut]?.libelle ?? "Statut à vérifier",
      ]),
    );
    return;
  }

  exporterListeCsv(
    `actions-clients-page-${resultat.pagination.page}`,
    ["Date", "Boutique", "Personne", "Type de compte", "Action", "Détail"],
    resultat.lignes.filter((ligne): ligne is Activite => !estAchat(ligne)).map((ligne) => {
      const boutique = resultat.boutiques.find((element) => element.id === ligne.tenant_id);
      return [
        dateLisible(ligne.created_at),
        boutique?.name ?? (ligne.action === "connexion" ? "Compte partagé" : "Boutique inconnue"),
        ligne.actor_label,
        ligne.actor_kind === "equipe" ? "Équipe boutique" : ligne.actor_kind === "systeme" ? "Automatisme / non identifié" : "Client",
        libelleAction(ligne),
        texteDetail(ligne),
      ];
    }),
  );
}

export function AdminActiviteClients({
  termeRecherche = "",
}: {
  /** Recherche globale : terme a appliquer a la recherche de cette vue. */
  termeRecherche?: string;
} = {}) {
  const [type, setType] = useState<"actions" | "achats" | "inscriptions">("achats");
  const [tenantId, setTenantId] = useState("");
  const [boutiqueChoisie, setBoutiqueChoisie] = useState<Pick<Boutique, "id" | "name" | "slug"> | null>(null);
  const [saisieBoutique, setSaisieBoutique] = useState("");
  const [rechercheBoutique, setRechercheBoutique] = useState("");
  const [pageBoutiques, setPageBoutiques] = useState(1);
  const [saisie, setSaisie] = useState(termeRecherche);
  const [recherche, setRecherche] = useState(termeRecherche.trim());
  const [page, setPage] = useState(1);
  // Terme venu de la recherche globale : il pre-remplit la recherche de cette
  // vue, comme une saisie locale, sans rappeler le parent a chaque frappe.
  const [termeApplique, setTermeApplique] = useState(termeRecherche);
  if (termeApplique !== termeRecherche) {
    setTermeApplique(termeRecherche);
    setSaisie(termeRecherche);
    setRecherche(termeRecherche.trim());
    setPage(1);
  }
  const [taille, setTaille] = useState(TAILLE_DEFAUT);
  const [periodeJours, setPeriodeJours] = useState(PERIODE_PAR_DEFAUT);
  const [revision, setRevision] = useState(0);
  const [reponse, setReponse] = useState<{ cle: string; resultat: Resultat } | null>(null);
  const [erreur, setErreur] = useState<{ cle: string; message: string } | null>(null);
  const sequence = useRef(0);
  const rechercheEnCours = saisie.trim() !== recherche;
  const cleRequete = `${type}|${tenantId}|${recherche}|${page}|${taille}|${periodeJours}|${rechercheBoutique}|${pageBoutiques}|${revision}`;
  const resultat = !rechercheEnCours && reponse?.cle === cleRequete ? reponse.resultat : null;
  const erreurActuelle = !rechercheEnCours && erreur?.cle === cleRequete ? erreur.message : "";
  const charge = resultat === null && erreurActuelle === "";

  useEffect(() => {
    const numero = ++sequence.current;
    const arret = new AbortController();
    const cle = `${type}|${tenantId}|${recherche}|${page}|${taille}|${periodeJours}|${rechercheBoutique}|${pageBoutiques}|${revision}`;
    const parametres = new URLSearchParams({
      type,
      page: String(page),
      taille: String(taille),
      periode_jours: String(periodeJours),
      boutiques_q: rechercheBoutique,
      boutiques_page: String(pageBoutiques),
    });
    if (tenantId) parametres.set("tenant_id", tenantId);
    if (recherche) parametres.set("q", recherche);

    fetch(`/api/admin/activite-clients?${parametres}`, {
      cache: "no-store",
      signal: arret.signal,
    })
      .then(async (reponse) => {
        const corps: unknown = await reponse.json().catch(() => null);
        if (!reponse.ok) {
          const message = corps && typeof corps === "object" && "error" in corps && typeof corps.error === "string"
            ? corps.error
            : "L’activité des clients n’a pas pu être chargée.";
          throw new Error(message);
        }
        const resultat = lireResultat(corps, type);
        if (!resultat) {
          throw new Error("Le serveur a renvoyé une réponse illisible.");
        }
        return resultat;
      })
      .then((donnees) => {
        if (numero === sequence.current) {
          setReponse({ cle, resultat: donnees });
          if (donnees.boutiquesPagination.page !== pageBoutiques) {
            setPageBoutiques(donnees.boutiquesPagination.page);
          }
        }
      })
      .catch((cause: unknown) => {
        if (numero === sequence.current && !(cause instanceof DOMException && cause.name === "AbortError")) {
          setErreur({
            cle,
            message: cause instanceof Error ? cause.message : "L’activité des clients n’a pas pu être chargée.",
          });
        }
      });

    return () => {
      arret.abort();
      if (numero === sequence.current) sequence.current += 1;
    };
  }, [type, tenantId, recherche, page, taille, periodeJours, rechercheBoutique, pageBoutiques, revision]);

  useEffect(() => {
    const minuterie = window.setTimeout(() => {
      setRecherche(saisie.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(minuterie);
  }, [saisie]);

  useEffect(() => {
    const minuterie = window.setTimeout(() => {
      setRechercheBoutique(saisieBoutique.trim());
      setPageBoutiques(1);
    }, 250);
    return () => window.clearTimeout(minuterie);
  }, [saisieBoutique]);

  function changerType(nouveau: "actions" | "achats" | "inscriptions") {
    setType(nouveau);
    setPage(1);
  }

  function changerPeriode(nouvellePeriode: number) {
    if (!OPTIONS_PERIODE.some((option) => option.valeur === nouvellePeriode)) return;
    setPeriodeJours(nouvellePeriode);
    setPage(1);
  }

  function effacerRechercheActivite() {
    setSaisie("");
    setRecherche("");
    setPage(1);
  }

  return (
    <section className={`console-page ${styles.racine}`}>
      <EnTeteConsole
        surtitre="CONSOLE · RÉGLAGES"
        titre="Activité des boutiques"
        compteur={resultat ? resultat.pagination.total : undefined}
        description="Achats, connexions et actions métier enregistrés sur les boutiques. Les indicateurs suivent la boutique sélectionnée, mais pas la recherche textuelle."
      />
      <GrilleKpi auto>
        <KpiConsole
          icone="boutique"
          ton="vert"
          libelle="Achats"
          valeur={resultat ? resultat.statistiques.achats.toLocaleString("fr-FR") : "—"}
          note={resultat ? `${resultat.statistiques.periode_jours} derniers jours` : "lecture en cours"}
        />
        <KpiConsole
          icone="facture"
          ton="orange"
          libelle="Montant total des achats"
          valeur={resultat ? montantLisible(resultat.statistiques.montant) : "—"}
          note={resultat ? `du ${datePeriodeLisible(resultat.periode.debut)} au ${datePeriodeLisible(resultat.periode.fin)}` : "lecture en cours"}
        />
        <KpiConsole
          icone="activite"
          ton="bleu"
          libelle="Panier moyen"
          valeur={resultat ? montantLisible(resultat.statistiques.panier_moyen) : "—"}
          note={resultat ? `${resultat.statistiques.achats.toLocaleString("fr-FR")} achat(s) sur la période` : "lecture en cours"}
        />
        <KpiConsole
          icone="journal"
          ton="neutre"
          libelle="Actions enregistrées"
          valeur={resultat ? resultat.statistiques.actions.toLocaleString("fr-FR") : "—"}
          note={resultat ? `${resultat.statistiques.periode_jours} derniers jours` : "lecture en cours"}
        />
        <KpiConsole
          icone="users"
          ton="vert"
          libelle="Clients identifiés"
          valeur={resultat ? resultat.statistiques.clients.toLocaleString("fr-FR") : "—"}
          note="sur la période"
        />
        <KpiConsole
          icone="espaces"
          ton="neutre"
          libelle="Boutiques actives"
          valeur={resultat ? resultat.statistiques.boutiques_actives.toLocaleString("fr-FR") : "—"}
          note="avec au moins une action"
        />
      </GrilleKpi>
    <PanneauConsole
      titre="Flux d’activité"
      description="Connexions, achats et actions métier relayés par les connecteurs de chaque boutique."
      actions={
        <>
          <Bouton
            variante="secondary"
            type="button"
            onClick={() => setRevision((valeur) => valeur + 1)}
            disabled={charge}
            aria-busy={charge}>
            {charge ? "Actualisation…" : "Actualiser"}
          </Bouton>
          <button
            className="ui-bouton-fantome"
            type="button"
            disabled={!resultat || resultat.lignes.length === 0 || charge}
            onClick={() => {
              if (resultat) exporterActivite(resultat);
            }}>
            Exporter en CSV ({resultat?.lignes.length ?? 0})
          </button>
        </>
      }>
      <div className="notice warning" role="note">
        <strong>La couverture dépend du déploiement des connecteurs.</strong>{" "}
        Ce tableau reçoit uniquement les événements relayés après déploiement du connecteur source et application de la
        migration MGS. Faso Mode et Royal Shop ont des projets sources séparés et doivent donc être déployés séparément.
        Le modèle générique prévoit les connexions et déconnexions de son administrateur, mais ne comporte pas de commandes
        ni de paiements ; les projets personnalisés doivent raccorder chaque action métier après son enregistrement.
        Les envois ne sont pas rejoués automatiquement en cas d’échec et les historiques absents ne peuvent pas être recréés.
        La présence d’identifiants actifs ne prouve pas à elle seule que le connecteur est déployé ou transmet correctement.
      </div>
      <p className="muted">
        Connexions et créations, modifications ou suppressions de comptes, adresses, paniers, commandes, paiements,
        demandes de devis et messages sont conservées 90 jours. Les pages consultées, clics et contenus de messages
        ou preuves de paiement ne sont pas enregistrés.
      </p>

      <div className={styles.controles}>
        <div className="tabs" role="group" aria-label="Type d’activité">
          <button
            type="button"
            className={type === "achats" ? "active" : ""}
            aria-pressed={type === "achats"}
            onClick={() => changerType("achats")}>
            Achats
          </button>
          <button
            type="button"
            className={type === "actions" ? "active" : ""}
            aria-pressed={type === "actions"}
            onClick={() => changerType("actions")}>
            Toutes les actions
          </button>
          <button
            type="button"
            className={type === "inscriptions" ? "active" : ""}
            aria-pressed={type === "inscriptions"}
            onClick={() => changerType("inscriptions")}>
            Nouveaux clients
          </button>
        </div>
        <label className={styles.selecteurPeriode}>
          Période
          <select
            value={periodeJours}
            onChange={(evenement) => changerPeriode(Number(evenement.target.value))}
            disabled={charge && !resultat}>
            {OPTIONS_PERIODE.map((option) => (
              <option key={option.valeur} value={option.valeur}>{option.libelle}</option>
            ))}
          </select>
        </label>
        <div className={`toolbar ${styles.barreRecherches}`}>
          <label className={styles.rechercheBoutique}>
            Rechercher un espace par nom ou slug
            <input
              type="search"
              value={saisieBoutique}
              onChange={(event) => setSaisieBoutique(event.target.value)}
              placeholder="Nom ou slug de l’espace"
              maxLength={120}
              autoComplete="off"
            />
          </label>
          <label className={styles.recherche}>
            Rechercher une personne, commande ou un article
            <input
              type="search"
              value={saisie}
              onChange={(event) => setSaisie(event.target.value)}
              /* Champs reels de chaque branche cote mgs : achats (nom, e-mail,
                 telephone, identifiant de commande, article, statut), actions
                 (acteur, action, ressource, identifiant, article, commande)
                 et inscriptions (nom, e-mail seulement). */
              placeholder={type === "inscriptions"
                ? "Nom ou e-mail…"
                : type === "actions"
                  ? "Acteur, action, ressource, identifiant, article ou commande…"
                  : "Nom, e-mail, téléphone, identifiant de commande, article ou statut…"}
              maxLength={120}
              autoComplete="off"
            />
          </label>
        </div>
        <div className={styles.selecteurBoutiques} aria-label="Résultats de boutiques">
          <button
            type="button"
            className={tenantId === "" ? styles.boutiqueActive : ""}
            aria-pressed={tenantId === ""}
            disabled={charge && !resultat}
            onClick={() => {
              setTenantId("");
              setBoutiqueChoisie(null);
              setPage(1);
            }}>
            Toutes les boutiques
          </button>
          {resultat?.boutiques.map((boutique) => (
            <button
              type="button"
              key={boutique.id}
              className={tenantId === boutique.id ? styles.boutiqueActive : ""}
              aria-pressed={tenantId === boutique.id}
              onClick={() => {
                setTenantId(boutique.id);
                setBoutiqueChoisie({ id: boutique.id, name: boutique.name, slug: boutique.slug });
                setPage(1);
              }}>
              {boutique.name} <small>{boutique.slug}</small>
            </button>
          ))}
        </div>
        <p className="muted" role="status">
          {tenantId
            ? `Boutique sélectionnée : ${boutiqueChoisie?.name ?? resultat?.boutiques.find((boutique) => boutique.id === tenantId)?.name ?? "espace sélectionné"}`
            : `${resultat?.boutiquesPagination.total ?? "—"} boutique(s) au total`}
          {resultat?.boutiquesPagination.pages && resultat.boutiquesPagination.pages > 1
            ? ` · page ${resultat.boutiquesPagination.page} sur ${resultat.boutiquesPagination.pages}`
            : ""}
        </p>
        {resultat?.boutiquesPagination.pages && resultat.boutiquesPagination.pages > 1 ? (
          <Pagination
            page={resultat.boutiquesPagination.page}
            pages={resultat.boutiquesPagination.pages}
            total={resultat.boutiquesPagination.total}
            taille={resultat.boutiquesPagination.taille}
            libelle="boutiques"
            onPage={setPageBoutiques}
          />
        ) : null}
      </div>

      {resultat ? (
        <p className="muted">
          Indicateurs du {datePeriodeLisible(resultat.periode.debut)} au {datePeriodeLisible(resultat.periode.fin)}
          {" "}({resultat.periode.jours} derniers jours)
          {tenantId ? " pour la boutique sélectionnée." : " pour toutes les boutiques."} Commandes et
          montants incluent toutes les commandes créées sur la période, quel que soit leur statut de
          paiement ou de livraison.
          {!resultat.periode.appliquee ? (
            <>{" "}La migration 202611160006 n’est pas appliquée sur cette base : les indicateurs
            couvrent la période historique de 90 jours, pas les {periodeJours} jours choisis.</>
          ) : null}
          {!resultat.achatsPeriodeAppliquee ? (
            <>{" "}L’historique des achats n’est pas borné par la période : la migration 202611160006
            est requise côté base.</>
          ) : null}
        </p>
      ) : null}

      {erreurActuelle ? (
        <div className="notice error" role="alert">
          <p>{erreurActuelle}</p>
          <Bouton variante="secondary" type="button" onClick={() => setRevision((valeur) => valeur + 1)}>
            Réessayer
          </Bouton>
        </div>
      ) : null}
      {charge ? (
        <Squelette
          lignes={8}
          colonnes={type === "achats" ? 6 : type === "inscriptions" ? 4 : 5}
          titre={rechercheEnCours ? "Mise à jour des résultats" : "Chargement de l’activité"}
        />
      ) : null}

      {resultat && type === "inscriptions" ? (
        resultat.lignes.filter(estInscription).length ? (
          <div className={`table-wrap ${styles.tableau}`}>
            <table>
              <caption className="visually-hidden">Nouveaux clients inscrits sur les espaces commerciaux</caption>
              <thead>
                <tr>
                  <th scope="col">Date d’inscription</th>
                  <th scope="col">Boutique</th>
                  <th scope="col">Nom</th>
                  <th scope="col">Email</th>
                </tr>
              </thead>
              <tbody>
                {resultat.lignes.filter(estInscription).map((ligne) => (
                  <tr key={`inscription:${ligne.profil_id}`}>
                    <td>{dateLisible(ligne.created_at)}</td>
                    <td>{ligne.boutique_name ?? ligne.boutique_slug ?? "—"}</td>
                    <td>{ligne.nom ?? "—"}</td>
                    <td><code>{ligne.email}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EtatVide
            titre={recherche ? "Aucune inscription ne correspond à cette recherche." : "Aucun nouveau client sur cette période."}
            description={
              recherche
                ? "Modifiez les termes ou effacez la recherche."
                : tenantId
                  ? "Aucun nouveau compte client visible pour cette boutique sur la période."
                  : "Aucun nouveau compte client visible sur la période. Les inscriptions passées sont conservées selon la rétention."
            }>
            {recherche ? (
              <button type="button" className="text-button" onClick={effacerRechercheActivite}>
                Effacer la recherche
              </button>
            ) : null}
          </EtatVide>
        )
      ) : null}

      {resultat && type === "achats" ? (
        resultat.lignes.filter(estAchat).length ? (
          <div className={`table-wrap ${styles.tableau}`}>
            <table>
              <caption className="visually-hidden">Achats récents des clients</caption>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Boutique</th>
                  <th scope="col">Acheteur</th>
                  <th scope="col">Articles</th>
                  <th scope="col" className="ui-droite">Montant</th>
                  <th scope="col">Statut</th>
                </tr>
              </thead>
              <tbody>
                {resultat.lignes.filter(estAchat).map((achat) => (
                  <tr key={`${achat.tenant_id}:${achat.commande_id}`}>
                    <td>{dateLisible(achat.created_at)}</td>
                    <td>{achat.boutique}</td>
                    <td>
                      <strong>{achat.acheteur}</strong>
                      {achat.contact ? <small className={styles.contact}>{achat.contact}</small> : null}
                    </td>
                    <td>
                      {achat.articles.length
                        ? <ul className={styles.articles}>{achat.articles.map((article, index) => (
                          <li key={`${article.nom}:${index}`}>{article.nom} × {article.quantite}</li>
                        ))}</ul>
                        : "Articles non disponibles"}
                      <small className={styles.contact}>Commande {achat.commande_id}</small>
                    </td>
                    <td className="ui-droite">{montantLisible(achat.montant)}</td>
                    <td>{statutCommande(achat.statut)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EtatVide
            titre={recherche ? "Aucun achat ne correspond à cette recherche." : "Aucune activité sur cette période."}
            description={
              tenantId
                ? "Aucune commande visible pour cette boutique sur la période sélectionnée."
                : "Aucune commande visible sur la période sélectionnée. Les commandes visibles proviennent du backend MGS partagé."
            }>
            {recherche ? (
              <button type="button" className="text-button" onClick={effacerRechercheActivite}>
                Effacer la recherche
              </button>
            ) : null}
          </EtatVide>
        )
      ) : null}

      {resultat && type === "actions" ? (
        resultat.lignes.filter((ligne): ligne is Activite => !estAchat(ligne)).length ? (
          <div className={`table-wrap ${styles.tableau}`}>
            <table>
              <caption className="visually-hidden">Connexions et actions des clients</caption>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Boutique</th>
                  <th scope="col">Personne</th>
                  <th scope="col">Action</th>
                  <th scope="col">Détail</th>
                </tr>
              </thead>
              <tbody>
                {resultat.lignes.filter((ligne): ligne is Activite => !estAchat(ligne)).map((ligne) => {
                  const boutique = resultat.boutiques.find((element) => element.id === ligne.tenant_id);
                  return (
                    <tr key={ligne.id}>
                      <td>{dateLisible(ligne.created_at)}</td>
                      <td>{boutique?.name ?? (ligne.action === "connexion" ? "Compte partagé" : "Boutique inconnue")}</td>
                      <td>
                        <strong>{ligne.actor_label}</strong>
                        <small className={styles.contact}>{ligne.actor_kind === "equipe" ? "Équipe boutique" : ligne.actor_kind === "systeme" ? "Automatisme / non identifié" : "Client"}</small>
                      </td>
                      <td>{libelleAction(ligne)}</td>
                      <td>{texteDetail(ligne)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EtatVide
            titre={
              recherche
                ? "Aucune action ne correspond à cette recherche."
                : "Aucune activité sur cette période."
            }
            description={
              recherche
                ? "Modifiez les termes ou effacez la recherche pour consulter les actions visibles."
                : tenantId
                  ? "Aucune action visible pour cette boutique sur la période sélectionnée."
                  : "Les connexions et changements métier futurs seront consignés après l’application de la migration."
            }>
            {recherche ? (
              <button type="button" className="text-button" onClick={effacerRechercheActivite}>
                Effacer la recherche
              </button>
            ) : null}
          </EtatVide>
        )
      ) : null}

      {resultat ? (
        <div className="panel-subsection">
          <Pagination
            page={resultat.pagination.page}
            pages={resultat.pagination.pages}
            total={resultat.pagination.total}
            taille={resultat.pagination.taille}
            libelle={type}
            onPage={setPage}
            onTaille={(nouvelleTaille) => {
              setTaille(nouvelleTaille);
              setPage(1);
            }}
            totalApproximatif={!resultat.pagination.total_exact}
          />
        </div>
      ) : null}
    </PanneauConsole>

    <PanneauConsole
      titre="Activité agrégée par espace"
      description="Achats, montant total et dernière activité par espace client sur la période. Lecture seule : aucune action n’est possible depuis cette section.">
      {resultat && !resultat.agregatAutorise ? (
        <p className="muted">
          Cette section est réservée aux rôles support et supérieurs. Votre rôle ne permet pas de la consulter.
        </p>
      ) : null}

      {resultat && resultat.agregatAutorise && resultat.agregatIndisponible ? (
        <div className="notice warning" role="alert">
          <p>L’activité agrégée par espace est momentanément indisponible.</p>
          <Bouton variante="secondary" type="button" onClick={() => setRevision((valeur) => valeur + 1)}>
            Réessayer
          </Bouton>
        </div>
      ) : null}

      {resultat && resultat.agregat ? (
        <>
          {resultat.agregat.tronquee ? (
            <p className="muted">
              Les {resultat.agregat.lignes.length} premiers espaces sont affichés, triés par montant,
              sur {resultat.agregat.total_espaces.toLocaleString("fr-FR")} ayant une activité sur la période.
            </p>
          ) : null}
          {resultat.agregat.lignes.length ? (
            <>
              <div className="panel-subsection">
                <h3>Top boutiques sur la période</h3>
              </div>
              <ol className={styles.topBoutiques} aria-label="Top boutiques sur la période">
                {resultat.agregat.lignes.slice(0, 5).map((ligne, rang) => (
                  <li key={ligne.tenant_id}>
                    <span className={styles.topBoutiquesRang}>{rang + 1}</span>
                    <span className={styles.topBoutiquesNom}>
                      <strong>{ligne.name}</strong> <small>{ligne.slug}</small>
                    </span>
                    <span className={styles.topBoutiquesMontant}>{montantLisible(ligne.montant)}</span>
                    <small className={styles.topBoutiquesDetail}>
                      {ligne.achats.toLocaleString("fr-FR")} achat(s) · {ligne.actions.toLocaleString("fr-FR")} action(s)
                    </small>
                  </li>
                ))}
              </ol>
              <div className={`table-wrap ${styles.tableau}`}>
                <table>
                  <caption className="visually-hidden">Activité agrégée par espace client, en lecture seule</caption>
                  <thead>
                    <tr>
                      <th scope="col">Espace</th>
                      <th scope="col" className="ui-droite">Achats</th>
                      <th scope="col" className="ui-droite">Montant</th>
                      <th scope="col">Dernière activité</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resultat.agregat.lignes.map((ligne) => (
                      <tr key={ligne.tenant_id}>
                        <td>
                          <strong>{ligne.name}</strong> <small className={styles.contact}>{ligne.slug}</small>
                        </td>
                        <td className="ui-droite">{ligne.achats.toLocaleString("fr-FR")}</td>
                        <td className="ui-droite">{montantLisible(ligne.montant)}</td>
                        <td>{ligne.derniere_activite ? dateLisible(ligne.derniere_activite) : "Aucune activité sur la période"}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row">Total affiché</th>
                      <td className="ui-droite">{resultat.agregat.achats.toLocaleString("fr-FR")}</td>
                      <td className="ui-droite">{montantLisible(resultat.agregat.montant)}</td>
                      <td>{resultat.agregat.actions.toLocaleString("fr-FR")} action(s)</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="muted">
                {resultat.agregat.achats.toLocaleString("fr-FR")} achat(s) · {montantLisible(resultat.agregat.montant)} ·
                panier moyen {montantLisible(resultat.agregat.panier_moyen)}, sur les
                {" "}{resultat.periode.jours} derniers jours. Lecture seule.
              </p>
            </>
          ) : (
            <EtatVide
              titre="Aucune activité sur cette période."
              description="Aucun espace client n’a enregistré d’activité sur la période sélectionnée."
            />
          )}
        </>
      ) : null}
    </PanneauConsole>
    </section>
  );
}
