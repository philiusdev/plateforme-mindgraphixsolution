"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import { Badge, Bouton, Confirmation, EtatVide, Squelette } from "@/components/ui";
import {
  decrireStatutAbonnement,
  formaterMontant,
  formaterTarif,
  LIBELLES_TYPES_SITE,
  MODULES_CMS,
  TYPES_SITE,
  type EntitlementsCms,
  type ModuleCms,
  type LignePlan,
  type TypeSite,
} from "@/lib/agency-shared-contract";
import styles from "./admin-billing-formules.module.css";
import { PanneauConsole } from "./admin/console-ui";
import { estAnnulationStepUp, fetchAvecReauthentification } from "./admin/reauthentification";
import { resumerLimitesCms } from "@/lib/cms-entitlements";

const TYPES_SITE_SET = new Set<string>(TYPES_SITE);
const LIBELLES_MODULES_CMS: Record<ModuleCms, string> = {
  pages: "Pages",
  seo: "SEO",
  medias: "Medias",
  catalogue: "Catalogue",
  commandes: "Commandes",
  reglages_boutique: "Réglages boutique",
  reglages_application: "Réglages application",
};

/**
 * Une formule et ce que l'agent doit savoir avant de la toucher.
 *
 * La formule elle-meme est `LignePlan` du contrat partage, sans type local
 * pour la recopier : c'est cette meme forme que `formulerTarif` et
 * `decrireStatutAbonnement` savent lire, et que la route renvoie. Les champs
 *rajoutes par le panneau portent tous sur la lecture qu'il fait, pas sur la
 * formule.
 */
type Formule = LignePlan & {
  prestations: { id: string; code: string; title: string; is_active: boolean }[];
  prestations_tronque: boolean;
  abonnements_total: number;
  abonnements_par_statut: Record<string, number>;
  abonnements_tronque: boolean;
  /**
   * Le plafond que la route a applique au compte, et qu'elle renvoie pour que
   * ce panneau n'ait pas son propre chiffre : le message « au moins N
   * abonnements » doit venir de la lecture qui a ete coupee, pas d'une constante
   * recopiee dans un composant — elle serait fausse des la premiere hausse du
   * plafond, sans que rien ne le dise.
   */
  abonnements_plafond: number;
};

type Formulaire = {
  id: string | null;
  code: string;
  name: string;
  description: string;
  prix: string;
  prixCreation: string;
  periode: "month" | "year";
  jours_essai: string;
  caracteristiques: string;
  compatible_site_types: TypeSite[];
  cms_entitlements: EntitlementsCms;
};

const VIDE: Formulaire = {
  id: null,
  code: "",
  name: "",
  description: "",
  prix: "",
  prixCreation: "",
  periode: "month",
  jours_essai: "5",
  caracteristiques: "",
  compatible_site_types: [...TYPES_SITE],
  cms_entitlements: { modules: [], limits: {} },
};

function lireFormules(brut: unknown): { lignes: Formule[]; tronque: boolean } | null {
  if (!brut || typeof brut !== "object") return null;
  const resultat = brut as { formules?: unknown; catalogue_tronque?: unknown };
  if (!Array.isArray(resultat.formules)) return null;
  const lignes: Formule[] = [];
  for (const element of resultat.formules) {
    if (!element || typeof element !== "object") return null;
    const ligne = element as Record<string, unknown>;
    // Contrat reel de mgs-vps (`GET /v1/admin/agency/formules`) : le prix
    // arrive sous `amount_cents` et la periode sous `interval`. Les noms
    // `price_cents`/`billing_interval` restent acceptes (reponse complete
    // du tableau de bord) ; sans ce repli, chaque ligne etait rejetee et
    // le panneau affichait une panne alors que les formules existent.
    const prix = typeof ligne.price_cents === "number" ? ligne.price_cents
      : typeof ligne.amount_cents === "number" ? ligne.amount_cents
      : null;
    const periode = ligne.billing_interval ?? ligne.interval;
    if (
      typeof ligne.id !== "string" ||
      typeof ligne.code !== "string" ||
      typeof ligne.name !== "string" ||
      prix === null ||
      (periode !== "month" && periode !== "year")
    ) {
      return null;
    }
    const plan: LignePlan = {
      id: ligne.id,
      code: ligne.code,
      name: ligne.name,
      description: typeof ligne.description === "string" ? ligne.description : null,
      price_cents: prix,
      currency: typeof ligne.currency === "string" ? ligne.currency : "XOF",
      setup_price_cents:
        typeof ligne.setup_price_cents === "number" && Number.isSafeInteger(ligne.setup_price_cents)
          ? ligne.setup_price_cents
          : null,
      billing_interval: periode,
      features: Array.isArray(ligne.features) ? ligne.features.filter((feature): feature is string => typeof feature === "string") : [],
      trial_days: typeof ligne.trial_days === "number" ? ligne.trial_days : 0,
      is_active: ligne.is_active === true,
      sort_order: typeof ligne.sort_order === "number" ? ligne.sort_order : 0,
      created_at: typeof ligne.created_at === "string" ? ligne.created_at : "",
      compatible_site_types: Array.isArray(ligne.compatible_site_types)
        ? ligne.compatible_site_types.filter((value): value is TypeSite => TYPES_SITE_SET.has(value as TypeSite))
        : [...TYPES_SITE],
      cms_entitlements: (() => {
        const brut = ligne.cms_entitlements;
        if (!brut || typeof brut !== "object") return { modules: [], limits: {} };
        const valeur = brut as Record<string, unknown>;
        const modules = Array.isArray(valeur.modules)
          ? valeur.modules.filter((module): module is ModuleCms => typeof module === "string" && (MODULES_CMS as readonly string[]).includes(module))
          : [];
        const limitesBrutes = valeur.limits && typeof valeur.limits === "object" ? valeur.limits as Record<string, unknown> : {};
        const limits: EntitlementsCms["limits"] = {};
        for (const cle of ["pages", "produits", "medias_mo"] as const) {
          const limite = limitesBrutes[cle];
          if (typeof limite === "number" && Number.isFinite(limite) && limite >= 0) limits[cle] = limite;
        }
        return { modules, limits };
      })(),
    };
    const parStatut = Object.fromEntries(
      Object.entries(
        ligne.abonnements_par_statut && typeof ligne.abonnements_par_statut === "object"
          ? (ligne.abonnements_par_statut as Record<string, unknown>)
          : {},
      ).filter((entree): entree is [string, number] => typeof entree[1] === "number"),
    );
    lignes.push({
      ...plan,
      prestations: Array.isArray(ligne.prestations)
        ? ligne.prestations.filter((service): service is Formule["prestations"][number] => {
            if (!service || typeof service !== "object") return false;
            const valeur = service as Record<string, unknown>;
            return (
              typeof valeur.id === "string" &&
              typeof valeur.code === "string" &&
              typeof valeur.title === "string" &&
              typeof valeur.is_active === "boolean"
            );
          })
        : [],
      prestations_tronque: ligne.prestations_tronque === true,
      // La lecture mgs ne renvoie pas de total par formule : il se deduit
      // du compte par statut qu'elle renvoie, jamais d'un zero par defaut.
      abonnements_total: typeof ligne.abonnements_total === "number"
        ? ligne.abonnements_total
        : Object.values(parStatut).reduce((somme, nombre) => somme + nombre, 0),
      abonnements_par_statut: parStatut,
      abonnements_tronque: ligne.abonnements_tronque === true,
      abonnements_plafond:
        typeof ligne.abonnements_plafond === "number" && ligne.abonnements_plafond > 0 ? ligne.abonnements_plafond : 0,
    });
  }
  return { lignes, tronque: resultat.catalogue_tronque === true };
}

function brouillonDepuis(formule: Formule): Formulaire {
  return {
    id: formule.id,
    code: formule.code,
    name: formule.name,
    description: formule.description ?? "",
    prix: String(formule.price_cents / 100),
    prixCreation: formule.setup_price_cents === null || formule.setup_price_cents === undefined ? "" : String(formule.setup_price_cents / 100),
    periode: formule.billing_interval,
    jours_essai: String(formule.trial_days),
    caracteristiques: formule.features.join("\n"),
    compatible_site_types: formule.compatible_site_types ?? [...TYPES_SITE],
    cms_entitlements: {
      modules: [...(formule.cms_entitlements?.modules ?? [])],
      limits: { ...(formule.cms_entitlements?.limits ?? {}) },
    },
  };
}

export function AdminBillingFormules({ peutGerer = false }: { peutGerer?: boolean }) {
  const [formules, setFormules] = useState<Formule[]>([]);
  const [tronque, setTronque] = useState(false);
  const [formulaire, setFormulaire] = useState<Formulaire | null>(null);
  const [chargement, setChargement] = useState(true);
  const [ecriture, setEcriture] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<Formule | null>(null);

  const relire = useCallback(async () => {
    setChargement(true);
    setErreur(null);
    try {
      const reponse = await fetch("/api/admin/agency/formules", { cache: "no-store" });
      const corps = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        setErreur(typeof corps?.error === "string" ? corps.error : "Le catalogue des forfaits est momentanément indisponible.");
        return;
      }
      const catalogue = lireFormules(corps);
      if (!catalogue) {
        setErreur("Le catalogue des forfaits a renvoyé une réponse illisible.");
        return;
      }
      setFormules(catalogue.lignes);
      setTronque(catalogue.tronque);
    } catch {
      setErreur("Le catalogue des forfaits n’a pas pu être lu. Vérifiez la connexion, puis réessayez.");
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => {
    const initialisation = window.setTimeout(() => void relire(), 0);
    return () => window.clearTimeout(initialisation);
  }, [relire]);

  async function enregistrer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!formulaire) return;
    setEcriture(true);
    setErreur(null);
    const nom = formulaire.name.trim();
    const code = formulaire.code.trim().toLowerCase();
    const prix = Number(formulaire.prix);
    const prixCreation = formulaire.prixCreation.trim() === "" ? null : Number(formulaire.prixCreation);
    const jours = Number(formulaire.jours_essai);
    const caracteristiques = formulaire.caracteristiques
      .split(/\r?\n/)
      .map((ligne) => ligne.trim())
      .filter(Boolean);

    if (
      !nom ||
      !Number.isFinite(prix) ||
      prix < 0 ||
      !Number.isInteger(prix) ||
      (prixCreation !== null && (!Number.isFinite(prixCreation) || prixCreation < 0 || !Number.isInteger(prixCreation))) ||
      !Number.isInteger(jours)
    ) {
      setErreur("Vérifiez le nom, les prix entiers en F CFA et le nombre de jours d’essai.");
      document.getElementById(!nom ? "formule-nom" : !Number.isFinite(prix) || prix < 0 || !Number.isInteger(prix) ? "formule-prix" : prixCreation !== null && (!Number.isFinite(prixCreation) || prixCreation < 0 || !Number.isInteger(prixCreation)) ? "formule-prix-creation" : "formule-jours-essai")?.focus();
      setEcriture(false);
      return;
    }
    if (caracteristiques.length > 20) {
      setErreur("Une formule peut porter 20 caractéristiques au maximum.");
      document.getElementById("formule-caracteristiques")?.focus();
      setEcriture(false);
      return;
    }
    for (const [cle, limite] of Object.entries(formulaire.cms_entitlements.limits)) {
      if (typeof limite !== "number" || !Number.isFinite(limite) || limite < 0) {
        setErreur("Les limites CMS doivent être des nombres positifs.");
        setEcriture(false);
        return;
      }
    }

    const corps: Record<string, unknown> = {
      kind: formulaire.id ? "formule_modifier" : "formule_creer",
      code,
      name: nom,
      description: formulaire.description.trim(),
      setup_price_cents: prixCreation === null ? null : Math.round(prixCreation * 100),
      price_cents: Math.round(prix * 100),
      billing_interval: formulaire.periode,
      trial_days: jours,
      caracteristiques,
      compatible_site_types: formulaire.compatible_site_types,
      cms_entitlements: formulaire.cms_entitlements,
    };
    if (formulaire.id) corps.id = formulaire.id;

    try {
      const reponse = await fetchAvecReauthentification("/api/admin/agency/formules", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(corps),
      });
      // Échap : aucun code saisi, le forfait n'est pas enregistré.
      if (estAnnulationStepUp(reponse)) return;
      const resultat = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        setErreur(typeof resultat?.error === "string" ? resultat.error : "Le forfait n’a pas été enregistré.");
        document.getElementById("formule-code")?.focus();
        return;
      }
      setFormulaire(null);
      await relire();
    } catch {
      setErreur("Le forfait n’a pas pu être enregistré. Vérifiez la connexion, puis réessayez.");
      document.getElementById("formule-code")?.focus();
    } finally {
      setEcriture(false);
    }
  }

  async function definirActif(formule: Formule, actif: boolean) {
    setEcriture(true);
    setErreur(null);
    try {
      const reponse = await fetchAvecReauthentification("/api/admin/agency/formules", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "formule_activer", id: formule.id, is_active: actif }),
      });
      // Échap : aucun code saisi, l'état du forfait n'est pas modifié.
      if (estAnnulationStepUp(reponse)) return;
      const resultat = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        setErreur(typeof resultat?.error === "string" ? resultat.error : "L’état du forfait n’a pas été modifié.");
        setConfirmation(null);
        return;
      }
      setConfirmation(null);
      await relire();
    } catch {
      setErreur("L’état du forfait n’a pas pu être modifié. Vérifiez la connexion, puis réessayez.");
      setConfirmation(null);
    } finally {
      setEcriture(false);
    }
  }

  return (
    <PanneauConsole
      className={styles.panneau}
      titre="Forfaits de l’agence"
      description="Les frais de création sont ponctuels et confirmés au devis ; le prix par période est l’entretien récurrent. Les changements d’abonnement s’appliquent aux prochaines factures."
      actions={
        <div className={styles.actions}>
          {peutGerer ? <Bouton
            type="button"
            disabled={chargement || ecriture}
            onClick={() => setFormulaire(formulaire ? null : { ...VIDE })}
          >
            {formulaire ? "Fermer" : "Créer un forfait"}
          </Bouton> : null}
        </div>
      }
    >

      {erreur ? <p className="notice warning" role="alert" id="formules-erreur">{erreur}</p> : null}
      {tronque ? (
        <p className="notice warning" role="status">
          Le catalogue dépasse la limite d’affichage. Seules les premières formules sont visibles; le compte des prestations et abonnements l’indique aussi lorsqu’il est tronqué.
        </p>
      ) : null}

      {formulaire && peutGerer ? (
        <form className={`stack ${styles.formulaire}`} noValidate onSubmit={(event) => void enregistrer(event)}>
          <h3>{formulaire.id ? "Modifier le forfait" : "Nouveau forfait"}</h3>
          <div className={styles.grille}>
            <label>
              Code du forfait
              <input
                id="formule-code"
                required
                minLength={2}
                maxLength={64}
                pattern="[a-z0-9][a-z0-9_-]*"
                value={formulaire.code}
                disabled={Boolean(formulaire.id) || ecriture}
                onChange={(event) => setFormulaire({ ...formulaire, code: event.target.value })}
                placeholder={formulaire.id ? undefined : "ex: essentiel"}
              />
            </label>
            <label>
              Nom
              <input
                id="formule-nom"
                required
                minLength={3}
                maxLength={120}
                aria-invalid={erreur !== null && formulaire.name.trim().length < 3}
                aria-describedby={erreur !== null && formulaire.name.trim().length < 3 ? "formules-erreur" : undefined}
                value={formulaire.name}
                disabled={ecriture}
                onChange={(event) => setFormulaire({ ...formulaire, name: event.target.value })}
              />
            </label>
            <label>
              Entretien par période (F CFA)
              <input
                id="formule-prix"
                required
                type="number"
                inputMode="numeric"
                min={0}
                max={1000000}
                step={1}
                aria-invalid={erreur !== null && (!Number.isFinite(Number(formulaire.prix)) || Number(formulaire.prix) < 0 || !Number.isInteger(Number(formulaire.prix)))}
                aria-describedby={erreur !== null && (!Number.isFinite(Number(formulaire.prix)) || Number(formulaire.prix) < 0 || !Number.isInteger(Number(formulaire.prix))) ? "formules-erreur" : undefined}
                value={formulaire.prix}
                disabled={ecriture}
                onChange={(event) => setFormulaire({ ...formulaire, prix: event.target.value })}
              />
            </label>
            <label>
              Création du site, une fois (F CFA)
              <input
                id="formule-prix-creation"
                type="number"
                inputMode="numeric"
                min={0}
                max={1000000}
                step={1}
                aria-invalid={erreur !== null && formulaire.prixCreation.trim() !== "" && (!Number.isFinite(Number(formulaire.prixCreation)) || Number(formulaire.prixCreation) < 0 || !Number.isInteger(Number(formulaire.prixCreation)))}
                aria-describedby={erreur !== null && formulaire.prixCreation.trim() !== "" && (!Number.isFinite(Number(formulaire.prixCreation)) || Number(formulaire.prixCreation) < 0 || !Number.isInteger(Number(formulaire.prixCreation))) ? "formules-erreur" : undefined}
                value={formulaire.prixCreation}
                disabled={ecriture}
                onChange={(event) => setFormulaire({ ...formulaire, prixCreation: event.target.value })}
                placeholder="Facultatif"
              />
              <small>Prix de référence ponctuel, confirmé au devis. Vide si aucun frais de création n’est publié.</small>
            </label>
            <label>
              Période
              <select
                id="formule-periode"
                value={formulaire.periode}
                disabled={ecriture}
                onChange={(event) => setFormulaire({ ...formulaire, periode: event.target.value as Formulaire["periode"] })}
              >
                <option value="month">Mensuelle</option>
                <option value="year">Annuelle</option>
              </select>
            </label>
            <label>
              Jours d’essai
              <input
                id="formule-jours-essai"
                required
                type="number"
                inputMode="numeric"
                min={0}
                max={365}
                step={1}
                aria-invalid={erreur !== null && !Number.isInteger(Number(formulaire.jours_essai))}
                aria-describedby={erreur !== null && !Number.isInteger(Number(formulaire.jours_essai)) ? "formules-erreur" : undefined}
                value={formulaire.jours_essai}
                disabled={ecriture}
                onChange={(event) => setFormulaire({ ...formulaire, jours_essai: event.target.value })}
              />
              <small>5 jours par défaut pour les nouvelles formules. Changer cette valeur ne modifie pas les essais déjà commencés.</small>
            </label>
            <label className={styles.large}>
              Description
              <textarea
                id="formule-description"
                rows={3}
                maxLength={2000}
                value={formulaire.description}
                disabled={ecriture}
                onChange={(event) => setFormulaire({ ...formulaire, description: event.target.value })}
              />
            </label>
            <label className={styles.large}>
              Caractéristiques, une par ligne
              <textarea
                id="formule-caracteristiques"
                rows={5}
                aria-invalid={erreur !== null && formulaire.caracteristiques.split(/\r?\n/).map((ligne) => ligne.trim()).filter(Boolean).length > 20}
                aria-describedby={erreur !== null && formulaire.caracteristiques.split(/\r?\n/).map((ligne) => ligne.trim()).filter(Boolean).length > 20 ? "formules-erreur" : undefined}
                value={formulaire.caracteristiques}
                disabled={ecriture}
                onChange={(event) => setFormulaire({ ...formulaire, caracteristiques: event.target.value })}
              />
            </label>
            <fieldset className={styles.large}>
              <legend>Types de sites compatibles</legend>
              <p className="muted">Les anciens forfaits restent compatibles avec tous les types tant que vous ne modifiez pas ce choix.</p>
              {TYPES_SITE.map((type) => (
                <label key={type}>
                  <input
                    type="checkbox"
                    checked={formulaire.compatible_site_types.includes(type)}
                    disabled={ecriture}
                    onChange={(event) => setFormulaire({
                      ...formulaire,
                      compatible_site_types: event.target.checked
                        ? [...formulaire.compatible_site_types, type]
                        : formulaire.compatible_site_types.filter((item) => item !== type),
                    })}
                  />
                  {LIBELLES_TYPES_SITE[type]}
                </label>
              ))}
            </fieldset>
            <fieldset className={styles.large}>
              <legend>Modules CMS accordés</legend>
              {MODULES_CMS.map((module) => (
                <label key={module}>
                  <input
                    type="checkbox"
                    checked={formulaire.cms_entitlements.modules.includes(module)}
                    disabled={ecriture}
                    onChange={(event) => setFormulaire({
                      ...formulaire,
                      cms_entitlements: {
                        ...formulaire.cms_entitlements,
                        modules: event.target.checked
                          ? [...formulaire.cms_entitlements.modules, module]
                          : formulaire.cms_entitlements.modules.filter((item) => item !== module),
                      },
                    })}
                  />
                  {LIBELLES_MODULES_CMS[module]}
                </label>
              ))}
            </fieldset>
            <fieldset className={styles.large}>
              <legend>Limites CMS</legend>
              {([
                ["pages", "Pages"],
                ["produits", "Produits"],
                ["medias_mo", "Medias (Mo)"],
              ] as const).map(([cle, libelle]) => (
                <label key={cle}>
                  {libelle}
                  <input
                    id={`formule-limite-${cle}`}
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step={1}
                    value={formulaire.cms_entitlements.limits[cle] ?? ""}
                    disabled={ecriture}
                    onChange={(event) => {
                      const valeur = event.target.value.trim();
                      const limits = { ...formulaire.cms_entitlements.limits };
                      if (valeur === "") delete limits[cle];
                      else limits[cle] = Number(valeur);
                      setFormulaire({
                        ...formulaire,
                        cms_entitlements: { ...formulaire.cms_entitlements, limits },
                      });
                    }}
                  />
                </label>
              ))}
            </fieldset>
          </div>
          <div className="actions">
            <Bouton type="submit" chargement={ecriture}>{ecriture ? "Enregistrement…" : "Enregistrer le forfait"}</Bouton>
            <Bouton variante="text" type="button" disabled={ecriture} onClick={() => setFormulaire(null)}>
              Annuler
            </Bouton>
          </div>
        </form>
      ) : null}

      {chargement && formules.length === 0 ? <Squelette lignes={4} colonnes={3} /> : null}
      {!chargement && !erreur && formules.length === 0 ? (
        <EtatVide
          titre="Aucun forfait enregistré."
          description="Créez un forfait avec les tarifs et caractéristiques décidés par l’agence. Aucun tarif d’exemple n’est prérempli."
        />
      ) : null}

      {formules.length > 0 ? (
        <ul className={styles.grilleCartes}>
          {formules.map((formule) => {
            // Les libelles viennent de `decrireStatutAbonnement`, comme sur les
            // sites clients : un statut ecrit ici serait inevitably le premier
            // des deux a diverger.
            const statuts = Object.entries(formule.abonnements_par_statut)
              .map(([statut, nombre]) => `${nombre} ${decrireStatutAbonnement(statut).toLowerCase()}`)
              .join(" · ");
            return (
              <li key={formule.id} className={styles.carte}>
                <div className={styles.resume}>
                  <div className={styles.nom}>
                    <strong>{formule.name}</strong>
                    <Badge ton={formule.is_active ? "vert" : "neutre"}>{formule.is_active ? "Proposé" : "Retiré"}</Badge>
                  </div>
                  <code>{formule.code}</code>
                  {formule.description ? <p>{formule.description}</p> : null}
                  <p className={styles.prix}>
                    {/* Une formule a prix nul n'a pas d'abonnement :
                        « Sans abonnement mensuel » ou « annuel » selon
                        `billing_interval`, au lieu d'un « 0 F CFA ». Les
                        autres gardent `formaterTarif` (montant, devise, periode). */}
                    {formule.price_cents === 0
                      ? formule.billing_interval === "year"
                        ? "Sans abonnement annuel"
                        : "Sans abonnement mensuel"
                      : formaterTarif(formule)}
                  </p>
                  <p className="muted">
                    Création du site : {formule.setup_price_cents === null || formule.setup_price_cents === undefined
                      ? "aucun frais publié"
                      : `${formaterMontant(formule.setup_price_cents, formule.currency)}, une fois`}
                  </p>
                  <p className="muted">
                    {formule.trial_days > 0 ? `Essai ${formule.trial_days} jours` : "Sans essai"}
                  </p>
                  {formule.features.length > 0 ? <ul className={styles.caracteristiques}>{formule.features.map((feature) => <li key={feature}>{feature}</li>)}</ul> : null}
                  <p className="muted">Sites compatibles : {(formule.compatible_site_types ?? TYPES_SITE).map((type) => LIBELLES_TYPES_SITE[type]).join(", ")}</p>
                  <p className="muted">
                    Modules CMS : {formule.cms_entitlements?.modules.length
                      ? formule.cms_entitlements.modules.map((module) => LIBELLES_MODULES_CMS[module]).join(", ")
                      : "aucun"}
                  </p>
                  {(() => {
                    const limites = resumerLimitesCms(formule.cms_entitlements);
                    return limites.length > 0
                      ? <p className="muted">Limites CMS : {limites.join(" · ")}</p>
                      : null;
                  })()}
                  <p className="muted">
                    {formule.abonnements_tronque
                      ? `Au moins ${formule.abonnements_plafond} abonnements; compte tronqué.`
                      : `${formule.abonnements_total} abonnement(s)`}
                    {statuts ? ` · ${statuts}` : ""}
                    {formule.abonnements_tronque && statuts ? " · détail par statut tronqué" : ""}
                    {formule.prestations_tronque
                      ? " · prestations couvertes en partie"
                      : formule.prestations.length
                        ? ` · couvre ${formule.prestations.map((service) => service.title).join(", ")}`
                        : " · aucune prestation rattachée"}
                  </p>
                </div>
                {peutGerer ? <div className={styles.actions}>
                  <Bouton
                    variante="text"
                    type="button"
                    disabled={ecriture}
                    onClick={() => setFormulaire(brouillonDepuis(formule))}
                  >
                    Modifier
                  </Bouton>
                  {formule.is_active ? (
                    <Bouton
                      variante="text" danger
                      type="button"
                      disabled={ecriture}
                      onClick={() => setConfirmation(formule)}
                    >
                      Retirer
                    </Bouton>
                  ) : (
                    <Bouton
                      variante="text"
                      type="button"
                      disabled={ecriture}
                      onClick={() => void definirActif(formule, true)}
                    >
                      Réactiver
                    </Bouton>
                  )}
                </div> : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {peutGerer ? <Confirmation
        ouvert={confirmation !== null}
        titre="Retirer ce forfait du catalogue ?"
        description={confirmation
          ? `${confirmation.name} ne sera plus proposé aux nouvelles souscriptions. Les abonnements existants et les prestations liées gardent leur historique.`
          : undefined}
        libelleConfirmer="Retirer le forfait"
        ton="rouge"
        enCours={ecriture}
        onConfirmer={() => {
          if (confirmation) void definirActif(confirmation, false);
        }}
        onAnnuler={() => setConfirmation(null)}
      /> : null}
    </PanneauConsole>
  );
}
