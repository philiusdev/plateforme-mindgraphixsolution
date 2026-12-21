"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import type { EntitlementsCms, ModuleCms } from "@/lib/agency-shared-contract";

import { estAnnulationStepUp, fetchAvecReauthentification } from "./admin/reauthentification";
import styles from "./admin/fiche-site.module.css";

type CapacitesCms = {
  modules: ModuleCms[];
  limits: EntitlementsCms["limits"];
  reviewRequired: boolean;
  reason?: "UNKNOWN_SITE_TYPE" | "PLAN_REQUIRED" | "PLAN_INACTIVE" | "INVALID_ENTITLEMENTS";
};

type ContenuVersionne = {
  content: Record<string, unknown>;
  schema_version: number;
};

type VersionCms = ContenuVersionne & {
  id: number;
  revision: number;
  published_by: string;
  published_at: string;
};

type DonneesCms = {
  capabilities: CapacitesCms;
  draft: (ContenuVersionne & { revision: number; updated_by: string; updated_at: string }) | null;
  published: (ContenuVersionne & { revision: number; published_by: string; published_at: string }) | null;
};

type DonneesLegacy = {
  sites: { id: string; name: string; site_type: string | null }[];
  tables: { name: string; count: number; assignable: boolean }[];
  records: { table: string; id: string }[];
  offset: number;
  nextOffset: number | null;
};

type ErreurCms = { error?: unknown; code?: unknown };

type Props = {
  siteId: string;
  siteType: string;
  capabilities: CapacitesCms | null;
  canManage: boolean;
};

const TYPES_SITE_VALIDES = new Set(["boutique", "vitrine", "application", "custom"]);
const MODULES_CMS: Record<ModuleCms, string> = {
  pages: "Pages",
  seo: "Référencement",
  medias: "Médias",
  catalogue: "Catalogue",
  commandes: "Commandes",
  reglages_boutique: "Réglages de boutique",
  reglages_application: "Réglages d’application",
};
const LIMITES_CMS: Record<keyof EntitlementsCms["limits"], string> = {
  pages: "Pages",
  produits: "Produits",
  medias_mo: "Médias (Mo)",
};

function estObjet(valeur: unknown): valeur is Record<string, unknown> {
  return typeof valeur === "object" && valeur !== null && !Array.isArray(valeur);
}

function validerCapacites(valeur: unknown): CapacitesCms | null {
  if (!estObjet(valeur) || !Array.isArray(valeur.modules) || typeof valeur.reviewRequired !== "boolean") {
    return null;
  }
  const modulesValides = valeur.modules.every(
    (module): module is ModuleCms => typeof module === "string" && Object.hasOwn(MODULES_CMS, module),
  );
  if (!modulesValides || !estObjet(valeur.limits)) return null;

  const limits: EntitlementsCms["limits"] = {};
  for (const [cle, limite] of Object.entries(valeur.limits)) {
    if (!Object.hasOwn(LIMITES_CMS, cle) || typeof limite !== "number" || !Number.isFinite(limite) || limite < 0) {
      return null;
    }
    limits[cle as keyof EntitlementsCms["limits"]] = limite;
  }
  const reason = valeur.reason;
  if (
    reason !== undefined &&
    reason !== "UNKNOWN_SITE_TYPE" &&
    reason !== "PLAN_REQUIRED" &&
    reason !== "PLAN_INACTIVE" &&
    reason !== "INVALID_ENTITLEMENTS"
  ) {
    return null;
  }
  return {
    modules: valeur.modules,
    limits,
    reviewRequired: valeur.reviewRequired,
    ...(reason ? { reason } : {}),
  };
}

function validerContenu(valeur: unknown): ContenuVersionne | null {
  if (
    !estObjet(valeur) ||
    !estObjet(valeur.content) ||
    !Number.isSafeInteger(valeur.schema_version) ||
    (valeur.schema_version as number) < 1 ||
    (valeur.schema_version as number) > 100
  ) {
    return null;
  }
  return {
    content: valeur.content,
    schema_version: valeur.schema_version as number,
  };
}

function validerDonneesCms(valeur: unknown): DonneesCms | null {
  if (!estObjet(valeur)) return null;
  const capabilities = validerCapacites(valeur.capabilities);
  if (!capabilities) return null;

  const draftBrut = valeur.draft;
  const publishedBrut = valeur.published;
  const draftContenu = draftBrut === null ? null : validerContenu(draftBrut);
  const publishedContenu = publishedBrut === null ? null : validerContenu(publishedBrut);
  if (
    (draftBrut !== null && (!draftContenu || !estObjet(draftBrut) || !Number.isSafeInteger(draftBrut.revision))) ||
    (publishedBrut !== null && (!publishedContenu || !estObjet(publishedBrut) || !Number.isSafeInteger(publishedBrut.revision)))
  ) {
    return null;
  }

  return {
    capabilities,
    draft: draftContenu && estObjet(draftBrut)
      ? {
          ...draftContenu,
          revision: draftBrut.revision as number,
          updated_by: typeof draftBrut.updated_by === "string" ? draftBrut.updated_by : "",
          updated_at: typeof draftBrut.updated_at === "string" ? draftBrut.updated_at : "",
        }
      : null,
    published: publishedContenu && estObjet(publishedBrut)
      ? {
          ...publishedContenu,
          revision: publishedBrut.revision as number,
          published_by: typeof publishedBrut.published_by === "string" ? publishedBrut.published_by : "",
          published_at: typeof publishedBrut.published_at === "string" ? publishedBrut.published_at : "",
        }
      : null,
  };
}

function validerDonneesLegacy(valeur: unknown): DonneesLegacy | null {
  if (
    !estObjet(valeur) ||
    !Array.isArray(valeur.sites) ||
    !Array.isArray(valeur.tables) ||
    !Array.isArray(valeur.records) ||
    !Number.isSafeInteger(valeur.offset) ||
    (valeur.nextOffset !== null && !Number.isSafeInteger(valeur.nextOffset))
  ) {
    return null;
  }
  const sites = valeur.sites.filter((site): site is DonneesLegacy["sites"][number] =>
    estObjet(site) &&
    typeof site.id === "string" &&
    typeof site.name === "string" &&
    (site.site_type === null || typeof site.site_type === "string"),
  );
  const tables = valeur.tables.filter((table): table is DonneesLegacy["tables"][number] =>
    estObjet(table) &&
    typeof table.name === "string" &&
    Number.isSafeInteger(table.count) &&
    (table.count as number) >= 0 &&
    typeof table.assignable === "boolean",
  );
  const records = valeur.records.filter((record): record is DonneesLegacy["records"][number] =>
    estObjet(record) &&
    typeof record.table === "string" &&
    typeof record.id === "string",
  );
  if (
    sites.length !== valeur.sites.length ||
    tables.length !== valeur.tables.length ||
    records.length !== valeur.records.length
  ) {
    return null;
  }
  return {
    sites,
    tables,
    records,
    offset: valeur.offset as number,
    nextOffset: valeur.nextOffset as number | null,
  };
}

function validerHistorique(valeur: unknown): VersionCms[] | null {
  if (!estObjet(valeur) || !Array.isArray(valeur.history)) return null;
  const versions: VersionCms[] = [];
  for (const entree of valeur.history) {
    const contenu = validerContenu(entree);
    if (
      !contenu ||
      !estObjet(entree) ||
      !Number.isSafeInteger(entree.id) ||
      !Number.isSafeInteger(entree.revision) ||
      typeof entree.published_by !== "string" ||
      typeof entree.published_at !== "string"
    ) {
      return null;
    }
    versions.push({
      ...contenu,
      id: entree.id as number,
      revision: entree.revision as number,
      published_by: entree.published_by,
      published_at: entree.published_at,
    });
  }
  return versions;
}

function messageErreur(valeur: unknown, repli: string): string {
  return estObjet(valeur) && typeof valeur.error === "string" && valeur.error.trim()
    ? valeur.error
    : repli;
}

function dateVersion(valeur: string): string {
  const date = new Date(valeur);
  return Number.isNaN(date.getTime()) ? "Date inconnue" : date.toLocaleString("fr-FR");
}

export function AdminSiteCms({ siteId, siteType, capabilities: capacitesInitiales, canManage }: Props) {
  const [donnees, setDonnees] = useState<DonneesCms | null>(null);
  const [capabilities, setCapabilities] = useState<CapacitesCms | null>(capacitesInitiales);
  const [history, setHistory] = useState<VersionCms[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [reviewRequired, setReviewRequired] = useState(false);
  const [texteBrouillon, setTexteBrouillon] = useState("");
  const [schemaVersion, setSchemaVersion] = useState("");
  const [revisionLecture, setRevisionLecture] = useState(0);
  const [sauvegarde, setSauvegarde] = useState(false);
  const [publication, setPublication] = useState(false);
  const [restauration, setRestauration] = useState<number | null>(null);
  const [versionApercue, setVersionApercue] = useState<VersionCms | null>(null);
  const [versionConfirmee, setVersionConfirmee] = useState<VersionCms | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [donneesLegacy, setDonneesLegacy] = useState<DonneesLegacy | null>(null);
  const [siteLegacyCharge, setSiteLegacyCharge] = useState("");
  const [tableLegacy, setTableLegacy] = useState("");
  const [tableLegacyCharge, setTableLegacyCharge] = useState("");
  const [offsetLegacy, setOffsetLegacy] = useState(0);
  const [ciblesLegacy, setCiblesLegacy] = useState<Record<string, string>>({});
  const [chargementLegacy, setChargementLegacy] = useState(false);
  const [rattachementLegacy, setRattachementLegacy] = useState<string | null>(null);
  const [erreurLegacy, setErreurLegacy] = useState<{ siteId: string; message: string } | null>(null);
  const [messageLegacy, setMessageLegacy] = useState<string | null>(null);

  const chargerDonneesLegacy = useCallback(async (
    signal: AbortSignal,
    table?: string,
    offset = 0,
  ): Promise<DonneesLegacy> => {
    const query = new URLSearchParams();
    if (table) query.set("table", table);
    if (offset > 0) query.set("offset", String(offset));
    const suffix = query.size ? `?${query.toString()}` : "";
    const response = await fetch(
      `/api/admin/sites/${encodeURIComponent(siteId)}/cms/legacy-records${suffix}`,
      { credentials: "same-origin", cache: "no-store", signal },
    );
    const body = await response.json().catch(() => null) as unknown;
    if (!response.ok) throw new Error(messageErreur(body, "Le rapport historique est indisponible."));
    const validated = validerDonneesLegacy(body);
    if (!validated) throw new Error("Le format du rapport historique est invalide.");
    return validated;
  }, [siteId]);

  const charger = useCallback(async (signal: AbortSignal) => {
    try {
      const url = `/api/admin/sites/${encodeURIComponent(siteId)}/cms`;
      const reponse = await fetch(url, {
        credentials: "same-origin",
        cache: "no-store",
        signal,
      });
      const corps = await reponse.json().catch(() => null) as unknown;
      if (!reponse.ok) {
        const erreurCms = corps as ErreurCms | null;
        if (erreurCms?.code === "CMS_ENTITLEMENT_INDISPONIBLE") {
          setReviewRequired(true);
          setCapabilities(null);
          return;
        }
        throw new Error(messageErreur(corps, "Le CMS de ce site est indisponible."));
      }

      const valide = validerDonneesCms(corps);
      if (!valide) {
        setReviewRequired(true);
        setCapabilities(null);
        return;
      }
      if (
        !estObjet(corps) ||
        !estObjet(corps.site) ||
        corps.site.site_type !== siteType ||
        valide.capabilities.reviewRequired
      ) {
        setReviewRequired(true);
        setCapabilities(valide.capabilities);
        return;
      }

      setDonnees(valide);
      setCapabilities(valide.capabilities);
      setTexteBrouillon(valide.draft ? JSON.stringify(valide.draft.content, null, 2) : "");
      setSchemaVersion(valide.draft ? String(valide.draft.schema_version) : "");

      const reponseHistorique = await fetch(
        `/api/admin/sites/${encodeURIComponent(siteId)}/cms/versions`,
        { credentials: "same-origin", cache: "no-store", signal },
      );
      const corpsHistorique = await reponseHistorique.json().catch(() => null) as unknown;
      if (!reponseHistorique.ok) {
        throw new Error(messageErreur(corpsHistorique, "L’historique des versions est indisponible."));
      }
      const versions = validerHistorique(corpsHistorique);
      if (!versions) throw new Error("Le format de l’historique des versions est invalide.");
      setHistory(versions);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setErreur(cause instanceof Error ? cause.message : "Le CMS de ce site est indisponible.");
    } finally {
      if (!signal.aborted) setChargement(false);
    }
  }, [siteId, siteType]);

  useEffect(() => {
    const controleur = new AbortController();
    if (!TYPES_SITE_VALIDES.has(siteType)) {
      return () => controleur.abort();
    }
    void Promise.resolve().then(() => charger(controleur.signal));
    return () => controleur.abort();
  }, [charger, revisionLecture, siteType]);

  useEffect(() => {
    if (!donnees) return;
    const controleur = new AbortController();
    void chargerDonneesLegacy(controleur.signal)
      .then((legacy) => {
        if (controleur.signal.aborted) return;
        setDonneesLegacy(legacy);
        setSiteLegacyCharge(siteId);
        const premiereTable = legacy.tables.find((table) => table.assignable && table.count > 0);
        setTableLegacyCharge("");
        setTableLegacy(premiereTable?.name ?? "");
        setOffsetLegacy(0);
      })
      .catch((cause) => {
        if (!controleur.signal.aborted) {
          setErreurLegacy({
            siteId,
            message: cause instanceof Error ? cause.message : "Le rapport historique est indisponible.",
          });
        }
      })
      .finally(() => {
        if (!controleur.signal.aborted) setChargementLegacy(false);
      });
    return () => controleur.abort();
  }, [chargerDonneesLegacy, donnees, siteId]);

  useEffect(() => {
    if (!donnees || !tableLegacy) return;
    const controleur = new AbortController();
    void chargerDonneesLegacy(controleur.signal, tableLegacy, offsetLegacy)
      .then((legacy) => {
        if (controleur.signal.aborted) return;
        setDonneesLegacy(legacy);
        setSiteLegacyCharge(siteId);
        setTableLegacyCharge(tableLegacy);
      })
      .catch((cause) => {
        if (!controleur.signal.aborted) {
          setErreurLegacy({
            siteId,
            message: cause instanceof Error ? cause.message : "Le rapport historique est indisponible.",
          });
        }
      })
      .finally(() => {
        if (!controleur.signal.aborted) setChargementLegacy(false);
      });
    return () => controleur.abort();
  }, [chargerDonneesLegacy, donnees, offsetLegacy, siteId, tableLegacy]);

  const contenuApercu = useMemo(() => {
    if (versionApercue) return versionApercue.content;
    if (!texteBrouillon.trim()) return null;
    try {
      const valeur: unknown = JSON.parse(texteBrouillon);
      return estObjet(valeur) ? valeur : null;
    } catch {
      return null;
    }
  }, [texteBrouillon, versionApercue]);

  async function sauvegarderBrouillon() {
    let content: unknown;
    const schema = Number(schemaVersion);
    try {
      content = JSON.parse(texteBrouillon);
    } catch {
      setErreur("Le brouillon doit être un objet JSON valide.");
      return;
    }
    if (!estObjet(content) || !Number.isSafeInteger(schema) || schema < 1 || schema > 100) {
      setErreur("Saisissez un objet JSON et une version de schéma entre 1 et 100.");
      return;
    }

    setSauvegarde(true);
    setErreur(null);
    setMessage(null);
    try {
      const reponse = await fetchAvecReauthentification(
        `/api/admin/sites/${encodeURIComponent(siteId)}/cms`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ content, schema_version: schema }),
        },
      );
      if (estAnnulationStepUp(reponse)) return;
      const corps = await reponse.json().catch(() => null) as unknown;
      if (!reponse.ok) throw new Error(messageErreur(corps, "L’enregistrement du brouillon a échoué."));
      setMessage("Brouillon enregistré.");
      setVersionApercue(null);
      setChargement(true);
      setRevisionLecture((valeur) => valeur + 1);
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "L’enregistrement du brouillon a échoué.");
    } finally {
      setSauvegarde(false);
    }
  }

  async function publier() {
    setPublication(true);
    setErreur(null);
    setMessage(null);
    try {
      const reponse = await fetchAvecReauthentification(
        `/api/admin/sites/${encodeURIComponent(siteId)}/cms/publish`,
        { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
      );
      if (estAnnulationStepUp(reponse)) return;
      const corps = await reponse.json().catch(() => null) as unknown;
      if (!reponse.ok) throw new Error(messageErreur(corps, "La publication a échoué."));
      setMessage("Contenu publié.");
      setVersionApercue(null);
      setChargement(true);
      setRevisionLecture((valeur) => valeur + 1);
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "La publication a échoué.");
    } finally {
      setPublication(false);
    }
  }

  async function restaurer(version: VersionCms) {
    setRestauration(version.id);
    setErreur(null);
    setMessage(null);
    try {
      const reponse = await fetchAvecReauthentification(
        `/api/admin/sites/${encodeURIComponent(siteId)}/cms/versions`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ version_id: version.id }),
        },
      );
      if (estAnnulationStepUp(reponse)) return;
      const corps = await reponse.json().catch(() => null) as unknown;
      if (!reponse.ok) throw new Error(messageErreur(corps, "La restauration a échoué."));
      setMessage(`La version ${version.revision} a été restaurée et publiée.`);
      setVersionConfirmee(null);
      setVersionApercue(null);
      setChargement(true);
      setRevisionLecture((valeur) => valeur + 1);
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "La restauration a échoué.");
    } finally {
      setRestauration(null);
    }
  }

  async function rattacherEnregistrement(record: DonneesLegacy["records"][number]) {
    const key = `${record.table}:${record.id}`;
    const targetSiteId = ciblesLegacy[key];
    if (!targetSiteId) {
      setErreurLegacy({
        siteId,
        message: "Choisissez explicitement le site cible avant de rattacher cette ligne.",
      });
      return;
    }

    setRattachementLegacy(key);
    setChargementLegacy(true);
    setErreurLegacy(null);
    setMessageLegacy(null);
    try {
      const response = await fetchAvecReauthentification(
        `/api/admin/sites/${encodeURIComponent(siteId)}/cms/legacy-records`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            table: record.table,
            record_id: record.id,
            target_site_id: targetSiteId,
          }),
        },
      );
      if (estAnnulationStepUp(response)) return;
      const body = await response.json().catch(() => null) as unknown;
      if (!response.ok) throw new Error(messageErreur(body, "Le rattachement de cette ligne a échoué."));
      setMessageLegacy("Enregistrement rattaché au site choisi.");
      setCiblesLegacy((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
      const updated = await chargerDonneesLegacy(
        new AbortController().signal,
        tableLegacy,
        offsetLegacy,
      );
      setDonneesLegacy(updated);
      setSiteLegacyCharge(siteId);
      setTableLegacyCharge(tableLegacy);
      if (!updated.tables.some((table) => table.name === tableLegacy && table.assignable && table.count > 0)) {
        setTableLegacy(updated.tables.find((table) => table.assignable && table.count > 0)?.name ?? "");
        setOffsetLegacy(0);
      }
    } catch (cause) {
      setErreurLegacy({
        siteId,
        message: cause instanceof Error ? cause.message : "Le rattachement de cette ligne a échoué.",
      });
    } finally {
      setRattachementLegacy(null);
    }
  }

  const panneauLegacy = (
    <section className={styles.panneauActions} aria-labelledby="cms-classement-legacy">
      <h4 id="cms-classement-legacy">Données historiques à classer</h4>
      <p className="muted">
        Chaque ligne reste inchangée tant que vous n’avez pas choisi un site et confirmé son rattachement.
      </p>
      {siteLegacyCharge !== siteId ? (
        <p className="muted" role="status">Chargement du rapport historique…</p>
      ) : null}
      {siteLegacyCharge === siteId && donneesLegacy?.tables.some((table) =>
        (table.name === "commande_items" || table.name === "faso_commande_items") && table.count > 0,
      ) ? (
        <p className="notice warning">
          Les lignes de commande suivent leur commande : classez la commande Royal Shop ou FasoMode pour les rattacher ensemble.
        </p>
      ) : null}
      {erreurLegacy?.siteId === siteId ? <p className="notice error" role="alert">{erreurLegacy.message}</p> : null}
      {messageLegacy ? <p className="notice" role="status">{messageLegacy}</p> : null}
      {siteLegacyCharge === siteId && donneesLegacy?.tables.length ? (
        <>
          <label htmlFor="cms-legacy-table">Type d’enregistrement</label>
          <select
            id="cms-legacy-table"
            value={tableLegacy}
            onChange={(event) => {
              setChargementLegacy(true);
              setErreurLegacy(null);
              setTableLegacy(event.target.value);
              setOffsetLegacy(0);
              setCiblesLegacy({});
            }}>
            <option value="">Choisir un type à classer</option>
            {donneesLegacy.tables.map((table) => (
              <option key={table.name} value={table.name} disabled={!table.assignable}>
                {table.name.replaceAll("_", " ")} · {table.count}{table.assignable ? "" : " (rattachés avec la commande)"}
              </option>
            ))}
          </select>
          {chargementLegacy || tableLegacyCharge !== tableLegacy || donneesLegacy.offset !== offsetLegacy ? (
            <p className="muted" role="status">Chargement des enregistrements…</p>
          ) : null}
          {!chargementLegacy && tableLegacyCharge === tableLegacy && donneesLegacy.offset === offsetLegacy && donneesLegacy.records.length ? (
            <ul className={styles.liste} aria-label="Enregistrements historiques non classés">
              {donneesLegacy.records.map((record) => {
                const key = `${record.table}:${record.id}`;
                const cible = ciblesLegacy[key] ?? "";
                return (
                  <li key={key}>
                    <code>{record.table} · {record.id}</code>
                    <label htmlFor={`cms-legacy-target-${record.id}`}>Site cible</label>
                    <select
                      id={`cms-legacy-target-${record.id}`}
                      value={cible}
                      disabled={!canManage || rattachementLegacy === key}
                      onChange={(event) => setCiblesLegacy((current) => ({
                        ...current,
                        [key]: event.target.value,
                      }))}>
                      <option value="">Choisir explicitement un site</option>
                      {donneesLegacy.sites.map((site) => (
                        <option key={site.id} value={site.id}>
                          {site.name} · {site.site_type ?? "type à vérifier"}
                        </option>
                      ))}
                    </select>
                    <button
                      className={styles.action}
                      type="button"
                      disabled={!canManage || !cible || rattachementLegacy !== null}
                      onClick={() => void rattacherEnregistrement(record)}>
                      {rattachementLegacy === key ? "Rattachement…" : "Rattacher au site"}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : !chargementLegacy && tableLegacyCharge === tableLegacy && donneesLegacy.offset === offsetLegacy && tableLegacy ? (
            <p className="muted">Aucun enregistrement non classé pour ce type.</p>
          ) : null}
          <div className={styles.actionsSite}>
            {offsetLegacy > 0 ? (
              <button
                className={styles.action}
                type="button"
                disabled={chargementLegacy}
                onClick={() => {
                  setChargementLegacy(true);
                  setOffsetLegacy((offset) => Math.max(0, offset - 50));
                }}>
                Précédent
              </button>
            ) : null}
            {donneesLegacy.nextOffset !== null ? (
              <button
                className={styles.action}
                type="button"
                disabled={chargementLegacy}
                onClick={() => {
                  const prochainOffset = donneesLegacy.nextOffset;
                  if (prochainOffset !== null) {
                    setChargementLegacy(true);
                    setOffsetLegacy(prochainOffset);
                  }
                }}>
                Suivant
              </button>
            ) : null}
          </div>
          {!canManage ? <p className="muted">Votre rôle permet la lecture, pas le classement.</p> : null}
        </>
      ) : (
        <p className="muted">
          {chargementLegacy || siteLegacyCharge !== siteId
            ? "Chargement du rapport…"
            : "Aucune donnée historique sans site à classer."}
        </p>
      )}
    </section>
  );

  if (!TYPES_SITE_VALIDES.has(siteType)) {
    return (
      <section className={styles.panneau} aria-labelledby="cms-revision-requise">
        <h3 id="cms-revision-requise">Vérification CMS requise</h3>
        <p className="notice warning" role="status">
          Le modèle de ce site est inconnu. Faites-le classifier avant de consulter ou modifier son contenu CMS.
        </p>
      </section>
    );
  }

  if (chargement) {
    return <p className="muted" role="status">Chargement du CMS et de ses capacités…</p>;
  }

  if (reviewRequired || capabilities?.reviewRequired) {
    return (
      <section className={styles.panneau} aria-labelledby="cms-revision-requise">
        <h3 id="cms-revision-requise">Vérification CMS requise</h3>
        <p className="notice warning" role="status">
          Le type de site ou les droits du forfait ne permettent pas de résoudre les capacités CMS.
          Vérifiez le modèle et le forfait avant d’activer l’éditeur. Aucun contenu n’a été modifié.
        </p>
        {capabilities?.reason ? <p className="muted">Motif : {capabilities.reason}</p> : null}
      </section>
    );
  }

  if (erreur) {
    return (
      <section className={styles.panneau} aria-labelledby="cms-erreur">
        <h3 id="cms-erreur">CMS du site</h3>
        <p className="notice error" role="alert">{erreur}</p>
        <button className={styles.action} type="button" onClick={() => {
          setErreur(null);
          setChargement(true);
          setRevisionLecture((valeur) => valeur + 1);
        }}>
          Réessayer
        </button>
      </section>
    );
  }

  if (!capabilities || !donnees) {
    return (
      <section className={styles.panneau} aria-labelledby="cms-revision-requise">
        <h3 id="cms-revision-requise">Vérification CMS requise</h3>
        <p className="notice warning" role="status">
          Les capacités de ce site ne sont pas confirmées. Un administrateur doit vérifier son modèle et son forfait.
        </p>
      </section>
    );
  }

  if (!capabilities.modules.includes("pages")) {
    return (
      <section className={styles.panneau} aria-labelledby="cms-non-inclus">
        <h3 id="cms-non-inclus">CMS du site</h3>
        <p>Aucun éditeur de pages n’est inclus pour ce modèle et ce forfait.</p>
        <ul className={styles.liste}>
          {capabilities.modules.map((module) => <li key={module}>{MODULES_CMS[module]}</li>)}
        </ul>
        {panneauLegacy}
      </section>
    );
  }

  const schemaActif = Number(schemaVersion);
  const contenuValide = contenuApercu !== null;
  const schemaValide = Number.isSafeInteger(schemaActif) && schemaActif >= 1 && schemaActif <= 100;

  return (
    <section className={styles.panneau} aria-labelledby="cms-site">
      <h3 id="cms-site">CMS · {siteType}</h3>
      <p>Les capacités ci-dessous viennent du modèle du site et du forfait actif, résolus par MGS.</p>
      <ul className={styles.liste} aria-label="Modules CMS disponibles">
        {capabilities.modules.map((module) => <li key={module}>{MODULES_CMS[module]}</li>)}
      </ul>
      {Object.entries(capabilities.limits).length > 0 ? (
        <dl aria-label="Limites CMS configurées">
          {Object.entries(capabilities.limits).map(([cle, valeur]) => (
            <div key={cle}>
              <dt>{LIMITES_CMS[cle as keyof EntitlementsCms["limits"]]}</dt>
              <dd>{valeur}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      <section className={styles.panneauActions} aria-labelledby="cms-brouillon">
        <h4 id="cms-brouillon">Brouillon</h4>
        {donnees.draft ? (
          <p className="muted">Révision {donnees.draft.revision} · modifiée le {dateVersion(donnees.draft.updated_at)}</p>
        ) : (
          <p className="muted">Aucun brouillon enregistré. Aucun contenu par défaut n’a été créé.</p>
        )}
        {donnees.published ? (
          <p className="muted">Publié : révision {donnees.published.revision} · {dateVersion(donnees.published.published_at)}</p>
        ) : (
          <p className="muted">Aucun contenu publié.</p>
        )}
        <label htmlFor="cms-schema-version">Version du schéma</label>
        <input
          id="cms-schema-version"
          type="number"
          min={1}
          max={100}
          step={1}
          value={schemaVersion}
          onChange={(event) => {
            setVersionApercue(null);
            setSchemaVersion(event.target.value);
          }}
        />
        <label htmlFor="cms-json">Contenu du brouillon (objet JSON)</label>
        <textarea
          id="cms-json"
          rows={14}
          value={texteBrouillon}
          onChange={(event) => {
            setVersionApercue(null);
            setTexteBrouillon(event.target.value);
          }}
          spellCheck={false}
          aria-describedby="cms-json-aide"
        />
        <p id="cms-json-aide" className="muted">
          L’aperçu affiche le JSON comme texte. Il n’exécute pas de HTML ou de script.
        </p>
        <div className={styles.actionsSite}>
          <button
            className={styles.action}
            type="button"
            disabled={!canManage || sauvegarde || !contenuValide || !schemaValide}
            onClick={() => void sauvegarderBrouillon()}>
            {sauvegarde ? "Enregistrement…" : "Enregistrer le brouillon"}
          </button>
          <button
            className={styles.action}
            type="button"
            disabled={!canManage || publication || !donnees.draft}
            onClick={() => void publier()}>
            {publication ? "Publication…" : "Publier le brouillon"}
          </button>
        </div>
        {!canManage ? <p className="muted">Votre rôle permet la lecture, pas la modification ou la publication.</p> : null}
      </section>

      <section className={styles.panneauActions} aria-labelledby="cms-apercu">
        <h4 id="cms-apercu">{versionApercue ? `Aperçu de la révision ${versionApercue.revision}` : "Aperçu du brouillon"}</h4>
        {contenuApercu ? (
          <pre>{JSON.stringify(contenuApercu, null, 2)}</pre>
        ) : (
          <p className="muted">Saisissez un objet JSON valide pour afficher l’aperçu.</p>
        )}
      </section>

      <section className={styles.panneauActions} aria-labelledby="cms-historique">
        <h4 id="cms-historique">Historique des versions</h4>
        {history.length ? (
          <ul className={styles.liste}>
            {history.map((version) => (
              <li key={version.id}>
                <strong>Révision {version.revision}</strong>
                <small>{dateVersion(version.published_at)} · {version.published_by}</small>
                <div className={styles.actionsSite}>
                  <button
                    className={styles.action}
                    type="button"
                    onClick={() => {
                      setVersionConfirmee(null);
                      setVersionApercue(version);
                    }}>
                    Prévisualiser
                  </button>
                  {canManage ? (
                    versionConfirmee?.id === version.id ? (
                      <>
                        <span role="status">Restaurer cette version et la publier ?</span>
                        <button
                          className={styles.action}
                          type="button"
                          disabled={restauration === version.id}
                          onClick={() => void restaurer(version)}>
                          Confirmer la restauration
                        </button>
                        <button
                          className={styles.action}
                          type="button"
                          onClick={() => setVersionConfirmee(null)}>
                          Annuler
                        </button>
                      </>
                    ) : (
                      <button
                        className={styles.action}
                        type="button"
                        disabled={restauration !== null}
                        onClick={() => setVersionConfirmee(version)}>
                        Restaurer
                      </button>
                    )
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Aucune version publiée.</p>
        )}
      </section>

      {panneauLegacy}
      {message ? <p className="notice" role="status">{message}</p> : null}
      {erreur ? <p className="notice error" role="alert">{erreur}</p> : null}
    </section>
  );
}
