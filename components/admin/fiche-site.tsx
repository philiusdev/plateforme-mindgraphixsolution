"use client";

import { useEffect, useState } from "react";

import { Badge, Drawer, EtatVide, Squelette, Spinner } from "@/components/ui";
import { urlHttpExterne } from "@/lib/http-url";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import type { NiveauAdministration } from "@/lib/niveaux-administration";

import { compter, displayDate, nombre } from "./affichage";
import type { Site, Tab } from "./contrat";
import type { DemandeConfirmation } from "./etats";
import { EditeurCode } from "./editeur-code";
import { JournauxDeploiement, type CibleLogs } from "./panneau-developpement";
import {
  dateDeploiement,
  dateIso,
  latence,
  libelleSupabase,
  statutLisible,
  tonDeploiement,
  tonSupabase,
  type Integrations,
} from "./integrations";
import styles from "./fiche-site.module.css";

type Section = "overview" | "health" | "domain" | "billing" | "tickets" | "technical" | "development";
type DonneesFiche = {
  site: {
    id: string;
    name: string;
    archived_at: string | null;
    public_access_disabled: boolean;
    suspended_at: string | null;
    suspension_reason: string | null;
    suspension_method: string | null;
    suspension_verified_at: string | null;
    suspension_verification_detail?: { url?: string | null; status?: number | null; blocked?: boolean; message?: string } | null;
    suspension_vercel_paused: boolean;
    tenant: { name: string; slug: string; status: string } | null;
    url: string | null;
    domain: string | null;
    expiration_tracked: boolean;
    site_type: string;
    template_version: string;
    health: { reachable: boolean | null; probed_at: string | null; last_seen_at: string | null };
    development: {
      github_repository: string | null;
      vercel_project_id: string | null;
      deployment_status: string | null;
      deployment_id: string | null;
      deployment_updated_at: string | null;
    } | null;
  };
  permissions: {
    support: boolean;
    billing: boolean;
    security: boolean;
    development: boolean;
    development_edit: boolean;
    production_deploy: boolean;
  };
  tickets: { id: string; subject: string; status: string; priority: string; assigned_to: string | null; created_at: string }[] | null;
  invoices: {
    id: string; number: string; status: string; amount: string; issued_at: string;
    due_at: string | null; paid_at: string | null;
  }[] | null;
  credentials: { created_at: string; rotated_at: string | null; revoked_at: string | null }[] | null;
};

const SECTIONS: { id: Section; label: string }[] = [
  { id: "overview", label: "Aperçu" },
  { id: "health", label: "Santé" },
  { id: "domain", label: "Domaine" },
  { id: "billing", label: "Facturation" },
  { id: "tickets", label: "Tickets" },
  { id: "technical", label: "Connexion technique" },
  { id: "development", label: "Développement" },
];

const ONGLETS: Partial<Record<Section, Tab>> = {
  billing: "billing",
  tickets: "support",
};

function etatSante(value: boolean | null): string {
  if (value === true) return "Joignable au dernier contrôle";
  if (value === false) return "Injoignable au dernier contrôle";
  return "État de disponibilité inconnu";
}

function StatutTicket({ value }: { value: string }) {
  const labels: Record<string, string> = { ouvert: "Ouvert", en_cours: "En cours", resolu: "Résolu" };
  return <span className="badge">{labels[value] ?? value}</span>;
}

export function FicheSite({
  site,
  onClose,
  onNavigate,
  role,
  confirmer,
  onRenouvelerCles,
  onChangerArchive,
  onSuspendreSite,
  onReactiverSuspensionSite,
  onSupprimerSite,
  onSupprimerEspace,
}: {
  site: Site | null;
  onClose: () => void;
  onNavigate: (tab: Tab) => void;
  role: NiveauAdministration;
  confirmer: (demande: DemandeConfirmation) => void;
  onRenouvelerCles: (site: Site) => Promise<boolean>;
  onChangerArchive: (site: Site, action: "archiver" | "restaurer") => Promise<boolean>;
  onSuspendreSite: (site: Site, raison: string) => Promise<boolean>;
  onReactiverSuspensionSite: (site: Site) => Promise<boolean>;
  onSupprimerSite: (site: Site, confirmation: string) => Promise<boolean>;
  onSupprimerEspace: (site: Site, confirmation: string) => Promise<boolean>;
}) {
  const [section, setSection] = useState<Section>("overview");
  const [donnees, setDonnees] = useState<DonneesFiche | null>(null);
  const [chargement, setChargement] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [tentative, setTentative] = useState(0);
  const [editeurOuvert, setEditeurOuvert] = useState(false);
  const [donneesIntegrations, setDonneesIntegrations] = useState<{
    siteId: string;
    valeur: Integrations;
  } | null>(null);
  const [cibleLogs, setCibleLogs] = useState<CibleLogs | null>(null);
  const [chargementIntegrations, setChargementIntegrations] = useState(false);
  const [erreurIntegrations, setErreurIntegrations] = useState<string | null>(null);
  const [tentativeIntegrations, setTentativeIntegrations] = useState(0);

  useEffect(() => {
    if (!site) return;
    const siteId = site.id;
    const controller = new AbortController();
    async function charger() {
      setChargement(true);
      setErreur(null);
      setDonnees(null);
      try {
        const response = await fetch(`/api/admin/sites/${encodeURIComponent(siteId)}/overview`, {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = await response.json().catch(() => null) as DonneesFiche | { error?: string } | null;
        if (!response.ok || !payload || !("site" in payload)) {
          throw new Error(payload && "error" in payload ? payload.error : "La fiche du site est indisponible.");
        }
        setDonnees(payload);
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setErreur(cause instanceof Error ? cause.message : "La fiche du site est indisponible.");
      } finally {
        if (!controller.signal.aborted) setChargement(false);
      }
    }
    void charger();
    return () => controller.abort();
  }, [site, tentative]);

  /*
   * Les integrations vivent sur leur propre route et ne sont lues qu'a
   * l'ouverture de la section Developpement : la fiche s'affiche vite, et
   * GitHub, Vercel et Supabase ne sont interroges que si l'operateur les
   * regarde. Le bouton Actualiser relance cette lecture sans recharger la
   * fiche entiere.
   */
  useEffect(() => {
    if (!site || section !== "development" || !donnees?.permissions.development) return;
    const siteId = site.id;
    const controller = new AbortController();

    async function chargerIntegrations() {
      setChargementIntegrations(true);
      setErreurIntegrations(null);
      try {
        const response = await fetch(
          `/api/admin/sites/integrations?site_id=${encodeURIComponent(siteId)}`,
          { credentials: "same-origin", cache: "no-store", signal: controller.signal },
        );
        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(
            payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
              ? payload.error
              : "Les intégrations de ce site sont indisponibles.",
          );
        }
        setDonneesIntegrations({ siteId, valeur: payload as Integrations });
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setErreurIntegrations(
          cause instanceof Error ? cause.message : "Les intégrations de ce site sont indisponibles.",
        );
      } finally {
        if (!controller.signal.aborted) setChargementIntegrations(false);
      }
    }

    void chargerIntegrations();
    return () => controller.abort();
  }, [site, section, donnees?.permissions.development, tentativeIntegrations]);

  const detail = donnees?.site;
  const permissions = donnees?.permissions;
  const integrationsDuSite =
    donneesIntegrations && donneesIntegrations.siteId === site?.id ? donneesIntegrations.valeur : null;
  const urlSite = urlHttpExterne(detail?.url);
  const statutSite = detail?.suspended_at
    ? `Site suspendu${detail.suspension_verified_at ? " et vérifié" : " (vérification à confirmer)"} · ${detail.suspension_method === "pause" ? "pause Vercel" : detail.suspension_method === "fallback_env" ? "secours SITE_SUSPENDED" : "méthode inconnue"}`
    : detail?.archived_at
      ? detail.public_access_disabled
        ? "Protection Vercel enregistrée · URL publique à vérifier"
        : detail.url || detail.development?.vercel_project_id
          ? "Ancienne archive · accès public à vérifier"
          : "Désactivé · aucun déploiement public relié"
      : detail?.tenant?.status === "suspended"
        ? "Espace client suspendu · protection de l’URL publique à vérifier"
        : detail?.tenant?.status === "active"
          ? "Actif"
          : "État de l’espace client inconnu · accès public à vérifier";
  const statutVisuel = detail?.suspended_at
    ? "Suspendu"
    : detail?.archived_at
      ? "Archivé"
      : detail?.tenant?.status === "suspended"
        ? "Espace suspendu"
        : detail?.tenant?.status !== "active"
          ? "État inconnu"
          : detail.health.reachable === false
            ? "Injoignable"
            : detail.health.reachable === true
              ? "En ligne"
              : "Actif";
  const tonStatutVisuel = detail?.suspended_at
    ? "orange"
    : detail?.archived_at
      ? "neutre"
      : detail?.tenant?.status === "suspended"
        ? "orange"
        : detail?.tenant?.status !== "active"
          ? "neutre"
          : detail.health.reachable === false
            ? "rouge"
            : detail.health.reachable === true
              ? "vert"
              : "neutre";
  const depotGitHub = integrationsDuSite?.github.repository ?? null;
  const derniersDeploiements = integrationsDuSite?.vercel.deployments?.slice(0, 3) ?? [];
  const dernierDeploiementVercel = derniersDeploiements[0] ?? null;
  const supabase = integrationsDuSite?.supabase ?? null;

  return (
    <>
    <Drawer
      open={Boolean(site) && !editeurOuvert}
      title={site ? `Fiche du site · ${site.name}` : "Fiche du site"}
      description={site?.tenant?.name ?? "Espace client"}
      onClose={onClose}>
      <div className={styles.contenu}>
        <nav className={styles.navigation} aria-label="Sections de la fiche du site">
          {SECTIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={section === item.id ? "page" : undefined}
              onClick={() => setSection(item.id)}>
              {item.label}
            </button>
          ))}
        </nav>

        {chargement && <Squelette lignes={3} />}
        {erreur && (
          <div>
            <p className="notice error" role="alert">{erreur}</p>
            <button className={styles.action} type="button" onClick={() => setTentative((value) => value + 1)}>
              Réessayer
            </button>
          </div>
        )}

        {!chargement && !erreur && detail && section === "overview" && (
          <section className={styles.panneau} aria-labelledby="fiche-apercu">
            <h3 id="fiche-apercu">Aperçu du site</h3>
            <div className={styles.heroSite}>
              <span className={styles.monogrammeSite} aria-hidden="true">
                {detail.name.trim().charAt(0).toLocaleUpperCase("fr-FR") || "S"}
              </span>
              <div className={styles.identiteSite}>
                <div className={styles.badgesSite}>
                  <Badge ton={tonStatutVisuel}>
                    {statutVisuel}
                  </Badge>
                  <span className={styles.typeSite}>{detail.site_type}</span>
                </div>
                <strong>{detail.name}</strong>
                <span>{detail.tenant?.name ?? "Espace client inconnu"}</span>
              </div>
              {urlSite && !detail.archived_at && (
                <a className={styles.lienSite} href={urlSite} target="_blank" rel="noreferrer noopener">
                  Visiter le site <span aria-hidden="true">↗</span>
                </a>
              )}
            </div>
            <h4 className={styles.sousTitreSite}>Informations du projet</h4>
            <dl>
              <div><dt>Espace client</dt><dd>{detail.tenant?.name ?? "Espace inconnu"}</dd></div>
              <div>
                <dt>État de l’espace</dt>
                <dd>
                  {detail.tenant?.status === "active"
                    ? "Actif"
                    : detail.tenant?.status === "suspended"
                      ? "Suspendu"
                      : "Inconnu"}
                </dd>
              </div>
              <div><dt>État du site</dt><dd>{statutSite}</dd></div>
              <div><dt>Type de site</dt><dd>{detail.site_type}</dd></div>
              <div><dt>Version du modèle</dt><dd>{detail.template_version || "Non renseignée"}</dd></div>
              <div><dt>Adresse publique</dt><dd>
                {detail.archived_at
                  ? detail.url
                    ? <>{urlSite ? <a href={urlSite} target="_blank" rel="noreferrer noopener">Vérifier l’URL publique</a> : detail.url} · {detail.public_access_disabled ? "protection Vercel enregistrée, accès à vérifier" : "accès public à vérifier"}</>
                    : "Non renseignée"
                  : urlSite ? <a href={urlSite} target="_blank" rel="noreferrer noopener">{detail.url}</a> : detail.url ?? "Non renseignée"}
              </dd></div>
              <div><dt>Santé mesurée</dt><dd>{detail.archived_at ? "Sonde non actualisée pendant l’archivage" : etatSante(detail.health.reachable)}</dd></div>
              <div><dt>Dernière activité</dt><dd>{displayDate(detail.health.last_seen_at)}</dd></div>
            </dl>
            {permissions?.development && detail.development?.github_repository && (
              <section className={styles.panneauActions} aria-labelledby="fiche-acces-developpement">
                <h4 id="fiche-acces-developpement">Code et développement</h4>
                <p>Consultez les fichiers du dépôt et travaillez sur une branche de développement, sans modifier directement la production.</p>
                <button
                  className={styles.action}
                  type="button"
                  onClick={() => setEditeurOuvert(true)}>
                  Ouvrir l’éditeur de code
                </button>
              </section>
            )}
            <section className={styles.panneauActions} aria-labelledby="fiche-actions-site">
              <h4 id="fiche-actions-site">Suspendre, archiver ou supprimer</h4>
              <p>
                La suspension met le projet Vercel en pause pour bloquer toutes les URL publiques (domaine personnalisé, <code>.vercel.app</code>, previews). Le blocage est vérifié avant d’être enregistré. L’archivage bloque les appels à la plateforme et applique la protection Vercel ; il ne supprime pas les ressources.
              </p>
              {detail.suspended_at && (
                <p className="muted">
                  Suspendu le {displayDate(detail.suspended_at)}
                  {detail.suspension_verified_at ? ` · vérifié le ${displayDate(detail.suspension_verified_at)}` : ""}
                  {detail.suspension_reason ? ` · raison : ${detail.suspension_reason}` : ""}
                  {typeof detail.suspension_verification_detail?.status === "number" ? ` · HTTP ${detail.suspension_verification_detail.status}` : ""}
                </p>
              )}
              <div className={styles.actionsSite}>
                {detail.suspended_at ? (
                  <button
                    className={styles.action}
                    type="button"
                    onClick={() => {
                      if (!site) return;
                      confirmer({
                        titre: `Réactiver « ${site.name} » ?`,
                        description: "Le projet Vercel sera réactivé (sortie de pause). Vérifiez ensuite que le site est de nouveau accessible.",
                        libelleConfirmer: "Réactiver",
                        action: async () => {
                          if (await onReactiverSuspensionSite(site)) {
                            setTentative((value) => value + 1);
                          }
                        },
                      });
                    }}>
                    Réactiver
                  </button>
                ) : (
                  <button
                    className={styles.action}
                    type="button"
                    disabled={!detail.development?.vercel_project_id || !detail.url}
                    onClick={() => {
                      if (!site) return;
                      const raison = window.prompt("Raison de la suspension (optionnel) :", "") ?? "";
                      confirmer({
                        titre: `Suspendre « ${site.name} » ?`,
                        description:
                          "Le projet Vercel sera mis en pause. Toutes les URL publiques doivent renvoyer une erreur (503/401/403). La suspension ne sera enregistrée que si la vérification HTTP réussit. En cas d’échec, rien ne sera modifié en base.",
                        libelleConfirmer: "Suspendre et vérifier",
                        ton: "rouge",
                        action: async () => {
                          if (await onSuspendreSite(site, raison)) {
                            setTentative((value) => value + 1);
                          }
                        },
                      });
                    }}>
                    Suspendre
                  </button>
                )}
              </div>
              {!detail.development?.vercel_project_id && !detail.suspended_at && (
                <small className="muted">Reliez un projet Vercel et configurez une URL publique pour activer la suspension réelle. Secours : ajoutez <code>SITE_SUSPENDED=true</code> côté site client avec le middleware fourni, puis redéployez.</small>
              )}
              <div className={styles.actionsSite}>
                <button
                  className={styles.action}
                  type="button"
                  onClick={() => {
                    if (!site) return;
                    const action = detail.archived_at ? "restaurer" : "archiver";
                    confirmer({
                      titre: action === "archiver" ? `Archiver « ${site.name} » ?` : `Réactiver « ${site.name} » ?`,
                      description: action === "archiver"
                        ? site.url && !detail.development?.vercel_project_id
                          ? "Aucun projet Vercel n’est relié à cette adresse publique. La demande sera refusée pour éviter de présenter le site comme suspendu alors qu’il peut rester accessible."
                          : detail.development?.vercel_project_id
                            ? "Les appels aux API de la plateforme seront refusés et la protection Vercel sera appliquée au projet relié. Vérifiez ensuite l’URL publique dans une fenêtre privée."
                            : "Les appels aux API de la plateforme seront refusés. Aucun projet ou domaine public n’est relié ; les données et le dépôt restent conservés."
                        : detail.public_access_disabled
                          ? "Le site sortira des archives et la protection Vercel précédente sera rétablie. Vérifiez ensuite l’URL publique."
                          : "Le site sortira des archives et les appels à la plateforme seront rétablis. Vérifiez la configuration publique du domaine.",
                      libelleConfirmer: action === "archiver" ? "Archiver le site" : "Réactiver le site",
                      action: async () => {
                        if (await onChangerArchive(site, action)) onClose();
                      },
                    });
                  }}>
                  {detail.archived_at ? "Réactiver le site" : "Archiver le site"}
                </button>
                {role === "owner" && detail.archived_at && (
                  <button
                    className={styles.action}
                    type="button"
                    onClick={() => {
                      if (!site) return;
                      confirmer({
                        titre: `Supprimer définitivement « ${site.name} » ?`,
                        description:
                          "Ce site, ses tickets et ses autres données de plateforme seront supprimés. Son dépôt GitHub et son projet Vercel seront aussi supprimés s’ils ne sont pas partagés avec un autre site. L’espace client et ses autres projets resteront.",
                        libelleConfirmer: "Supprimer le site définitivement",
                        ton: "rouge",
                        saisieRequise: {
                          libelle: `Saisissez le nom exact du site : ${site.name}`,
                          valeur: site.name,
                        },
                        action: async () => {
                          if (await onSupprimerSite(site, site.name)) onClose();
                        },
                      });
                    }}>
                    Supprimer le site définitivement
                  </button>
                )}
                {role === "owner" && (
                  <button
                    className={styles.action}
                    type="button"
                    disabled={!detail.archived_at || !detail.tenant?.slug}
                    onClick={() => {
                      if (!site || !detail.tenant?.slug) return;
                      const slug = detail.tenant.slug;
                      confirmer({
                        titre: `Supprimer définitivement « ${detail.tenant?.name ?? site.name} » et tous ses sites ?`,
                        description:
                          "Cette action supprime l’espace client, tous ses sites archivés et leurs données de plateforme. Les dépôts GitHub et projets Vercel sont supprimés sauf s’ils sont partagés avec un autre espace client ; dans ce cas, l’opération est refusée. Les bases propres aux applications clientes ne sont pas effacées automatiquement ; les comptes d’authentification partagés et le journal d’audit sont conservés. Archivez d’abord tous les sites du client.",
                        libelleConfirmer: "Supprimer le client définitivement",
                        ton: "rouge",
                        saisieRequise: {
                          libelle: `Saisissez l’identifiant technique du client : ${slug}`,
                          valeur: slug,
                        },
                        action: async () => {
                          if (await onSupprimerEspace(site, slug)) onClose();
                        },
                      });
                    }}>
                    Supprimer le client définitivement
                  </button>
                )}
              </div>
              {!detail.archived_at && role === "owner" && (
                <small className="muted">Archivez ce site avant sa suppression définitive. Les autres projets du client ne seront pas supprimés.</small>
              )}
              {!detail.archived_at && detail.url && !detail.development?.vercel_project_id && (
                <small className="muted">Reliez d’abord le projet Vercel pour sécuriser l’accès public avant l’archivage.</small>
              )}
            </section>
          </section>
        )}

        {!chargement && !erreur && detail && section === "health" && (
          <section className={styles.panneau} aria-labelledby="fiche-sante">
            <h3 id="fiche-sante">Santé et disponibilité</h3>
            <p>{detail.archived_at ? statutSite : etatSante(detail.health.reachable)}</p>
            <dl>
              <div><dt>Dernier contrôle de disponibilité</dt><dd>{detail.archived_at ? "Non actualisé pendant l’archivage" : displayDate(detail.health.probed_at)}</dd></div>
              <div><dt>Dernière activité du site</dt><dd>{displayDate(detail.health.last_seen_at)}</dd></div>
            </dl>
            <p className="muted">L’historique des sondes n’est pas conservé dans la fiche actuelle.</p>
          </section>
        )}

        {!chargement && !erreur && detail && section === "domain" && (
          <section className={styles.panneau} aria-labelledby="fiche-domaine">
            <h3 id="fiche-domaine">Domaine</h3>
            <p>
              {detail.domain ??
                (detail.url
                  ? "L’adresse publique ne permet pas d’identifier un domaine."
                  : "Aucun domaine configuré")}
            </p>
            <p className="muted">
              {detail.expiration_tracked
                ? "Une date d’expiration de domaine est suivie."
                : "La date d’expiration du domaine n’est pas suivie par la plateforme."}
            </p>
          </section>
        )}

        {!chargement && !erreur && section === "billing" && (
          !permissions?.billing ? (
            <p className="notice warning">Les données de facturation ne sont pas accessibles avec votre rôle.</p>
          ) : donnees?.invoices?.length ? (
            <section className={styles.panneau} aria-labelledby="fiche-facturation">
              <h3 id="fiche-facturation">Factures de l’espace client</h3>
              <p className="muted">Les factures sont rattachées à l’espace client, pas à un site unique.</p>
              <ul className={styles.liste}>
                {donnees.invoices.map((invoice) => (
                  <li key={invoice.id}>
                    <strong>{invoice.number}</strong>
                    <span>{invoice.amount} · {invoice.status}</span>
                    <small>Émise le {displayDate(invoice.issued_at)} · Échéance {displayDate(invoice.due_at)}</small>
                  </li>
                ))}
              </ul>
            </section>
          ) : <EtatVide titre="Aucune facture trouvée pour l’espace client." />
        )}

        {!chargement && !erreur && section === "tickets" && (
          !permissions?.support ? (
            <p className="notice warning">Les tickets ne sont pas accessibles avec votre rôle.</p>
          ) : donnees?.tickets?.length ? (
            <section className={styles.panneau} aria-labelledby="fiche-tickets">
              <h3 id="fiche-tickets">Tickets associés à ce site</h3>
              <ul className={styles.liste}>
                {donnees.tickets.map((ticket) => (
                  <li key={ticket.id}>
                    <strong>{ticket.subject}</strong>
                    <StatutTicket value={ticket.status} />
                    <small>{ticket.priority} · {ticket.assigned_to ?? "Non attribué"} · {displayDate(ticket.created_at)}</small>
                  </li>
                ))}
              </ul>
            </section>
          ) : <EtatVide titre="Aucun ticket enregistré pour ce site." />
        )}

        {!chargement && !erreur && detail && section === "technical" && (
          !permissions?.security ? (
            <p className="notice warning">Les informations techniques ne sont pas accessibles avec votre rôle.</p>
          ) : (
            <section className={styles.panneau} aria-labelledby="fiche-technique">
              <h3 id="fiche-technique">Connexion technique</h3>
              <p>Les secrets et identifiants ne sont jamais affichés dans cette fiche.</p>
              {roleAutorisePermission(role, "secrets.manage") && site && (
                <button
                  className={styles.action}
                  type="button"
                  onClick={() => confirmer({
                    titre: `Renouveler les identifiants de « ${site.name} » ?`,
                    description: `Les identifiants techniques de « ${site.name} » seront remplacés et les anciennes clés révoquées immédiatement. Vous devrez mettre à jour ce site avec les nouveaux identifiants affichés une seule fois.`,
                    libelleConfirmer: "Révoquer et renouveler les identifiants",
                    ton: "rouge",
                    action: async () => {
                      const succes = await onRenouvelerCles(site);
                      if (succes) onClose();
                    },
                  })}>
                  Renouveler les identifiants
                </button>
              )}
              {donnees?.credentials?.length ? (
                <ul className={styles.liste}>
                  {donnees.credentials.map((credential, index) => (
                    <li key={`${credential.created_at}-${index}`}>
                      <strong>{credential.revoked_at ? "Révoqué" : "Actif"}</strong>
                      <small>Créé le {displayDate(credential.created_at)}</small>
                      {credential.rotated_at && <small>Renouvelé le {displayDate(credential.rotated_at)}</small>}
                    </li>
                  ))}
                </ul>
              ) : <EtatVide titre="Aucun identifiant technique enregistré." />}

            </section>
          )
        )}

        {!chargement && !erreur && detail && section === "development" && (
          !permissions?.development ? (
            <p className="notice warning">Les intégrations et déploiements ne sont pas accessibles avec votre rôle.</p>
          ) : (
            <section className={styles.panneau} aria-labelledby="fiche-developpement">
              <div className={styles.enteteDeveloppement}>
                <div>
                  <h3 id="fiche-developpement">Développement</h3>
                  <p className="muted">
                    Dépôt, déploiements et données du projet partagé, lus à l’ouverture de cette section.
                  </p>
                </div>
                <button
                  className={styles.action}
                  type="button"
                  aria-busy={chargementIntegrations || undefined}
                  onClick={() => setTentativeIntegrations((valeur) => valeur + 1)}
                  disabled={chargementIntegrations}>
                  {chargementIntegrations ? <Spinner taille={14} libelle="Lecture des intégrations" /> : null}
                  {chargementIntegrations ? "Lecture…" : "Actualiser"}
                </button>
              </div>

              {detail.development ? (
                <dl>
                  <div><dt>Dépôt GitHub</dt><dd>{detail.development.github_repository ?? "Non configuré"}</dd></div>
                  <div><dt>Projet Vercel</dt><dd>{detail.development.vercel_project_id ? "Configuré" : "Non configuré"}</dd></div>
                  <div><dt>Dernier état reçu</dt><dd>{detail.development.deployment_status ?? "Aucun état reçu"}</dd></div>
                  <div><dt>Dernière mise à jour</dt><dd>{displayDate(detail.development.deployment_updated_at)}</dd></div>
                </dl>
              ) : (
                <p className="notice warning">Les informations d’intégration sont indisponibles.</p>
              )}

              {chargementIntegrations && !integrationsDuSite ? <Squelette lignes={3} /> : null}
              {erreurIntegrations ? (
                <div className="notice error" role="alert">
                  <p>{erreurIntegrations}</p>
                  {integrationsDuSite ? <p>Les dernières données chargées pour ce site restent affichées.</p> : null}
                  <button
                    className="ui-bouton-fantome"
                    type="button"
                    disabled={chargementIntegrations}
                    onClick={() => setTentativeIntegrations((valeur) => valeur + 1)}>
                    Réessayer les intégrations
                  </button>
                </div>
              ) : null}

              {integrationsDuSite ? (
                <div className={styles.integrations}>
                  <article className={styles.integration}>
                    <header className={styles.integrationEntete}>
                      <h4>GitHub</h4>
                      <Badge ton={depotGitHub ? "vert" : integrationsDuSite.github.error ? "rouge" : "neutre"}>
                        {depotGitHub ? "Connecté" : integrationsDuSite.github.error ? "Indisponible" : "Non configuré"}
                      </Badge>
                    </header>
                    {depotGitHub ? (
                      <>
                        <strong className={styles.lienIntegration}>
                          {depotGitHub.name}
                        </strong>
                        <p className={styles.detailIntegration}>
                          Branche par défaut <strong>{depotGitHub.default_branch ?? "inconnue"}</strong> ·{" "}
                          {compter(depotGitHub.branches.length, "branche", "branches")} ·{" "}
                          {compter(depotGitHub.pull_requests.length, "pull request", "pull requests")}
                        </p>
                        {depotGitHub.commits[0] ? (
                          <p className={styles.detailIntegration}>
                            <strong>
                              {depotGitHub.commits[0].sha}
                            </strong>{" "}
                            {depotGitHub.commits[0].message}
                            <small>{dateIso(depotGitHub.commits[0].committed_at)}</small>
                          </p>
                        ) : (
                          <p className="muted">Aucun commit récent lisible.</p>
                        )}
                      </>
                    ) : (
                      <p className="muted">
                        {integrationsDuSite.github.error ?? "Aucun dépôt GitHub n’est associé à ce site."}
                      </p>
                    )}
                  </article>

                  <article className={styles.integration}>
                    <header className={styles.integrationEntete}>
                      <h4>Vercel</h4>
                      <Badge
                        ton={
                          dernierDeploiementVercel
                            ? tonDeploiement(dernierDeploiementVercel.status)
                            : integrationsDuSite.vercel.error
                              ? "rouge"
                              : "neutre"
                        }>
                        {dernierDeploiementVercel
                          ? statutLisible(dernierDeploiementVercel.status)
                          : integrationsDuSite.vercel.error
                            ? "Indisponible"
                            : "Aucun déploiement"}
                      </Badge>
                    </header>
                    {derniersDeploiements.length ? (
                      <>
                      <ul className={styles.integrationListe}>
                        {derniersDeploiements.map((deploiement) => (
                          <li key={deploiement.id}>
                            <strong>
                              {deploiement.branch ?? "branche inconnue"} · {deploiement.commit ?? "commit inconnu"}
                              {deploiement.url && <> · {deploiement.url.replace(/^https?:\/\//, "")}</>}
                            </strong>
                            <small>
                              <Badge ton={tonDeploiement(deploiement.status)}>{statutLisible(deploiement.status)}</Badge>
                              {" · "}
                              {deploiement.target === "production" ? "Production" : deploiement.target ?? "Cible inconnue"}
                              {" · "}
                              {dateDeploiement(deploiement.created_at)}
                            </small>
                            <button
                              type="button"
                              className="ui-bouton-fantome"
                              aria-haspopup="dialog"
                              disabled={!site}
                              onClick={() => {
                                if (site) setCibleLogs({ site, deployment: deploiement });
                              }}>
                              Lire les logs
                            </button>
                          </li>
                        ))}
                      </ul>
                      {cibleLogs && (
                        <JournauxDeploiement
                          cible={cibleLogs}
                          onClose={() => setCibleLogs(null)}
                        />
                      )}
                      </>
                    ) : (
                      <p className="muted">
                        {integrationsDuSite.vercel.error ?? "Aucun déploiement Vercel récent pour ce site."}
                      </p>
                    )}
                  </article>

                  <article className={styles.integration}>
                    <header className={styles.integrationEntete}>
                      <h4>Supabase</h4>
                      <Badge ton={tonSupabase(supabase, null)}>{libelleSupabase(supabase, null)}</Badge>
                    </header>
                    {supabase?.error && supabase.configured ? <p className="muted">{supabase.error}</p> : null}
                    {supabase?.configured ? (
                      <>
                        <p className={styles.detailIntegration}>
                          Projet partagé dans le Centre : {supabase.project?.ref ?? supabase.project?.url ?? "—"}{" "}
                          · latence {latence(supabase.latency_ms)}
                        </p>
                        <dl className={styles.compteursSite}>
                          <div><dt>Tickets</dt><dd>{nombre(supabase.counts?.tickets)}</dd></div>
                          <div><dt>Demandes</dt><dd>{nombre(supabase.counts?.requests)}</dd></div>
                          <div><dt>Prospects</dt><dd>{nombre(supabase.counts?.leads)}</dd></div>
                          <div><dt>Déploiements</dt><dd>{nombre(supabase.counts?.deployments)}</dd></div>
                          <div><dt>Clés actives</dt><dd>{nombre(supabase.counts?.credentials)}</dd></div>
                        </dl>
                      </>
                    ) : (
                      <p className="muted">
                        {supabase?.error ?? "Le projet Supabase partagé n’est pas configuré."}
                      </p>
                    )}
                  </article>
                </div>
              ) : null}

              {detail.development?.github_repository ? (
                <>
                  <p className="muted">
                    L’éditeur permet de parcourir le dépôt, modifier un fichier et pousser un commit sur une branche
                    de développement. La branche principale reste protégée ; la mise en production passe par une
                    pull request, jamais par un clic dans cette console.
                  </p>
                  <button
                    className={styles.action}
                    type="button"
                    onClick={() => setEditeurOuvert(true)}>
                    Ouvrir l’éditeur de code
                  </button>
                </>
              ) : (
                <p className="notice warning">
                  Aucun dépôt GitHub n’est associé à ce site. Créez d’abord le projet depuis la console.
                </p>
              )}
            </section>
          )
        )}

        {detail && ONGLETS[section] && (
          <button
            className={styles.action}
            type="button"
            onClick={() => {
              const tab = ONGLETS[section];
              if (tab) onNavigate(tab);
              onClose();
            }}>
            Ouvrir la section complète
          </button>
        )}
      </div>
    </Drawer>
    {editeurOuvert && site && (
      <EditeurCode
        key={site.id}
        site={{ id: site.id, name: site.name }}
        canEdit={permissions?.development_edit === true}
        canMerge={permissions?.production_deploy === true}
        onClose={() => setEditeurOuvert(false)}
      />
    )}
    </>
  );
}
