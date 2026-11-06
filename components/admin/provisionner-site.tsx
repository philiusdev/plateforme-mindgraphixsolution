"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { nomProjetSite, slugifierSite } from "@/lib/site-naming";
import { urlHttpExterne } from "@/lib/http-url";
import { actualiserAdresseVercelPourNom } from "@/lib/site-provision-policy";

import { ChargementConsole, Spinner } from "@/components/ui";
import { fetchAvecReauthentification } from "./reauthentification";
import type { DemandeConfirmation } from "./etats";
import styles from "./provisionner-modal.module.css";

type TypeSite = "boutique" | "vitrine" | "application" | "custom";
type LangageApplication = "flutter" | "react_native_expo" | "kotlin" | "swift" | "other";
type Plan = {
  id: string;
  name: string;
  price_cents: number;
  setup_price_cents: number | null;
  currency: string;
  billing_interval: "month" | "year";
  compatible_site_types: TypeSite[];
};
type Credential = {
  key: string;
  secret: string;
  site_id: string;
};
type Deploiement = {
  github_repository: string;
  vercel_project: string | null;
  website_url: string | null;
  invitation_sent?: boolean;
  deployment_status: "queued" | "ready" | "error" | null;
  deployment_id?: string | null;
  avertissement?: string | null;
};
type EtatDeploiement = {
  deployment_status: "queued" | "ready" | "error" | null;
  deployment_id: string | null;
  deployment_updated_at: string | null;
  deployment_url: string | null;
  vercel_configured: boolean;
  source: "base" | "vercel" | string;
  synchronise: boolean;
  checked_at: string;
};
type AccesClient = { email: string; invitation_sent: boolean; existing_account: boolean };

type Props = {
  ouvert?: boolean;
  onFermer?: () => void;
  onProvisioned: () => void;
  confirmer: (demande: DemandeConfirmation) => void;
};

const TYPES_INFOS: { id: TypeSite; label: string; categorie: string; desc: string; icon: string }[] = [
  { id: "vitrine", label: "Site vitrine", categorie: "Web · présentation", desc: "Pour présenter une marque, une activité, des services ou un portfolio.", icon: "🏢" },
  { id: "boutique", label: "Boutique e-commerce", categorie: "Web · vente", desc: "Pour un projet de vente en ligne ; le catalogue et les paiements restent à configurer.", icon: "🛒" },
  { id: "custom", label: "Plateforme personnalisée", categorie: "Web · sur mesure", desc: "Pour un outil métier, un espace client ou une API ; les fonctions spécifiques restent à développer.", icon: "⚡" },
  { id: "application", label: "Application Android ou iOS", categorie: "Application mobile", desc: "Pour un projet mobile distinct du site web ; le langage choisi sera enregistré.", icon: "📱" },
];

const LANGAGES_APPLICATIONS: { id: LangageApplication; label: string }[] = [
  { id: "flutter", label: "Flutter (Dart)" },
  { id: "react_native_expo", label: "React Native (Expo)" },
  { id: "kotlin", label: "Kotlin (Android)" },
  { id: "swift", label: "Swift (iOS)" },
  { id: "other", label: "Autre langage" },
];

export function ProvisionnerSite({ ouvert = false, onFermer, onProvisioned, confirmer }: Props) {
  const [ouvertLocal, setOuvertLocal] = useState(ouvert);
  const formulaireOuvert = onFermer ? ouvert : ouvertLocal;
  const [name, setName] = useState("");
  const [siteName, setSiteName] = useState("");
  const [siteUrl, setSiteUrl] = useState("");
  const [slug, setSlug] = useState("");
  const [identifiantClientPersonnalise, setIdentifiantClientPersonnalise] = useState(false);
  const [siteType, setSiteType] = useState<TypeSite>("boutique");
  const [langageApplication, setLangageApplication] = useState<LangageApplication>("flutter");
  const [autreLangage, setAutreLangage] = useState("");
  const [planId, setPlanId] = useState("");
  const [plans, setPlans] = useState<Plan[]>([]);
  const [adminEmail, setAdminEmail] = useState("");
  const [creerDepotGithub, setCreerDepotGithub] = useState(true);
  const [deployerSurVercel, setDeployerSurVercel] = useState(true);
  const [erreurPlans, setErreurPlans] = useState<string | null>(null);
  const [plansChargees, setPlansChargees] = useState(false);

  // États du flux
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [credential, setCredential] = useState<Credential | null>(null);
  const [accesClient, setAccesClient] = useState<AccesClient | null>(null);
  const [deploiement, setDeploiement] = useState<Deploiement | null>(null);
  const [deploiementDemande, setDeploiementDemande] = useState(false);
  const [avertissement, setAvertissement] = useState<string | null>(null);
  const [etatDeploiement, setEtatDeploiement] = useState<EtatDeploiement | null>(null);
  const [verificationEtat, setVerificationEtat] = useState(false);
  const [derniereVerification, setDerniereVerification] = useState<Date | null>(null);
  const [erreurVerification, setErreurVerification] = useState<string | null>(null);
  const [suggestionsNom, setSuggestionsNom] = useState<string[]>([]);
  const [secondesEcoulees, setSecondesEcoulees] = useState(0);
  const [copied, setCopied] = useState(false);
  const plansEnCours = formulaireOuvert && !plansChargees && !erreurPlans;
  const vercelApplicable = siteType !== "application" && deployerSurVercel;
  const automatisationDemandee = creerDepotGithub || vercelApplicable;
  const liensDeploiement = deploiement
    ? {
        site: urlHttpExterne(deploiement.website_url),
        build: urlHttpExterne(etatDeploiement?.deployment_url),
        github: urlHttpExterne(deploiement.github_repository),
        vercel: urlHttpExterne(deploiement.vercel_project),
      }
    : null;

  const statutAffiche = etatDeploiement?.deployment_status ?? deploiement?.deployment_status ?? null;
  const pollingActif = Boolean(
    credential?.site_id &&
    deploiement &&
    deploiement.vercel_project &&
    statutAffiche !== "ready" &&
    statutAffiche !== "error" &&
    etatDeploiement?.vercel_configured !== false,
  );

  const modalRef = useRef<HTMLDialogElement>(null);
  const onProvisionedRef = useRef(onProvisioned);
  const statutPrecedent = useRef<"queued" | "ready" | "error" | null>(null);

  useEffect(() => {
    const modal = modalRef.current;
    if (!formulaireOuvert || !modal) return;
    if (!modal.open) modal.showModal();
    return () => {
      if (modal.open) modal.close();
    };
  }, [formulaireOuvert]);

  // Charger les forfaits à l’ouverture et rendre l’échec réessayable.
  useEffect(() => {
    if (!formulaireOuvert || plansChargees || erreurPlans) return;
    let actif = true;
    const controleur = new AbortController();

    void (async () => {
      try {
        const response = await fetch("/api/admin/sites/provision", {
          cache: "no-store",
          signal: controleur.signal,
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(
            typeof data?.error === "string"
              ? data.error
              : "Le catalogue des forfaits ne peut pas être chargé.",
          );
        }
        if (!Array.isArray(data?.plans)) {
          throw new Error("La réponse du catalogue des forfaits est invalide.");
        }
        if (actif) {
          setPlans(data.plans as Plan[]);
          setPlansChargees(true);
        }
      } catch (cause) {
        if (actif && !(cause instanceof DOMException && cause.name === "AbortError")) {
          setErreurPlans(cause instanceof Error ? cause.message : "Le catalogue des forfaits ne peut pas être chargé.");
        }
      }
    })();

    return () => {
      actif = false;
      controleur.abort();
    };
  }, [erreurPlans, formulaireOuvert, plansChargees]);

  useEffect(() => {
    onProvisionedRef.current = onProvisioned;
  }, [onProvisioned]);

  useEffect(() => {
    if (!busy) return;
    const debut = Date.now();
    const minuterie = setInterval(() => {
      setSecondesEcoulees(Math.floor((Date.now() - debut) / 1000));
    }, 1000);
    return () => clearInterval(minuterie);
  }, [busy]);

  const verifierEtat = useCallback(async (siteId: string): Promise<EtatDeploiement | null> => {
    setVerificationEtat(true);
    try {
      const response = await fetch(`/api/admin/sites/${siteId}/status`, { cache: "no-store" });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) {
        setErreurVerification("L’état du déploiement ne peut pas être vérifié pour le moment.");
        return null;
      }
      const etat = data as EtatDeploiement;
      setEtatDeploiement(etat);
      setDerniereVerification(new Date());
      setErreurVerification(null);
      if (etat.deployment_status === "ready" || etat.deployment_status === "error") {
        setDeploiement((precedent) => precedent
          ? { ...precedent, deployment_status: etat.deployment_status }
          : precedent);
        if (etat.deployment_status === "ready") setAvertissement(null);
      }
      return etat;
    } catch {
      setErreurVerification("Vercel n’est pas joignable pour le moment. Une nouvelle tentative suivra.");
      return null;
    } finally {
      setVerificationEtat(false);
    }
  }, []);

  useEffect(() => {
    const siteId = credential?.site_id;
    if (!pollingActif || !siteId) return;
    const idSite = siteId;
    let actif = true;
    let minuterie: ReturnType<typeof setTimeout> | undefined;
    let tentatives = 0;
    const maximum = 80;

    async function boucle() {
      if (!actif) return;
      const etat = await verifierEtat(idSite);
      if (!actif) return;
      if (etat?.deployment_status === "ready" || etat?.deployment_status === "error") return;
      if (etat?.vercel_configured === false) {
        setErreurVerification("Vercel n’est pas configuré sur ce serveur : l’état restera en attente.");
        return;
      }
      tentatives += 1;
      if (tentatives < maximum) {
        minuterie = setTimeout(boucle, tentatives < 5 ? 3_000 : 6_000);
      }
    }

    void boucle();
    return () => {
      actif = false;
      if (minuterie) clearTimeout(minuterie);
    };
  }, [pollingActif, credential?.site_id, verifierEtat]);

  useEffect(() => {
    if (!credential || !statutAffiche) return;
    if (statutAffiche === "ready" || statutAffiche === "error") {
      if (statutPrecedent.current !== statutAffiche) {
        statutPrecedent.current = statutAffiche;
        onProvisionedRef.current();
      }
    } else {
      statutPrecedent.current = statutAffiche;
    }
  }, [credential, statutAffiche]);

  const plansCompatibles = useMemo(
    () => plans.filter((plan) => plan.compatible_site_types.includes(siteType)),
    [plans, siteType],
  );

  const nomProjet = nomProjetSite(siteName || name);
  const repoGithubPrevu = nomProjet || "<nom-projet>";
  const urlVercelPrevue = nomProjet ? `https://${nomProjet}.vercel.app` : "https://<nom-projet>.vercel.app";

  function modifierNom(value: string) {
    setName(value);
    if (!siteName) setSiteName(value);
    if (!identifiantClientPersonnalise) setSlug(slugifierSite(value));
  }

  function modifierSiteName(value: string) {
    setSiteName(value);
  }

  function modifierIdentifiantClient(value: string) {
    setIdentifiantClientPersonnalise(true);
    setSlug(slugifierSite(value));
  }

  /**
   * Reprend un nom propose par le serveur quand le nom choisi est deja pris.
   *
   * Le nom du projet pilote le depot GitHub, le projet Vercel et l'adresse
   * publique : on met donc aussi l'identifiant client a jour, sauf s'il a ete
   * personnalise a la main.
   */
  function reprendreNom(suggestion: string) {
    const adresseActualisee = actualiserAdresseVercelPourNom(siteUrl, siteName || name, suggestion);
    if (adresseActualisee !== siteUrl) setSiteUrl(adresseActualisee);
    setSiteName(suggestion);
    if (!identifiantClientPersonnalise) setSlug(slugifierSite(suggestion));
    setError(null);
    setSuggestionsNom([]);
  }

  function regenererIdentifiantClient() {
    setIdentifiantClientPersonnalise(false);
    setSlug(slugifierSite(name));
  }

  function fermer() {
    if (busy) return;
    if (onFermer) {
      onFermer();
    } else {
      setOuvertLocal(false);
    }
  }

  async function copierIdentifiants() {
    if (!credential) return;
    const text = `MGS_SITE_KEY=${credential.key}\nMGS_SITE_SECRET=${credential.secret}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setError("Copiez les identifiants manuellement depuis la zone de texte.");
    }
  }

  function reinitialiser() {
    if (busy) return;
    setName("");
    setSiteName("");
    setSiteUrl("");
    setSlug("");
    setIdentifiantClientPersonnalise(false);
    setSiteType("boutique");
    setLangageApplication("flutter");
    setAutreLangage("");
    setPlanId("");
    setAdminEmail("");
    setCreerDepotGithub(true);
    setDeployerSurVercel(true);
    setCredential(null);
    setAccesClient(null);
    setDeploiement(null);
    setError(null);
    setCopied(false);
    setDeploiementDemande(false);
    setAvertissement(null);
    setEtatDeploiement(null);
    setVerificationEtat(false);
    setDerniereVerification(null);
    setErreurVerification(null);
    setSecondesEcoulees(0);
    statutPrecedent.current = null;
    fermer();
  }

  async function provisionner(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    if (!adminEmail.trim()) {
      setError("Veuillez renseigner l’adresse e-mail du responsable.");
      return;
    }

    setDeploiementDemande(automatisationDemandee);
    setBusy(true);
    setError(null);
    setSuggestionsNom([]);
    setAvertissement(null);
    setEtatDeploiement(null);
    setDerniereVerification(null);
    setErreurVerification(null);
    setSecondesEcoulees(0);

    try {
      // Étape 1 : Création espace & provisionnement
      const response = await fetchAvecReauthentification("/api/admin/sites/provision", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          slug: slug.trim() || slugifierSite(name),
          site_name: siteName.trim() || name.trim(),
          url: siteUrl.trim(),
          site_type: siteType,
          admin_email: adminEmail.trim().toLowerCase(),
          create_github: creerDepotGithub,
          deploy_vercel: vercelApplicable,
          auto_deploy: vercelApplicable,
          ...(siteType === "application"
            ? {
                programming_language: langageApplication,
                ...(langageApplication === "other" ? { programming_language_other: autreLangage.trim() } : {}),
              }
            : {}),
          ...(planId ? { plan_id: planId } : {}),
        }),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok) {
        setSuggestionsNom(
          Array.isArray(data?.suggestions)
            ? data.suggestions.filter((valeur: unknown): valeur is string => typeof valeur === "string")
            : [],
        );
        throw new Error(typeof data?.error === "string" ? data.error : "Le provisionnement a échoué.");
      }

      const nouvelleCredential: Credential = {
        key: data.credential.key,
        secret: data.credential.secret,
        site_id: data.site_id,
      };
      setCredential(nouvelleCredential);
      setAccesClient(data.client_access);

      if (data.deploiement) {
        setDeploiement({
          github_repository: data.deploiement.github_repository,
          vercel_project: typeof data.deploiement.vercel_project === "string"
            ? data.deploiement.vercel_project
            : null,
          website_url: typeof data.deploiement.website_url === "string"
            ? data.deploiement.website_url
            : null,
          invitation_sent: data.deploiement.invitation_sent,
          deployment_status: data.deploiement.deployment_status === "queued" ||
            data.deploiement.deployment_status === "ready" ||
            data.deploiement.deployment_status === "error"
            ? data.deploiement.deployment_status
            : null,
          deployment_id: typeof data.deploiement.deployment_id === "string"
            ? data.deploiement.deployment_id
            : null,
          avertissement: typeof data.deploiement.avertissement === "string"
            ? data.deploiement.avertissement
            : null,
        });
      }
      if (data.deploiement_erreur) {
        setAvertissement(data.deploiement
          ? `Les ressources ont été créées, mais une étape signale : ${data.deploiement_erreur}`
          : `L’espace et le site ont été créés, mais la ressource demandée n’a pas pu être créée : ${data.deploiement_erreur}`);
      } else if (data.deploiement?.avertissement) {
        setAvertissement(String(data.deploiement.avertissement));
      }

      onProvisioned();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Une erreur est survenue lors de la création.");
    } finally {
      setBusy(false);
    }
  }

  if (!formulaireOuvert || typeof document === "undefined") return null;

  return createPortal(
    <dialog
      className={styles.modalOverlay}
      ref={modalRef}
      aria-labelledby="modal-titre-provision"
      onCancel={(event) => {
        event.preventDefault();
        reinitialiser();
      }}>
      <div className={styles.modalBoite}>
        <div className={styles.modalEntete}>
          <div className={styles.titreGroupe}>
            <h2 id="modal-titre-provision">
              {credential ? "Espace client créé" : "Nouveau client et projet"}
            </h2>
            <p>
              {credential
                ? deploiement
                  ? deploiement.vercel_project
                    ? statutAffiche === "ready"
                      ? "Le dépôt et le projet existent ; Vercel confirme que le déploiement est prêt."
                      : statutAffiche === "error"
                        ? "Le dépôt existe, mais le dernier statut Vercel signale une erreur."
                        : verificationEtat
                          ? "Le dépôt existe. Vérification du déploiement Vercel en cours."
                          : "Le dépôt et le projet existent ; le premier déploiement attend la confirmation de Vercel."
                    : "L’espace et le dépôt GitHub sont prêts. Aucun projet Vercel n’a été créé."
                  : error
                    ? "L’espace et le site sont créés, mais l’automatisation GitHub/Vercel n’a pas abouti."
                    : deploiementDemande
                      ? "L’espace et le site sont créés ; vérifiez l’état des ressources demandées."
                      : "L’espace et le site sont créés sans dépôt GitHub ni projet Vercel."
                : "Crée un espace client, puis choisis séparément le dépôt GitHub et le déploiement Vercel."}
            </p>
          </div>
          <button className={styles.boutonFermer} type="button" onClick={reinitialiser} disabled={busy} aria-label="Fermer">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Corps du modal */}
        <div className={styles.modalCorps}>
          {error && <div className="notice warning" role="alert">{error}</div>}
          {suggestionsNom.length > 0 && (
            <div className="notice" role="status">
              Reprendre un nom disponible :{" "}
              {suggestionsNom.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  className="text-button"
                  onClick={() => reprendreNom(suggestion)}>
                  {suggestion}
                </button>
              ))}
            </div>
          )}
          {avertissement && <div className="notice warning" role="status">{avertissement}</div>}
          {plansEnCours && (
            <ChargementConsole
              variante="ligne"
              titre="Chargement du catalogue des forfaits"
              description="Lecture des offres disponibles pour ce site…"
            />
          )}
          {erreurPlans && (
            <div className="notice warning" role="alert">
              {erreurPlans}{" "}
              <button
                className="text-button"
                type="button"
                onClick={() => {
                  setErreurPlans(null);
                }}>
                Réessayer
              </button>
            </div>
          )}

          {busy && (
            <div className={styles.progressionConteneur} role="status" aria-live="polite">
              <div className={styles.etapeItem}>
                <Spinner taille={18} libelle="Création du site en cours" />
                <span>
                  {deploiementDemande
                    ? vercelApplicable
                      ? "Création de l’espace, du dépôt GitHub et du projet Vercel."
                      : "Création de l’espace et du dépôt GitHub."
                    : "Création de l’espace client, du site et des accès sécurisés."}
                  {secondesEcoulees > 0 ? ` · ${secondesEcoulees} s` : ""}
                </span>
              </div>
              <small style={{ color: "var(--muted)", fontSize: 12 }}>
                {deploiementDemande
                  ? vercelApplicable
                    ? "GitHub et Vercel sont lancés ensemble ; le build Vercel continue en arrière-plan."
                    : "Le dépôt GitHub est créé sans lancer de déploiement Vercel."
                  : "Les identifiants sécurisés sont générés pendant cette opération."}
              </small>
            </div>
          )}

          {/* Écran de Succès Final */}
          {!busy && credential && (
            <div className={styles.succesConteneur}>
              <div className={styles.succesBanniere}>
                <div className={styles.succesIcone}>{statutAffiche === "error" ? "!" : "✓"}</div>
                <div>
                  <strong>
                    {deploiement?.vercel_project
                      ? "Dépôt GitHub et projet Vercel créés."
                      : deploiement
                        ? "Dépôt GitHub créé."
                        : "Espace et site client créés."}
                  </strong>
                  <p style={{ margin: "2px 0 0", fontSize: 13, color: "var(--muted)" }}>
                    {deploiement?.vercel_project
                      ? statutAffiche === "ready"
                        ? `Le déploiement de « ${name} » est confirmé par Vercel.`
                        : statutAffiche === "error"
                          ? `Vercel signale une erreur pour « ${name} ». Le projet et les ressources sont conservés.`
                          : `Le déploiement de « ${name} » attend la confirmation du webhook Vercel.`
                      : deploiement
                        ? siteType === "application"
                          ? `Dépôt créé pour ${langageApplication === "other" ? autreLangage || "un autre langage" : LANGAGES_APPLICATIONS.find((langage) => langage.id === langageApplication)?.label}. Le choix est enregistré dans le dépôt ; le code natif reste à initialiser.`
                          : "Le dépôt est prêt. Aucun déploiement Vercel n’a été demandé."
                        : deploiementDemande
                          ? "La création des ressources demandées a échoué ou n’a pas été confirmée ; consultez l’avertissement."
                          : "Aucun dépôt GitHub ni déploiement Vercel n’a été demandé."}
                  </p>
                </div>
              </div>

              {deploiement?.vercel_project && (
                <div className={styles.succesLienCarte} role="status" aria-live="polite">
                  <div className={styles.succesLienLabel}>
                    <span
                      aria-hidden="true"
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: "50%",
                        display: "inline-block",
                        background: statutAffiche === "ready"
                          ? "#3fb950"
                          : statutAffiche === "error" ? "#f85149" : "var(--warning)",
                      }}
                    />
                    État du déploiement Vercel
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", justifyContent: "flex-end" }}>
                    <strong style={{ fontSize: 13 }}>
                      {statutAffiche === "ready"
                        ? "Prêt"
                        : statutAffiche === "error" ? "Erreur" : "En cours de déploiement"}
                    </strong>
                    <small className="muted">
                      {derniereVerification
                        ? `Vérifié à ${derniereVerification.toLocaleTimeString("fr-FR")}`
                        : "Vérification automatique en attente"}
                    </small>
                    <button
                      className="text-button"
                      type="button"
                      disabled={verificationEtat || !credential}
                      onClick={() => {
                        if (credential) void verifierEtat(credential.site_id);
                      }}>
                      {verificationEtat ? "Vérification…" : "Vérifier maintenant"}
                    </button>
                  </div>
                </div>
              )}

              {erreurVerification && (
                <div className="notice warning" role="status">{erreurVerification}</div>
              )}

              {deploiement && (
                <div className={styles.succesLiensGrid}>
                  <div className={styles.succesLienCarte}>
                    <div className={styles.succesLienLabel}>
                      <span aria-hidden="true">⌘</span> Dépôt GitHub dédié
                    </div>
                    {liensDeploiement?.github ? (
                      <a className={styles.succesLienUrl} href={liensDeploiement.github} target="_blank" rel="noreferrer noopener">
                        {deploiement.github_repository.replace("https://github.com/", "")} ↗
                      </a>
                    ) : <code>{deploiement.github_repository}</code>}
                  </div>

                  {deploiement.vercel_project && deploiement.website_url ? (
                    <>
                      <div className={styles.succesLienCarte}>
                        <div className={styles.succesLienLabel}>
                          <span aria-hidden="true">▲</span> Adresse du site Vercel
                        </div>
                        {liensDeploiement?.site ? (
                          <a className={styles.succesLienUrl} href={liensDeploiement.site} target="_blank" rel="noreferrer noopener">
                            {deploiement.website_url} ↗
                          </a>
                        ) : <code>{deploiement.website_url}</code>}
                      </div>

                      {liensDeploiement?.build && etatDeploiement?.deployment_url !== deploiement.website_url && (
                        <div className={styles.succesLienCarte}>
                          <div className={styles.succesLienLabel}>URL du build Vercel</div>
                          <a className={styles.succesLienUrl} href={liensDeploiement.build} target="_blank" rel="noreferrer noopener">
                            {etatDeploiement?.deployment_url?.replace(/^https?:\/\//, "")} ↗
                          </a>
                        </div>
                      )}

                      <div className={styles.succesLienCarte}>
                        <div className={styles.succesLienLabel}>
                          <span aria-hidden="true">▲</span> Projet Vercel
                        </div>
                        {liensDeploiement?.vercel ? (
                          <a className={styles.succesLienUrl} href={liensDeploiement.vercel} target="_blank" rel="noreferrer noopener">
                            Ouvrir le tableau de bord ↗
                          </a>
                        ) : <code>{deploiement.vercel_project}</code>}
                      </div>
                    </>
                  ) : null}
                </div>
              )}

              {accesClient && (
                <div
                  className={!accesClient.invitation_sent ? "notice warning" : undefined}
                  role={!accesClient.invitation_sent ? "alert" : "status"}
                  style={!accesClient.invitation_sent
                    ? undefined
                    : { fontSize: 13, color: "var(--ink-doux)", background: "var(--surface-2)", padding: "10px 14px", borderRadius: 8 }}>
                  {accesClient.invitation_sent
                    ? `Une invitation d’administration a été transmise à ${accesClient.email}.`
                    : accesClient.existing_account
                      ? `Le compte responsable ${accesClient.email} a été rattaché, mais aucun lien de connexion n’a été envoyé. Son accès n’est pas encore confirmé.`
                      : `Le compte responsable ${accesClient.email} a été préparé, mais aucune invitation n’a été confirmée. Le client ne peut pas encore activer son accès.`}
                </div>
              )}

              <div className={styles.cleZone}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong style={{ fontSize: 12.5 }}>Clés API du site client (privées)</strong>
                  <button className="text-button" type="button" onClick={() => void copierIdentifiants()}>
                    {copied ? "✓ Copié" : "Copier les identifiants"}
                  </button>
                </div>
                <textarea
                  readOnly
                  rows={2}
                  value={`MGS_SITE_KEY=${credential.key}\nMGS_SITE_SECRET=${credential.secret}`}
                  onFocus={(event) => event.currentTarget.select()}
                  style={{ fontFamily: "var(--font-mono)", fontSize: 12, resize: "none" }}
                />
                <small style={{ color: "var(--muted)", fontSize: 11 }}>
                  Note : Le secret ne sera plus affiché après fermeture. Copiez-le si vous devez configurer un environnement local.
                </small>
              </div>
            </div>
          )}

          {/* Formulaire de saisie */}
          {!busy && !credential && (
            <form id="form-provisionner-client" className="stack" onSubmit={(e) => void provisionner(e)}>
              {/* Aperçu en direct */}
              <div className={styles.apercuLive}>
                <div className={styles.apercuEntete}>
                  <div>
                    <span className={styles.apercuTitre}>Votre espace est prêt à être configuré</span>
                    <span className={styles.apercuDescription}>
                      {siteType === "application"
                        ? "Application mobile : dépôt GitHub uniquement, sans publication sur Vercel."
                        : "Choisis séparément les ressources à créer pour ce projet."}
                    </span>
                  </div>
                  <span className={styles.apercuBadge}>Aperçu en direct</span>
                </div>
                <div className={styles.apercuRessources}>
                  {creerDepotGithub && (
                    <div className={styles.apercuRessource}>
                      <span className={styles.apercuRessourceIcone} aria-hidden="true">⌘</span>
                      <span className={styles.apercuRessourceTexte}>
                        <span>Dépôt GitHub privé</span>
                        <code>{repoGithubPrevu}</code>
                      </span>
                    </div>
                  )}
                  {deployerSurVercel && siteType !== "application" && (
                    <div className={styles.apercuRessource}>
                      <span className={styles.apercuRessourceIcone} aria-hidden="true">▲</span>
                      <span className={styles.apercuRessourceTexte}>
                        <span>Adresse Vercel prévue</span>
                        <code>{urlVercelPrevue}</code>
                      </span>
                    </div>
                  )}
                  {!creerDepotGithub && !(deployerSurVercel && siteType !== "application") && (
                    <p className={styles.apercuDescription}>Aucune ressource externe ne sera créée automatiquement.</p>
                  )}
                </div>
              </div>

              <section className={styles.sectionFormulaire} aria-labelledby="identite-client-titre">
                <div className={styles.sectionEntete}>
                  <span className={styles.sectionEtape}>01</span>
                  <div>
                    <h3 id="identite-client-titre">Identité du client</h3>
                    <p>Ces informations servent à créer son espace et son site.</p>
                  </div>
                </div>
                <div className={styles.formulaireGrille}>
                  <label className={styles.champLabel}>Nom du client ou de l’entreprise
                    <input
                      required
                      minLength={2}
                      maxLength={120}
                      value={name}
                      onChange={(e) => modifierNom(e.target.value)}
                      placeholder="Ex. Faso Mode SARL"
                    />
                  </label>

                  <label className={styles.champLabel}>Nom public du site ou de la marque
                    <input
                      required
                      minLength={2}
                      maxLength={120}
                      value={siteName}
                      onChange={(e) => modifierSiteName(e.target.value)}
                      placeholder="Ex. Faso Mode"
                    />
                  </label>
                </div>
              </section>

              <section className={styles.sectionFormulaire} aria-labelledby="acces-client-titre">
                <div className={styles.sectionEntete}>
                  <span className={styles.sectionEtape}>02</span>
                  <div>
                    <h3 id="acces-client-titre">Identifiant et accès</h3>
                    <p>L’identifiant technique forme l’adresse du projet et le nom du dépôt.</p>
                  </div>
                </div>
                <div className={styles.formulaireGrille}>
                  <label className={styles.champLabel}>Identifiant technique
                    <input
                      required
                      pattern="[a-z0-9]+(-[a-z0-9]+)*"
                      value={slug}
                      onChange={(e) => modifierIdentifiantClient(e.target.value)}
                      placeholder="faso-mode"
                    />
                  </label>

                  <label className={styles.champLabel}>E-mail du responsable client
                    <input
                      type="email"
                      required
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      placeholder="directeur@fasomode.com"
                    />
                  </label>
                </div>
                {!vercelApplicable && (
                  <label className={styles.champLabel} htmlFor="adresse-site-client">
                    Adresse HTTPS du portail client avec authentification
                    <input
                      id="adresse-site-client"
                      type="url"
                      inputMode="url"
                      autoComplete="url"
                      required
                      pattern="https://.+"
                      title="Saisissez une adresse publique commençant par https://."
                      value={siteUrl}
                      onChange={(event) => setSiteUrl(event.target.value)}
                      placeholder="https://exemple.com"
                      aria-describedby="adresse-site-client-aide"
                    />
                    <small id="adresse-site-client-aide" className="muted">
                      Le site doit répondre sur /auth/callback. Pour une application mobile, indiquez le portail web client relié à l’application, pas l’URL brute de son API.
                    </small>
                  </label>
                )}
              </section>

              {/* Sélecteur de categorie et type de projet */}
              <section className={styles.sectionFormulaire} aria-labelledby="type-projet-label">
                <div className={styles.sectionEntete}>
                  <span className={styles.sectionEtape}>03</span>
                  <div>
                    <h3 id="type-projet-label">Catégorie et type de projet</h3>
                    <p>Choisissez le format qui correspond au besoin du client.</p>
                  </div>
                </div>
                <div className={styles.choixTypes}>
                  <div className={styles.groupeTypes}>
                    <h4 className={styles.groupeTypesTitre}>Projet web</h4>
                    <p className={styles.groupeTypesDescription}>
                      Site ou plateforme web : le socle commun peut être créé sur GitHub et déployé sur Vercel.
                    </p>
                    <div className={styles.grilleTypes} role="group" aria-label="Types de projets web">
                      {TYPES_INFOS.filter((item) => item.id !== "application").map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className={`${styles.carteType} ${siteType === item.id ? styles.carteTypeActive : ""}`}
                          aria-pressed={siteType === item.id}
                          aria-label={`${item.label}. ${item.desc}`}
                          onClick={() => setSiteType(item.id)}>
                          <span className={styles.carteTypeIcone} aria-hidden="true">{item.icon}</span>
                          <span className={styles.carteTypeContenu}>
                            <span className={styles.carteTypeCategorie}>{item.categorie}</span>
                            <span className={styles.carteTypeNom}>{item.label}</span>
                            <span className={styles.carteTypeDesc}>{item.desc}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className={styles.groupeTypesMobile}>
                    <div>
                      <h4 className={styles.groupeTypesTitre}>Application mobile</h4>
                      <p className={styles.groupeTypesDescription}>
                        Un projet Android ou iOS distinct d’un site web ; il ne sera pas déployé sur Vercel.
                      </p>
                    </div>
                    {TYPES_INFOS.filter((item) => item.id === "application").map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className={`${styles.carteType} ${siteType === item.id ? styles.carteTypeActive : ""}`}
                        aria-pressed={siteType === item.id}
                        aria-label={`${item.label}. ${item.desc}`}
                        onClick={() => {
                          setSiteType(item.id);
                          setDeployerSurVercel(false);
                        }}>
                        <span className={styles.carteTypeIcone} aria-hidden="true">{item.icon}</span>
                        <span className={styles.carteTypeContenu}>
                          <span className={styles.carteTypeCategorie}>{item.categorie}</span>
                          <span className={styles.carteTypeNom}>{item.label}</span>
                          <span className={styles.carteTypeDesc}>{item.desc}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
                <p className={styles.noteModele}>
                  Les types web partent du même socle Next.js avec le connecteur client : les fonctions de boutique ou métier ne sont pas préconfigurées. L’application mobile n’est pas déployée sur Vercel.
                </p>
                <div
                  className={styles.apercuPalette}
                  data-modele={siteType}
                  aria-label={`Palette du modèle ${TYPES_INFOS.find((item) => item.id === siteType)?.label ?? siteType}`}>
                  <div className={styles.apercuPaletteVisuel} aria-hidden="true">
                    <span className={styles.apercuPaletteOrbe} />
                    <span className={styles.apercuPaletteForme} />
                  </div>
                  <div className={styles.apercuPaletteTexte}>
                    <span className={styles.apercuPaletteLibelle}>Palette du modèle sélectionné</span>
                    <strong>{TYPES_INFOS.find((item) => item.id === siteType)?.label}</strong>
                    <span>Un aperçu des couleurs du site généré, à personnaliser ensuite.</span>
                  </div>
                </div>
              </section>

              {siteType === "application" && (
                <section className={styles.sectionFormulaire} aria-labelledby="langage-mobile-titre">
                  <div className={styles.sectionEntete}>
                    <span className={styles.sectionEtape}>04</span>
                    <div>
                      <h3 id="langage-mobile-titre">Langage de l’application</h3>
                      <p>
                        {creerDepotGithub
                          ? "Le choix sera noté dans le dépôt. Le code de démarrage natif n’est pas encore généré."
                          : "Le langage sera noté dans le dossier client. Le code de démarrage natif n’est pas encore généré."}
                      </p>
                    </div>
                  </div>
                  <label className={styles.champLabel} htmlFor="langage-application">
                    Technologie souhaitée
                    <select
                      id="langage-application"
                      value={langageApplication}
                      onChange={(event) => setLangageApplication(event.target.value as LangageApplication)}>
                      {LANGAGES_APPLICATIONS.map((langage) => (
                        <option key={langage.id} value={langage.id}>{langage.label}</option>
                      ))}
                    </select>
                  </label>
                  {langageApplication === "other" && (
                    <label className={styles.champLabel} htmlFor="autre-langage">
                      Précise le langage
                      <input
                        id="autre-langage"
                        required
                        minLength={2}
                        maxLength={60}
                        value={autreLangage}
                        onChange={(event) => setAutreLangage(event.target.value)}
                        placeholder="Ex. Dart, C# ou Unity"
                      />
                    </label>
                  )}
                  <p className={styles.noteLangage}>
                    {creerDepotGithub
                      ? "Un dépôt GitHub privé sera créé. Flutter, Kotlin, Swift et les autres langages sont enregistrés comme choix de projet ; le modèle de code spécifique reste à initialiser."
                      : "Aucun dépôt GitHub ne sera créé. Le langage est conservé dans le dossier client ; Flutter, Kotlin, Swift et les autres modèles de code restent à initialiser."}
                  </p>
                </section>
              )}

              <section className={styles.sectionFormulaire} aria-labelledby="deploiement-titre">
                <div className={styles.sectionEntete}>
                  <span className={styles.sectionEtape}>{siteType === "application" ? "05" : "04"}</span>
                  <div>
                    <h3 id="deploiement-titre">Création et déploiement</h3>
                    <p>Le dépôt GitHub et la publication Vercel sont deux choix distincts.</p>
                  </div>
                </div>
                <label className={styles.switchAutomatisation} htmlFor="switch-github">
                  <input
                    type="checkbox"
                    id="switch-github"
                    checked={creerDepotGithub}
                    onChange={(event) => {
                      setCreerDepotGithub(event.target.checked);
                      if (!event.target.checked) setDeployerSurVercel(false);
                    }}
                  />
                  <span className={styles.switchInfo}>
                    <span className={styles.switchTitre}>Créer un dépôt privé sur GitHub</span>
                    <span className={styles.switchDesc}>Crée automatiquement le dépôt du projet dans le compte configuré.</span>
                  </span>
                  <span className={`${styles.switchEtat} ${creerDepotGithub ? styles.switchEtatActif : ""}`}>
                    {creerDepotGithub ? "Activé" : "Désactivé"}
                  </span>
                </label>
                <label
                  className={`${styles.switchAutomatisation} ${siteType === "application" || !creerDepotGithub ? styles.switchDesactive : ""}`}
                  htmlFor="switch-vercel">
                  <input
                    type="checkbox"
                    id="switch-vercel"
                    checked={deployerSurVercel && siteType !== "application"}
                    disabled={siteType === "application" || !creerDepotGithub}
                    onChange={(event) => setDeployerSurVercel(event.target.checked)}
                  />
                  <span className={styles.switchInfo}>
                    <span className={styles.switchTitre}>Créer le projet et déployer sur Vercel</span>
                    <span className={styles.switchDesc}>
                      {siteType === "application"
                        ? "Non disponible pour une application mobile native : elle ne sera pas déployée sur Vercel."
                        : creerDepotGithub
                          ? "Crée un projet Vercel lié au dépôt GitHub et lance le premier déploiement."
                          : "Active d’abord la création du dépôt GitHub pour pouvoir le relier à Vercel."}
                    </span>
                  </span>
                  <span className={`${styles.switchEtat} ${deployerSurVercel && siteType !== "application" ? styles.switchEtatActif : ""}`}>
                    {siteType === "application" ? "Non applicable" : deployerSurVercel ? "Activé" : "Désactivé"}
                  </span>
                </label>
              </section>

              {/* Forfait optionnel */}
              {plansCompatibles.length > 0 && (
                <section className={styles.sectionFormulaire} aria-labelledby="forfait-client-titre">
                  <div className={styles.sectionEntete}>
                    <span className={styles.sectionEtape}>{siteType === "application" ? "06" : "05"}</span>
                    <div>
                      <h3 id="forfait-client-titre">Abonnement</h3>
                      <p>Facultatif : vous pourrez aussi le configurer plus tard.</p>
                    </div>
                  </div>
                  <label className={styles.champLabel}>Forfait
                    <select value={planId} onChange={(e) => setPlanId(e.target.value)}>
                      <option value="">Aucun forfait pour le moment</option>
                      {plansCompatibles.map((plan) => (
                        <option key={plan.id} value={plan.id}>
                          {plan.name} · {new Intl.NumberFormat("fr-FR", { style: "currency", currency: plan.currency, maximumFractionDigits: 0 }).format(plan.price_cents / 100)} / {plan.billing_interval === "month" ? "mois" : "an"}
                        </option>
                      ))}
                    </select>
                  </label>
                </section>
              )}
            </form>
          )}
        </div>

        {/* Pied du modal */}
        <div className={styles.modalPied}>
          {credential ? (
            <button className={styles.boutonLancer} type="button" onClick={reinitialiser}>
              Terminer et voir dans le tableau de bord
            </button>
          ) : (
            <>
              <button className={styles.boutonFermer} type="button" onClick={fermer} disabled={busy}>
                Annuler
              </button>
              <button
                className={styles.boutonLancer}
                type="submit"
                form="form-provisionner-client"
                disabled={busy || !name.trim() || !adminEmail.trim()}>
                {busy
                  ? "Création en cours…"
                  : deployerSurVercel && siteType !== "application"
                    ? "Créer le client et déployer sur Vercel"
                    : creerDepotGithub
                      ? "Créer le client et le dépôt GitHub"
                      : "Créer l’espace et le site"}
              </button>
            </>
          )}
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
