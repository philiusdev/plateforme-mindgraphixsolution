"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { nomProjetSite, slugifierSite } from "@/lib/site-naming";

import type { DemandeConfirmation } from "./etats";

type TypeSite = "boutique" | "vitrine" | "application" | "custom";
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
  vercel_project: string;
  website_url: string;
  invitation_sent: boolean;
  already_configured?: boolean;
};
type ParametresDeploiement = { site_name: string; admin_email: string };
type AccesClient = { email: string; invitation_sent: boolean; existing_account: boolean };

type VerificationDeploiement = {
  github_token: boolean;
  github_owner: boolean;
  github_template: boolean;
  vercel_token: boolean;
  shared_supabase_auth: boolean;
  shared_auth_callback: boolean;
};

type Props = {
  onProvisioned: () => void;
  /** La boite de confirmation de l'ecran, pas `window.confirm`. */
  confirmer: (demande: DemandeConfirmation) => void;
};

const LIBELLES: Record<TypeSite, string> = {
  boutique: "Boutique e-commerce",
  vitrine: "Site vitrine",
  application: "Application / mobile",
  custom: "Plateforme / site personnalisé",
};

const LIBELLES_VERIFICATION: Record<keyof VerificationDeploiement, string> = {
  github_token: "Jeton GitHub",
  github_owner: "Propriétaire GitHub",
  github_template: "Dépôt modèle GitHub",
  vercel_token: "Jeton Vercel",
  shared_supabase_auth: "Connexion au backend partagé",
  shared_auth_callback: "Relais d’authentification",
};

export function ProvisionnerSite({ onProvisioned, confirmer }: Props) {
  const [name, setName] = useState("");
  const [siteName, setSiteName] = useState("");
  const [siteUrl, setSiteUrl] = useState("");
  const [slug, setSlug] = useState("");
  const [identifiantClientPersonnalise, setIdentifiantClientPersonnalise] = useState(false);
  const [siteType, setSiteType] = useState<TypeSite>("custom");
  const [planId, setPlanId] = useState("");
  const [plans, setPlans] = useState<Plan[]>([]);
  const [credential, setCredential] = useState<Credential | null>(null);
  const [accesClient, setAccesClient] = useState<AccesClient | null>(null);
  const [deploiement, setDeploiement] = useState<Deploiement | null>(null);
  const [deploiementAReprendre, setDeploiementAReprendre] = useState(false);
  const [parametresDeploiement, setParametresDeploiement] = useState<ParametresDeploiement | null>(null);
  const [subscriptionLabel, setSubscriptionLabel] = useState("");
  const [deploiementPret, setDeploiementPret] = useState(false);
  const [verification, setVerification] = useState<VerificationDeploiement | null>(null);
  const [erreurVerification, setErreurVerification] = useState<string | null>(null);
  const [lectureVerifiee, setLectureVerifiee] = useState(false);
  const [adminEmail, setAdminEmail] = useState("");
  const [creerProjet, setCreerProjet] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [formulaireOuvert, setFormulaireOuvert] = useState(false);
  // Une seule lecture par session de panneau, declenchee a la premiere ouverture.
  const lu = useRef(false);

  /**
   * Les forfaits et l'etat de la creation GitHub/Vercel.
   *
   * ---------------------------------------------------------------------------
   * POURQUOI A LA PREMIERE OUVERTURE, ET NON AU MONTAGE
   * ---------------------------------------------------------------------------
   * Ce panneau est monte a chaque ouverture de l'onglet « Clients & sites » : il
   * interrogeait donc `/provision` et `/deploy` a chaque visite, pour un
   * formulaire le plus souvent replie. Les deux lectures partent a la premiere
   * ouverture et ne repartent pas ensuite.
   *
   * Elles partagent un `catch` : chacune peut repondre, un seul etat d'erreur
   * est donc montre, et l'onglet n'affiche pas deux fois le meme probleme de
   * configuration.
   */
  useEffect(() => {
    if (!formulaireOuvert || lu.current) return;
    lu.current = true;
    let actif = true;
    void Promise.all([
      fetch("/api/admin/sites/provision", { cache: "no-store" }).then(async (response) => {
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : "Forfaits indisponibles.");
        if (actif) setPlans(Array.isArray(data?.plans) ? (data.plans as Plan[]) : []);
      }),
      fetch("/api/admin/sites/deploy", { cache: "no-store" }).then(async (response) => {
        const data = await response.json().catch(() => null);
        if (!actif) return;
        if (!response.ok) {
          setErreurVerification("L’état de configuration GitHub/Vercel n’a pas pu être vérifié.");
          return;
        }
        const pret = data?.ready === true;
        setDeploiementPret(pret);
        setCreerProjet(pret);
        const checks = data?.checks;
        const cles = Object.keys(LIBELLES_VERIFICATION) as (keyof VerificationDeploiement)[];
        if (checks && cles.every((cle) => typeof checks[cle] === "boolean")) {
          setVerification(checks as VerificationDeploiement);
        }
      }),
    ])
      .catch((cause) => {
        if (!actif) return;
        setErreurVerification(cause instanceof Error
          ? cause.message
          : "L’état de configuration GitHub/Vercel n’a pas pu être vérifié.");
      })
      .finally(() => {
        if (actif) setLectureVerifiee(true);
      });
    return () => { actif = false; };
  }, [formulaireOuvert]);

  const plansCompatibles = useMemo(
    () => plans.filter((plan) => plan.compatible_site_types.includes(siteType)),
    [plans, siteType],
  );
  const deploiementWebAutorise = siteType !== "application";
  const nomProjet = nomProjetSite(siteName);
  const urlVercelPrevue = nomProjet ? `https://${nomProjet}.vercel.app` : null;
  const nomsClientEtSiteIdentiques =
    name.trim().toLocaleLowerCase("fr-FR") === siteName.trim().toLocaleLowerCase("fr-FR");

  /**
   * Ce que l'ecran dit du projet avant que l'administrateur nereevee.
   *
   * Les quatre cas sont exclusifs, et chacun dit ce qui va se passer. La copie
   * d'avant affichait « Aucun domaine n'est reserve » sous un champ qui proposait
   * de saisir une adresse existante : les deux phrases decrivaient des chemins
   * incompatibles, affichees l'une sous l'autre, sans que rien ne dise laquelle
   * s'appliquait.
   */
  const messageProjet = useMemo(() => {
    if (!deploiementWebAutorise) {
      return "Aucune adresse web n’est générée : le gabarit mobile n’est pas encore disponible.";
    }
    const projetDemande = creerProjet && deploiementPret;
    if (projetDemande) {
      const domain = urlVercelPrevue
        ? `Domaine Vercel prévu : ${urlVercelPrevue}.${
            slugifierSite(siteName) !== nomProjet
              ? " Le nom est normalisé et limité à 50 caractères pour GitHub/Vercel."
              : ""
          } Il ne sera attribué qu’après création réussie du projet.`
        : "Le dépôt et le projet seront créés à partir du nom du site.";
      // Le deploiement ecrase l'adresse de la ligne : le dire vaut mieux que le
      // laisser decouvrir dans le tableau apres coup.
      const remplacement = siteUrl.trim()
        ? " L’adresse saisie sera remplacée par celle du projet."
        : "";
      return `${domain}${remplacement}`;
    }
    if (siteUrl.trim()) {
      return "L’adresse saisie sera conservée telle quelle : aucun dépôt GitHub ni projet Vercel ne sera créé.";
    }
    return "Aucun domaine n’est réservé. Activez la création GitHub/Vercel pour générer une adresse `.vercel.app` depuis le nom du site.";
  }, [creerProjet, deploiementPret, deploiementWebAutorise, nomProjet, siteName, siteUrl, urlVercelPrevue]);

  async function envoyerDeploiement(
    currentCredential: Credential,
    parameters: ParametresDeploiement,
  ): Promise<Deploiement> {
    if (!currentCredential.site_id) {
      throw new Error("L’identifiant du site manque; le projet ne peut pas être relancé.");
    }
    const response = await fetch("/api/admin/sites/deploy", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        site_id: currentCredential.site_id,
        site_key: currentCredential.key,
        site_secret: currentCredential.secret,
        site_name: parameters.site_name,
        admin_email: parameters.admin_email,
      }),
      cache: "no-store",
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(typeof data?.error === "string"
        ? data.error
        : "Le projet GitHub/Vercel n’a pas pu être configuré.");
    }
    if (
      typeof data?.github_repository !== "string" ||
      typeof data.vercel_project !== "string" ||
      typeof data.website_url !== "string" ||
      typeof data.invitation_sent !== "boolean"
    ) {
      throw new Error("Le projet est peut-être créé, mais la réponse est incomplète. Vérifiez le tableau de bord avant de réessayer.");
    }
    return {
      github_repository: data.github_repository,
      vercel_project: data.vercel_project,
      website_url: data.website_url,
      invitation_sent: data.invitation_sent,
      already_configured: data.already_configured === true,
    };
  }

  async function reprendreDeploiement() {
    if (!credential || !parametresDeploiement || busy) return;
    setBusy(true);
    setError(null);
    try {
      setDeploiement(await envoyerDeploiement(credential, parametresDeploiement));
      setDeploiementAReprendre(false);
      onProvisioned();
    } catch (cause) {
      setError(cause instanceof Error
        ? `Espace créé, automatisation incomplète : ${cause.message}`
        : "Espace créé, mais le projet GitHub/Vercel n’a pas pu être configuré.");
    } finally {
      setBusy(false);
    }
  }

  function modifierNom(value: string) {
    setName(value);
    if (!identifiantClientPersonnalise) setSlug(slugifierSite(value));
  }

  function modifierIdentifiantClient(value: string) {
    setIdentifiantClientPersonnalise(true);
    setSlug(slugifierSite(value));
  }

  function regenererIdentifiantClient() {
    setIdentifiantClientPersonnalise(false);
    setSlug(slugifierSite(name));
  }

  async function provisionner(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setDeploiement(null);
    setSubscriptionLabel("");
    if (!adminEmail.trim()) {
      setError("Indiquez l’adresse e-mail du responsable client.");
      setBusy(false);
      return;
    }
    if (creerProjet && !nomProjet) {
      setError("Le nom public du site doit contenir une lettre ou un chiffre pour créer le projet GitHub/Vercel.");
      setBusy(false);
      return;
    }
    try {
      const response = await fetch("/api/admin/sites/provision", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          slug: slug.trim(),
          site_name: siteName.trim(),
          url: siteUrl.trim(),
          site_type: siteType,
          admin_email: adminEmail.trim().toLowerCase(),
          ...(planId ? { plan_id: planId } : {}),
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : "Le site n’a pas pu être créé.");
      if (typeof data?.credential?.key !== "string" || typeof data.credential.secret !== "string") {
        throw new Error("Le site est créé, mais les identifiants n’ont pas été renvoyés. Vérifiez le journal d’administration.");
      }
      // `site_id` est verifie avec le reste : c'est lui qui designe le site dans
      // la route de deploiement. Une reponse ou il manque echouerait sur «
      // L'identifiant du site manque », un message qui accuse l'ecran la ou le
      // serveur a repondu incomplet.
      if (typeof data.site_id !== "string" || !data.site_id) {
        throw new Error("Le site est créé, mais son identifiant n’a pas été renvoyé. Utilisez « Renouveler les clés » depuis la liste des sites.");
      }
      if (
        typeof data?.client_access?.email !== "string" ||
        typeof data.client_access.invitation_sent !== "boolean" ||
        typeof data.client_access.existing_account !== "boolean"
      ) {
        throw new Error("Le site existe, mais l’accès du client n’a pas été confirmé. Vérifiez le registre des membres avant de recommencer.");
      }
      const nouvelleCredential: Credential = {
        key: data.credential.key,
        secret: data.credential.secret,
        site_id: data.site_id,
      };
      setAccesClient(data.client_access);
      setCredential(nouvelleCredential);
      const parametres = {
        site_name: siteName.trim(),
        admin_email: adminEmail.trim().toLowerCase(),
      };
      setParametresDeploiement(parametres);
      setSubscriptionLabel(data.subscription
        ? `Forfait associé · statut ${data.subscription.status}${data.subscription.invoice_id ? ` · facture ${data.subscription.invoice_id}` : ""}`
        : "Aucun abonnement associé.");
      setDeploiementAReprendre(creerProjet && deploiementWebAutorise);
      onProvisioned();
      if (creerProjet && deploiementWebAutorise) {
        try {
          setDeploiement(await envoyerDeploiement(nouvelleCredential, parametres));
          setDeploiementAReprendre(false);
          onProvisioned();
        } catch (cause) {
          setError(cause instanceof Error
            ? `Espace créé, automatisation incomplète : ${cause.message}`
            : "Espace créé, mais le projet GitHub/Vercel n’a pas pu être configuré.");
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Le site n’a pas pu être créé.");
    } finally {
      setBusy(false);
    }
  }

  /** Copier un couple d'identifiants, ou dire pourquoi le navigateur refuse. */
  async function copier() {
    if (!credential) return;
    const text = `MGS_SITE_KEY=${credential.key}\nMGS_SITE_SECRET=${credential.secret}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setError("Copie automatique indisponible : sélectionnez les identifiants et copiez-les manuellement.");
    }
  }

  /**
   * Effacer le secret affiche et repartir d'un client vierge.
   *
   * L'adresse du responsable etait conservee : le client suivant partait avec
   * l'adresse du precedent, et l'invitation de connexion partait au mauvais
   * contact. Rien de ce qui identifie un client ne survit desormais a cette
   * action.
   *
   * La question passe par la boite de l'ecran et non par `window.confirm` : c'est
   * la meme boite que pour une cloture d'espace, elle ne bloque pas le
   * navigateur, et elle ne se presente pas sous une apparence etrangere au reste
   * de la console.
   */
  function demanderNouveauClient() {
    if (!credential || busy) return;
    confirmer({
      titre: "Effacer ces identifiants ?",
      description: copied
        ? "Le secret ne pourra plus être récupéré après cette action."
        : "Vous ne les avez pas encore copiés. Le secret ne pourra plus être récupéré après cette action.",
      libelleConfirmer: "Effacer et créer un autre client",
      ton: "rouge",
      action: () => {
        setName("");
        setSiteName("");
        setSiteUrl("");
        setSlug("");
        setIdentifiantClientPersonnalise(false);
        setSiteType("custom");
        setPlanId("");
        setAdminEmail("");
        setCreerProjet(false);
        setCredential(null);
        setAccesClient(null);
        setDeploiement(null);
        setDeploiementAReprendre(false);
        setParametresDeploiement(null);
        setSubscriptionLabel("");
        setError(null);
        setCopied(false);
      },
    });
  }

  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Provisionner un client et son site</h2>
          <p className="muted">
            Créer un espace client, associer un forfait et, si configuré, générer son projet web.
          </p>
        </div>
        <button
          className="button-secondary"
          type="button"
          aria-expanded={formulaireOuvert}
          aria-controls="formulaire-provisionner-site"
          onClick={() => setFormulaireOuvert((ouvert) => !ouvert)}>
          {formulaireOuvert ? "Masquer" : "Nouveau client"}
        </button>
      </div>
      <div id="formulaire-provisionner-site" hidden={!formulaireOuvert}>
        <p className="muted">
          Le secret technique sera affiché une seule fois; copiez-le avant de quitter cet écran.
        </p>
      {!deploiementPret ? (
        <p className="notice warning" role="status">
          La création automatique des nouveaux sites clients (dépôt GitHub et déploiement Vercel) est désactivée : une ou plusieurs connexions techniques requises ne sont pas configurées. Cette vérification concerne uniquement l’automatisation des nouveaux projets ; elle ne décrit pas l’état de la vitrine MGS déjà publiée. L’espace client peut tout de même être créé.
        </p>
      ) : null}
      {erreurVerification ? <p className="notice warning" role="status">{erreurVerification}</p> : null}
      {error ? <p className="notice warning" role="alert">{error}</p> : null}
      <form className="stack" onSubmit={(event) => void provisionner(event)}>
        <label>Nom du client
          <input
            required
            minLength={2}
            maxLength={120}
            value={name}
            onChange={(event) => modifierNom(event.target.value)}
            placeholder="Ex. Société Faso Mode"
          />
        </label>
        <div className="stack">
          <label htmlFor="identifiant-client">Identifiant client</label>
          <input
            id="identifiant-client"
            required
            minLength={2}
            maxLength={80}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            value={slug}
            onChange={(event) => modifierIdentifiantClient(event.target.value)}
            aria-describedby="aide-identifiant-client"
          />
          <small id="aide-identifiant-client">Généré depuis le nom du client, modifiable si nécessaire. Lettres minuscules, chiffres et tirets; il doit être unique.</small>
          {identifiantClientPersonnalise ? (
            <button className="text-button" type="button" onClick={regenererIdentifiantClient}>
              Régénérer depuis le nom du client
            </button>
          ) : null}
        </div>
        <label>Nom public du site ou de la marque
          <input
            required
            minLength={2}
            maxLength={120}
            value={siteName}
            onChange={(event) => setSiteName(event.target.value)}
            placeholder="Ex. Faso Mode"
            aria-describedby="aide-nom-site"
          />
          <small id="aide-nom-site">
            Nom affiché pour le site, indépendant du nom administratif du client. L’identifiant technique GitHub/Vercel est généré séparément à partir de ce nom.
          </small>
          {nomProjet ? (
            <small>Identifiant du projet GitHub/Vercel : <code>{nomProjet}</code></small>
          ) : null}
        </label>
        {nomsClientEtSiteIdentiques && name.trim() ? (
          <p className="notice warning" role="status">
            Le nom du client identifie l’espace de gestion; le nom du site identifie la marque publique. Ils sont identiques ici : gardez-les ainsi uniquement si c’est bien le nom voulu pour les deux.
          </p>
        ) : null}
        <label>Adresse publique existante (facultatif)
          <input type="url" inputMode="url" value={siteUrl} onChange={(event) => setSiteUrl(event.target.value)} placeholder="https://exemple.com" />
          <small>Indiquez uniquement une adresse HTTPS déjà en ligne. Laissez vide pour un nouveau projet ou un site encore en préparation.</small>
        </label>
        <label>Type de site
          <select value={siteType} onChange={(event) => {
            setSiteType(event.target.value as TypeSite);
            setPlanId("");
          }}>
            {Object.entries(LIBELLES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <p className="muted">{messageProjet}</p>
        <label>
          <input
            type="checkbox"
            checked={creerProjet}
            disabled={!deploiementPret || !deploiementWebAutorise || (!nomProjet && !creerProjet) || busy}
            onChange={(event) => setCreerProjet(event.target.checked)}
          />
          Créer le dépôt GitHub et le projet Vercel
          {/* La phrase explicative est dans un `small` et non dans le libelle : le
              libelle est mis en capitales a 9,5 px, ce qui rendait la phrase de
              quatre lignes illisible. */}
          <small>Configure les accès du site, puis lance le premier déploiement.</small>
        </label>
        {creerProjet && !nomProjet ? (
          <p className="notice warning" role="alert">Le nom public doit contenir au moins une lettre ou un chiffre pour créer le projet GitHub/Vercel.</p>
        ) : null}
        <label>Adresse e-mail du responsable client
          <input type="email" autoComplete="email" required value={adminEmail} onChange={(event) => setAdminEmail(event.target.value)} placeholder="responsable@exemple.com" />
          <small>Cette adresse est reliée à l’espace client avec le rôle administrateur. Une invitation de connexion est envoyée si aucun compte n’existe encore.</small>
        </label>
        {!deploiementPret && verification ? (
          <div className="notice warning" role="status">
            <strong>Prérequis du déploiement automatique</strong>
            <ul>
              {(Object.keys(LIBELLES_VERIFICATION) as (keyof VerificationDeploiement)[]).map((cle) => (
                <li key={cle}>{verification[cle] ? "Prêt" : "À configurer"} · {LIBELLES_VERIFICATION[cle]}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {siteType === "application" ? (
          <small>Ce parcours crée un site Next.js, pas une application mobile. Le provisionnement MGS reste possible ; le gabarit mobile devra être ajouté séparément.</small>
        ) : null}
        <label>Forfait initial (facultatif)
          <select value={planId} onChange={(event) => setPlanId(event.target.value)} disabled={busy}>
            <option value="">Ne pas associer de forfait</option>
            {plansCompatibles.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.name} · {plan.setup_price_cents === null
                  ? "création sur devis"
                  : plan.setup_price_cents === 0
                    ? "création incluse"
                    : `${new Intl.NumberFormat("fr-FR", { style: "currency", currency: plan.currency, maximumFractionDigits: 0 }).format(plan.setup_price_cents / 100)} création`}
                {" · "}
                {new Intl.NumberFormat("fr-FR", { style: "currency", currency: plan.currency, maximumFractionDigits: 0 }).format(plan.price_cents / 100)}
                {" / "}{plan.billing_interval === "month" ? "mois" : "an"}
              </option>
            ))}
          </select>
          {plans.length > 0 && plansCompatibles.length === 0 ? <small>Aucun forfait actif compatible avec ce type de site.</small> : null}
        </label>
        <button type="submit" disabled={busy || !lectureVerifiee || credential !== null}>
          {credential ? "Client déjà créé" : busy ? "Création…" : !lectureVerifiee ? "Vérification de la configuration…" : "Créer le client et le site"}
        </button>
      </form>
      {credential ? (
        <section className="notice success" aria-labelledby="site-credential-title">
          <h3 id="site-credential-title">{deploiement ? "Projet créé et déploiement lancé" : deploiementAReprendre ? "Espace créé — configuration du projet à terminer" : "Site créé — copiez ces secrets maintenant"}</h3>
          <p>{subscriptionLabel}</p>
          {accesClient ? (
            <p>
              Accès client relié à {accesClient.email}.{" "}
              {accesClient.invitation_sent
                ? "Invitation de connexion envoyée."
                : "Compte client rattaché. Le responsable pourra se connecter depuis le site avec son lien e-mail habituel."}
            </p>
          ) : null}
          {deploiementAReprendre ? (
            <>
              <p>
                Le client et son site existent déjà. Ne relancez pas le provisionnement; utilisez le bouton ci-dessous pour reprendre la création du projet avec les identifiants affichés.
              </p>
              <p>
                Si vous quittez cet écran sans reprendre, le projet restera à créer : le bouton « Créer le projet » de la liste des sites s’en chargera et renouvellera les clés à cette occasion.
              </p>
            </>
          ) : null}
          {deploiementAReprendre ? (
            <button type="button" onClick={() => void reprendreDeploiement()} disabled={busy}>
              {busy ? "Reprise du déploiement…" : "Réessayer la création du projet"}
            </button>
          ) : null}
          {deploiement ? (
            <p>
              <a href={deploiement.github_repository} target="_blank" rel="noreferrer">Dépôt GitHub</a>
              {" · "}
              <a href={deploiement.vercel_project} target="_blank" rel="noreferrer">Projet Vercel</a>
              {" · "}
              <a href={deploiement.website_url} target="_blank" rel="noreferrer">Site prévu</a>
            </p>
          ) : null}
          {deploiement ? (
            <p>
              {deploiement.already_configured
                ? "Le projet était déjà configuré."
                : "Le projet est prêt et son premier déploiement est lancé."}{" "}
              {accesClient?.invitation_sent
                ? `L’invitation de connexion a été envoyée à ${adminEmail}.`
                : `Le compte ${adminEmail} est déjà rattaché; son responsable peut se connecter avec son lien e-mail habituel.`}
            </p>
          ) : null}
          <label>Configuration privée du projet client
            <textarea readOnly rows={3} value={`MGS_SITE_KEY=${credential.key}\nMGS_SITE_SECRET=${credential.secret}`} onFocus={(event) => event.currentTarget.select()} />
          </label>
          <div className="actions">
            <button type="button" onClick={() => void copier()}>{copied ? "Copié" : "Copier les identifiants"}</button>
            <button className="text-button" type="button" onClick={demanderNouveauClient}>
              Effacer ce secret et créer un autre client
            </button>
          </div>
          <p>Ne placez jamais ces valeurs dans le navigateur, le dépôt Git ou des journaux publics. La clé secrète ne peut pas être récupérée après fermeture de cette page ; utilisez « Renouveler les clés » si nécessaire.</p>
        </section>
      ) : null}
      </div>
    </section>
  );
}