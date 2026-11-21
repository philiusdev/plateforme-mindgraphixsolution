import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import type { NiveauAdministration } from "@/lib/niveaux-administration";
import { formaterMontant } from "@/lib/agency-shared-contract";
import { jetonsSite, lireComptesVisibles, lireModeComptes } from "@/lib/comptes-fournisseurs";
import { jetonsASurveiller, nomFournisseur } from "@/lib/anciennete-jetons";
import { getAdminClient } from "@/lib/supabase-admin";
import { DUREE_VALIDITE_PROBE_MS } from "@/lib/site-availability";

type OngletNotification = "support" | "billing" | "sites" | "development" | "registre" | "agency";
type CategorieNotification = "support" | "billing" | "development" | "security";

/**
 * L'element precis que designe l'alerte, quand il en existe un.
 *
 * La cloche menait a l'onglet ; l'operateur devait encore y retrouver la
 * ligne. `cible` porte l'identifiant stable que le tableau de bord sait
 * rouvrir : la fiche du site, le dossier de la demande, le ticket. Absente
 * quand l'alerte ne designe pas une ligne (facture echue, compte
 * verrouille) : le lien de la cloche mene alors a l'onglet concerne.
 */
export type CibleNotification = {
  famille: "site" | "ticket" | "demande";
  id: string;
  /** Nom lisible pour la recherche filtree de l'onglet (nom du site, de la demande). */
  libelle?: string;
};

/**
 * Ce que l'alerte demande a l'operateur : agir tout de suite (`critique`),
 * s'en occuper dans la journee (`attention`) ou simplement le savoir (`info`).
 * Le serveur la decide parce qu'il est seul a connaitre la regle de chaque
 * source ; l'ecran n'a qu'a la montrer, sans la deviner a partir du titre.
 */
type SeveriteNotification = "critique" | "attention" | "info";

type Notification = {
  key: string;
  category: CategorieNotification;
  severite: SeveriteNotification;
  title: string;
  detail: string;
  occurred_at: string;
  tab: OngletNotification;
  url?: string;
  cible?: CibleNotification;
};

type Preferences = {
  support: boolean;
  billing: boolean;
  development: boolean;
};

const modificationSchema = z.union([
  z.object({ all: z.literal(true) }),
  z.object({
    preferences: z.object({
      support: z.boolean(),
      billing: z.boolean(),
      development: z.boolean(),
    }),
  }),
  z.object({
    keys: z.array(z.string().trim().min(1).max(300)).min(1).max(150),
  }),
]);

function migrationAbsente(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

/** Fenetre dans laquelle un renouvellement de domaine devient une alerte. */
const FENETRE_RENOUVELLEMENT_MS = 30 * 24 * 60 * 60 * 1000;
/** Fenetre des operations de site en echec encore actionnables. */
const FENETRE_OPERATIONS_ECHOUEES_MS = 30 * 24 * 60 * 60 * 1000;
/** Les demandes en attente les plus recentes, la cloche n'en est pas un substitut du compteur. */
const LIMITE_DEMANDES_CIBLE = 5;
const LIMITE_OPERATIONS_ECHOUEES = 10;
/** Les evenements boutique les plus recents montres par la cloche. */
const LIMITE_EVENEMENTS_BOUTIQUES = 5;

/**
 * Les adresses qui possedent un compte de connexion Supabase.
 *
 * Une seule lecture paginee remplace un appel `user_id_par_email` par ligne
 * du registre : la cloche est relue toutes les minutes, un aller-retour par
 * administrateur ferait payer le registre a chaque sondage.
 */
async function emailsAvecCompteAuth(admin: SupabaseClient): Promise<Set<string>> {
  const emails = new Set<string>();
  const PAR_PAGE = 1_000;
  const PAGES_MAX = 20;
  let page = 1;
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PAR_PAGE });
    if (error) throw error;
    const utilisateurs = data.users ?? [];
    for (const utilisateur of utilisateurs) {
      const adresse = typeof utilisateur.email === "string" ? utilisateur.email.trim().toLowerCase() : "";
      if (adresse) emails.add(adresse);
    }
    const dernierePage = typeof data.lastPage === "number" ? data.lastPage : page;
    if (page >= dernierePage || utilisateurs.length < PAR_PAGE) break;
    page += 1;
    if (page > PAGES_MAX) {
      throw new Error("Trop de comptes Auth pour vérifier le registre en une passe.");
    }
  }
  return emails;
}

/** La boutique d'origine, deduite du prefixe de schema journalise par le declencheur. */
function boutiqueDepuisResource(resource: unknown): string {
  if (typeof resource !== "string") return "Boutique";
  if (resource.startsWith("faso_mode.")) return "Faso Mode";
  if (resource.startsWith("royal_shop.")) return "Royal Shop";
  return "Boutique";
}

/** Le montant XOF consigne par le declencheur dans `details.montant`, s'il est lisible. */
function montantDepuisDetails(details: unknown): string | null {
  if (!details || typeof details !== "object") return null;
  const brut = (details as Record<string, unknown>).montant;
  const valeur = typeof brut === "number" ? brut : typeof brut === "string" ? Number(brut) : Number.NaN;
  if (!Number.isFinite(valeur)) return null;
  return `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(valeur)} XOF`;
}

/**
 * Les alertes de chaque source autorisee, et les sources qui n'ont pas repondu.
 *
 * Une source en panne ne vide plus la cloche : une table de factures
 * illisible faisait repondre 503 a toute la route, et un ticket urgent
 * disparaissait avec elle. Les sources indisponibles sont nommees pour que
 * l'ecran dise ce qui manque ; seule une panne de toutes les sources est une
 * erreur.
 */
async function lireAlertes(
  role: NiveauAdministration,
  email: string,
): Promise<{ alertes: Notification[]; indisponibles: string[]; sources: number }> {
  const admin = getAdminClient();
  const maintenant = new Date().toISOString();
  const requetes: Promise<void>[] = [];
  const alertes: Notification[] = [];
  const indisponibles: { source: string; code?: string }[] = [];

  if (roleAutorisePermission(role, "support.view")) {
    requetes.push((async () => {
      const { data, error } = await admin
        .from("tickets")
        .select("id,subject,created_at,priority,site:sites(name)")
        .in("status", ["ouvert", "en_cours"])
        .in("priority", ["urgent", "high"])
        .is("archived_at", null)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) {
        indisponibles.push({ source: "tickets", code: error.code });
        return;
      }
      for (const ticket of data ?? []) {
        const site = Array.isArray(ticket.site) ? ticket.site[0] : ticket.site;
        alertes.push({
          key: `ticket:${ticket.id}:${ticket.created_at}`,
          category: "support",
          severite: ticket.priority === "urgent" ? "critique" : "attention",
          title: ticket.priority === "urgent" ? "Ticket urgent" : "Ticket prioritaire",
          detail: `${ticket.subject} · ${site?.name ?? "Site client"}`,
          occurred_at: ticket.created_at,
          tab: "support",
          cible: { famille: "ticket", id: String(ticket.id) },
        });
      }
    })());

    // La file des demandes en attente : les dossiers les plus recents, pas
    // tout le backlog — le compteur du bandeau fait le volume, la cloche
    // mene a l'element precis. Memes criteres que `mesures_plateforme` :
    // statut nouveau ou contacte, dossiers non archives.
    requetes.push((async () => {
      const { data, error } = await admin
        .from("leads")
        .select("id,name,created_at")
        .in("status", ["nouveau", "contacte"])
        .is("archived_at", null)
        .order("created_at", { ascending: false })
        .limit(LIMITE_DEMANDES_CIBLE);
      if (error) {
        indisponibles.push({ source: "demandes en attente", code: error.code });
        return;
      }
      for (const demande of data ?? []) {
        alertes.push({
          key: `lead:${demande.id}:${demande.created_at}`,
          category: "support",
          severite: "attention",
          title: "Demande de devis en attente",
          detail: demande.name,
          occurred_at: demande.created_at,
          tab: "support",
          cible: { famille: "demande", id: String(demande.id), libelle: demande.name },
        });
      }
    })());
  }

  // Les demandes de prestation de l'agence : avant, elles arrivaient sans
  // aucun signal dans la cloche — un dossier pouvait attendre des heures
  // sans que personne ne le voie. Memes regles que `mesures_plateforme` :
  // statut "nouvelle", dossiers non archives — les demandeurs ont laissé
  // leurs coordonnées, la console les ouvre pour les contacter.
  if (roleAutorisePermission(role, "agency.view")) {
    requetes.push((async () => {
      const { data, error } = await admin
        .from("agency_requests")
        .select("id,created_at")
        .eq("status", "nouvelle")
        .is("archived_at", null)
        .order("created_at", { ascending: false })
        .limit(LIMITE_DEMANDES_CIBLE);
      if (error) {
        indisponibles.push({ source: "demandes de prestation", code: error.code });
        return;
      }
      for (const demande of data ?? []) {
        alertes.push({
          key: `agency-request:${demande.id}:${demande.created_at}`,
          category: "support",
          severite: "attention",
          title: "Demande de prestation reçue",
          detail: "Nouveau dossier à traiter",
          occurred_at: demande.created_at,
          tab: "agency",
        });
      }
    })());
  }

  // Les clients et les commandes des deux boutiques, lus dans le journal
  // `customer_activity` rempli par les declencheurs de `faso_mode` et
  // `royal_shop`. Seules les lignes prefixees par le schema sont reprises :
  // le relais site (migration 202610120006) journalise le meme evenement
  // sous une ressource nue (« orders ») avec `source_event_id` — l'ajouter
  // doublerait chaque vente dans la cloche.
  //
  // Protegees par `clients.view`, la permission de la section commerce existante
  // (ses roles sont exactement ceux qui voient la page Activite clients).
  // Categorie `support` et non `development` : ce sont des signaux de
  // relation client — ils voisinent les demandes et les tickets, le seul
  // onglet non technique de la cloche — pas de la plomberie de site.
  // Severite `info` pour les deux : personne n'a rien a reparer, le volume
  // peut etre quotidien et l'ecran ne doit pas crier au loup. Une « attention »
  // pour la toute premiere commande demanderait de prouver l'absence de
  // commande anterieure : la retention de 90 jours rend cette preuve
  // impossible des que l'historique est purge, d'ou des faux positifs.
  if (roleAutorisePermission(role, "clients.view")) {
    requetes.push((async () => {
      const { data, error } = await admin
        .from("customer_activity")
        .select("id,created_at,actor_label,resource")
        .in("resource", ["faso_mode.profiles", "royal_shop.profiles"])
        .eq("action", "creation")
        .eq("actor_kind", "client")
        .order("created_at", { ascending: false })
        .limit(LIMITE_EVENEMENTS_BOUTIQUES);
      if (error) {
        indisponibles.push({ source: "nouveaux clients", code: error.code });
        return;
      }
      for (const activite of data ?? []) {
        alertes.push({
          key: `customer:creation:${activite.id}`,
          category: "support",
          severite: "info",
          title: "Nouveau client",
          detail: `${activite.actor_label} · ${boutiqueDepuisResource(activite.resource)}`,
          occurred_at: activite.created_at,
          tab: "support",
        });
      }
    })());

    requetes.push((async () => {
      const { data, error } = await admin
        .from("customer_activity")
        .select("id,created_at,actor_label,resource,details")
        .in("resource", ["faso_mode.orders", "royal_shop.orders"])
        .eq("action", "creation")
        .order("created_at", { ascending: false })
        .limit(LIMITE_EVENEMENTS_BOUTIQUES);
      if (error) {
        indisponibles.push({ source: "nouvelles commandes", code: error.code });
        return;
      }
      for (const activite of data ?? []) {
        const montant = montantDepuisDetails(activite.details);
        alertes.push({
          key: `order:creation:${activite.id}`,
          category: "support",
          severite: "info",
          title: "Nouvelle commande",
          detail: [activite.actor_label, boutiqueDepuisResource(activite.resource), montant]
            .filter(Boolean)
            .join(" · "),
          occurred_at: activite.created_at,
          tab: "support",
        });
      }
    })());
  }

  if (roleAutorisePermission(role, "billing.view")) {
    requetes.push((async () => {
      const { data, error } = await admin
        .from("billing_invoices")
        .select("id,number,due_at,amount_cents,currency,tenant:tenants(name)")
        .in("status", ["open", "uncollectible"])
        .not("due_at", "is", null)
        .lt("due_at", maintenant)
        .order("due_at", { ascending: true })
        .limit(50);
      if (error) {
        indisponibles.push({ source: "factures", code: error.code });
        return;
      }
      for (const invoice of data ?? []) {
        if (!invoice.due_at) continue;
        const tenant = Array.isArray(invoice.tenant) ? invoice.tenant[0] : invoice.tenant;
        alertes.push({
          key: `invoice:${invoice.id}:${invoice.due_at}`,
          category: "billing",
          severite: "attention",
          title: "Facture échue",
          detail: `${invoice.number} · ${tenant?.name ?? "Espace client"} · ${formaterMontant(invoice.amount_cents, invoice.currency)}`,
          occurred_at: invoice.due_at,
          tab: "billing",
        });
      }
    })());
  }

  if (roleAutorisePermission(role, "vercel.view")) {
    requetes.push((async () => {
      const { data, error } = await admin
        .from("sites")
        .select("id,name,deployment_id,deployment_updated_at")
        .eq("deployment_status", "error")
        .is("archived_at", null)
        .order("deployment_updated_at", { ascending: false, nullsFirst: false })
        .limit(50);
      if (error) {
        indisponibles.push({ source: "déploiements", code: error.code });
        return;
      }
      for (const site of data ?? []) {
        alertes.push({
          key: `deployment:${site.id}:${site.deployment_id ?? site.deployment_updated_at ?? "error"}`,
          category: "development",
          severite: "critique",
          title: "Déploiement en échec",
          detail: site.name,
          occurred_at: site.deployment_updated_at ?? maintenant,
          tab: "sites",
          cible: { famille: "site", id: site.id, libelle: site.name },
        });
      }
    })());
  }

  if (roleAutorisePermission(role, "development.view") && roleAutorisePermission(role, "github.view")) {
    requetes.push((async () => {
      const { data: sites, error } = await admin
        .from("sites")
        .select("id,name,github_repository,compte_github_id")
        .not("github_repository", "is", null)
        .is("archived_at", null)
        .limit(1_000);
      if (error) {
        indisponibles.push({ source: "pull requests GitHub", code: error.code });
        return;
      }

      const depotsParCompte = new Map<string, { siteId: string; depots: Map<string, { id: string; name: string }> }>();
      for (const site of sites ?? []) {
        if (typeof site.github_repository !== "string" || !site.github_repository.includes("/")) continue;
        const cleCompte = typeof site.compte_github_id === "string" ? site.compte_github_id : "plateforme";
        const groupe = depotsParCompte.get(cleCompte) ?? {
          siteId: site.id,
          depots: new Map<string, { id: string; name: string }>(),
        };
        groupe.depots.set(site.github_repository.toLowerCase(), { id: site.id, name: site.name });
        depotsParCompte.set(cleCompte, groupe);
      }

      const groupes = await Promise.all([...depotsParCompte.values()].map(async ({ siteId, depots }) => {
        const configuration = await jetonsSite(siteId);
        if (!configuration.githubToken) {
          indisponibles.push({ source: "pull requests GitHub", code: configuration.erreur ?? "JETON_ABSENT" });
          return null;
        }
        return { token: configuration.githubToken, depots };
      }));

      const comptes = groupes.filter((groupe): groupe is NonNullable<typeof groupe> => groupe !== null);
      const dejaAjoutees = new Set<string>();
      await Promise.all(comptes.map(async ({ token, depots }) => {
        try {
          const response = await fetch(
            "https://api.github.com/notifications?all=false&per_page=100",
            {
              headers: {
                Accept: "application/vnd.github+json",
                Authorization: `Bearer ${token}`,
                "X-GitHub-Api-Version": "2022-11-28",
              },
              cache: "no-store",
              signal: AbortSignal.timeout(8_000),
            },
          );
          if (!response.ok) {
            await response.body?.cancel();
            indisponibles.push({ source: "pull requests GitHub", code: `HTTP_${response.status}` });
            return;
          }
          const notifications = await response.json().catch(() => null);
          if (!Array.isArray(notifications)) throw new Error("Réponse GitHub invalide.");
          for (const notification of notifications) {
            if (
              !notification ||
              typeof notification !== "object" ||
              notification.subject?.type !== "PullRequest" ||
              typeof notification.repository?.full_name !== "string" ||
              typeof notification.subject?.title !== "string" ||
              typeof notification.subject?.url !== "string"
            ) continue;
            const depot = notification.repository.full_name.toLowerCase();
            const site = depots.get(depot);
            const [proprietaire, nomDepot, ...resteDepot] = notification.repository.full_name.split("/");
            let url: URL;
            try {
              url = new URL(notification.subject.url);
            } catch {
              continue;
            }
            const numero = /\/repos\/[^/]+\/[^/]+\/pulls\/(\d+)$/.exec(url.pathname)?.[1];
            if (
              url.hostname !== "api.github.com" ||
              !site ||
              !numero ||
              !proprietaire ||
              !nomDepot ||
              resteDepot.length > 0
            ) continue;
            const miseAJour = typeof notification.updated_at === "string" ? notification.updated_at : maintenant;
            const cle = `github-pull:${site.id}:${numero}:${miseAJour}`;
            if (dejaAjoutees.has(cle)) continue;
            dejaAjoutees.add(cle);
            alertes.push({
              key: cle,
              category: "development",
              severite: "attention",
              title: "Pull request à examiner",
              detail: `#${numero} · ${notification.subject.title.slice(0, 300)} · ${site.name}`,
              occurred_at: miseAJour,
              tab: "development",
              url: `https://github.com/${encodeURIComponent(proprietaire)}/${encodeURIComponent(nomDepot)}/pull/${numero}`,
              cible: { famille: "site", id: site.id, libelle: site.name },
            });
          }
        } catch (cause) {
          indisponibles.push({
            source: "pull requests GitHub",
            code: cause instanceof Error ? cause.name : "ERREUR_RESEAU",
          });
        }
      }));
    })());
  }

  if (roleAutorisePermission(role, "sites.view")) {
    requetes.push((async () => {
      const aujourdHui = new Date().toISOString().slice(0, 10);
      const limiteProche = new Date(Date.now() + FENETRE_RENOUVELLEMENT_MS).toISOString().slice(0, 10);
      const [expirees, prochaines, injoignables] = await Promise.all([
        admin
          .from("sites")
          .select("id,name,domain_expires_at")
          .lt("domain_expires_at", aujourdHui)
          .is("archived_at", null)
          .order("domain_expires_at", { ascending: false })
          .limit(25),
        admin
          .from("sites")
          .select("id,name,domain_expires_at")
          .gte("domain_expires_at", aujourdHui)
          .lte("domain_expires_at", limiteProche)
          .is("archived_at", null)
          .order("domain_expires_at", { ascending: true })
          .limit(25),
        admin
          .from("sites")
          .select("id,name,probed_at")
          .not("url", "is", null)
          .not("probed_at", "is", null)
          .eq("reachable", false)
          .is("archived_at", null)
          .order("probed_at", { ascending: false })
          .limit(50),
      ]);
      if (expirees.error || prochaines.error || injoignables.error) {
        const error = expirees.error ?? prochaines.error ?? injoignables.error;
        indisponibles.push({ source: "disponibilité et échéances des sites", code: error?.code });
        return;
      }
      const domaines = [...(expirees.data ?? []), ...(prochaines.data ?? [])];
      for (const site of domaines) {
        if (!site.domain_expires_at) continue;
        const dateLisible = new Intl.DateTimeFormat("fr-FR", {
          dateStyle: "medium",
          timeZone: "UTC",
        }).format(new Date(`${site.domain_expires_at}T00:00:00Z`));
        const expire = site.domain_expires_at < aujourdHui;
        const echeance = Date.parse(`${site.domain_expires_at}T00:00:00.000Z`);
        alertes.push({
          key: `domain:${site.id}:${site.domain_expires_at}`,
          category: "development",
          severite: expire ? "critique" : "info",
          title: expire ? "Domaine expiré" : "Renouvellement du domaine à prévoir",
          detail: `${site.name} · échéance le ${dateLisible}`,
          // Un renouvellement est date du jour ou il est entre dans la fenetre
          // de 30 jours, pas de son echeance : date dans le futur, il restait
          // en tete de liste, devant le ticket urgent arrive a l'instant.
          occurred_at: new Date(expire ? echeance : echeance - FENETRE_RENOUVELLEMENT_MS).toISOString(),
          tab: "sites",
          cible: { famille: "site", id: site.id, libelle: site.name },
        });
      }
      for (const site of injoignables.data ?? []) {
        if (!site.probed_at) continue;
        const ageSonde = Date.now() - Date.parse(site.probed_at);
        const sondePerimee = !Number.isFinite(ageSonde) || ageSonde > DUREE_VALIDITE_PROBE_MS;
        const testLisible = new Intl.DateTimeFormat("fr-FR", {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(site.probed_at));
        alertes.push({
          // Une cle stable evite de recreer une alerte non lue a chaque sonde
          // tant que le meme site reste injoignable.
          key: `site-unreachable:${site.id}`,
          category: "development",
          severite: sondePerimee ? "attention" : "critique",
          title: sondePerimee ? "Disponibilité à recontrôler" : "Site injoignable",
          detail: sondePerimee
            ? `${site.name} · dernière mesure le ${testLisible} (état ancien)`
            : `${site.name} · dernier test le ${testLisible}`,
          occurred_at: site.probed_at,
          tab: "sites",
          cible: { famille: "site", id: site.id, libelle: site.name },
        });
      }
    })());

    // Les operations de cycle de vie qui ont echoue ou reussi a moitie :
    // la cloche menait deja au site, elle mene maintenant a sa fiche. On ne
    // reprend que la fenetre recente — un echec d'il y a huit mois n'est plus
    // actionnable, il est archive dans site_operations.
    requetes.push((async () => {
      const seuil = new Date(Date.now() - FENETRE_OPERATIONS_ECHOUEES_MS).toISOString();
      const { data, error } = await admin
        .from("site_operations")
        .select("id,site_id,type,status,created_at,site:sites(name)")
        .in("status", ["failed", "partial"])
        .gte("created_at", seuil)
        .order("created_at", { ascending: false })
        .limit(LIMITE_OPERATIONS_ECHOUEES);
      if (error) {
        indisponibles.push({ source: "opérations des sites", code: error.code });
        return;
      }
      for (const operation of data ?? []) {
        const site = Array.isArray(operation.site) ? operation.site[0] : operation.site;
        const nomSite = site?.name ?? "Site supprimé";
        const echouee = operation.status === "failed";
        alertes.push({
          key: `operation:${operation.id}:${operation.created_at}`,
          category: "development",
          severite: echouee ? "critique" : "attention",
          title: echouee ? "Opération de site échouée" : "Opération de site partiellement réussie",
          detail: `${nomSite} · ${operation.type}`,
          occurred_at: operation.created_at,
          tab: "sites",
          cible: operation.site_id
            ? { famille: "site", id: operation.site_id, libelle: nomSite }
            : undefined,
        });
      }
    })());
  }

  // Les jetons GitHub et Vercel des comptes visibles par ce role : echeance
  // a 90 jours depuis verified_at, avertissement dans les 7 derniers jours,
  // etat inconnu si la date manque. Meme visibilite que la page des comptes
  // fournisseurs (miens + partages en mode individuel, designes en mode
  // unique) — aucun jeton prive d'un autre administrateur ne fuit ici.
  if (roleAutorisePermission(role, "development.view")) {
    requetes.push((async () => {
      try {
        const mode = await lireModeComptes();
        const comptes = await lireComptesVisibles(email, mode);
        for (const compte of jetonsASurveiller(comptes)) {
          const fournisseur = nomFournisseur(compte.provider);
          const { anciennete } = compte;
          const jours = anciennete.joursDepuisVerification;
          const reste = anciennete.joursAvantEcheance;
          const titre = anciennete.statut === "depassee"
            ? `Jeton ${fournisseur} expiré`
            : anciennete.statut === "proche"
              ? `Jeton ${fournisseur} proche de l’expiration`
              : `Jeton ${fournisseur} : date de vérification inconnue`;
          const detail = anciennete.statut === "inconnue" || jours === null || reste === null
            ? `@${compte.account_login} · la date de vérification est inconnue`
            : reste >= 0
              ? `@${compte.account_login} · vérifié il y a ${jours} j · expire dans ${reste} j`
              : `@${compte.account_login} · vérifié il y a ${jours} j · dépassé depuis ${-reste} j`;
          alertes.push({
            key: `token:${compte.id}:${compte.verified_at ?? "inconnue"}`,
            category: "development",
            severite: anciennete.statut === "depassee" ? "critique" : anciennete.statut === "proche" ? "attention" : "info",
            title: titre,
            detail,
            occurred_at: compte.verified_at && Number.isFinite(Date.parse(compte.verified_at))
              ? new Date(Date.parse(compte.verified_at)).toISOString()
              : maintenant,
            tab: "development",
          });
        }
      } catch (cause) {
        indisponibles.push({
          source: "jetons fournisseurs",
          code: cause instanceof Error ? cause.name : "ERREUR_LECTURE",
        });
      }
    })());
  }

  if (roleAutorisePermission(role, "platform_admins.manage")) {
    requetes.push((async () => {
      const { data, error } = await admin
        .from("admin_security_events")
        .select("id,admin_email,event_type,occurred_at,ip_hash,user_agent")
        .eq("event_type", "account_locked")
        .order("occurred_at", { ascending: false })
        .limit(100);
      if (error) {
        indisponibles.push({ source: "sécurité des administrateurs", code: error.code });
        return;
      }
      for (const evenement of data ?? []) {
        if (evenement.admin_email === email) continue;
        const empreinteIp = typeof evenement.ip_hash === "string"
          ? ` · IP empreinte ${evenement.ip_hash.slice(0, 12)}`
          : "";
        const agent = typeof evenement.user_agent === "string"
          ? evenement.user_agent.replace(/\s+/g, " ").trim().slice(0, 100)
          : "";
        alertes.push({
          key: `security-lock:${evenement.id}`,
          category: "security",
          severite: "critique",
          title: "Compte administrateur verrouillé",
          detail: `${evenement.admin_email} · 3 codes incorrects${empreinteIp}${agent ? ` · ${agent}` : ""}`,
          occurred_at: evenement.occurred_at,
          tab: "registre",
        });
      }
    })());

    // Administrateurs inscrits au registre sans compte de connexion (Auth) :
    // sans compte Auth, la demande de lien ne peut pas aboutir. Une seule
    // lecture paginee des comptes Auth, pas un appel par ligne du registre.
    requetes.push((async () => {
      let emailsAuth: Set<string>;
      try {
        emailsAuth = await emailsAvecCompteAuth(admin);
      } catch (cause) {
        indisponibles.push({
          source: "accès des administrateurs",
          code: cause instanceof Error ? cause.name : "ERREUR_LECTURE",
        });
        return;
      }
      const { data: admins, error } = await admin
        .from("platform_admins")
        .select("email,created_at")
        .order("created_at", { ascending: false })
        .limit(1_000);
      if (error) {
        indisponibles.push({ source: "accès des administrateurs", code: error.code });
        return;
      }
      for (const adminRegistre of admins ?? []) {
        const adresse = typeof adminRegistre.email === "string"
          ? adminRegistre.email.trim().toLowerCase()
          : "";
        if (!adresse || emailsAuth.has(adresse)) continue;
        const inscritLe = typeof adminRegistre.created_at === "string"
          ? adminRegistre.created_at
          : "inconnu";
        alertes.push({
          key: `admin-no-auth:${adresse}:${inscritLe}`,
          category: "security",
          severite: "attention",
          title: "Administrateur sans accès de connexion",
          detail: `${adresse} · inscrit au registre sans compte de connexion : demandez-lui de redemander un lien depuis /connexion, ou préparez le compte dans Authentication`,
          occurred_at: inscritLe === "inconnu" ? maintenant : inscritLe,
          tab: "registre",
        });
      }
    })());
  }

  await Promise.all(requetes);
  // Une meme source peut echouer plusieurs fois dans la meme requete (un
  // jeton GitHub absent par compte, par exemple). L'ecran ne doit pas repeter
  // « pull requests GitHub, pull requests GitHub » ; le comptage du 503 global
  // compare lui aussi des sources distinctes au nombre de sources interrogees.
  const sourcesIndisponibles = [...new Set(indisponibles.map((entree) => entree.source))];
  if (sourcesIndisponibles.length) {
    console.error("[mgs-notifications] Source d’alertes indisponible.", sourcesIndisponibles);
  }

  return {
    alertes: alertes.sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at)),
    indisponibles: sourcesIndisponibles,
    sources: requetes.length,
  };
}

function erreurNonConfiguree() {
  return NextResponse.json(
    {
      code: "NOTIFICATIONS_NON_CONFIGUREES",
      error: "Le centre de notifications nécessite la migration 202610180007, qui n’a pas été appliquée.",
    },
    { status: 503 },
  );
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  const { alertes, indisponibles, sources } = await lireAlertes(authorization.role, authorization.email);
  // Le 503 est reserve a une cloche reellement vide : si une seule alerte a pu
  // etre lue, l'ecran doit l'afficher et nommer les sources muettes a cote,
  // plutot que remplacer une liste partielle par une erreur globale.
  if (sources > 0 && alertes.length === 0 && indisponibles.length === sources) {
    return NextResponse.json({ error: "Les alertes ne peuvent pas être chargées." }, { status: 503 });
  }

  const admin = getAdminClient();
  const { data: preferencesLues, error: erreurPreferences } = await admin
    .from("admin_notification_preferences")
    .select("support_enabled,billing_enabled,development_enabled")
    .eq("admin_email", authorization.email)
    .maybeSingle();
  if (erreurPreferences) {
    if (migrationAbsente(erreurPreferences.code)) return erreurNonConfiguree();
    console.error("[mgs-notifications] Préférences illisibles.", { code: erreurPreferences.code });
    return NextResponse.json({ error: "Les préférences de notifications sont momentanément indisponibles." }, { status: 503 });
  }
  const preferences: Preferences = {
    support: preferencesLues?.support_enabled ?? true,
    billing: preferencesLues?.billing_enabled ?? true,
    development: preferencesLues?.development_enabled ?? true,
  };
  const alertesVisibles = alertes.filter((alerte) =>
    alerte.category === "security" || preferences[alerte.category]);
  const cles = alertesVisibles.map((alerte) => alerte.key);
  let lus: { notification_key: string; read_at: string }[] = [];
  if (cles.length) {
    const { data, error } = await admin
      .from("admin_notification_state")
      .select("notification_key,read_at")
      .eq("admin_email", authorization.email)
      .in("notification_key", cles);
    if (error) {
      if (migrationAbsente(error.code)) return erreurNonConfiguree();
      console.error("[mgs-notifications] Etat de lecture indisponible.", { code: error.code });
      return NextResponse.json({ error: "L’état des notifications est momentanément indisponible." }, { status: 503 });
    }
    lus = data ?? [];
  } else {
    const { error } = await admin
      .from("admin_notification_state")
      .select("notification_key")
      .eq("admin_email", authorization.email)
      .limit(1);
    if (error) {
      if (migrationAbsente(error.code)) return erreurNonConfiguree();
      console.error("[mgs-notifications] Etat de lecture indisponible.", { code: error.code });
      return NextResponse.json({ error: "L’état des notifications est momentanément indisponible." }, { status: 503 });
    }
  }

  const etatsLus = new Map(lus.map((ligne) => [ligne.notification_key, ligne.read_at]));
  const notifications = alertesVisibles.map((alerte) => ({
    ...alerte,
    read_at: etatsLus.get(alerte.key) ?? null,
  }));
  return NextResponse.json({
    notifications,
    unread_count: notifications.filter((notification) => !notification.read_at).length,
    preferences,
    sources_indisponibles: indisponibles,
    generated_at: new Date().toISOString(),
  });
}

export async function PATCH(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;
  // Marquer lu ou ajuster les preferences de la cloche est un geste courant
  // (comme renommer un site) : un clic, sans code personnel.

  const payload = modificationSchema.safeParse(await request.json().catch(() => null));
  if (!payload.success) {
    return NextResponse.json({ error: "La demande de lecture des notifications est invalide." }, { status: 400 });
  }
  if ("preferences" in payload.data) {
    const preferences = payload.data.preferences;
    const { error } = await getAdminClient()
      .from("admin_notification_preferences")
      .upsert({
        admin_email: authorization.email,
        support_enabled: preferences.support,
        billing_enabled: preferences.billing,
        development_enabled: preferences.development,
        updated_at: new Date().toISOString(),
      }, { onConflict: "admin_email" });
    if (error) {
      if (migrationAbsente(error.code)) return erreurNonConfiguree();
      console.error("[mgs-notifications] Préférences non enregistrées.", { code: error.code });
      return NextResponse.json({ error: "Les préférences n’ont pas pu être enregistrées." }, { status: 503 });
    }
    return NextResponse.json({ ok: true, preferences });
  }

  const { alertes, indisponibles } = await lireAlertes(authorization.role, authorization.email);
  const alertesParCle = new Map(alertes.map((alerte) => [alerte.key, alerte]));
  const cles = "all" in payload.data
    ? alertes.map((alerte) => alerte.key)
    : payload.data.keys;
  if (cles.some((cle) => !alertesParCle.has(cle))) {
    // Une cle absente parce que sa source ne repond pas n'est pas une alerte
    // disparue : la marquer lue plus tard reste possible.
    return indisponibles.length
      ? NextResponse.json({ error: "Une source d’alertes ne répond pas : réessayez dans un instant." }, { status: 503 })
      : NextResponse.json({ error: "Une ou plusieurs notifications ne sont plus disponibles." }, { status: 409 });
  }
  if (!cles.length) return NextResponse.json({ ok: true, read_at: null });

  const readAt = new Date().toISOString();
  const { error } = await getAdminClient()
    .from("admin_notification_state")
    .upsert(
      cles.map((notification_key) => ({
        admin_email: authorization.email,
        notification_key,
        read_at: readAt,
      })),
      { onConflict: "admin_email,notification_key" },
    );
  if (error) {
    if (migrationAbsente(error.code)) return erreurNonConfiguree();
    console.error("[mgs-notifications] Mise à jour de lecture impossible.", { code: error.code });
    return NextResponse.json({ error: "Les notifications n’ont pas pu être marquées comme lues." }, { status: 503 });
  }
  return NextResponse.json({ ok: true, read_at: readAt });
}
