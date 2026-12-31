/**
 * Le contrat de `/api/admin`, tel que l'ecran le consomme.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER
 * ---------------------------------------------------------------------------
 * Les types, les bornes et les listes de vocabulaire etaient ecrits dans
 * `admin-dashboard.tsx`, qui est le seul a les connaitre. Des que l'ecran a
 * ete decoupe en panneaux, chaque panneau aurait du redefinir son propre
 * `type Site` : deux definitions d'un meme contrat client divergent au premier
 * changement du serveur, et rien ne le signale. Ce module est donc l'unique
 * copie cliente du contrat, et il ne contient QUE des donnees : aucune
 * dependance a React, aucune dependance au serveur.
 *
 * ---------------------------------------------------------------------------
 * CE QUI EST VOLONTAIREMENT ABSENT
 * ---------------------------------------------------------------------------
 * `sites.created_at` n'est pas lu par le serveur, donc il n'y a pas de tri
 * expose sur cette colonne : un en-tete « trie » dont la valeur ne s'affiche
 * pas ferait croire a une information que l'ecran n'a pas. Le serveur accepte
 * pourtant `sites_tri=created_at` — la porte reste ouverte, la colonne reste
 * muette.
 */

import type { NiveauAdministration } from "@/lib/niveaux-administration";
import type { PermissionAdministration } from "@/lib/permissions-administration";
import { roleAutorisePermission } from "@/lib/permissions-administration";

import type { AgencyOffer } from "../admin-agency";
import type { Facturation } from "../admin-billing";
import type { ResumeFacturation } from "@/lib/facturation-ligne";

export type { ResumeFacturation };

/* ========================================================================= *
 * LES LIGNES
 * ========================================================================= */

/**
 * Le responsable rattache a un espace, tel que le backend le renvoie.
 *
 * `nom` est nullable : quand il est absent, l'ecran montre l'adresse `email`,
 * jamais un nom invente. `role` porte les trois droits reels d'un espace
 * (`proprietaire`, `admin`, `membre`).
 */
export type ResponsableEspace = {
  user_id: string;
  email: string;
  nom: string | null;
  role: "proprietaire" | "admin" | "membre";
};

/**
 * Un site directement relie a l'espace, dans la liste des espaces.
 *
 * `url`, `github_repository` et `vercel_project_id` sont null quand le site
 * n'a pas d'adresse reelle ou pas de liaison : ce sont des etats, pas des
 * absences de lecture, et les badges GitHub/Vercel les disent tels quels.
 */
export type SiteEspace = {
  id: string;
  name: string;
  slug: string;
  url: string | null;
  status: string;
  type: string;
  github_repository: string | null;
  vercel_project_id: string | null;
};

/**
 * Espace client. `status` ne porte que ce que la base sait dire.
 *
 * `responsable`, `membres_total` et `sites` sont les champs ADDITIFS du
 * contrat enrichi : optionnels tant que l'ancien backend ne les renvoie pas.
 * Leur absence se lit « Non renseigne » a l'ecran, et `responsable: null`
 * (present mais vide) se lit « Aucun responsable rattache » — deux faits
 * differents que l'ecran ne doit pas confondre.
 */
export type Tenant = {
  id: string;
  slug: string;
  name: string;
  status: "active" | "suspended";
  created_at: string;
  responsable?: ResponsableEspace | null;
  membres_total?: number;
  sites?: SiteEspace[];
  /** Resume additif de facturation ; `null` sans permission `billing.view`. */
  billing?: ResumeFacturation | null;
};

/**
 * Une boutique, avec l'etat de liaison reellement mesure.
 *
 * `joignable` et `actif` viennent tous deux de l'API, qui execute le test. Le
 * navigateur ne recalcule rien : une deuxieme regle ici finirait par diverger de
 * celle du serveur, et c'est precisement ce qui faisait dire « hors ligne » a une
 * boutique fonctionnelle.
 *
 * `tenant` vient de la jointure faite par le serveur et non d'une recherche dans
 * la liste des espaces : cette liste est paginee, le client d'un site affiche
 * n'y est donc plus forcement, et le nom aurait disparu de la ligne.
 */
export type Site = {
  id: string;
  name: string;
  tenant: { name: string; slug: string } | null;
  url: string | null;
  site_type: "boutique" | "vitrine" | "application" | "custom";
  domain_expires_at: string | null;
  archived_at: string | null;
  public_access_disabled: boolean;
  public_access_verified: boolean;
  last_seen_at: string | null;
  template_version: string;
  joignable: "joignable" | "injoignable" | "inconnu";
  /**
   * Dernier code HTTP vu par une sonde et debut de l'indisponibilite
   * continue en cours. Champs ADDITIFS du backend : optionnels tant que
   * l'ancien backend ne les renvoie pas. Absent ou null se lit en degrade
   * propre a l'ecran, jamais en valeur inventee.
   */
  last_http_status?: number | null;
  unreachable_since?: string | null;
  actif: boolean;
  /**
   * Le depot GitHub et le projet Vercel, quand ils existent.
   *
   * `null` n'est pas une information manquante : c'est l'etat habituel d'un site
   * dont le projet n'a jamais ete cree, et c'est lui qui autorise l'action
   * « Creer le projet ». Un `statut` a `queued` dit que le premier deploiement est
   * lance, pas qu'il a reussi — personne ne le relit depuis Vercel, donc l'ecran
   * ne pretendra pas davantage.
   */
  deploiement: {
    github_repository: string | null;
    vercel_project_id: string | null;
    statut: "queued" | "building" | "ready" | "error" | "canceled" | null;
    updated_at: string | null;
  } | null;
  /** Resume additif de facturation ; `null` sans permission `billing.view`. */
  billing?: ResumeFacturation | null;
};

export type Lead = {
  // `email` est facultatif depuis 202610190001 : le brief de la vitrine ne le
  // demande pas, et la colonne accepte desormais NULL.
  id: string; name: string; email: string | null; phone: string | null;
  message: string; status: string; created_at: string; updated_at: string;
  archived_at: string | null;
  agency_request_id: string | null;
};
export type ClientTenant = Pick<Tenant, "id" | "name" | "status">;

export type Ticket = {
  id: string; site_id: string; site_name: string; requester_name: string;
  requester_email: string; category: string; subject: string; message: string;
  status: string; priority: "urgent" | "high" | "normal" | "low";
  assigned_to: string | null; created_at: string; archived_at: string | null;
};

export type Announcement = {
  id: string; title: string; body: string; severity: "info" | "warning" | "critical";
  starts_at: string; ends_at: string | null; target_site_ids: string[] | null;
};

/**
 * Membre nomme d'un espace.
 *
 * Ni le nom, ni le slug, ni le statut de l'espace ne sont recopies ici : la
 * liste des espaces affichee les porte deja, et le registre ne se lit plus que
 * pour les espaces affiches.
 *
 * `identite` est la seule information qui distingue trois situations que
 * l'ancien ecran rendait identiques : une adresse lue, une adresse que
 * l'API d'authentification dit ne pas exister, et une resolution qui n'a pas
 * abouti. Les trois se nomment differemment, sinon l'operateur croit a une
 * erreur de saisie ce qui est une panne de lecture.
 */
export type Membre = {
  tenant_id: string; user_id: string; email: string | null;
  role: string | null; confirmed: boolean | null; joined_at: string | null;
  identite: "connue" | "inconnue" | "non_resolue";
};

export type Commerce = { tenant_id: string; slug: string; name: string; products: number; orders: number };

/**
 * Les huit mesures du bandeau.
 *
 * Chacune est un `count(*)` fait par la base sur la table entiere. Une mesure
 * illisible vaut `null` — donc « — » a l'ecran — et jamais zero : un zero de
 * remplacement ferait croire a une plateforme vide.
 *
 * `failed_operations` couvre les operations de cycle de vie des sites
 * (`site_operations`) en echec ou partielles sur les 30 derniers jours ; elle
 * est filtree par `sites.view`, comme la joignabilite.
 *
 * `agency_waiting_replies` est un champ ADDITIF du lot backend parallele :
 * optionnel tant que l'ancien backend ne le renvoie pas. Son absence se lit
 * « non mesure » (`null`, ligne masquee), jamais un zero invente.
 *
 * Les huit agregats devis et factures de prestation ci-dessous suivent la
 * meme regle : champs ADDITIFS du lot backend parallele, optionnels tant que
 * l'ancien backend ne les renvoie pas. Les montants et compteurs de factures
 * de prestation sont filtres par `billing.view` cote serveur, les compteurs
 * de devis par `agency.view` ; un champ absent ou null vaut « non mesure »
 * (`null` apres lecture defensive), jamais un zero invente.
 */
export type Mesures = {
  active_tenants: number | null; total_sites: number | null; live_sites: number | null;
  unreachable_sites: number | null; idle_sites: number | null;
  open_leads: number | null; open_tickets: number | null;
  failed_operations: number | null;
  agency_waiting_replies?: number | null;
  agency_paid_revenue_cents?: number | null;
  agency_invoices_paid_count?: number | null;
  agency_invoices_unpaid_overdue_count?: number | null;
  agency_invoices_unpaid_overdue_cents?: number | null;
  quotes_brouillon_count?: number | null;
  quotes_envoye_count?: number | null;
  quotes_accepte_count?: number | null;
  quotes_refuse_count?: number | null;
};

/**
 * Le compteur « clients en attente de votre reponse », lu defensivement.
 *
 * Champ absent, non numerique ou non fini : `null` — l'appelant masque la
 * ligne et le badge, sans erreur ni zero invente. Nombre fini positif :
 * tronque. Zero explicite : zero, que l'appelant traite comme « rien a
 * signaler » au meme titre que les autres compteurs.
 */
export function lireCompteurAttenteReponse(
  mesures: Pick<Mesures, "agency_waiting_replies"> | null | undefined,
): number | null {
  const valeur = mesures?.agency_waiting_replies;
  if (typeof valeur !== "number" || !Number.isFinite(valeur) || valeur < 0) return null;
  return Math.trunc(valeur);
}

/**
 * LA source des « messages clients en attente », pour l'accueil, les badges
 * de navigation et le total mobile.
 *
 * Somme des trois mesures serveur deja exposees : tickets ouverts, demandes
 * de devis ouvertes et demandes d'agence ou le client attend une reponse
 * (`agency_waiting_replies`, lu defensivement). Une mesure absente, nulle ou
 * non numerique est EXCLUE de la somme — elle ne vaut jamais zero : si les
 * trois sont exclues, le resultat est `null` et aucun compteur ne s'affiche.
 * Avant ce lot, le badge Messages ignorait les demandes d'agence et pouvait
 * donc afficher zero pendant que des clients attendaient une reponse.
 */
export function lireCompteurMessagesEnAttente(
  mesures: Pick<Mesures, "open_tickets" | "open_leads" | "agency_waiting_replies"> | null | undefined,
): number | null {
  if (!mesures) return null;
  const parties: number[] = [];
  for (const valeur of [mesures.open_tickets, mesures.open_leads]) {
    if (typeof valeur === "number" && Number.isFinite(valeur) && valeur >= 0) {
      parties.push(Math.trunc(valeur));
    }
  }
  const attenteReponse = lireCompteurAttenteReponse(mesures);
  if (attenteReponse !== null) parties.push(attenteReponse);
  if (parties.length === 0) return null;
  return parties.reduce((total, partie) => total + partie, 0);
}

/** Les agregats devis et factures de prestation lus defensivement : `null` par champ tant que le backend ne le renvoie pas. */
export type AgregatsDevis = {
  agency_paid_revenue_cents: number | null;
  agency_invoices_paid_count: number | null;
  agency_invoices_unpaid_overdue_count: number | null;
  agency_invoices_unpaid_overdue_cents: number | null;
  quotes_brouillon_count: number | null;
  quotes_envoye_count: number | null;
  quotes_accepte_count: number | null;
  quotes_refuse_count: number | null;
};

function mesureAgregat(valeur: unknown): number | null {
  if (typeof valeur !== "number" || !Number.isFinite(valeur) || valeur < 0) return null;
  return Math.trunc(valeur);
}

/**
 * Les huit agregats du lot backend parallele, lus champ par champ.
 *
 * Champ absent, null, non numerique, non fini ou negatif : `null` pour ce
 * seul champ — l'appelant masque la ligne, le badge ou la carte, sans erreur
 * ni zero invente. Nombre fini positif ou nul : tronque. Un backend ancien
 * donne donc huit `null` et laisse les ecrans strictement inchanges.
 */
export function lireAgregatsDevis(mesures: Mesures | null | undefined): AgregatsDevis {
  const source = (mesures ?? {}) as Partial<Record<keyof AgregatsDevis, unknown>>;
  return {
    agency_paid_revenue_cents: mesureAgregat(source.agency_paid_revenue_cents),
    agency_invoices_paid_count: mesureAgregat(source.agency_invoices_paid_count),
    agency_invoices_unpaid_overdue_count: mesureAgregat(source.agency_invoices_unpaid_overdue_count),
    agency_invoices_unpaid_overdue_cents: mesureAgregat(source.agency_invoices_unpaid_overdue_cents),
    quotes_brouillon_count: mesureAgregat(source.quotes_brouillon_count),
    quotes_envoye_count: mesureAgregat(source.quotes_envoye_count),
    quotes_accepte_count: mesureAgregat(source.quotes_accepte_count),
    quotes_refuse_count: mesureAgregat(source.quotes_refuse_count),
  };
}

/**
 * Le taux de conversion des devis, calcule a l'affichage et jamais recu tout
 * calcule : acceptes sur (envoyes + acceptes + refuses).
 *
 * Une partie non mesuree ou un denominateur nul donnent `null` — l'appelant
 * masque le taux ou affiche « — », jamais un pourcentage invente.
 */
export function tauxConversionDevis(
  accepte: number | null | undefined,
  envoye: number | null | undefined,
  refuse: number | null | undefined,
): number | null {
  const parties = [mesureAgregat(accepte), mesureAgregat(envoye), mesureAgregat(refuse)];
  if (parties.some((partie) => partie === null)) return null;
  const [accepteValide, envoyeValide, refuseValide] = parties as [number, number, number];
  const denominateur = envoyeValide + accepteValide + refuseValide;
  if (denominateur === 0) return null;
  return accepteValide / denominateur;
}

/* ========================================================================= *
 * LES ENVELOPPES
 * ========================================================================= */

/**
 * Ce que la page affiche, et ce qu'elle ne montre pas.
 *
 * Renommee `Page` et non `Pagination` : l'ecran importe une primitive qui porte
 * ce dernier nom, et deux choses pareillem nommees dans le meme fichier
 * obligeraient a renommer l'une des deux a chaque import.
 */
export type Page = { page: number; taille: number; total: number; pages: number };

export type SitesLues = { lignes: Site[]; pagination: Page };
export type EspacesLus = { lignes: Tenant[]; pagination: Page; erreur?: string };
export type LeadsLus = { lignes: Lead[]; pagination: Page };
export type TicketsLus = { lignes: Ticket[]; pagination: Page };
export type CommerceLues = { lignes: Commerce[]; pagination: Page };

/**
 * La facturation, telle que le serveur la renvoie.
 *
 * `Facturation` porte deja `factures_impayees_pagination` : le tableau de bord
 * n'a donc plus besoin de l'intersection qui en faisait une copie locale, et ne
 * pretend plus connaitre la forme d'une reponse qu'il ne construit pas. Ce
 * qu'il en retient tient en une ligne : le total des impayes.
 */
export type Dashboard = {
  admin_email: string;
  admin_role: NiveauAdministration;
  /** Vrai pour le seul compte dont le code de securite sert de code maitre. */
  admin_compte_proprietaire: boolean;
  tenants: EspacesLus;
  sites: SitesLues;
  leads: LeadsLus;
  tickets: TicketsLus;
  announcements: Announcement[];
  offres: AgencyOffer[] | null;
  commerce: CommerceLues;
  billing: Facturation | null;
  metrics: Mesures;
  billing_configured: boolean;
};

/* ========================================================================= *
 * LES SECTIONS
 * ========================================================================= */

/**
 * Sections que l'API sait renvoyer, et qu'elle accepte dans `?sections=`.
 *
 * Cette liste est la copie cliente de celle du serveur : apres une action, on
 * ne redemande que ce que l'action a reellement change. Renommer un site relit
 * la page des sites ; passer un devis de « nouveau » a « contacte » relit sa
 * page et les mesures, pas les dix mille boutiques. Sans cela, corriger dix
 * tickets relisait dix fois toute la plateforme.
 */
export type Section =
  | "metrics" | "sites" | "tenants" | "commerce" | "leads" | "tickets"
  | "announcements" | "offres" | "billing";

export const TOUTES_SECTIONS: Section[] = [
  "metrics", "sites", "tenants", "commerce", "leads", "tickets", "announcements", "offres", "billing",
];

/**
 * Sections qu'une ecriture a reellement touchees.
 *
 * `metrics` suit la ou une valeur change : un espace suspendu change le nombre
 * de clients actifs, un devis traite change le nombre de devis a traiter, un
 * ticket cloture change le nombre de tickets ouverts. Oublier cette colonne
 * laisserait un chiffre faux a l'ecran juste apres l'action qui l'a cause — ce
 * qui est pire que de ne pas recharger du tout. Un `kind` inconnu relit tout :
 * la surcharge est le seul comportement sur en cas de doute.
 */
export const SECTIONS_PAR_KIND: Record<string, Section[]> = {
  site: ["sites", "metrics"],
  tenant: ["tenants", "sites", "metrics"],
  lead: ["leads", "metrics"],
  ticket: ["tickets", "metrics"],
  announcement: ["announcements"],
  offer: ["offres"],
  site_admin: ["tenants"],
  billing_settings: ["billing"],
  billing_subscription: ["billing"],
  billing_invoice: ["billing"],
};

/**
 * Kinds que le serveur n'accepte qu'en POST : ils n'apparaissent que dans
 * `createSchema`. Tout le reste est une modification, y compris `billing_settings`
 * et `agency`, qui n'ont pas d'identifiant propre.
 */
export const KINDS_CREATION_UNIQUE = new Set(["announcement", "site_admin"]);

/* ========================================================================= *
 * LES ONGLETS
 * ========================================================================= */

export type Tab =
  | "home" | "sites" | "realisations" | "clients" | "support" | "commerce" | "vitrine" | "announcements" | "agency"
  | "admins" | "billing" | "client_activity" | "journal" | "registre" | "security"
  | "development" | "guide" | "resume" | "propositions" | "espace_client";

/**
 * Les onglets principaux, dans l'ordre d'affichage. La configuration de
 * l'agence reste accessible par le bouton flottant, pas dans cette rangée.
 *
 * Les vues de suivi restent a la fin de la liste : elles servent a surveiller
 * les clients ou les administrateurs, pas a traiter la plateforme.
 */
export const TABS: { id: Tab; label: string; group: string }[] = [
  { id: "home", label: "Aujourd’hui", group: "Aujourd’hui" },
  { id: "resume", label: "Clients en ligne", group: "Aujourd’hui" },
  { id: "sites", label: "Sites", group: "Sites" },
  { id: "realisations", label: "Réalisations", group: "Réalisations" },
  { id: "clients", label: "Clients", group: "Clients" },
  { id: "development", label: "Déploiements", group: "Sites" },
  { id: "commerce", label: "Boutiques", group: "Clients" },
  { id: "admins", label: "Accès boutiques", group: "Clients" },
  { id: "support", label: "Messages", group: "Messages" },
  { id: "billing", label: "Factures d'abonnement", group: "Argent" },
  { id: "agency", label: "Devis et prestations", group: "Argent" },
  { id: "vitrine", label: "Votre vitrine", group: "Réglages" },
  { id: "announcements", label: "Annonces", group: "Réglages" },
  { id: "client_activity", label: "Activité des boutiques", group: "Réglages" },
  { id: "journal", label: "Journal", group: "Réglages" },
  { id: "security", label: "Sécurité", group: "Réglages" },
  { id: "registre", label: "Équipe", group: "Réglages" },
  { id: "propositions", label: "Suggestions", group: "Réglages" },
  { id: "guide", label: "Aide", group: "Réglages" },
  { id: "espace_client", label: "Espace client", group: "Clients" },
];

/**
 * Les sept entrees visibles de la navigation, dans l'ordre ou leurs premiers
 * membres apparaissent dans `TABS` : lordre relatif ne change pas, donc
 * « Alt + 1 » a « Alt + 7 » visent les entrees dans le meme ordre que les
 * anciens onglets correspondants. Chaque onglet reste affiche dans les
 * sous-entrees de sa famille quand elle est ouverte : aucun identifiant ne
 * disparait, et les fragments `#sites`, `#billing`, `#support`, `#agency`,
 * `#registre` et `#development` ouvrent toujours leur panneau.
 *
 * `defaut` est longlet ouvert au clic sur lentree. Quand le role ne le voit
 * pas, le repli suit `membres` dans son ordre : une famille affichee a donc
 * toujours au moins un onglet ouvrable, jamais une entree morte.
 */
export type FamilleNavigation = { label: string; defaut: Tab; membres: Tab[] };

export const FAMILLES_NAVIGATION: FamilleNavigation[] = [
  { label: "Aujourd’hui", defaut: "home", membres: ["home", "resume"] },
  { label: "Sites", defaut: "sites", membres: ["sites", "development"] },
  { label: "Réalisations", defaut: "realisations", membres: ["realisations"] },
  { label: "Clients", defaut: "clients", membres: ["clients", "commerce", "admins", "espace_client"] },
  // Messages garde un seul onglet : la navigation est indexee par identifiant
  // d'onglet, donc trois sous-entrees virtuelles sur le meme id casseraient le
  // contrat onglet/panneau. La separation vit dans le panneau : trois canaux
  // seuls (Demandes, Devis du site, Tickets), defaut Demandes, plus de vue empilee.
  { label: "Messages", defaut: "support", membres: ["support"] },
  { label: "Argent", defaut: "billing", membres: ["billing", "agency"] },
  {
    label: "Réglages",
    defaut: "vitrine",
    // Meme ordre que `TABS` dans le groupe : le defaut est la premiere vraie
    // section, et le repli d'un role qui ne voit pas « Votre vitrine » suit cet
    // ordre au lieu de retomber sur « Sécurité » en tete de liste.
    membres: ["vitrine", "announcements", "client_activity", "journal", "security", "registre", "propositions", "guide"],
  },
];

/**
 * Le nom d'un onglet tel que la navigation l'affiche, et le surtitre de sa
 * famille (« CONSOLE · ARGENT »).
 *
 * Source unique du nommage par ecran : l'eyebrow et le titre d'un panneau se
 * lisent ici, jamais en copie locale — une copie vieillit separement du
 * libelle que l'operateur a clique.
 */
export function libelleOnglet(id: Tab): string {
  return TABS.find((item) => item.id === id)?.label ?? id;
}

export function surtitreOnglet(id: Tab): string {
  const famille = FAMILLES_NAVIGATION.find((item) => item.membres.includes(id));
  return `CONSOLE · ${(famille?.label ?? "").toUpperCase()}`;
}

/** Les familles qui ont au moins un membre visible, avec leur onglet d'ouverture. */
export function famillesVisibles(
  visibles: readonly { id: Tab }[],
): { label: string; defaut: Tab; membres: Tab[] }[] {
  const presents = new Set(visibles.map((item) => item.id));
  const familles: { label: string; defaut: Tab; membres: Tab[] }[] = [];
  for (const famille of FAMILLES_NAVIGATION) {
    const membres = famille.membres.filter((id) => presents.has(id));
    if (membres.length === 0) continue;
    const defaut = [famille.defaut, ...famille.membres].find((id) => presents.has(id)) ?? membres[0];
    familles.push({ label: famille.label, defaut, membres });
  }
  return familles;
}

/** Les onglets portes par les entrees visibles : la liste visee par « Alt + chiffre ». */
export function ongletsPrimaires(visibles: readonly { id: Tab }[]): { id: Tab }[] {
  return famillesVisibles(visibles).map((famille) => ({ id: famille.defaut }));
}

/**
 * Niveau exigé pour voir un onglet.
 *
 * Le registre gere les COMPTES de la plateforme : le gerer soi-meme en
 * imprimerait l'onglet, ce qui est le meme privilege que celui qu'on cherche a
 * retirer. La route `/api/admin/registre` exige `superadmin` et le refuse, mais
 * un onglet visible qui repond 403 se lit comme une panne — il doit disparaitre.
 *
 * Le journal n'a pas cette limite : `lecture` a le droit de voir ce qui s'est
 * passe, y compris ce que les autres ont fait. C'est meme sa raison d'etre.
 */
export const PERMISSION_PAR_ONGLET: Partial<Record<Tab, PermissionAdministration>> = {
  home: "dashboard.view",
  resume: "dashboard.view",
  sites: "sites.view",
  realisations: "sites.view",
  clients: "clients.view",
  development: "development.view",
  support: "support.view",
  commerce: "clients.view",
  agency: "agency.view",
  vitrine: "agency.view",
  announcements: "announcements.view",
  billing: "billing.view",
  admins: "clients.manage",
  client_activity: "analytics.view",
  journal: "audit.view",
  security: "security.view",
  registre: "platform_admins.manage",
  // Tout administrateur du registre peut remonter une proposition : sa garde
  // est celle de la console elle-meme, pas une permission de gestion.
  propositions: "dashboard.view",
  espace_client: "clients.view",
};

/**
 * Les sections dont chaque onglet a besoin pour s'afficher.
 *
 * C'est le meme decoupage que `SECTIONS_PAR_KIND`, mais en lecture : la barre
 * de mesures se lit une fois, et un onglet ne demande que ses propres sections
 * la premiere fois qu'il s'ouvre. Un `sites` relit `sites` et `tenants`, jamais
 * les demandes d'un onglet que personne ne regarde.
 *
 * `tenants` est requis partout ou les espaces sont listes : c'est cette
 * section qui donne les identifiants sur lesquels `commerce`, `admins` et
 * `billing` se bornent cote serveur. La lister explicitement evite d'avoir a
 * savoir que le serveur la reclame de lui-meme.
 */
export const SECTIONS_PAR_ONGLET: Record<Tab, Section[]> = {
  home: [],
  resume: [],
  sites: ["sites", "tenants"],
  // `realisations` interroge directement `/api/admin?sections=sites` avec ses
  // propres parametres pour ne pas hériter des filtres de l'onglet Sites.
  realisations: [],
  // `clients` n'a AUCUNE section : il lit sa propre route
  // (`/api/admin/clients`, relayee vers `mgs-vps`), comme le journal, le
  // registre et les propositions. Lister une section ici relisait la
  // plateforme entiere pour ouvrir un panneau qui ne s'en sert pas.
  clients: [],
  development: [],
  support: ["leads", "tickets"],
  commerce: ["tenants", "commerce"],
  vitrine: ["offres"],
  announcements: ["announcements"],
  billing: ["tenants", "billing"],
  admins: ["tenants"],
  agency: ["offres"],
  // `journal`, `security` et `registre` n'ont AUCUNE section : ils ne lisent pas
  // `/api/admin`, ils ont leur propre route (`/api/admin/journal`,
  // `/api/admin/securite`, `/api/admin/registre`) et donc leurs propres
  // lectures. Les inscrire ici ferait relire la plateforme entière pour ouvrir
  // un panneau qui ne s'en sert pas.
  journal: [],
  registre: [],
  // `propositions` n'a AUCUNE section : il se lit sur sa propre route
  // (`/api/admin/propositions`), comme le journal et le registre.
  propositions: [],
  security: [],
  client_activity: [],
  guide: [],
  espace_client: [],
};

/** Etat de la facturation, tant que la section n'a pas ete lue. */
export type EtatFacturation = "inconnue" | "configuree" | "absente";

/**
 * Calcule les onglets visibles selon le role et l'etat de la facturation.
 *
 * Un onglet est visible si le role a la permission requise (PERMISSION_PAR_ONGLET).
 * Les onglets "billing" et "agency" ne sont visibles que si la facturation est configuree.
 * Retourne un tableau de { id: Tab } pour compatibilite avec famillesVisibles.
 */
export function ongletsVisibles(
  role: NiveauAdministration,
  etatFacturation: EtatFacturation,
): readonly { id: Tab }[] {
  const visibles: { id: Tab }[] = [];
  for (const tab of TABS) {
    const permission = PERMISSION_PAR_ONGLET[tab.id];
    if (permission && !roleAutorisePermission(role, permission)) continue;
    if ((tab.id === "billing" || tab.id === "agency") && etatFacturation !== "configuree") continue;
    visibles.push({ id: tab.id });
  }
  return visibles;
}

/* ========================================================================= *
 * L'ONGLET DANS L'ADRESSE
 * ========================================================================= */

/**
 * L'onglet nomme par un fragment d'adresse, ou `null`.
 *
 * La console vit sur une seule route : sans le fragment, rafraichir la page
 * ramenait toujours a l'accueil, et un lien envoye a un collegue ouvrait la vue
 * d'ensemble au lieu du panneau dont on parlait. Le fragment est donc la seule
 * partie de l'etat que l'adresse porte, et il ne nomme qu'un onglet — jamais un
 * filtre ni une page : une liste paginee est une vue de travail, pas une
 * adresse a partager.
 *
 * Un fragment inconnu (`#n-importe-quoi`) ne doit pas laisser l'ecran sans
 * onglet : il est ignore et l'appelant garde son onglet par defaut. Le test
 * porte sur `TABS`, la liste complete, et non sur les onglets visibles du role :
 * un lien partage avec un collegue dont le role differe tombe alors sur son
 * propre repli au lieu d'un 404 silencieux.
 */
export function ongletDepuisFragment(fragment: string): Tab | null {
  const valeur = fragment.replace(/^#\/?/, "").trim();
  return TABS.some((item) => item.id === valeur) ? (valeur as Tab) : null;
}

/* ========================================================================= *
 * LES BORNES
 * ========================================================================= */

/**
 * Bornes de pagination, calquees sur celles du serveur.
 *
 * Vingt lignes suffisent a un ecran de console ; cent est le maximum qu'un appel
 * accepte, au-dela la page cesse d'etre lisible et chaque ligne coute une sonde
 * de joignabilite de plus. Les memes bornes des deux cotes evitent qu'un
 * `sites_taille=500` soit refuse au dernier moment.
 */
export const TAILLE_PAGE_DEFAUT = 20;
export const TAILLE_PAGE_MAX = 100;
export const TAILLES_PAGE = [10, 20, 50, 100];

/**
 * Page de repli quand une section n'a pas encore repondu.
 *
 * Une liste absente n'est pas une liste vide : elle ne doit ni planter le rendu
 * ni afficher une pagination inventee. Ce repli donne des compteurs a zero et
 * une page unique, ce que les panneaux savent deja afficher.
 */
export const PAGE_VIDE: Page = { page: 1, taille: TAILLE_PAGE_DEFAUT, total: 0, pages: 0 };

/** Plafond de saisie d'une recherche : au-dela, l'API refuse la requete. */
export const RECHERCHE_MAX = 120;

/** Delai avant d'envoyer une recherche : on ne relit pas la base a chaque lettre. */
export const DELAI_RECHERCHE_MS = 300;

/**
 * Tailles communes aux listes paginees du tableau de bord.
 */
export const TAILLES_PAGE_DEMANDES = TAILLES_PAGE;

/* ========================================================================= *
 * LE TRI
 * ========================================================================= */

export type SensTri = "asc" | "desc";

/**
 * Colonnes que l'ecran propose de trier, et rien d'autre.
 *
 * `sites_tri=reachable` et `tenants_tri=status` sont acceptes par le serveur ;
 * ils ne sont pas proposes ici parce que la ligne ne porte pas la mesure qui
 * les produit — un bouton « trier par l'etat » qui ne trie que des valeurs
 * recalculees au moment du rendu donnerait deux ordres differents pour une
 * meme colonne.
 */
export const TRI_SITES = ["name", "last_seen_at"] as const;
export const TRI_ESPACES = ["name", "created_at"] as const;

export type TriSites = (typeof TRI_SITES)[number];
export type TriEspaces = (typeof TRI_ESPACES)[number];

/** Ordre de repli quand un troisieme clic ramene la liste a sa vue par defaut. */
export const TRI_DEFAUT_SITES: TriSites = "name";
export const TRI_DEFAUT_ESPACES: TriEspaces = "name";

/**
 * Le cycle d'un clic sur un en-tete triable.
 *
 * Trois clics, trois etats : la colonne demandee en ordre croissant, puis
 * decroissant, puis l'ordre par defaut de la liste. Le retour a la vue par
 * defaut est indispensable — sans lui, un triple clic sur « Dernier appel »
 * laisserait la liste triee par une colonne choisie par hasard, sans aucun moyen
 * visuel de revenir en place.
 *
 * Changer de colonne repart toujours en croissant : c'est le sens de lecture
 * d'une liste nommee, et le passage a la page 1 (fait par l'appelant) evite de
 * trier une page qui n'a plus de sens.
 */
export function prochainTri<T extends string>(actuel: T, sens: SensTri, cle: T, defaut: T): { tri: T; sens: SensTri } {
  if (actuel !== cle) return { tri: cle, sens: "asc" };
  if (sens === "asc") return { tri: cle, sens: "desc" };
  return { tri: defaut, sens: "asc" };
}

/* ========================================================================= *
 * LES FILTRES DES LISTES
 * ========================================================================= */

/**
 * Etat d'une liste paginee.
 *
 * `saisie` est a la fois ce que l'administrateur tape et ce qui part au
 * serveur : le champ de recherche ne rappelle son `onChange` qu'apres un temps
 * d'arret, donc la base n'est pas relue a chaque lettre. Aucun deuxieme champ
 * « recherche envoyee » n'existe, et c'est volontaire : deux valeurs
 * derivant de la meme frappe vieilliraient separement et finiraient par
 * diverger.
 */
export type FiltresListe<Tri extends string> = {
  saisie: string;
  etat: string;
  page: number;
  taille: number;
  tri: Tri;
  sens: SensTri;
};

export const FILTRES_SITES_DEFAUT: FiltresSites = {
  saisie: "", etat: "", archive: "actifs", type: "", liaison: "", page: 1, taille: TAILLE_PAGE_DEFAUT, tri: TRI_DEFAUT_SITES, sens: "asc",
};

export const FILTRES_ESPACES_DEFAUT: FiltresEspaces = {
  saisie: "", etat: "", page: 1, taille: TAILLE_PAGE_DEFAUT, tri: TRI_DEFAUT_ESPACES, sens: "asc",
};

/** Ce que l'on montre des archives : rien, elles seules, ou les deux. */
export type FiltreArchive = "actifs" | "archives" | "tous";

/**
 * Les filtres des deux files, dans l'etat ou le serveur les accepte.
 *
 * Ils vivent ensemble parce qu'ils decrivent le meme onglet : `q` est la
 * recherche sur toute la file — nom, coordonnees, contenu — et `statut` /
 * `priorite` / `attribution` la restreignent avant la pagination. Les
 * chaines vides signifient « pas de filtre », jamais une valeur. Une chaine
 * ici part telle quelle dans `construireParametres`, qui ne pose le
 * parametre dans l'URL que si elle n'est pas vide.
 */
export type FiltresDevis = {
  page: number;
  taille: number;
  archive: FiltreArchive;
  q: string;
  statut: string;
};

export type FiltresTickets = {
  page: number;
  taille: number;
  archive: FiltreArchive;
  q: string;
  statut: string;
  priorite: string;
  /** Adresse d'un membre de la plateforme, `__non_attribue__`, ou vide. */
  attribution: string;
};

export const FILTRES_DEMANDES_DEFAUT: { leads: FiltresDevis; tickets: FiltresTickets } = {
  leads: { page: 1, taille: TAILLE_PAGE_DEFAUT, archive: "actifs", q: "", statut: "" },
  tickets: { page: 1, taille: TAILLE_PAGE_DEFAUT, archive: "actifs", q: "", statut: "", priorite: "", attribution: "" },
};

/** Type de site filtre cote serveur (`site_type`), vide = tous les types. */
export type FiltreTypeSite = "" | "boutique" | "vitrine" | "application" | "custom";
/** Liaison filtre cote serveur : `lie` = depot GitHub ET projet Vercel presents, `non-lie` = au moins l'un absent, vide = toutes. */
export type FiltreLiaisonSite = "" | "lie" | "non-lie";

/** Les deux listes, nommees comme elles le sont dans l'URL de l'API. */
export type FiltresSites = FiltresListe<TriSites> & {
  archive: FiltreArchive;
  type: FiltreTypeSite;
  liaison: FiltreLiaisonSite;
};

/** Totaux reels renvoyes par l'overview de la fiche site (ajout additif du contrat backend). */
export type CompteursFicheSite = { factures: number; tickets: number };

/**
 * Libelle affiche sur un onglet de la fiche (Facturation, Tickets).
 *
 * Source prioritaire : `compteurs` de l'overview, totaux reels. Repli honnete
 * quand le champ est absent (ancien backend) : la liste renvoyee est tronquee
 * a 20 lignes par le serveur, donc 20 lignes affichees se lisent « 20+ » et
 * jamais comme un total. Entre 1 et 19 lignes, la longueur lue est exacte.
 * Zero ou valeur illisible : rien a afficher (`null`).
 */
export function libelleCompteurOnglet(
  compteurs: CompteursFicheSite | null | undefined,
  cle: "factures" | "tickets",
  longueurListe: number,
): string | null {
  const total = compteurs?.[cle];
  if (typeof total === "number" && Number.isFinite(total) && total > 0) {
    return String(Math.trunc(total));
  }
  if (longueurListe >= 20) return "20+";
  if (longueurListe > 0) return String(Math.trunc(longueurListe));
  return null;
}
export type FiltresEspaces = FiltresListe<TriEspaces>;

/**
 * La borne de saisie, posee ici parce que le champ de recherche ne la prend pas.
 *
 * L'API refuse une recherche de plus de `RECHERCHE_MAX` caracteres, et le champ
 * n'a pas de `maxLength` : sans cette coupe, une saisie longue provoquerait un
 * refus de requete dont l'operateur verrait seulement le message « Recherche
 * trop longue ». Le retour de l'API ne disparait pas, il sesent.
 */
export function bornerRecherche(valeur: string): string {
  return valeur.slice(0, RECHERCHE_MAX);
}

export const ETATS_ESPACE = [
  { valeur: "", libelle: "Tous les états" },
  { valeur: "active", libelle: "Actif" },
  { valeur: "suspended", libelle: "Suspendu" },
];

/**
 * Les segments de l'onglet Clients, tels que `GET /v1/admin/clients` les
 * accepte dans `?segment=`.
 *
 * La valeur par defaut (`tous`) est le comportement historique : sans
 * parametre, le serveur renvoie tous les comptes. Le filtrage par segment
 * est fait par le serveur, sur toute la liste avant pagination ; l'ecran ne
 * recalcule que les badges qui nomment une ligne deja affichee.
 */
export const SEGMENTS_CLIENTS = [
  { valeur: "tous", libelle: "Tous" },
  { valeur: "avec_achats", libelle: "Avec achats" },
  { valeur: "sans_achat", libelle: "Sans achat" },
  { valeur: "a_relancer", libelle: "À relancer" },
  { valeur: "sans_totp", libelle: "Sans code de vérification" },
] as const;

export type SegmentClient = (typeof SEGMENTS_CLIENTS)[number]["valeur"];

export const SEGMENT_CLIENT_DEFAUT: SegmentClient = "tous";

/**
 * Les etats que la base sait nommer, rendus en francais.
 *
 * Le serveur ne renvoie que la cle (`nouveau`, `en_cours`, `info`) : l'afficher
 * tel quel dans un badge et en francais dans le `<select>` de la meme ligne
 * donnait deux mots differents pour un seul etat. Toute cle inconnue est
 * renvoyee telle quelle plutot que masquee, pour qu'une valeur ajoutee cote
 * serveur reste visible au lieu de disparaitre.
 */
export const ETIQUETTE_STATUT_DEVIS: Record<string, string> = {
  nouveau: "Nouveau",
  contacte: "Contacté",
  termine: "Terminé",
  converti: "Converti en contrat",
  transfere_agence: "Transféré à l’agence",
};

export const ETIQUETTE_STATUT_TICKET: Record<string, string> = {
  ouvert: "Ouvert",
  en_cours: "En cours",
  resolu: "Résolu",
};

export const ETIQUETTE_CATEGORIE_TICKET: Record<string, string> = {
  technique: "Technique",
  facturation: "Facturation",
  compte: "Compte",
  autre: "Autre",
};

export const ETIQUETTE_IMPORTANCE: Record<string, string> = {
  info: "Information",
  warning: "À surveiller",
  critical: "Urgent",
};
