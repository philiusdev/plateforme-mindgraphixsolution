"use client";

import { AdminDashboard } from "@/components/admin-dashboard";

const maintenant = "2026-10-27T09:30:00.000Z";

const espaces = [
  ["esp-1", "atelier-nova", "Atelier Nova", "active", "2025-11-04T10:00:00.000Z"],
  ["esp-2", "maison-verde", "Maison Verde", "active", "2026-01-18T10:00:00.000Z"],
  ["esp-3", "studio-lumen", "Studio Lumen", "active", "2026-02-02T10:00:00.000Z"],
  ["esp-4", "cafe-origines", "Café des Origines", "active", "2026-03-11T10:00:00.000Z"],
  ["esp-5", "lespace-bois", "L'Atelier du Bois", "suspended", "2026-04-09T10:00:00.000Z"],
  ["esp-6", "flore-fleuriste", "Flore & Compagnie", "active", "2026-05-21T10:00:00.000Z"],
  ["esp-7", "maison-archipel", "Maison Archipel", "active", "2026-06-30T10:00:00.000Z"],
  ["esp-8", "villa-sereine", "Villa Sereine", "active", "2026-08-14T10:00:00.000Z"],
].map(([id, slug, name, status, created_at]) => ({
  id,
  slug,
  name,
  status: status as "active" | "suspended",
  created_at,
}));

const sites = [
  ["site-1", "atelier-nova.fr", "Atelier Nova", "boutique", "2026-12-04", "2026-10-27T09:12:00.000Z", "joignable", true, "ready"],
  ["site-2", "maisonverde.fr", "Maison Verde", "boutique", "2027-01-18", "2026-10-27T09:08:00.000Z", "joignable", true, "ready"],
  ["site-3", "studiolumen.fr", "Studio Lumen", "vitrine", "2027-03-02", "2026-10-27T08:41:00.000Z", "joignable", true, "ready"],
  ["site-4", "cafedesorigines.fr", "Café des Origines", "boutique", "2026-11-12", "2026-10-27T07:55:00.000Z", "injoignable", true, "error"],
  ["site-5", "atelierdubois.fr", "L'Atelier du Bois", "vitrine", "2026-12-19", null, "injoignable", false, null],
  ["site-6", "flore-et-compagnie.fr", "Flore & Compagnie", "boutique", "2027-02-08", "2026-10-26T18:21:00.000Z", "joignable", true, "ready"],
  ["site-7", "maisonarchipel.fr", "Maison Archipel", "application", "2027-04-22", "2026-10-27T09:01:00.000Z", "joignable", true, "ready"],
  ["site-8", "villasereine.fr", "Villa Sereine", "vitrine", "2026-11-30", "2026-10-25T16:42:00.000Z", "joignable", true, "queued"],
].map(([id, name, tenantName, site_type, domain_expires_at, last_seen_at, joignable, actif, statut]) => ({
  id,
  name,
  tenant: {
    name: tenantName as string,
    slug: String(name).replace(".fr", "").replaceAll(".", "-"),
  },
  url: `https://${name}`,
  site_type,
  domain_expires_at,
  last_seen_at,
  template_version: "v4.2",
  joignable,
  actif,
  deploiement:
    statut === null
      ? null
      : {
          github_repository: `mindgraphix/${String(name).replace(".fr", "")}`,
          vercel_project_id: `prj_${id}`,
          statut,
        },
}));

const leads = [
  ["lead-1", "Camille Dupré", "camille.dupre@exemple.fr", "+33 6 12 34 56 78", "Refonte complète d'une boutique de céramique, avec catalogue et paiement en ligne.", "nouveau", "2026-10-27T08:46:00.000Z"],
  ["lead-2", "Thomas Lefèvre", "thomas@exemple.fr", null, "Demande de devis pour un site vitrine de trois pages et une prise de rendez-vous.", "nouveau", "2026-10-26T17:30:00.000Z"],
  ["lead-3", "Sarah Benali", "sarah.benali@exemple.fr", "+33 7 88 12 44 90", "Nous souhaitons migrer notre boutique actuelle et connecter notre stock.", "contacte", "2026-10-26T14:05:00.000Z"],
  ["lead-4", "Julien Morel", null, "+33 6 45 20 11 08", "Projet d'application de réservation pour deux restaurants.", "contacte", "2026-10-25T11:20:00.000Z"],
  ["lead-5", "Emma Rousseau", "emma.rousseau@exemple.fr", null, "Site vitrine pour une architecte d'intérieur, avec galerie de projets.", "converti", "2026-10-23T09:15:00.000Z"],
].map(([id, name, email, phone, message, status, created_at]) => ({
  id,
  name,
  email,
  phone,
  message,
  status,
  created_at,
  updated_at: created_at,
  agency_request_id: null,
}));

const tickets = [
  ["ticket-1", "site-4", "Café des Origines", "Léa Martin", "lea@cafedesorigines.fr", "technique", "Le paiement échoue depuis ce matin", "ouvert", "urgent", "2026-10-27T08:12:00.000Z"],
  ["ticket-2", "site-2", "Maison Verde", "Nicolas Petit", "nicolas@maisonverde.fr", "catalogue", "Ajouter une nouvelle collection", "en_cours", "normal", "2026-10-26T16:40:00.000Z"],
  ["ticket-3", "site-6", "Flore & Compagnie", "Inès Bernard", "ines@flore.fr", "livraison", "Frais de port à modifier", "ouvert", "high", "2026-10-26T10:25:00.000Z"],
  ["ticket-4", "site-3", "Studio Lumen", "Hugo Fontaine", "hugo@studiolumen.fr", "contenu", "Mise à jour de la page contact", "resolu", "low", "2026-10-24T13:00:00.000Z"],
  ["ticket-5", "site-1", "Atelier Nova", "Claire Vidal", "claire@ateliernova.fr", "domaine", "Renouvellement du nom de domaine", "ouvert", "normal", "2026-10-23T15:30:00.000Z"],
].map(([id, site_id, site_name, requester_name, requester_email, category, subject, status, priority, created_at]) => ({
  id,
  site_id,
  site_name,
  requester_name,
  requester_email,
  category,
  subject,
  message: "Bonjour, pourriez-vous nous aider sur ce point ? Merci d'avance.",
  status,
  priority,
  assigned_to: null,
  created_at,
}));

const annonces = [
  {
    id: "ann-1",
    title: "Maintenance planifiée ce soir",
    body: "Une intervention sur l'infrastructure aura lieu entre 23 h et 23 h 30. Aucun impact n'est attendu sur les boutiques.",
    severity: "info",
    starts_at: "2026-10-27T21:00:00.000Z",
    ends_at: "2026-10-27T23:30:00.000Z",
    target_site_ids: null,
  },
  {
    id: "ann-2",
    title: "Nouvelle version du thème disponible",
    body: "La version 4.2 apporte des améliorations de performance et de nouveaux blocs de contenu.",
    severity: "warning",
    starts_at: "2026-10-24T08:00:00.000Z",
    ends_at: null,
    target_site_ids: null,
  },
  {
    id: "ann-3",
    title: "Incident résolu sur les paiements",
    body: "Le prestataire de paiement a rétabli le service. Les transactions sont de nouveau traitées normalement.",
    severity: "critical",
    starts_at: "2026-10-22T14:00:00.000Z",
    ends_at: "2026-10-22T15:20:00.000Z",
    target_site_ids: ["site-4"],
  },
];

const offres = [
  {
    id: "offre-1",
    title: "Site vitrine essentiel",
    description: "Cinq pages, formulaire de contact, hébergement et nom de domaine inclus.",
    whatsapp_message: "Bonjour, je souhaite un devis pour un site vitrine essentiel.",
    price_cents: 149000,
    billing_mode: "fixed_once",
    active: true,
    display_order: 1,
  },
  {
    id: "offre-2",
    title: "Boutique en ligne",
    description: "Catalogue, paiement sécurisé, gestion des commandes et des livraisons.",
    whatsapp_message: "Bonjour, je souhaite ouvrir une boutique en ligne.",
    price_cents: null,
    billing_mode: "quote",
    active: true,
    display_order: 2,
  },
  {
    id: "offre-3",
    title: "Application sur mesure",
    description: "Conception et développement d'une application métier adaptée à vos processus.",
    whatsapp_message: "Bonjour, j'ai un projet d'application sur mesure.",
    price_cents: null,
    billing_mode: "initial_included_then_paid",
    active: false,
    display_order: 3,
  },
];

const commerce = [
  { tenant_id: "esp-1", slug: "atelier-nova", name: "Atelier Nova", products: 42, orders: 18 },
  { tenant_id: "esp-2", slug: "maison-verde", name: "Maison Verde", products: 87, orders: 34 },
  { tenant_id: "esp-4", slug: "cafe-origines", name: "Café des Origines", products: 12, orders: 5 },
  { tenant_id: "esp-6", slug: "flore-fleuriste", name: "Flore & Compagnie", products: 23, orders: 9 },
  { tenant_id: "esp-7", slug: "maison-archipel", name: "Maison Archipel", products: 64, orders: 27 },
];

const billing = {
  disponible: true,
  situation: { configure: true, prestataire: "Stripe", message: "Les paiements et les abonnements sont actifs." },
  reglage: { require_active_subscription: true, default_currency: "EUR" },
  plans: [
    {
      id: "plan-1",
      code: "essentiel",
      name: "Essentiel",
      description: "Pour un site vitrine et une présence en ligne soignée.",
      price_cents: 2900,
      currency: "EUR",
      billing_interval: "month" as const,
      features: ["Site vitrine", "Nom de domaine", "Support par email"],
      trial_days: 14,
      is_active: true,
      sort_order: 1,
      compatible_site_types: ["vitrine"] as ("boutique" | "vitrine" | "application" | "custom")[],
    },
    {
      id: "plan-2",
      code: "boutique",
      name: "Boutique",
      description: "Catalogue, paiement et gestion des commandes.",
      price_cents: 5900,
      currency: "EUR",
      billing_interval: "month" as const,
      features: ["Boutique complète", "Paiement sécurisé", "Support prioritaire"],
      trial_days: 14,
      is_active: true,
      sort_order: 2,
      compatible_site_types: ["boutique"] as ("boutique" | "vitrine" | "application" | "custom")[],
    },
  ],
  abonnements: [
    {
      id: "sub-1",
      tenant_id: "esp-1",
      status: "active",
      provider: "stripe",
      current_period_start: "2026-10-01T00:00:00.000Z",
      current_period_end: "2026-11-01T00:00:00.000Z",
      cancel_at_period_end: false,
      plan: { code: "boutique", name: "Boutique", price_cents: 5900, currency: "EUR", billing_interval: "month" },
      tenant: { slug: "atelier-nova", name: "Atelier Nova" },
    },
    {
      id: "sub-2",
      tenant_id: "esp-2",
      status: "trialing",
      provider: "stripe",
      current_period_start: "2026-10-18T00:00:00.000Z",
      current_period_end: "2026-11-18T00:00:00.000Z",
      cancel_at_period_end: false,
      plan: { code: "boutique", name: "Boutique", price_cents: 5900, currency: "EUR", billing_interval: "month" },
      tenant: { slug: "maison-verde", name: "Maison Verde" },
    },
  ],
  factures_impayees: [
    {
      id: "inv-1",
      tenant_id: "esp-5",
      number: "MGS-2026-0184",
      status: "past_due",
      amount_cents: 5900,
      currency: "EUR",
      issued_at: "2026-09-01T00:00:00.000Z",
      due_at: "2026-09-15T00:00:00.000Z",
      tenant: { slug: "lespace-bois", name: "L'Atelier du Bois" },
    },
    {
      id: "inv-2",
      tenant_id: "esp-4",
      number: "MGS-2026-0191",
      status: "open",
      amount_cents: 5900,
      currency: "EUR",
      issued_at: "2026-10-01T00:00:00.000Z",
      due_at: "2026-10-15T00:00:00.000Z",
      tenant: { slug: "cafe-origines", name: "Café des Origines" },
    },
    {
      id: "inv-3",
      tenant_id: "esp-8",
      number: "MGS-2026-0203",
      status: "open",
      amount_cents: 2900,
      currency: "EUR",
      issued_at: "2026-10-20T00:00:00.000Z",
      due_at: "2026-11-03T00:00:00.000Z",
      tenant: { slug: "villa-sereine", name: "Villa Sereine" },
    },
  ],
  factures_impayees_pagination: { page: 1, taille: 20, total: 12, pages: 1 },
  revenu_mensuel_cents: 249000,
  total_impaye_cents: 118000,
};

const dashboard = {
  admin_email: "admin@mindgraphixsolution.fr",
  admin_role: "owner",
  tenants: { lignes: espaces, pagination: { page: 1, taille: 20, total: 8, pages: 1 } },
  sites: { lignes: sites, pagination: { page: 1, taille: 20, total: 8, pages: 1 } },
  leads: { lignes: leads, pagination: { page: 1, taille: 20, total: 5, pages: 1 } },
  tickets: { lignes: tickets, pagination: { page: 1, taille: 20, total: 5, pages: 1 } },
  announcements: annonces,
  offres,
  commerce,
  billing,
  billing_configured: true,
  metrics: {
    active_tenants: 128,
    total_sites: 184,
    live_sites: 171,
    unreachable_sites: 9,
    idle_sites: 23,
    open_leads: 14,
    open_tickets: 7,
  },
};

const journal = {
  entrees: [
    { id: "j-1", at: "2026-10-27T08:58:00.000Z", acteur: "admin@mindgraphixsolution.fr", action: "site.credential_rotated", cible: "atelier-nova.fr" },
    { id: "j-2", at: "2026-10-27T08:41:00.000Z", acteur: "admin@mindgraphixsolution.fr", action: "tenant.suspended", cible: "L'Atelier du Bois" },
    { id: "j-3", at: "2026-10-27T08:12:00.000Z", acteur: "support@mindgraphixsolution.fr", action: "ticket.status_changed", cible: "Café des Origines" },
    { id: "j-4", at: "2026-10-26T17:30:00.000Z", acteur: "admin@mindgraphixsolution.fr", action: "offer.updated", cible: "Boutique en ligne" },
    { id: "j-5", at: "2026-10-26T16:40:00.000Z", acteur: "admin@mindgraphixsolution.fr", action: "billing.invoice_issued", cible: "MGS-2026-0203" },
  ],
};

const notifications = {
  notifications: [
    {
      key: "notif-1",
      category: "support" as const,
      title: "Ticket urgent : Café des Origines",
      detail: "Le paiement échoue depuis ce matin.",
      occurred_at: "2026-10-27T08:12:00.000Z",
      tab: "support" as const,
      read_at: null,
    },
    {
      key: "notif-2",
      category: "billing" as const,
      title: "Deux factures échues",
      detail: "Le total impayé atteint 1 180,00 €.",
      occurred_at: "2026-10-27T07:30:00.000Z",
      tab: "billing" as const,
      read_at: null,
    },
    {
      key: "notif-3",
      category: "development" as const,
      title: "Déploiement en attente",
      detail: "Le projet villasereine.fr n'a pas encore été publié.",
      occurred_at: "2026-10-26T18:20:00.000Z",
      tab: "sites" as const,
      read_at: null,
    },
  ],
  unread_count: 3,
  preferences: { support: true, billing: true, development: true },
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function repondre(url: URL): Response {
  if (url.pathname === "/api/admin") {
    if (url.searchParams.get("sections") === "billing") return json({ billing });
    return json(dashboard);
  }
  if (url.pathname === "/api/admin/journal") return json(journal);
  if (url.pathname === "/api/admin/notifications") return json(notifications);
  return json({ error: `Aucune réponse simulée pour ${url.pathname}.` }, 404);
}

if (typeof window !== "undefined") {
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const parsed = new URL(url, window.location.origin);
    if (parsed.pathname.startsWith("/api/")) return Promise.resolve(repondre(parsed));
    return original(input, init);
  };
}

export function AuditInterior() {
  return <AdminDashboard />;
}
