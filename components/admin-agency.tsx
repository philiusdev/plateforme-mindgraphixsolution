"use client";

import { useState } from "react";

import { AdminAgencyRequests } from "./admin-agency-requests";

/**
 * Onglet « Mon agence ».
 *
 * Il tient deux choses de nature opposee. La file de traitement des demandes
 * vient d'abord : c'est le travail qui attend l'agent, et elle doit s'ouvrir
 * avant toute mise en page. Sous elle, l'identité de l'agence et les offres,
 * qui restent des reglages : ce que le proprietaire montre a ses clients.
 *
 * Meme contrat que la facturation : le navigateur n'ecrit rien par lui-meme pour
 * les reglages. Chaque modification passe par `onAction`, qui appelle
 * `/api/admin`, et l'affichage ne montre que ce que la base renvoie. Aucune
 * valeur d'exemple n'est affichee : une information absente se signale comme
 * absente, pour que le proprietaire ne puisse pas la prendre pour une donnee
 * reelle. Le suivi des demandes, lui, parle a sa propre API et gere son propre
 * retour d'action.
 */

export type AgencySettings = { name: string; whatsapp: string | null; email: string | null; website: string | null };
export type AgencyOffer = {
  id: string; title: string; description: string; whatsapp_message: string;
  active: boolean; display_order: number;
};
export type AgencyCatalogue = { settings: AgencySettings; offers: AgencyOffer[] };
export type AgencyOfferDraft = { title: string; description: string; whatsappMessage: string };

type ActionAgence = (methode: "POST" | "PATCH" | "DELETE", body: Record<string, unknown>) => Promise<boolean>;

/**
 * `wa.me` attend le numero au format international, sans le « + » ni les
 * espaces. La valeur enregistree est deja en chiffres seuls : on ne fait donc
 * que la nettoyer, jamais la completer.
 */
function lienWhatsapp(whatsapp: string) {
  const chiffres = whatsapp.replace(/\D/g, "");
  return chiffres ? `https://wa.me/${chiffres}` : null;
}

// L'adresse saisie passe par une verification qui exige `https://`, mais une
// valeur ecrite directement en base pourrait ne pas l'avoir. Le lien reste
// utilisable dans les deux cas.
function lienSite(website: string) {
  return /^https?:\/\//i.test(website) ? website : `https://${website}`;
}

function afficherSite(website: string) {
  return website.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
}

/**
 * Une ligne de la carte d'identite : un libelle, la valeur, un lien direct.
 * Quand la valeur manque, la ligne le dit et invite a la saisir, plutot que
 * d'afficher un texte qui ferait croire a une donnee.
 */
function LigneIdentite({
  libelle,
  href,
  texte,
  vide,
  externe,
}: {
  libelle: string;
  href: string | null;
  texte: string;
  vide: string;
  externe: boolean;
}) {
  return (
    <div className="identite-lien">
      <div className="identite-tete">
        <span>{libelle}</span>
        {href ? null : <span className="badge muted-badge">À renseigner</span>}
      </div>
      {href ? (
        <a href={href} target={externe ? "_blank" : undefined} rel={externe ? "noreferrer noopener" : undefined}>
          {texte}
        </a>
      ) : (
        <em>{vide}</em>
      )}
    </div>
  );
}

/**
 * Carte d'identite de l'agence, en tete de l'onglet.
 *
 * Elle ne comporte que des donnees reellement enregistrees : nom, WhatsApp,
 * email, site vitrine. Les trois contacts sont cliquables, parce que c'est
 * exactement ce que fait un commercant en arrivant sur « Mon agence » depuis
 * sa boutique. L'edition reste dans le formulaire « Vos coordonnées » : deux
 * formulaires pour la meme valeur finiraient par diverger.
 */
function CarteIdentite({ settings }: { settings: AgencySettings }) {
  const nom = settings.name.trim();
  const whatsapp = settings.whatsapp?.trim() ?? "";
  const email = settings.email?.trim() ?? "";
  const site = settings.website?.trim() ?? "";

  // Compte reel des champs vides. C'est ce qui permet d'annoncer « a
  // renseigner » sans jamais remplacer une donnee manquante par un exemple.
  const manquantes = [
    lienWhatsapp(whatsapp) ? null : "whatsapp",
    email ? null : "email",
    site ? null : "site",
  ].filter(Boolean).length;

  return (
    <article className="panel pleine-largeur">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">VOTRE AGENCE</p>
          <h2>{nom || "Nom non renseigné"}</h2>
        </div>
        {manquantes ? (
          <span className="badge muted-badge">{manquantes} à renseigner</span>
        ) : (
          <span className="badge good">Coordonnées complètes</span>
        )}
      </div>
      <p className="muted">
        Voici ce que vos clients voient dans l’onglet « Mon agence » de leur boutique.
        Une coordonnée absente est signalée, jamais remplie à votre place ; pour la
        saisir, utilisez « Vos coordonnées » ci-dessous.
      </p>
      <div className="identite">
        <LigneIdentite
          libelle="WhatsApp"
          href={lienWhatsapp(whatsapp)}
          texte={whatsapp}
          vide="Aucun numéro enregistré. C’est le canal le plus utilisé par les commerçants : ajoutez-le dans « Vos coordonnées »."
          externe
        />
        <LigneIdentite
          libelle="Email"
          href={email ? `mailto:${email}` : null}
          texte={email}
          vide="Aucune adresse enregistrée. Ajoutez-la dans « Vos coordonnées » pour recevoir les demandes par écrit."
          externe={false}
        />
        <LigneIdentite
          libelle="Site vitrine"
          href={site ? lienSite(site) : null}
          texte={afficherSite(site)}
          vide="Aucune adresse enregistrée. Ajoutez-la dans « Vos coordonnées » si vous avez un site à montrer."
          externe
        />
      </div>
    </article>
  );
}

/**
 * Le formulaire porte son propre état, initialisé une seule fois depuis les
 * réglages reçus. Il n'est monté que lorsque l'onglet est ouvert : revenir sur
 * l'onglet recharge donc les valeurs du serveur sans avoir à synchroniser
 * l'affichage via un effet React.
 */
function AgencySettingsCard({ settings, busy, onSave }: { settings: AgencySettings; busy: boolean; onSave: (values: Omit<AgencySettings, "name"> & { name: string }) => Promise<boolean> }) {
  const [name, setName] = useState(settings.name);
  const [whatsapp, setWhatsapp] = useState(settings.whatsapp ?? "");
  const [email, setEmail] = useState(settings.email ?? "");
  const [website, setWebsite] = useState(settings.website ?? "");

  return (
    <article className="panel" id="coordonnees-agence">
      <h2>Vos coordonnées</h2>
      <p className="muted">Affichées dans l’onglet « Mon agence » de chaque boutique cliente. Un commerçant peut vous écrire en un clic.</p>
      <form className="stack" onSubmit={async (event) => { event.preventDefault(); await onSave({ name, whatsapp, email, website }); }}>
        <label htmlFor="agency-name">Nom de l’agence</label>
        <input id="agency-name" required minLength={2} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
        <label htmlFor="agency-whatsapp">WhatsApp (chiffres uniquement, indicatif pays inclus)</label>
        <input id="agency-whatsapp" inputMode="numeric" value={whatsapp} onChange={(event) => setWhatsapp(event.target.value)} />
        <label htmlFor="agency-email">Email</label>
        <input id="agency-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
        <label htmlFor="agency-website">Site vitrine</label>
        <input id="agency-website" placeholder="https://…" value={website} onChange={(event) => setWebsite(event.target.value)} />
        <button disabled={busy} type="submit">Enregistrer les coordonnées</button>
      </form>
    </article>
  );
}

/**
 * Ligne d'offre éditable : les trois textes restent modifiables à tout moment,
 * sans quitter l'onglet. Le bouton « Enregistrer » n'est actif que si quelque
 * chose a réellement changé, pour éviter les écritures inutiles.
 *
 * La position est affichée parce que c'est elle que « Monter » et « Descendre »
 * modifient : sans elle, les deux boutons semblent agir au hasard.
 */
function AgencyOfferEditor({
  offer,
  position,
  busy,
  isFirst,
  isLast,
  onSave,
  onToggle,
  onMove,
  onDelete,
}: {
  offer: AgencyOffer;
  position: number;
  busy: boolean;
  isFirst: boolean;
  isLast: boolean;
  onSave: (id: string, values: AgencyOfferDraft) => Promise<boolean>;
  onToggle: (offer: AgencyOffer) => Promise<boolean>;
  onMove: (offer: AgencyOffer, offset: number) => Promise<boolean>;
  onDelete: (offer: AgencyOffer) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<AgencyOfferDraft>({
    title: offer.title,
    description: offer.description,
    whatsappMessage: offer.whatsapp_message,
  });
  const [open, setOpen] = useState(false);

  const title = draft.title.trim();
  const description = draft.description.trim();
  const changed = title !== offer.title || description !== offer.description || draft.whatsappMessage !== offer.whatsapp_message;
  const valid = title.length >= 3 && title.length <= 120 && description.length >= 3 && description.length <= 280 && draft.whatsappMessage.length <= 500;

  const update = (patch: Partial<AgencyOfferDraft>) => setDraft((current) => ({ ...current, ...patch }));

  return (
    <div className="record">
      <div className="record-title">
        <strong>{offer.title}</strong>
        <span className="badges">
          <span className="badge muted-badge">Position {position}</span>
          <span className={`badge ${offer.active ? "good" : "muted-badge"}`}>{offer.active ? "Active" : "Masquée"}</span>
        </span>
      </div>
      <p>{offer.description}</p>
      <small>{offer.whatsapp_message ? `Message WhatsApp : ${offer.whatsapp_message}` : "Aucun message enregistré : le commerçant reçoit une phrase construite à partir du titre."}</small>
      {open ? (
        <form
          className="stack"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!valid) return;
            if (await onSave(offer.id, draft)) setOpen(false);
          }}>
          <label htmlFor={`offer-title-${offer.id}`}>Titre</label>
          <input
            id={`offer-title-${offer.id}`}
            required
            minLength={3}
            maxLength={120}
            value={draft.title}
            onChange={(event) => update({ title: event.target.value })}
          />
          <label htmlFor={`offer-description-${offer.id}`}>Description affichée au commerçant</label>
          <textarea
            id={`offer-description-${offer.id}`}
            required
            minLength={3}
            maxLength={280}
            rows={3}
            value={draft.description}
            onChange={(event) => update({ description: event.target.value })}
          />
          <label htmlFor={`offer-message-${offer.id}`}>Message envoyé sur WhatsApp (laisser vide pour une phrase automatique)</label>
          <textarea
            id={`offer-message-${offer.id}`}
            maxLength={500}
            rows={2}
            value={draft.whatsappMessage}
            onChange={(event) => update({ whatsappMessage: event.target.value })}
          />
          {!valid ? <p className="notice warning">Titre : 3 à 120 caractères. Description : 3 à 280 caractères. Message : 500 caractères maximum.</p> : null}
          <div className="tenant-row">
            <button disabled={busy || !valid || !changed} type="submit">Enregistrer</button>
            <button
              className="text-button"
              type="button"
              disabled={busy}
              onClick={() => {
                setDraft({ title: offer.title, description: offer.description, whatsappMessage: offer.whatsapp_message });
                setOpen(false);
              }}>
              Annuler
            </button>
          </div>
        </form>
      ) : null}
      <div className="actions">
        <button className="text-button" type="button" disabled={busy || isFirst} onClick={() => void onMove(offer, -1)}>↑ Monter</button>
        <button className="text-button" type="button" disabled={busy || isLast} onClick={() => void onMove(offer, 1)}>↓ Descendre</button>
        <button className="text-button" type="button" disabled={busy} onClick={() => void onToggle(offer)}>{offer.active ? "Masquer" : "Afficher"}</button>
        <button className="text-button" type="button" disabled={busy} onClick={() => setOpen((current) => !current)}>{open ? "Fermer" : "Modifier"}</button>
        <button
          className="text-button danger"
          type="button"
          disabled={busy}
          onClick={() => {
            if (window.confirm(`Supprimer l’offre « ${offer.title} » ?`)) void onDelete(offer);
          }}>
          Supprimer
        </button>
      </div>
    </div>
  );
}

/**
 * Reglages de l'agence : identite, formulaire de coordonnées, offres.
 *
 * Isoles dans leur propre composant parce que leur disponibilite ne depend pas
 * de celle du suivi des demandes. Un catalogue illisible doit laisser la file
 * de traitement visible : elle repond a une autre table, et la masquer avec le
 * reste reviendrait a pretendre qu'il n'y a rien a faire.
 */
function ReglagesAgence({
  catalogue,
  busy,
  onAction,
  onMessage,
}: {
  catalogue: AgencyCatalogue;
  busy: boolean;
  onAction: ActionAgence;
  onMessage: (texte: string) => void;
}) {
  const [titre, setTitre] = useState("");
  const [description, setDescription] = useState("");

  async function enregistrerCoordonnees(values: Omit<AgencySettings, "name"> & { name: string }) {
    const saved = await onAction("PATCH", { kind: "agency", name: values.name, whatsapp: values.whatsapp || null, email: values.email || null, website: values.website || null });
    if (saved) onMessage("Coordonnées enregistrées. Elles apparaissent dans l’onglet « Mon agence » des boutiques clientes.");
    return saved;
  }

  async function creerOffre(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const created = await onAction("POST", {
      kind: "offer",
      title: titre,
      description,
      whatsapp_message: `Bonjour MindGraphixSolution, je souhaite des informations sur « ${titre.trim()} ».`,
    });
    if (created) {
      setTitre("");
      setDescription("");
    }
  }

  async function enregistrerOffre(id: string, values: AgencyOfferDraft) {
    const saved = await onAction("PATCH", {
      kind: "offer",
      id,
      title: values.title.trim(),
      description: values.description.trim(),
      whatsapp_message: values.whatsappMessage.trim(),
    });
    if (saved) onMessage("Offre mise à jour. Elle s’affiche déjà dans l’onglet « Mon agence » des boutiques clientes.");
    return saved;
  }

  function basculerOffre(offer: AgencyOffer) {
    return onAction("PATCH", { kind: "offer", id: offer.id, active: !offer.active });
  }

  function supprimerOffre(offer: AgencyOffer) {
    return onAction("DELETE", { kind: "offer", id: offer.id });
  }

  async function deplacerOffre(offer: AgencyOffer, offset: number) {
    const ordered = [...catalogue.offers];
    const index = ordered.findIndex((item) => item.id === offer.id);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= ordered.length) return false;
    const [moved] = ordered.splice(index, 1);
    ordered.splice(target, 0, moved);
    // Renuméroter toute la liste : un ordre partiel laisserait des doublons
    // d'affichage, car la requête lit les offres triées par display_order.
    let ok = true;
    for (const [position, item] of ordered.entries()) {
      if (item.display_order === position) continue;
      ok = (await onAction("PATCH", { kind: "offer", id: item.id, display_order: position })) && ok;
    }
    return ok;
  }

  const visibles = catalogue.offers.filter((offer) => offer.active).length;

  return (
    <>
      <CarteIdentite settings={catalogue.settings} />

      <AgencySettingsCard key={JSON.stringify(catalogue.settings)} settings={catalogue.settings} busy={busy} onSave={enregistrerCoordonnees} />

      <article className="panel">
        <h2>Ajouter une offre</h2>
        <p className="muted">Apparaît dans « Nos autres services » sur tous les sites clients. Écrivez simplement, comme au commerçant.</p>
        <form className="stack" onSubmit={creerOffre}>
          <label htmlFor="offer-title">Titre de l’offre</label>
          <input id="offer-title" required minLength={3} maxLength={120} value={titre} onChange={(event) => setTitre(event.target.value)} />
          <label htmlFor="offer-description">Description courte</label>
          <textarea id="offer-description" required minLength={3} maxLength={280} rows={3} value={description} onChange={(event) => setDescription(event.target.value)} />
          <button disabled={busy} type="submit">Ajouter l’offre</button>
        </form>
      </article>

      <article className="panel pleine-largeur">
        <h2>Vos offres <span className="badge muted-badge">{visibles} visible(s) sur {catalogue.offers.length}</span></h2>
        <p className="muted">Affichées dans « Nos autres services », dans l’ordre ci-dessous. Seules les offres visibles atteignent les boutiques clientes.</p>
        {catalogue.offers.length ? catalogue.offers.map((offer, index) => (
          <AgencyOfferEditor
            key={offer.id}
            offer={offer}
            position={index + 1}
            busy={busy}
            isFirst={index === 0}
            isLast={index === catalogue.offers.length - 1}
            onSave={enregistrerOffre}
            onToggle={basculerOffre}
            onMove={deplacerOffre}
            onDelete={supprimerOffre}
          />
        )) : <p className="muted">Aucune offre pour le moment. Ajoutez-en une pour qu’elle apparaisse sur les sites clients.</p>}
      </article>
    </>
  );
}

export function AdminAgencyPanel({
  agency,
  busy,
  onAction,
  onMessage,
}: {
  agency: AgencyCatalogue | null;
  busy: boolean;
  onAction: ActionAgence;
  onMessage: (texte: string) => void;
}) {
  return (
    <section className="support-grid">
      {/* Le travail qui attend passe avant la mise en page : une file de
          traitement en bas d'un onglet de reglages est une file qu'on ne
          traite pas. */}
      <AdminAgencyRequests />

      {agency ? (
        // Grille imbriquee : la file occupe toute la largeur en haut, les
        // reglages gardent leurs deux colonnes en dessous, sans changer leur
        // disposition.
        <div className="support-grid pleine-largeur">
          <ReglagesAgence catalogue={agency} busy={busy} onAction={onAction} onMessage={onMessage} />
        </div>
      ) : (
        <article className="panel pleine-largeur">
          <h2>Mon agence</h2>
          <p className="notice warning">L’identité et les offres de l’agence ne sont pas lisibles : la migration <code>agency_catalog</code> n’est pas appliquée. Le suivi des demandes ci-dessus reste indépendant et continue de fonctionner.</p>
        </article>
      )}
    </section>
  );
}
