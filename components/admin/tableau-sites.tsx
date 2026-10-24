import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { BoutonCopie, ChampRecherche, EtatVide, Pagination, Squelette, TableauDonnees, type ColonneTableau } from "@/components/ui";
import { urlHttpExterne } from "@/lib/http-url";
import type { NiveauAdministration } from "@/lib/niveaux-administration";
import { roleAutorisePermission } from "@/lib/permissions-administration";

import styles from "../admin-dashboard.module.css";
import { badgeExpirationDomaine, displayDate, displayDateSeule, etatSiteBadge } from "./affichage";
import { exporterListeCsv } from "./export-csv";
import {
  bornerRecherche,
  ETATS_SITE,
  prochainTri,
  TAILLES_PAGE,
  type FiltresEspaces,
  type FiltresSites,
  type Page,
  type Site,
  type Tab,
  type Tenant,
} from "./contrat";
import type { DemandeConfirmation } from "./etats";
import { ListeEspaces } from "./liste-espaces";
import { FicheSite } from "./fiche-site";
import { SelecteurSuivi, SuiviDossiers } from "./suivi-dossiers";

export type IdentifiantsRenouveles = { nom: string; key: string; secret: string };

export type ProjetCree = {
  github_repository: string;
  vercel_project: string;
  website_url: string;
};

type EtatIntegrations = {
  site: { id: string; name: string; url: string | null; deployment_status: string | null };
  github: {
    configured: boolean;
    repository_configured: boolean;
    repository: null | {
      name: string;
      url: string;
      default_branch: string | null;
      branches: { name: string; commit: string | null }[];
      commits: { sha: string; message: string; url: string; committed_at: string | null }[];
      pull_requests: { number: number; title: string; url: string; draft: boolean }[];
    };
    error: string | null;
  };
  vercel: {
    configured: boolean;
    project_id: string | null;
    deployments: {
      id: string;
      url: string;
      status: string;
      target: string | null;
      created_at: number | null;
      commit: string | null;
      branch: string | null;
    }[];
    error: string | null;
    history: {
      event_id: string;
      event_type: string;
      deployment_id: string;
      status: string;
      target: string | null;
      created_at: string;
    }[];
    history_error: string | null;
  };
  limitations: { source_editing: false; terminal: false; production_deploy: false; message: string };
};

export type PropsPanneauSites = {
  sites: Site[];
  pagination: Page;
  filtres: FiltresSites;
  onFiltres: (patch: Partial<FiltresSites>) => void;
  espaces: Tenant[];
  paginationEspaces: Page;
  filtresEspaces: FiltresEspaces;
  onFiltresEspaces: (patch: Partial<FiltresEspaces>) => void;
  busy: boolean;
  role: NiveauAdministration;
  chargement: boolean;
  onRenommer: (site: Site, name: string) => Promise<boolean>;
  onAdresse: (site: Site, url: string) => Promise<boolean>;
  onExpirationDomaine: (site: Site, date: string | null) => Promise<boolean>;
  onTypeSite: (site: Site, type: Site["site_type"]) => void;
  onRenouvelerCles: (site: Site) => Promise<IdentifiantsRenouveles | null>;
  onCreerProjet: (site: Site) => Promise<{ projet: ProjetCree; identifiants: IdentifiantsRenouveles } | null>;
  onStatutEspace: (espace: Tenant, statut: string) => void;
  confirmer: (demande: DemandeConfirmation) => void;
  onNavigate: (tab: Tab) => void;
};

export function PanneauSites({
  sites,
  pagination,
  filtres,
  onFiltres,
  espaces,
  paginationEspaces,
  filtresEspaces,
  onFiltresEspaces,
  busy,
  role,
  chargement,
  onRenommer,
  onAdresse,
  onExpirationDomaine,
  onTypeSite,
  onRenouvelerCles,
  onCreerProjet,
  onStatutEspace,
  confirmer,
  onNavigate,
}: PropsPanneauSites) {
  const [identifiantsRenouveles, setIdentifiantsRenouveles] = useState<IdentifiantsRenouveles | null>(null);
  const [projetCree, setProjetCree] = useState<{ site: Site; projet: ProjetCree } | null>(null);
  const [copie, setCopie] = useState<"renouveles" | "projet" | null>(null);
  const [actionEnCours, setActionEnCours] = useState<string | null>(null);
  const [siteIntegrations, setSiteIntegrations] = useState<Site | null>(null);
  const [siteFiche, setSiteFiche] = useState<Site | null>(null);
  const [integrations, setIntegrations] = useState<EtatIntegrations | null>(null);
  const [chargementIntegrations, setChargementIntegrations] = useState(false);
  const [edition, setEdition] = useState<{
    site: Site;
    champ: "nom" | "adresse" | "expiration";
    valeur: string;
  } | null>(null);
  const [sauvegardeEdition, setSauvegardeEdition] = useState(false);
  const [erreurEdition, setErreurEdition] = useState<string | null>(null);

  const dialogueEdition = useRef<HTMLDialogElement>(null);
  const dialogueIntegrations = useRef<HTMLDialogElement>(null);

  const fermerFiche = useCallback(() => setSiteFiche(null), []);

  useEffect(() => {
    if (!siteIntegrations) return;
    const dialog = dialogueIntegrations.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();

    const controller = new AbortController();
    setIntegrations(null);
    setChargementIntegrations(true);

    void fetch(`/api/admin/sites/integrations?site_id=${encodeURIComponent(siteIntegrations.id)}`, {
      cache: "no-store",
      signal: controller.signal,
    }).then(async (response) => {
      const resultat = await response.json().catch(() => null) as EtatIntegrations | { error?: string } | null;
      if (controller.signal.aborted) return;
      if (!resultat || !("github" in resultat) || !("vercel" in resultat)) {
        throw new Error(resultat && "error" in resultat && typeof resultat.error === "string"
          ? resultat.error
          : "La réponse des intégrations est invalide.");
      }
      setIntegrations(resultat);
      if (!response.ok) {
        setIntegrations((previous) => previous ?? resultat);
      }
    }).catch((cause: unknown) => {
      if (controller.signal.aborted || (cause instanceof DOMException && cause.name === "AbortError")) return;
      setIntegrations(null);
    }).finally(() => {
      if (!controller.signal.aborted) setChargementIntegrations(false);
    });

    return () => controller.abort();
  }, [siteIntegrations]);

  useEffect(() => {
    if (!dialogueEdition.current || !edition) {
      if (dialogueEdition.current && !edition) dialogueEdition.current.close();
      return;
    }
    if (!dialogueEdition.current.open) dialogueEdition.current.showModal();
  }, [edition]);

  function fermerEdition() {
    dialogueEdition.current?.close();
    setEdition(null);
    setSauvegardeEdition(false);
    setErreurEdition(null);
  }

  function fermerIntegrations() {
    dialogueIntegrations.current?.close();
    setSiteIntegrations(null);
    setIntegrations(null);
    setChargementIntegrations(false);
  }

  async function enregistrerEdition(evenement: FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    if (!edition || sauvegardeEdition) return;
    setSauvegardeEdition(true);
    setErreurEdition(null);
    try {
      const enregistre = edition.champ === "nom"
        ? await onRenommer(edition.site, edition.valeur.trim())
        : edition.champ === "adresse"
          ? await onAdresse(edition.site, edition.valeur.trim())
          : await onExpirationDomaine(edition.site, edition.valeur || null);
      if (enregistre) fermerEdition();
    } catch (cause) {
      setErreurEdition(cause instanceof Error ? cause.message : "La modification n’a pas été enregistrée.");
    } finally {
      setSauvegardeEdition(false);
    }
  }

  async function copierIdentifiants(origine: "renouveles" | "projet", identifiants: IdentifiantsRenouveles) {
    try {
      await navigator.clipboard.writeText(`MGS_SITE_KEY=${identifiants.key}\nMGS_SITE_SECRET=${identifiants.secret}`);
      setCopie(origine);
    } catch {
      setCopie(null);
    }
  }

  async function renouvelerIdentifiants(site: Site) {
    if (actionEnCours) return;
    setActionEnCours(site.id);
    try {
      setIdentifiantsRenouveles(await onRenouvelerCles(site));
    } finally {
      setActionEnCours(null);
    }
  }

  async function renouvelerDepuisFiche(site: Site): Promise<boolean> {
    if (actionEnCours) return false;
    setActionEnCours(site.id);
    try {
      const identifiants = await onRenouvelerCles(site);
      setIdentifiantsRenouveles(identifiants);
      return identifiants !== null;
    } finally {
      setActionEnCours(null);
    }
  }

  async function creerProjet(site: Site) {
    if (actionEnCours) return;
    setActionEnCours(site.id);
    try {
      const resultat = await onCreerProjet(site);
      if (resultat) {
        setProjetCree({ site, projet: resultat.projet });
        if (resultat.identifiants.key) setIdentifiantsRenouveles(resultat.identifiants);
      }
    } finally {
      setActionEnCours(null);
    }
  }

  function projetPossible(site: Site): boolean {
    return site.deploiement === null && !site.url && site.site_type !== "application";
  }

  const peutModifierSites = roleAutorisePermission(role, "sites.manage");

  const githubOperationnel = Boolean(
    integrations?.github.configured &&
    integrations.github.repository_configured &&
    integrations.github.repository &&
    !integrations.github.error,
  );

  const vercelOperationnel = Boolean(
    integrations?.vercel.configured &&
    integrations.vercel.project_id &&
    !integrations.vercel.error,
  );

  const etatGitHub = !integrations
    ? "Vérification…"
    : !integrations.github.configured
      ? "Non configuré"
      : !integrations.github.repository_configured
        ? "Dépôt non relié"
        : integrations.github.error
          ? "Indisponible"
          : "Connecté";

  const etatVercel = !integrations
    ? "Vérification…"
    : !integrations.vercel.configured
      ? "Non configuré"
      : !integrations.vercel.project_id
        ? "Projet non relié"
        : integrations.vercel.error
          ? "Indisponible"
          : "Connecté";

  const colonnes: ColonneTableau<Site>[] = [
    {
      cle: "boutique",
      titre: "Boutique",
      rendu: (site) => (
        <>
          <strong>{site.name}</strong>
          <small>{site.tenant?.name ?? "Client"} · {site.tenant?.slug ?? ""}</small>
        </>
      ),
      triable: true,
      triActif: filtres.tri === "name",
      sensTri: filtres.sens,
      onTri: () => onFiltres(prochainTri(filtres.tri, filtres.sens, "name", "name")),
    },
    { cle: "etat", titre: "État", rendu: (site) => etatSiteBadge(site) },
    {
      cle: "adresse",
      titre: "Adresse publique",
      rendu: (site) => {
        const urlSite = urlHttpExterne(site.url);
        return site.url ? (
          <>
            {urlSite ? (
              <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <a href={urlSite} target="_blank" rel="noreferrer noopener">
                  {site.url.replace(/^https?:\/\//, "")}
                </a>
                <BoutonCopie texte={urlSite} libelle="Copier" />
              </div>
            ) : <span>{site.url}</span>}
            {site.deploiement ? (
              <small>
                <a href={`https://github.com/${site.deploiement.github_repository}`} target="_blank" rel="noreferrer noopener">
                  Dépôt GitHub
                </a>
                {" · "}
                {site.deploiement.statut === "queued" ? "premier déploiement lancé" : "projet configuré"}
              </small>
            ) : null}
          </>
        ) : (
          <span className="muted">Adresse inconnue</span>
        );
      },
    },
    {
      cle: "expiration_domaine",
      titre: "Domaine",
      rendu: (site) => (
        <>
          {badgeExpirationDomaine(site.domain_expires_at)}
          <small>Échéance : {displayDateSeule(site.domain_expires_at)}</small>
          {peutModifierSites && site.url ? (
            <button
              className="text-button"
              type="button"
              disabled={busy}
              onClick={() => setEdition({
                site,
                champ: "expiration",
                valeur: site.domain_expires_at ?? "",
              })}>
              {site.domain_expires_at ? "Modifier l’échéance" : "Renseigner l’échéance"}
            </button>
          ) : peutModifierSites ? (
            <small>Enregistrez une adresse publique pour suivre son domaine.</small>
          ) : null}
        </>
      ),
    },
    {
      cle: "appel",
      titre: "Dernier appel",
      rendu: (site) => (
        <>
          <span className={site.actif ? "" : "muted"}>{site.actif ? "Actif" : "En attente de visite"}</span>
          <small>Dernier appel {displayDate(site.last_seen_at)}</small>
        </>
      ),
      triable: true,
      triActif: filtres.tri === "last_seen_at",
      sensTri: filtres.sens,
      onTri: () => onFiltres(prochainTri(filtres.tri, filtres.sens, "last_seen_at", "name")),
    },
    { cle: "version", titre: "Version", rendu: (site) => site.template_version },
    {
      cle: "type",
      titre: "Type de site",
      rendu: (site) => (
        <select
          aria-label={`Type du site ${site.name}`}
          value={site.site_type}
          disabled={busy}
          onChange={(event) => onTypeSite(site, event.target.value as Site["site_type"])}
        >
          <option value="boutique">Boutique e-commerce</option>
          <option value="vitrine">Site vitrine</option>
          <option value="application">Application / mobile</option>
          <option value="custom">Plateforme / personnalisé</option>
        </select>
      ),
    },
    {
      cle: "acces",
      titre: "Accès",
      rendu: (site) => (
        <>
          <SelecteurSuivi id={site.id} libelle={`le site ${site.name}`} />
          <div className={styles.actionsCellule}>
            <button className="text-button" type="button" disabled={busy} onClick={() => setSiteFiche(site)}>
              Fiche du site
            </button>
            {projetPossible(site) ? (
              <button
                className="text-button"
                type="button"
                disabled={busy || actionEnCours !== null}
                onClick={() => confirmer({
                  titre: `Créer le projet GitHub/Vercel de « ${site.name} » ?`,
                  description: site.url
                    ? `Le dépôt, le projet Vercel et ses accès seront créés à partir du nom du site. Son adresse publique sera remplacée par celle du projet Vercel, et ses clés techniques seront renouvelées.`
                    : "Le dépôt, le projet Vercel et ses accès seront créés à partir du nom du site, et ses clés techniques seront renouvelées.",
                  libelleConfirmer: "Créer le projet",
                  action: () => creerProjet(site),
                })}
              >
                {actionEnCours === site.id ? "Création du projet…" : "Créer le projet"}
              </button>
            ) : null}
            {site.deploiement ? (
              <button
                className="ui-bouton-fantome"
                type="button"
                disabled={busy}
                onClick={() => setSiteIntegrations(site)}
                aria-label={`Voir les intégrations et déploiements de ${site.name}`}
              >
                Intégrations et déploiements
              </button>
            ) : null}
            <button
              className="text-button"
              type="button"
              disabled={busy}
              onClick={() => setEdition({ site, champ: "nom", valeur: site.name })}
            >
              Renommer
            </button>
            <button
              className="text-button"
              type="button"
              disabled={busy}
              onClick={() => setEdition({ site, champ: "adresse", valeur: site.url ?? "" })}
            >
              Modifier l’adresse
            </button>
            <button
              className="text-button"
              type="button"
              disabled={busy || actionEnCours !== null}
              onClick={() => confirmer({
                titre: `Renouveler les identifiants de « ${site.name} » ?`,
                description: "Les anciennes clés seront révoquées immédiatement. Vous devrez mettre à jour le site avec les nouvelles clés affichées ensuite.",
                libelleConfirmer: "Renouveler les clés",
                ton: "rouge",
                action: () => renouvelerIdentifiants(site),
              })}
            >
              {actionEnCours === site.id ? "Renouvellement…" : "Renouveler les clés"}
            </button>
          </div>
        </>
      ),
    },
  ];

  const filtre = filtres.saisie || filtres.etat;

  /** La page affichee, en CSV : les memes colonnes que le tableau. */
  function exporterCsv() {
    if (!sites.length) return;
    exporterListeCsv(
      `sites-${filtres.etat || "tous"}`,
      ["Nom", "Client", "Adresse", "Échéance du domaine", "Type", "Dernier appel", "Modèle", "Dépôt"],
      sites.map((site) => [
        site.name,
        site.tenant?.name ?? "",
        site.url ?? "",
        site.domain_expires_at ?? "",
        site.site_type,
        site.last_seen_at ?? "",
        site.template_version,
        site.deploiement?.github_repository ?? "",
      ]),
    );
  }

  return (
    <SuiviDossiers type="site" ids={sites.map((site) => site.id)}>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Clients et sites</h2>
            <p className="muted">
              État de liaison, activité récente et accès des boutiques. Les dépôts et déploiements se consultent en lecture seule depuis la fiche de chaque site.
            </p>
          </div>
          <button
            className="ui-bouton-fantome"
            type="button"
            disabled={!sites.length || chargement}
            title="Télécharge la page affichée au format CSV, colonnes identiques au tableau"
            onClick={exporterCsv}>
            Exporter cette page en CSV
          </button>
        </div>

        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "12px" }}>
          <button
            type="button"
            className="ui-bouton-fantome"
            style={{
              fontSize: 12,
              padding: "3px 10px",
              borderRadius: 999,
              borderColor: filtres.etat === "" ? "var(--primary)" : undefined,
              fontWeight: filtres.etat === "" ? 700 : 500,
            }}
            onClick={() => onFiltres({ etat: "", page: 1 })}>
            Tous les sites
          </button>
          <button
            type="button"
            className="ui-bouton-fantome"
            style={{
              fontSize: 12,
              padding: "3px 10px",
              borderRadius: 999,
              borderColor: filtres.etat === "joignable" ? "var(--primary)" : undefined,
              fontWeight: filtres.etat === "joignable" ? 700 : 500,
            }}
            onClick={() => onFiltres({ etat: "joignable", page: 1 })}>
            🟢 En service
          </button>
          <button
            type="button"
            className="ui-bouton-fantome"
            style={{
              fontSize: 12,
              padding: "3px 10px",
              borderRadius: 999,
              borderColor: filtres.etat === "injoignable" ? "var(--primary)" : undefined,
              fontWeight: filtres.etat === "injoignable" ? 700 : 500,
            }}
            onClick={() => onFiltres({ etat: "injoignable", page: 1 })}>
            🔴 Injoignables
          </button>
          <button
            type="button"
            className="ui-bouton-fantome"
            style={{
              fontSize: 12,
              padding: "3px 10px",
              borderRadius: 999,
              borderColor: filtres.etat === "actif" ? "var(--primary)" : undefined,
              fontWeight: filtres.etat === "actif" ? 700 : 500,
            }}
            onClick={() => onFiltres({ etat: "actif", page: 1 })}>
            ⚡ Récemment actifs
          </button>
        </div>

        <div className={styles.barre} data-champ-recherche="sites">
          <ChampRecherche
            valeur={filtres.saisie}
            onChange={(valeur) => onFiltres({ saisie: bornerRecherche(valeur) })}
            libelle="Rechercher un site"
            placeholder="Nom de la boutique ou adresse publique"
            onClear={() => onFiltres({ saisie: "" })}
          />
          <div className={styles.champ}>
            <label htmlFor="etat-sites">État</label>
            <select id="etat-sites" value={filtres.etat} onChange={(evenement) => onFiltres({ etat: evenement.target.value })}>
              {ETATS_SITE.map((option) => (
                <option key={option.valeur} value={option.valeur}>{option.libelle}</option>
              ))}
            </select>
          </div>
        </div>

        {chargement ? (
          <Squelette lignes={filtres.taille > 20 ? 10 : 6} colonnes={8} />
        ) : (
          <TableauDonnees colonnes={colonnes} lignes={sites} cleLigne={(site) => site.id} resume="boutiques affichées">
            <EtatVide
              titre={filtre ? "Aucun site ne correspond à cette recherche." : "Aucun site enregistré."}
              description={filtre ? "Le nom, l’adresse publique ou l’état filtrent la liste côté serveur." : undefined}
            >
              {filtre ? (
                <button className="text-button" type="button" onClick={() => onFiltres({ saisie: "", etat: "" })}>
                  Effacer la recherche et le filtre
                </button>
              ) : null}
            </EtatVide>
          </TableauDonnees>
        )}

        <Pagination
          page={pagination.page}
          pages={pagination.pages}
          total={pagination.total}
          taille={pagination.taille}
          libelle="sites"
          onPage={(page) => onFiltres({ page })}
          onTaille={(taille) => onFiltres({ taille })}
          tailles={TAILLES_PAGE}
        />

        {projetCree ? (
          <div className="notice success" role="status">
            <strong>Projet créé pour « {projetCree.site.name} »</strong>
            <p>
              <a href={projetCree.projet.github_repository} target="_blank" rel="noreferrer">Dépôt GitHub</a>
              {" · "}
              <a href={projetCree.projet.vercel_project} target="_blank" rel="noreferrer">Projet Vercel</a>
              {" · "}
              <a href={projetCree.projet.website_url} target="_blank" rel="noreferrer">Site prévu</a>
            </p>
            <button className="text-button" type="button" onClick={() => setProjetCree(null)}>Fermer ce message</button>
          </div>
        ) : null}

        {identifiantsRenouveles ? (
          <div className="notice warning" role="status">
            <strong>Nouvelle clé de « {identifiantsRenouveles.nom} » — copiez-la maintenant.</strong>
            <p>Les identifiants précédents ont été révoqués et ne sont plus affichables.</p>
            <textarea
              readOnly
              rows={3}
              value={`MGS_SITE_KEY=${identifiantsRenouveles.key}\nMGS_SITE_SECRET=${identifiantsRenouveles.secret}`}
              onFocus={(event) => event.currentTarget.select()}
            />
            <div className="actions">
              <button className="text-button" type="button" onClick={() => void copierIdentifiants("renouveles", identifiantsRenouveles)}>
                {copie === "renouveles" ? "Copié" : "Copier les identifiants"}
              </button>
              <button className="text-button" type="button" onClick={() => setIdentifiantsRenouveles(null)}>
                Masquer
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <FicheSite
        key={siteFiche?.id ?? "aucune-fiche"}
        site={siteFiche}
        onClose={fermerFiche}
        onNavigate={onNavigate}
        role={role}
        confirmer={confirmer}
        onRenouvelerCles={renouvelerDepuisFiche}
      />

      <dialog
        ref={dialogueIntegrations}
        className={`${styles.editionSite} ${styles.dialogueIntegrations}`}
        aria-labelledby="integrations-site-titre"
        onClose={() => {
          setSiteIntegrations(null);
          setIntegrations(null);
          setChargementIntegrations(false);
        }}
      >
        <div className={styles.integrationsSite}>
          <div className={styles.enteteCode}>
            <div>
              <h2 id="integrations-site-titre">GitHub et Vercel</h2>
              <p className="muted">
                {siteIntegrations?.deploiement?.github_repository ?? siteIntegrations?.tenant?.name ?? "Dépôt du site"}
              </p>
            </div>
            <div className={styles.etatsCode}>
              <button className="ui-bouton-fantome" type="button" onClick={fermerIntegrations}>Fermer</button>
            </div>
          </div>

          <p className="muted">
            {siteIntegrations?.name} · {siteIntegrations?.tenant?.name ?? "Client"}
          </p>

          {chargementIntegrations ? (
            <p className="muted">Les intégrations GitHub/Vercel sont en cours de vérification.</p>
          ) : integrations ? (
            <section aria-label="État des connexions">
              <h3>Connexions du site</h3>
              <ul>
                <li>
                  <strong>GitHub</strong>{" "}
                  <span className={githubOperationnel ? "status success" : "status warning"}>{etatGitHub}</span>
                  <p className="muted">
                    {githubOperationnel
                      ? `${integrations.github.repository?.name} · branche principale ${integrations.github.repository?.default_branch ?? "inconnue"}`
                      : integrations.github.error ?? "Le dépôt GitHub n’est pas encore relié."}
                  </p>
                </li>
                <li>
                  <strong>Vercel</strong>{" "}
                  <span className={vercelOperationnel ? "status success" : "status warning"}>{etatVercel}</span>
                  <p className="muted">
                    {vercelOperationnel
                      ? "Projet relié ; les previews récentes sont consultées côté serveur."
                      : integrations.vercel.error ?? "Le projet Vercel de ce site n’est pas configuré."}
                  </p>
                </li>
              </ul>

              {integrations.vercel.deployments.length > 0 ? (
                <div>
                  <h3>Déploiements récents</h3>
                  <ul>
                    {integrations.vercel.deployments.slice(0, 5).map((deployment) => (
                      <li key={deployment.id}>
                        <strong>{deployment.status}</strong>
                        <span> · {deployment.target ?? "production"}</span>
                        <p className="muted">{deployment.url || "Aucune URL publique"}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>
          ) : (
            <p className="muted">Aucune information de déploiement n’a pu être lue pour ce site.</p>
          )}
        </div>
      </dialog>

      <dialog
        ref={dialogueEdition}
        className={styles.editionSite}
        aria-labelledby="edition-site-titre"
        onClose={() => {
          setEdition(null);
          setSauvegardeEdition(false);
          setErreurEdition(null);
        }}
        onCancel={(evenement) => {
          if (sauvegardeEdition) evenement.preventDefault();
        }}
      >
        {edition ? (
          <form className={styles.formulaireEdition} onSubmit={(evenement) => void enregistrerEdition(evenement)}>
            <h2 id="edition-site-titre">
              {edition.champ === "nom"
                ? "Renommer le site"
                : edition.champ === "adresse"
                  ? "Modifier l’adresse publique"
                  : "Suivre l’expiration du domaine"}
            </h2>
            <p className="muted">{edition.site.name} · {edition.site.tenant?.name ?? "Client"}</p>

            <label htmlFor="edition-site-valeur">
              {edition.champ === "nom" ? "Nom affiché" : edition.champ === "adresse" ? "Adresse publique" : "Date d’expiration"}
            </label>
            <input
              autoFocus
              id="edition-site-valeur"
              type={edition.champ === "nom" ? "text" : edition.champ === "adresse" ? "url" : "date"}
              required={edition.champ === "nom"}
              minLength={edition.champ === "nom" ? 2 : undefined}
              maxLength={edition.champ === "nom" ? 120 : edition.champ === "adresse" ? 2048 : undefined}
              placeholder={edition.champ === "adresse" ? "https://exemple.com (laisser vide pour effacer)" : undefined}
              value={edition.valeur}
              onChange={(evenement) => {
                setEdition({ ...edition, valeur: evenement.target.value });
                setErreurEdition(null);
              }}
              disabled={sauvegardeEdition}
            />
            {erreurEdition ? <p className="notice warning" role="alert">{erreurEdition}</p> : null}
            {edition.champ === "adresse" ? (
              <p className="muted">Utilisez une adresse HTTP ou HTTPS. Laissez le champ vide pour retirer l’adresse.</p>
            ) : null}
            {edition.champ === "expiration" ? (
              <p className="muted">
                Saisissez la date indiquée par le registraire du domaine. Les alertes apparaissent dans le centre de notifications
                à partir de 30 jours avant l’échéance. Laissez vide pour retirer cette date.
              </p>
            ) : null}

            <div className={styles.actionsEdition}>
              <button className="ui-bouton-fantome" type="button" onClick={fermerEdition} disabled={sauvegardeEdition}>
                Annuler
              </button>
              <button
                className="ui-bouton"
                type="submit"
                disabled={sauvegardeEdition || (edition.champ === "expiration" && edition.valeur === (edition.site.domain_expires_at ?? ""))}
                aria-busy={sauvegardeEdition}>
                {sauvegardeEdition ? "Enregistrement…" : "Enregistrer"}
              </button>
            </div>
          </form>
        ) : null}
      </dialog>

      <div className="tenant-list">
        <h3>Accès aux clients</h3>
        <ListeEspaces
          suffixe="sites"
          filtres={filtresEspaces}
          onFiltres={onFiltresEspaces}
          pagination={paginationEspaces}
          lignes={espaces}
          busy={busy}
          onStatut={onStatutEspace}
          confirmer={confirmer}
        />
      </div>
    </SuiviDossiers>
  );
}
