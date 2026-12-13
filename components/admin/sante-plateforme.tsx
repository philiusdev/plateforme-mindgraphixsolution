"use client";

import { libelleTypeSite } from "./type-site";
import { useCallback, useEffect, useRef, useState } from "react";

import { Bouton, ChargementConsole } from "@/components/ui";

import { compter } from "./affichage";
import styles from "./sante-plateforme.module.css";

import type { StatutSante, Verification } from "@/lib/health-severite";
import { urlHttpExterne } from "@/lib/http-url";
import { serialiserCsv } from "@/lib/admin-csv";

import { lireCibleAlerte } from "./cible-alerte";

type Sante = {
  status: StatutSante;
  resume: string;
  duree_ms: number;
  verifications: Verification[];
  // Chaque mesure peut etre `null` : la sonde dit alors « indisponible »
  // plutot que d'inventer un compteur sans source (sonde publique sans
  // session, mgs injoignable, ou mesure sans equivalent chez mgs comme
  // `tests_perimes`). Le bloc entier vaut `null` quand rien n'a pu etre lu.
  sites: { total: number | null; sondes?: number | null; injoignables: number | null; sans_adresse: number | null; non_verifies: number | null; tests_perimes: number | null } | null;
  activite: { fenetre_minutes: number; actives: number; inactives: number } | null;
};

/** Une mesure sans source s'affiche « Indisponible », jamais comme un zero. */
const afficherMesure = (valeur: number | null): string => (valeur === null ? "Indisponible" : String(valeur));

type DiagnosticSite = {
  site_id: string;
  nom: string;
  type: string;
  url: string | null;
  status: "ok" | "degrade" | "indisponible" | "inconnu";
  duree_ms: number;
  controles: { nom: string; ok: boolean | null; detail: string; type: "controle" | "information" }[];
};

type DiagnosticsSites = {
  total: number;
  offset: number;
  limit: number;
  diagnostics: DiagnosticSite[];
};

type TypeFiltreSite = "tous" | "boutique" | "vitrine" | "application" | "custom";
type StatutFiltreSite = "tous" | DiagnosticSite["status"];

const COULEUR_STATUT: Record<Sante["status"], string> = {
  ok: "vert",
  degrade: "orange",
  hs: "rouge",
};

const LIBELLE_STATUT: Record<Sante["status"], string> = {
  ok: "Opérationnelle",
  degrade: "Dégradée",
  hs: "Hors service",
};

const COULEUR_STATUT_SITE: Record<DiagnosticSite["status"], string> = {
  ok: "vert",
  degrade: "orange",
  indisponible: "rouge",
  inconnu: "neutre",
};

const LIBELLE_STATUT_SITE: Record<DiagnosticSite["status"], string> = {
  ok: "Opérationnel",
  degrade: "À corriger",
  indisponible: "Indisponible",
  inconnu: "Inconnu",
};

const COULEUR_SEVERITE: Record<Verification["severite"], string> = {
  bloquante: "rouge",
  a_surveiller: "orange",
  information: "neutre",
};

export function SantePlateforme({
  onExporterRapport,
  onOuvrirFicheSite,
}: {
  onExporterRapport?: () => void;
  /**
   * Ouvre la fiche du site designe (epinglage par identifiant gere par le
   * parent). Absente, la ligne diagnostic ne montre que le site public.
   */
  onOuvrirFicheSite?: (siteId: string, nom?: string) => void;
}) {
  const [sante, setSante] = useState<Sante | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [diagnosticsSites, setDiagnosticsSites] = useState<DiagnosticsSites | null>(null);
  const [erreurDiagnosticsSites, setErreurDiagnosticsSites] = useState<string | null>(null);
  const [pageSites, setPageSites] = useState(0);
  const [rechercheSites, setRechercheSites] = useState("");
  const [typeFiltre, setTypeFiltre] = useState<TypeFiltreSite>("tous");
  const [statutFiltre, setStatutFiltre] = useState<StatutFiltreSite>("tous");
  const [siteRecontrole, setSiteRecontrole] = useState<string | null>(null);
  const [chargement, setChargement] = useState(false);
  const [chargementSites, setChargementSites] = useState(false);
  const [derniere, setDerniere] = useState<Date | null>(null);
  const [derniereSondeSites, setDerniereSondeSites] = useState<Date | null>(null);
  const controleurPlateforme = useRef<AbortController | null>(null);
  const controleurSites = useRef<AbortController | null>(null);
  const controleurSiteUnique = useRef<AbortController | null>(null);

  const sonderSites = useCallback(async (signal: AbortSignal, page: number) => {
    setChargementSites(true);
    setErreurDiagnosticsSites(null);
    try {
      const offset = page * 20;
      const reponse = await fetch(`/api/admin/sites/readiness?offset=${offset}`, {
        cache: "no-store",
        signal,
      });
      const corps: unknown = await reponse.json().catch(() => null);
      if (!reponse.ok || !corps || typeof corps !== "object" || !("diagnostics" in corps) ||
        !Array.isArray(corps.diagnostics) || !("total" in corps) || typeof corps.total !== "number") {
        const message = corps && typeof corps === "object" && "error" in corps && typeof corps.error === "string"
          ? corps.error
          : "Le diagnostic des sites est indisponible.";
        throw new Error(message);
      }
      setDiagnosticsSites(corps as DiagnosticsSites);
      setDerniereSondeSites(new Date());
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setErreurDiagnosticsSites(e instanceof Error ? e.message : "Le diagnostic des sites est indisponible.");
    } finally {
      if (!signal.aborted) setChargementSites(false);
    }
  }, []);

  const sonderPlateforme = useCallback(async (signal: AbortSignal) => {
    setChargement(true);
    setErreur(null);
    try {
      const reponse = await fetch("/api/health", { cache: "no-store", signal });
      const corps = await reponse.json().catch(() => null);
      // Une réponse 503 porte aussi un corps valide (statut « hs ») : c'est
      // précisément le cas où le diagnostic compte le plus. On n'écarte donc
      // que les corps mal formés, pas les statuts HTTP d'erreur.
      const corpsValide =
        !!corps &&
        typeof corps.status === "string" &&
        Array.isArray(corps.verifications);
      if (!corpsValide) {
        throw new Error(typeof corps?.resume === "string" ? corps.resume : "Sonde indisponible.");
      }
      setSante(corps as Sante);
      setDerniere(new Date());
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setErreur(e instanceof Error ? e.message : "Sonde indisponible.");
    } finally {
      if (!signal.aborted) setChargement(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    controleurPlateforme.current = controller;
    let active = true;
    queueMicrotask(() => {
      if (active) void sonderPlateforme(controller.signal);
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [sonderPlateforme]);

  useEffect(() => {
    const controller = new AbortController();
    controleurSites.current?.abort();
    controleurSites.current = controller;
    let active = true;
    queueMicrotask(() => {
      if (active) void sonderSites(controller.signal, pageSites);
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [pageSites, sonderSites]);

  const sonder = useCallback(() => {
    controleurPlateforme.current?.abort();
    controleurSites.current?.abort();
    controleurSiteUnique.current?.abort();
    setSiteRecontrole(null);
    const plateforme = new AbortController();
    const sites = new AbortController();
    controleurPlateforme.current = plateforme;
    controleurSites.current = sites;
    void sonderPlateforme(plateforme.signal);
    void sonderSites(sites.signal, pageSites);
  }, [sonderPlateforme, sonderSites, pageSites]);

  const recontrolerSite = useCallback(async (siteId: string) => {
    controleurSiteUnique.current?.abort();
    const controller = new AbortController();
    controleurSiteUnique.current = controller;
    setSiteRecontrole(siteId);
    setErreurDiagnosticsSites(null);
    try {
      const reponse = await fetch(`/api/admin/sites/readiness?site_id=${encodeURIComponent(siteId)}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const corps: unknown = await reponse.json().catch(() => null);
      if (!reponse.ok || !corps || typeof corps !== "object" || !("diagnostics" in corps) ||
        !Array.isArray(corps.diagnostics) || corps.diagnostics.length !== 1) {
        const message = corps && typeof corps === "object" && "error" in corps && typeof corps.error === "string"
          ? corps.error
          : "Le contrôle ciblé du site a échoué.";
        throw new Error(message);
      }
      const diagnostic = corps.diagnostics[0] as DiagnosticSite;
      setDiagnosticsSites((precedent) => precedent
        ? {
          ...precedent,
          diagnostics: precedent.diagnostics.map((site) => site.site_id === siteId ? diagnostic : site),
        }
        : precedent);
      setDerniereSondeSites(new Date());
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setErreurDiagnosticsSites(e instanceof Error ? e.message : "Le contrôle ciblé du site a échoué.");
    } finally {
      if (!controller.signal.aborted) setSiteRecontrole(null);
    }
  }, []);

  useEffect(() => {
    const intervalle = window.setInterval(() => {
      if (document.visibilityState === "visible") sonder();
    }, 5 * 60 * 1000);
    return () => window.clearInterval(intervalle);
  }, [sonder]);

  useEffect(() => () => controleurSiteUnique.current?.abort(), []);

  const diagnostics = diagnosticsSites?.diagnostics ?? [];
  const rechercheNormalisee = rechercheSites.trim().toLocaleLowerCase("fr-FR");
  const diagnosticsFiltres = diagnostics.filter((site) => {
    const correspondRecherche = !rechercheNormalisee ||
      site.nom.toLocaleLowerCase("fr-FR").includes(rechercheNormalisee) ||
      (site.url?.toLocaleLowerCase("fr-FR").includes(rechercheNormalisee) ?? false);
    return correspondRecherche &&
      (typeFiltre === "tous" || site.type === typeFiltre) &&
      (statutFiltre === "tous" || site.status === statutFiltre);
  });
  const comptageStatuts = diagnostics.reduce<Record<DiagnosticSite["status"], number>>(
    (compte, site) => {
      compte[site.status] += 1;
      return compte;
    },
    { ok: 0, degrade: 0, indisponible: 0, inconnu: 0 },
  );
  const exporterCsv = useCallback(() => {
    const lignes = [
      ["Site", "Type", "Statut", "URL", "Durée (ms)", "Contrôles"],
      ...diagnosticsFiltres.map((site) => [
        site.nom,
        site.type,
        LIBELLE_STATUT_SITE[site.status],
        site.url ?? "",
        String(site.duree_ms),
        site.controles.map((controle) => `${controle.nom}: ${controle.detail}`).join(" | "),
      ]),
    ];
    const contenu = serialiserCsv(lignes[0], lignes.slice(1));
    const blob = new Blob([contenu], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const lien = document.createElement("a");
    lien.href = url;
    lien.download = `diagnostic-sites-page-${pageSites + 1}.csv`;
    lien.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }, [diagnosticsFiltres, pageSites]);

  return (
    <section className={styles.panneau} aria-labelledby="titre-sante">
      <div className={styles.entete}>
        <div>
          <p className="eyebrow">CONSOLE · SANTÉ DE LA PLATEFORME</p>
          <h3 id="titre-sante">Diagnostic en direct</h3>
        </div>
        <div className={styles.actions}>
          {onExporterRapport && (
            <Bouton
              type="button"
              variante="secondary"
              onClick={onExporterRapport}
              title="Télécharger l'instantané de santé de la plateforme au format JSON">
              Rapport complet (JSON)
            </Bouton>
          )}
          {derniere && (
            <span className={styles.horodatage} aria-live="polite">
              Dernière sonde : {derniere.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
            </span>
          )}
          <Bouton
            type="button"
            variante="secondary"
            onClick={sonder}
            disabled={chargement || chargementSites}
            aria-busy={chargement || chargementSites}>
            {chargement || chargementSites ? "Sonde en cours…" : "Sonder à nouveau"}
          </Bouton>
        </div>
      </div>

      {erreur && (
        <div className={styles.erreur} role="alert">
          <div>
            <strong>Actualisation impossible</strong>
            <p>{erreur}</p>
            {sante ? <span>La dernière mesure réussie reste affichée.</span> : null}
          </div>
          <Bouton type="button" variante="secondary" onClick={sonder} disabled={chargement || chargementSites}>
            Réessayer la sonde
          </Bouton>
        </div>
      )}

      {sante && (
        <>
          <div className={styles.resume}>
            <span className={`${styles.badge} ${styles["badge_" + COULEUR_STATUT[sante.status]]}`}>
              {LIBELLE_STATUT[sante.status]}
            </span>
            <p className={styles.resumeTexte}>{sante.resume}</p>
            <span className={styles.duree}>{sante.duree_ms} ms</span>
          </div>

          <ul className={styles.controles} aria-label="Contrôles de santé">
            {sante.verifications.map((v) => {
              const ton = v.ok ? "vert" : COULEUR_SEVERITE[v.severite];
              return (
                <li key={v.nom} className={styles.controle}>
                  <span className={`${styles.pastille} ${styles["pastille_" + ton]}`} aria-hidden="true" />
                  <div className={styles.controleCorps}>
                    <strong>{v.nom}</strong>
                    {v.detail && <span className={styles.detail}>{v.detail}</span>}
                  </div>
                  <span className={styles.etat}>{v.ok ? "OK" : "Échec"}</span>
                </li>
              );
            })}
          </ul>

          {/* Sans session (sonde publique), la lecture des sites est
              indisponible : chaque mesure le dit explicitement plutot que
              de disparaitre ou d'afficher un zero invente. */}
          <div className={styles.mesures}>
            <div><span>Sites</span><strong>{afficherMesure(sante.sites?.total ?? null)}</strong></div>
            <div><span>Injoignables</span><strong>{afficherMesure(sante.sites?.injoignables ?? null)}</strong></div>
            <div><span>Sans adresse</span><strong>{afficherMesure(sante.sites?.sans_adresse ?? null)}</strong></div>
            <div><span>Non vérifiés</span><strong>{afficherMesure(sante.sites?.non_verifies ?? null)}</strong></div>
            <div><span>Tests de joignabilité à renouveler</span><strong>{afficherMesure(sante.sites?.tests_perimes ?? null)}</strong></div>
          </div>

          {sante.sites?.total != null && sante.sites?.sondes != null && sante.sites.total > sante.sites.sondes ? (
            <p className={styles.activite}>
              Compteurs calculés sur {sante.sites.sondes} sites sondés, sur {sante.sites.total} sites au total.
            </p>
          ) : null}

          {sante.activite ? (
            <p className={styles.activite}>
              Activité : {compter(sante.activite.actives, "site actif", "sites actifs")} sur {compter(sante.activite.actives + sante.activite.inactives, "joignable", "joignables")} (fenêtre {sante.activite.fenetre_minutes} min).
            </p>
          ) : (
            <p className={styles.activite}>Activité : Indisponible</p>
          )}
        </>
      )}

      <section aria-labelledby="titre-diagnostics-sites">
        <div className={styles.entete}>
          <div>
            <p className="eyebrow">CONSOLE · SANTÉ DES SITES CLIENTS</p>
            <h3 id="titre-diagnostics-sites">Contrôles automatiques par site</h3>
          </div>
          {diagnosticsSites && (
            <span className={styles.horodatage}>
              {compter(diagnosticsSites.total, "site", "sites")} · {diagnostics.length
                ? `${diagnosticsSites.offset + 1}–${diagnosticsSites.offset + diagnostics.length} affichés`
                : "aucun site affiché"}
              {derniereSondeSites && ` · vérifiés à ${derniereSondeSites.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`}
            </span>
          )}
        </div>

        {erreurDiagnosticsSites && (
          <div className={styles.erreur} role="alert">
            <div>
              <strong>Actualisation des diagnostics impossible</strong>
              <p>{erreurDiagnosticsSites}</p>
              {diagnosticsSites ? <span>Les résultats précédents restent affichés.</span> : null}
            </div>
            <Bouton type="button" variante="secondary" onClick={sonder} disabled={chargement || chargementSites}>
              Réessayer les diagnostics
            </Bouton>
          </div>
        )}
        {chargementSites && !diagnosticsSites && (
          <ChargementConsole
            variante="ligne"
            titre="Vérification des sites"
            description="Sonde des sites actifs de la plateforme…"
          />
        )}
        {diagnosticsSites && diagnosticsSites.diagnostics.length === 0 && (
          <p className={styles.chargement}>Aucun site actif à diagnostiquer.</p>
        )}
        {diagnosticsSites && diagnostics.length > 0 && (
          <>
            <p className="muted" role="status">
              Recherche, filtres par type et par statut et compteurs par statut :{" "}
              <strong>page affichée uniquement</strong> — les {diagnostics.length} sites de cette
              page, sur {diagnosticsSites.total} au total. L’export CSV reprend cette même sélection.
            </p>
            <div className={styles.mesures} aria-label="Résumé des sites de cette page">
              <Bouton
                type="button"
                onClick={() => {
                  setStatutFiltre("tous");
                  setTypeFiltre("tous");
                  setRechercheSites("");
                }}
                aria-pressed={statutFiltre === "tous" && typeFiltre === "tous" && !rechercheSites}>
                <span>Sur cette page</span><strong>{diagnostics.length}</strong>
              </Bouton>
              <button type="button" onClick={() => setStatutFiltre("ok")} aria-pressed={statutFiltre === "ok"}>
                <span>Opérationnels (cette page)</span><strong>{comptageStatuts.ok}</strong>
              </button>
              <button type="button" onClick={() => setStatutFiltre("degrade")} aria-pressed={statutFiltre === "degrade"}>
                <span>À corriger (cette page)</span><strong>{comptageStatuts.degrade}</strong>
              </button>
              <button type="button" onClick={() => setStatutFiltre("indisponible")} aria-pressed={statutFiltre === "indisponible"}>
                <span>Indisponibles (cette page)</span><strong>{comptageStatuts.indisponible}</strong>
              </button>
              <button type="button" onClick={() => setStatutFiltre("inconnu")} aria-pressed={statutFiltre === "inconnu"}>
                <span>Inconnus (cette page)</span><strong>{comptageStatuts.inconnu}</strong>
              </button>
            </div>
            <div className={styles.filtres} aria-label="Filtres des sites">
              <label>
                <span>Rechercher un site (cette page)</span>
                <input
                  type="search"
                  value={rechercheSites}
                  onChange={(event) => setRechercheSites(event.target.value)}
                  placeholder="Nom ou adresse (cette page uniquement)"
                />
              </label>
              <label>
                <span>Type (cette page)</span>
                <select value={typeFiltre} onChange={(event) => setTypeFiltre(event.target.value as TypeFiltreSite)}>
                  <option value="tous">Tous les types</option>
                  <option value="boutique">Boutiques</option>
                  <option value="vitrine">Sites vitrines</option>
                  <option value="application">Applications</option>
                  <option value="custom">Personnalisés</option>
                </select>
              </label>
            </div>
            <div className={styles.actions}>
              <Bouton
                type="button"
                variante="secondary"
                onClick={exporterCsv}
                disabled={diagnosticsFiltres.length === 0}>
                Exporter la sélection en CSV
              </Bouton>
            </div>
          </>
        )}
        {diagnosticsSites && diagnosticsSites.diagnostics.length > 0 && (
          <>
            <ul className={styles.controles} aria-label="État des sites clients">
              {diagnosticsFiltres.map((site) => {
                const siteUrl = urlHttpExterne(site.url);
                const cibleFiche = onOuvrirFicheSite
                  ? lireCibleAlerte({ famille: "site", id: site.site_id })
                  : undefined;
                return (
                  <li key={site.site_id} className={styles.controle}>
                    <span
                      className={`${styles.pastille} ${styles["pastille_" + COULEUR_STATUT_SITE[site.status]]}`}
                      aria-hidden="true"
                    />
                    <div className={styles.controleCorps}>
                      <strong>{site.nom} · {libelleTypeSite(site.type)}</strong>
                      <span className={styles.detail}>
                        {LIBELLE_STATUT_SITE[site.status]} · {site.duree_ms} ms
                      </span>
                      {siteUrl && (
                        <a className={styles.lienSite} href={siteUrl} target="_blank" rel="noopener noreferrer">
                          Ouvrir le site ↗
                        </a>
                      )}
                      {cibleFiche && onOuvrirFicheSite && (
                        <Bouton
                          type="button"
                          className={styles.actionSite}
                          onClick={() => onOuvrirFicheSite(cibleFiche.id, site.nom)}>
                          Ouvrir la fiche
                        </Bouton>
                      )}
                      <Bouton
                        type="button"
                        className={styles.actionSite}
                        onClick={() => void recontrolerSite(site.site_id)}
                        disabled={chargementSites || siteRecontrole !== null}
                        aria-busy={siteRecontrole === site.site_id}>
                        {siteRecontrole === site.site_id ? "Contrôle en cours…" : "Recontrôler ce site"}
                      </Bouton>
                      {site.controles.map((controle) => (
                        <span className={styles.detail} key={controle.nom}>
                          {controle.ok === null ? "Info" : controle.ok ? "OK" : "À corriger"} · {controle.nom} : {controle.detail}
                        </span>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
            {diagnosticsFiltres.length === 0 && (
              <p className={styles.chargement}>Aucun site de cette page ne correspond aux filtres.</p>
            )}
            <div className={styles.actions}>
              <Bouton
                type="button"
                variante="secondary"
                onClick={() => setPageSites((page) => Math.max(0, page - 1))}
                disabled={pageSites === 0 || chargementSites}>
                Sites précédents
              </Bouton>
              <Bouton
                type="button"
                variante="secondary"
                onClick={() => setPageSites((page) => page + 1)}
                disabled={chargementSites || diagnosticsSites.offset + diagnosticsSites.diagnostics.length >= diagnosticsSites.total}>
                Sites suivants
              </Bouton>
            </div>
          </>
        )}
      </section>

      {chargement && !sante && (
        <ChargementConsole
          variante="ligne"
          titre="Sonde de la plateforme"
          description="Lecture de l’état des services et des connecteurs…"
        />
      )}
    </section>
  );
}
