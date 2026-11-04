"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import styles from "./sante-plateforme.module.css";

import type { StatutSante, Verification } from "@/lib/health-severite";
import {
  lireReponseDiagnosticRoyalShop,
  type DiagnosticRoyalShop,
} from "@/lib/royal-shop-readiness";

type Sante = {
  status: StatutSante;
  resume: string;
  duree_ms: number;
  verifications: Verification[];
  sites: { total: number; injoignables: number; sans_adresse: number; non_verifies: number; tests_perimes: number } | null;
  activite: { fenetre_minutes: number; actives: number; inactives: number } | null;
};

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

const COULEUR_STATUT_ROYAL: Record<DiagnosticRoyalShop["status"], string> = {
  ok: "vert",
  degrade: "orange",
  indisponible: "rouge",
};

const LIBELLE_STATUT_ROYAL: Record<DiagnosticRoyalShop["status"], string> = {
  ok: "Opérationnelle",
  degrade: "Dégradée",
  indisponible: "Indisponible",
};

const COULEUR_SEVERITE: Record<Verification["severite"], string> = {
  bloquante: "rouge",
  a_surveiller: "orange",
  information: "neutre",
};

export function SantePlateforme({ onExporterRapport }: { onExporterRapport?: () => void }) {
  const [sante, setSante] = useState<Sante | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [royalShop, setRoyalShop] = useState<DiagnosticRoyalShop | null>(null);
  const [erreurRoyalShop, setErreurRoyalShop] = useState<string | null>(null);
  const [diagnosticsSites, setDiagnosticsSites] = useState<DiagnosticsSites | null>(null);
  const [erreurDiagnosticsSites, setErreurDiagnosticsSites] = useState<string | null>(null);
  const [pageSites, setPageSites] = useState(0);
  const [chargement, setChargement] = useState(false);
  const [chargementRoyalShop, setChargementRoyalShop] = useState(false);
  const [chargementSites, setChargementSites] = useState(false);
  const [derniere, setDerniere] = useState<Date | null>(null);
  const controleur = useRef<AbortController | null>(null);

  const sonderRoyalShop = useCallback(async (signal: AbortSignal) => {
    setChargementRoyalShop(true);
    setErreurRoyalShop(null);
    try {
      const reponse = await fetch("/api/admin/agency/royal-shop/readiness", {
        cache: "no-store",
        signal,
      });
      const corps: unknown = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        const message = corps && typeof corps === "object" && "error" in corps && typeof corps.error === "string"
          ? corps.error
          : "Le diagnostic Royal Shop est indisponible.";
        throw new Error(message);
      }
      const diagnostic = lireReponseDiagnosticRoyalShop(corps);
      if (!diagnostic) throw new Error("Le diagnostic Royal Shop a renvoyé une réponse invalide.");
      setRoyalShop(diagnostic);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setErreurRoyalShop(e instanceof Error ? e.message : "Le diagnostic Royal Shop est indisponible.");
    } finally {
      if (!signal.aborted) setChargementRoyalShop(false);
    }
  }, []);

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
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setErreurDiagnosticsSites(e instanceof Error ? e.message : "Le diagnostic des sites est indisponible.");
    } finally {
      if (!signal.aborted) setChargementSites(false);
    }
  }, []);

  const sonder = useCallback(async () => {
    controleur.current?.abort();
    const c = new AbortController();
    controleur.current = c;
    setChargement(true);
    setErreur(null);
    void sonderRoyalShop(c.signal);
    void sonderSites(c.signal, pageSites);
    try {
      const reponse = await fetch("/api/health", { cache: "no-store", signal: c.signal });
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
      setChargement(false);
    }
  }, [sonderRoyalShop, sonderSites, pageSites]);

  useEffect(() => {
    let actif = true;
    queueMicrotask(() => {
      if (!actif) return;
      void sonder();
    });
    return () => {
      actif = false;
      controleur.current?.abort();
    };
  }, [sonder]);

  const statut = sante?.status ?? (erreur ? "hs" : null);

  return (
    <section className={styles.panneau} aria-labelledby="titre-sante">
      <div className={styles.entete}>
        <div>
          <p className="eyebrow">SANTÉ DE LA PLATEFORME</p>
          <h3 id="titre-sante">Diagnostic en direct</h3>
        </div>
        <div className={styles.actions}>
          {onExporterRapport && (
            <button
              type="button"
              className="button-secondary"
              onClick={onExporterRapport}
              title="Télécharger l'instantané de santé de la plateforme au format JSON">
              Rapport complet (JSON)
            </button>
          )}
          {derniere && (
            <span className={styles.horodatage} aria-live="polite">
              Dernière sonde : {derniere.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
            </span>
          )}
          <button
            type="button"
            className="button-secondary"
            onClick={() => void sonder()}
            disabled={chargement || chargementRoyalShop || chargementSites}
            aria-busy={chargement || chargementRoyalShop || chargementSites}>
            {chargement || chargementRoyalShop || chargementSites ? "Sonde en cours…" : "Resonder"}
          </button>
        </div>
      </div>

      {erreur && !sante && (
        <p className={styles.erreur} role="alert">
          {erreur}
        </p>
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
            {sante.verifications.map((v) => (
              <li key={v.nom} className={styles.controle}>
                <span className={`${styles.pastille} ${styles["pastille_" + COULEUR_SEVERITE[v.severite]]}`} aria-hidden="true" />
                <div className={styles.controleCorps}>
                  <strong>{v.nom}</strong>
                  {v.detail && <span className={styles.detail}>{v.detail}</span>}
                </div>
                <span className={styles.etat}>{v.ok ? "OK" : "Échec"}</span>
              </li>
            ))}
          </ul>

          {sante.sites && (
            <div className={styles.mesures}>
              <div><span>Sites</span><strong>{sante.sites.total}</strong></div>
              <div><span>Injoignables</span><strong>{sante.sites.injoignables}</strong></div>
              <div><span>Sans adresse</span><strong>{sante.sites.sans_adresse}</strong></div>
              <div><span>Non vérifiés</span><strong>{sante.sites.non_verifies}</strong></div>
            </div>
          )}

          {sante.activite && (
            <p className={styles.activite}>
              Activité : {sante.activite.actives} boutique(s) active(s) sur {sante.activite.actives + sante.activite.inactives} joignable(s) (fenêtre {sante.activite.fenetre_minutes} min).
            </p>
          )}
        </>
      )}

      <section aria-labelledby="titre-diagnostics-sites">
        <div className={styles.entete}>
          <div>
            <p className="eyebrow">SANTÉ DES SITES CLIENTS</p>
            <h3 id="titre-diagnostics-sites">Contrôles automatiques par site</h3>
          </div>
          {diagnosticsSites && (
            <span className={styles.horodatage}>
              {diagnosticsSites.total} site(s) · page {pageSites + 1}
            </span>
          )}
        </div>

        {erreurDiagnosticsSites && <p className={styles.erreur} role="alert">{erreurDiagnosticsSites}</p>}
        {chargementSites && !diagnosticsSites && (
          <p className={styles.chargement} role="status">Vérification des sites en cours…</p>
        )}
        {diagnosticsSites && diagnosticsSites.diagnostics.length === 0 && (
          <p className={styles.chargement}>Aucun site actif à diagnostiquer.</p>
        )}
        {diagnosticsSites && diagnosticsSites.diagnostics.length > 0 && (
          <>
            <ul className={styles.controles} aria-label="État des sites clients">
              {diagnosticsSites.diagnostics.map((site) => (
                <li key={site.site_id} className={styles.controle}>
                  <span
                    className={`${styles.pastille} ${styles["pastille_" + COULEUR_STATUT_SITE[site.status]]}`}
                    aria-hidden="true"
                  />
                  <div className={styles.controleCorps}>
                    <strong>{site.nom} · {site.type}</strong>
                    <span className={styles.detail}>
                      {LIBELLE_STATUT_SITE[site.status]} · {site.url ?? "Aucune adresse"} · {site.duree_ms} ms
                    </span>
                    {site.controles.map((controle) => (
                      <span className={styles.detail} key={controle.nom}>
                        {controle.ok === null ? "Info" : controle.ok ? "OK" : "À corriger"} · {controle.nom} : {controle.detail}
                      </span>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
            <div className={styles.actions}>
              <button
                type="button"
                className="button-secondary"
                onClick={() => setPageSites((page) => Math.max(0, page - 1))}
                disabled={pageSites === 0 || chargementSites}>
                Sites précédents
              </button>
              <button
                type="button"
                className="button-secondary"
                onClick={() => setPageSites((page) => page + 1)}
                disabled={chargementSites || diagnosticsSites.offset + diagnosticsSites.diagnostics.length >= diagnosticsSites.total}>
                Sites suivants
              </button>
            </div>
          </>
        )}
      </section>

      <section aria-labelledby="titre-royal-shop">
        <div className={styles.entete}>
          <div>
            <p className="eyebrow">BOUTIQUE CLIENT</p>
            <h3 id="titre-royal-shop">Royal Shop</h3>
          </div>
          {royalShop && (
            <span className={`${styles.badge} ${styles["badge_" + COULEUR_STATUT_ROYAL[royalShop.status]]}`}>
              {LIBELLE_STATUT_ROYAL[royalShop.status]}
            </span>
          )}
        </div>

        {erreurRoyalShop && (
          <p className={styles.erreur} role="alert">
            Échec du dernier contrôle Royal Shop : {erreurRoyalShop}
          </p>
        )}
        {royalShop && (
          <>
            <div className={styles.resume}>
              <p className={styles.resumeTexte}>{royalShop.resume}</p>
              <span className={styles.duree}>{royalShop.duree_ms} ms</span>
            </div>
            {royalShop.controles.length > 0 && (
              <ul className={styles.controles} aria-label="Contrôles Royal Shop">
                {royalShop.controles.map((controle) => (
                  <li key={controle.nom} className={styles.controle}>
                    <span
                      className={`${styles.pastille} ${styles["pastille_" + (controle.ok ? "vert" : "orange")]}`}
                      aria-hidden="true"
                    />
                    <div className={styles.controleCorps}>
                      <strong>{controle.nom}</strong>
                      <span className={styles.detail}>{controle.detail}</span>
                    </div>
                    <span className={styles.etat}>{controle.ok ? "OK" : "À corriger"}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {chargementRoyalShop && !royalShop && (
          <p className={styles.chargement} role="status">Vérification de Royal Shop en cours…</p>
        )}
      </section>

      {chargement && !sante && <p className={styles.chargement} role="status">Sonde de la plateforme en cours…</p>}
    </section>
  );
}
