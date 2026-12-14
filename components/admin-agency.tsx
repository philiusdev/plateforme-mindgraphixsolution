"use client";

import { useState } from "react";

import type { DemandeConfirmation } from "./admin/etats";
import { comportementDefilement } from "./admin/motion";
import { SelecteurSuivi, SuiviDossiers } from "./admin/suivi-dossiers";
import { AdminAgencyDevis } from "./admin-agency-devis";
import { AdminAgencyConfig } from "./admin-agency-config";
import { AdminAgencyAbonnements } from "./admin-agency-abonnements";
import { Badge, Bouton, EtatVide } from "@/components/ui";
import { EnTeteConsole, PanneauConsole } from "./admin/console-ui";
import { libelleOnglet, surtitreOnglet } from "./admin/contrat";

/**
 * Onglet « Mon agence ».
 *
 * Il tient quatre choses de nature differente, dans cet ordre :
 *
 *   1. les devis, contrats et factures, montes par `AdminAgencyDevis` ;
 *   2. la configuration de l'agence — identite, bouton flottant, catalogue des
 *      prestations — montree par `AdminAgencyConfig` ;
 *   3. la couverture des formules, montree par `AdminAgencyAbonnements` : le
 *      seul endroit ou se lit le lien entre une prestation du catalogue et la
 *      formule qui la couvre, et ou se voit qui porte chaque formule ;
 *   4. les offres marketing, qui repondent a une autre table et restent donc
 *      leur propre panneau.
 *
 * La file des demandes n'y vit plus : elle est le canal « Demandes agence »
 * de l'inbox unifiee « Messages » (`panneau-demandes.tsx`), ou le client
 * attend une reponse. Un devis cree depuis cette file arrive ici par
 * `devisAOuvrirExterne`, qui l'ouvre dans son tiroir comme avant.
 *
 * Meme contrat que la facturation : le navigateur n'ecrit rien par lui-meme pour
 * les reglages. Chaque modification passe par `onAction`, qui appelle
 * `/api/admin`, et l'affichage ne montre que ce que la base renvoie. Aucune
 * valeur d'exemple n'est affichee : une information absente se signale comme
 * absente, pour que le proprietaire ne puisse pas la prendre pour une donnee
 * reelle. Le suivi des demandes, lui, parle a sa propre API et gere son propre
 * retour d'action.
 *
 * ---------------------------------------------------------------------------
 * QUI ECRIT QUOI, ET OU
 * ---------------------------------------------------------------------------
 * `agency_settings`, `agency_services` et le bouton flottant ont un seul
 * lecteur et un seul ecrivain : `/api/admin/agency/config`, affiche par
 * `AdminAgencyConfig`. Ce fichier ne les lit plus et ne les ecrit plus : quand
 * deux formulaires ecriraient la meme ligne unique, le second afficherait une valeur
 * perimee sans jamais dire pourquoi.
 *
* `agency_offers` reste gere ici, parce que `/api/admin` en est le seul
 * proprietaire. Ce n'est pas une table de formulas d'abonnement : une formule
 * porte un prix et un rattachement de prestation, une offre est un texte
 * marketing affiche dans « Nos autres services ». Les confondre ferait
 * serialiser des abonnements sur la foi d'un texte.
 *
 * `billing_plans` et `billing_subscriptions` sont lus par le panneau de
 * couverture, mais par `/api/admin/agency/abonnements` et lui seul : ce panneau
 * n'ecrit rien, et la formule comme l'abonnement ont chacun un proprietaire
 * dans l'onglet Facturation. Une lecture croisee de plus ne cree aucune porte
 * d'ecriture — c'est une des raisons de n'en faire qu'une.
 *
 * ---------------------------------------------------------------------------
 * CE QUE CE PANNEAU NE FAIT PLUS
 * ---------------------------------------------------------------------------
 * Supprimer une offre, et en masquer une, passent par la boite de confirmation
 * de l'ecran. Comme les autres panneaux, celui-ci ne fait que decrire le geste
 * et nommer la ligne sur laquelle il porte : c'est `confirmer` — pose par le
 * tableau de bord, hors des panneaux — qui tient l'etat et qui execute. La boite
 * doit vivre la dehors, sinon la confirmation qu'on etait en train de lire
 * disparaitrait au clic suivant sur un autre onglet, en annulant l'action sans
 * jamais avoir repondu.
 *
 * Monter, descendre et afficher ne demandent rien. Ces trois gestes rendent ou
 * deplacent, ils ne perdent rien, et l'ordre courant est affiche sous chaque
 * offre precisely pour que l'effet en soit lisible. Une boite a chaque fleche
 * transformerait l'onglet en corridor de modales.
 */

export type AgencyOffer = {
  id: string; title: string; description: string; whatsapp_message: string;
  price_cents: number | null;
  billing_mode: "quote" | "fixed_once" | "initial_included_then_paid";
  active: boolean; display_order: number;
};
export type AgencyOfferDraft = {
  title: string;
  description: string;
  whatsappMessage: string;
  billingMode: AgencyOffer["billing_mode"];
  price: string;
};

type ActionAgence = (methode: "POST" | "PATCH" | "DELETE", body: Record<string, unknown>) => Promise<boolean>;

/**
 * Ligne d'offre éditable : les trois textes restent modifiables à tout moment,
 * sans quitter l'onglet. Le bouton « Enregistrer » n'est actif que si quelque
 * chose a réellement changé, pour éviter les écritures inutiles.
 *
 * La position est affichée parce que c'est elle que « Monter » et « Descendre »
 * modifient : sans elle, les deux boutons semblent agir au hasard.
 *
 * Les deux gestes qui retirent l'offre des sites clients — « Supprimer » et
 * « Masquer » — ne s'ecrivent pas ici : la ligne ne connait que l'action a
 * demander, le panneau qui possede les messages en redacte la question. C'est
 * ce qui evite d'avoir deux formulations de la meme demande dans le fichier.
 */
function AgencyOfferEditor({
  offer,
  position,
  busy,
  isFirst,
  isLast,
  peutGerer = true,
  peutGererSuivi = true,
  onSave,
  onToggle,
  onMove,
  demanderSuppression,
  demanderMasquage,
}: {
  offer: AgencyOffer;
  position: number;
  busy: boolean;
  isFirst: boolean;
  isLast: boolean;
  /** Faux = lecture seule : les offres exigent `agency.manage` (kind `offer` cote mgs). */
  peutGerer?: boolean;
  /** Faux = suivi en lecture seule : la route de suivi exige `dossier_tracking.manage`. */
  peutGererSuivi?: boolean;
  onSave: (id: string, values: AgencyOfferDraft) => Promise<boolean>;
  onToggle: (offer: AgencyOffer) => Promise<boolean>;
  onMove: (offer: AgencyOffer, offset: number) => Promise<boolean>;
  demanderSuppression: (offer: AgencyOffer) => void;
  demanderMasquage: (offer: AgencyOffer) => void;
}) {
  const titreLectureSeule = peutGerer ? undefined : "Lecture seule : le droit de gestion de l’agence est requis.";
  const [draft, setDraft] = useState<AgencyOfferDraft>({
    title: offer.title,
    description: offer.description,
    whatsappMessage: offer.whatsapp_message,
    billingMode: offer.billing_mode,
    price: offer.price_cents === null ? "" : String(offer.price_cents / 100),
  });
  const [open, setOpen] = useState(false);

  const title = draft.title.trim();
  const description = draft.description.trim();
  const price = Number(draft.price);
  const priceRequired = draft.billingMode !== "quote";
  const priceValid = priceRequired
    ? draft.price.trim() !== "" && Number.isInteger(price) && price > 0 && price <= 1_000_000
    : draft.price.trim() === "" || (Number.isInteger(price) && price > 0 && price <= 1_000_000);
  const changed =
    title !== offer.title ||
    description !== offer.description ||
    draft.whatsappMessage !== offer.whatsapp_message ||
    draft.billingMode !== offer.billing_mode ||
    (draft.price.trim() === "" ? null : Math.round(price * 100)) !== offer.price_cents;
  const valid =
    title.length >= 3 && title.length <= 120 &&
    description.length >= 3 && description.length <= 280 &&
    draft.whatsappMessage.length <= 500 && priceValid;

  const update = (patch: Partial<AgencyOfferDraft>) => setDraft((current) => ({ ...current, ...patch }));

  return (
    <div className="record">
      <div className="record-title">
        <strong>{offer.title}</strong>
        <span className="badges">
          <Badge>Position {position}</Badge>
          <Badge ton={offer.active ? "vert" : "neutre"}>{offer.active ? "Active" : "Masquée"}</Badge>
        </span>
      </div>
      <p>{offer.description}</p>
      <small>
        {offer.billing_mode === "initial_included_then_paid"
          ? `Une formation incluse par site si abonnement actif · renouvellement${offer.price_cents === null ? " sur devis" : ` : ${new Intl.NumberFormat("fr-FR").format(offer.price_cents / 100)} F CFA`}`
          : offer.billing_mode === "fixed_once" && offer.price_cents !== null
            ? `${new Intl.NumberFormat("fr-FR").format(offer.price_cents / 100)} F CFA par demande`
            : "Prestation payante · sur devis"}
      </small>
      <small>{offer.whatsapp_message ? `Message WhatsApp : ${offer.whatsapp_message}` : "Aucun message enregistré : le commerçant reçoit une phrase construite à partir du titre."}</small>
      <SelecteurSuivi id={offer.id} libelle={`l’offre ${offer.title}`} lectureSeule={!peutGererSuivi} />
      {open ? (
        <form
          className="stack"
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            if (!valid) {
              document.getElementById(
                title.length < 3 || title.length > 120 ? `offer-title-${offer.id}`
                : description.length < 3 || description.length > 280 ? `offer-description-${offer.id}`
                : `offer-price-${offer.id}`,
              )?.focus();
              return;
            }
            if (await onSave(offer.id, draft)) setOpen(false);
            else document.getElementById(`offer-title-${offer.id}`)?.focus();
          }}>
          <label htmlFor={`offer-title-${offer.id}`}>Titre</label>
          <input
            id={`offer-title-${offer.id}`}
            required
            minLength={3}
            maxLength={120}
            aria-invalid={!valid && (title.length < 3 || title.length > 120)}
            aria-describedby={!valid ? `offer-erreur-${offer.id}` : undefined}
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
            aria-invalid={!valid && (description.length < 3 || description.length > 280)}
            aria-describedby={!valid ? `offer-erreur-${offer.id}` : undefined}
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
          <label htmlFor={`offer-billing-mode-${offer.id}`}>Règle de facturation</label>
          <select
            id={`offer-billing-mode-${offer.id}`}
            value={draft.billingMode}
            onChange={(event) => {
              const billingMode = event.target.value as AgencyOfferDraft["billingMode"];
              update({ billingMode, ...(billingMode === "quote" ? { price: "" } : {}) });
            }}
          >
            <option value="quote">Payant — tarif sur devis</option>
            <option value="fixed_once">Payant — tarif fixe par demande</option>
            <option value="initial_included_then_paid">Une formation incluse par site si abonnement actif, puis demandes suivantes payantes</option>
          </select>
          <label htmlFor={`offer-price-${offer.id}`}>
            {draft.billingMode === "initial_included_then_paid" ? "Tarif du renouvellement (F CFA)" : "Tarif (F CFA)"}
          </label>
          <input
            id={`offer-price-${offer.id}`}
            type="number"
            inputMode="numeric"
            min={1}
            max={1_000_000}
            step={1}
            aria-invalid={!valid && !priceValid}
            aria-describedby={!valid ? `offer-erreur-${offer.id}` : undefined}
            required={priceRequired}
            value={draft.price}
            onChange={(event) => update({ price: event.target.value })}
            disabled={draft.billingMode === "quote"}
            placeholder={draft.billingMode === "quote" ? "Déterminé lors du devis" : undefined}
          />
          {!valid ? <p className="notice warning" role="alert" id={`offer-erreur-${offer.id}`}>Titre : 3 à 120 caractères. Description : 3 à 280 caractères. Message : 500 caractères maximum. Un tarif entier est requis pour un prix fixe ou un renouvellement.</p> : null}
          <div className="tenant-row">
            <button disabled={busy || !peutGerer || !valid || !changed} title={titreLectureSeule} type="submit">{busy ? "Enregistrement…" : "Enregistrer"}</button>
            <Bouton
              variante="text"
              type="button"
              disabled={busy}
              onClick={() => {
                setDraft({
                  title: offer.title,
                  description: offer.description,
                  whatsappMessage: offer.whatsapp_message,
                  billingMode: offer.billing_mode,
                  price: offer.price_cents === null ? "" : String(offer.price_cents / 100),
                });
                setOpen(false);
              }}>
              Annuler
            </Bouton>
          </div>
        </form>
      ) : null}
      <div className="actions">
        <Bouton variante="text" type="button" disabled={busy || !peutGerer || isFirst} title={titreLectureSeule} onClick={() => void onMove(offer, -1)}>↑ Monter</Bouton>
        <Bouton variante="text" type="button" disabled={busy || !peutGerer || isLast} title={titreLectureSeule} onClick={() => void onMove(offer, 1)}>↓ Descendre</Bouton>
        <Bouton
          variante="text"
          type="button"
          disabled={busy || !peutGerer}
          title={titreLectureSeule}
          onClick={() => {
            // Le meme tri que la suspension d'un espace : on demande pour le sens
            // qui retire, on ecrit pour le sens qui rend.
            if (offer.active) demanderMasquage(offer);
            else void onToggle(offer);
          }}>
          {offer.active ? "Masquer" : "Afficher"}
        </Bouton>
        <Bouton variante="text" type="button" disabled={busy || !peutGerer} title={titreLectureSeule} onClick={() => setOpen((current) => !current)}>{open ? "Fermer" : "Modifier"}</Bouton>
        <Bouton
          variante="text" danger
          type="button"
          disabled={busy || !peutGerer}
          title={titreLectureSeule}
          onClick={() => demanderSuppression(offer)}>
          Supprimer
        </Bouton>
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
  offres,
  busy,
  peutGerer = true,
  peutGererSuivi = true,
  onAction,
  onMessage,
  confirmer,
}: {
  offres: AgencyOffer[];
  busy: boolean;
  /** Faux = lecture seule : les offres exigent `agency.manage` (kind `offer` cote mgs). */
  peutGerer?: boolean;
  /** Faux = suivi en lecture seule : la route de suivi exige `dossier_tracking.manage`. */
  peutGererSuivi?: boolean;
  onAction: ActionAgence;
  onMessage: (texte: string) => void;
  confirmer: (demande: DemandeConfirmation) => void;
}) {
  const titreLectureSeule = peutGerer ? undefined : "Lecture seule : le droit de gestion de l’agence est requis.";
  const [titre, setTitre] = useState("");
  const [description, setDescription] = useState("");
  const [erreurOffre, setErreurOffre] = useState<{ champ: "titre" | "description" | "serveur"; texte: string } | null>(null);

  async function creerOffre(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (titre.trim().length < 3 || titre.trim().length > 120) {
      setErreurOffre({ champ: "titre", texte: "Le titre doit contenir entre 3 et 120 caractères." });
      document.getElementById("offer-title")?.focus();
      return;
    }
    if (description.trim().length < 3 || description.trim().length > 280) {
      setErreurOffre({ champ: "description", texte: "La description doit contenir entre 3 et 280 caractères." });
      document.getElementById("offer-description")?.focus();
      return;
    }
    setErreurOffre(null);
    const created = await onAction("POST", {
      kind: "offer",
      title: titre,
      description,
      whatsapp_message: `Bonjour Mind Graphix Solution, je souhaite des informations sur « ${titre.trim()} ».`,
    });
    if (created) {
      setTitre("");
      setDescription("");
    } else {
      setErreurOffre({ champ: "serveur", texte: "L’offre n’a pas pu être ajoutée. Le motif renvoyé par le serveur est affiché en haut de la console." });
      document.getElementById("offer-title")?.focus();
    }
  }

  async function enregistrerOffre(id: string, values: AgencyOfferDraft) {
    const saved = await onAction("PATCH", {
      kind: "offer",
      id,
      title: values.title.trim(),
      description: values.description.trim(),
      whatsapp_message: values.whatsappMessage.trim(),
      billing_mode: values.billingMode,
      price_cents: values.price.trim() === "" ? null : Math.round(Number(values.price) * 100),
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
    const ordered = [...offres];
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

  /**
   * Supprimer demande confirmation, et la question nomme l'offre.
   *
   * Elle disparait des sites clients sans qu'aucun message ne l'y annonce, et la
   * seule facon de la remettre en ligne est de la ressaisir : le titre doit donc
   * porter le texte de l'offre, sous peine d'etre une question a laquelle on
   * repond « oui » sans l'avoir lue.
   */
  function demanderSuppressionOffre(offer: AgencyOffer) {
    confirmer({
      titre: `Supprimer l’offre « ${offer.title} » ?`,
      description:
        "Elle disparaît de « Nos autres services » sur tous les sites clients. Pour la remettre en ligne, il faudra la saisir à nouveau.",
      libelleConfirmer: `Supprimer l’offre « ${offer.title} »`,
      ton: "rouge",
      action: () => supprimerOffre(offer),
    });
  }

  /**
   * Masquer demande confirmation, afficher non.
   *
   * L'offre reste en base et se rappelle d'un clic, mais elle cesse pour autant
   * d'atteindre les boutiques clientes, et `basculerOffre` n'ecrit aucun
   * message : sans boite, un clic de trop ne laisserait aucune trace a l'ecran.
   * Meme tri que la suspension d'un espace, et pour la meme raison : on
   * confirme le retrait, jamais la remise en service.
   */
  function demanderMasquageOffre(offer: AgencyOffer) {
    confirmer({
      titre: `Masquer l’offre « ${offer.title} » ?`,
      description:
        "Elle cesse d’apparaître dans « Nos autres services » sur tous les sites clients. L’offre est conservée : « Afficher » la remet en ligne.",
      libelleConfirmer: "Masquer",
      ton: "orange",
      action: () => basculerOffre(offer),
    });
  }

  const visibles = offres.filter((offer) => offer.active).length;

  return (
    <>
      {!peutGerer ? (
        <p className="notice warning" role="note">
          Lecture seule : les offres exigent le droit de gestion de l’agence.
        </p>
      ) : null}
      <PanneauConsole
        titre="Ajouter une offre"
        description="Apparaît dans « Nos autres services » sur tous les sites clients. Écrivez simplement, comme au commerçant.">
        <form className="stack" noValidate onSubmit={creerOffre}>
          <label htmlFor="offer-title">Titre de l’offre</label>
          <input id="offer-title" required minLength={3} maxLength={120} disabled={!peutGerer} title={titreLectureSeule} value={titre} aria-invalid={erreurOffre?.champ === "titre" || erreurOffre?.champ === "serveur"} aria-describedby={erreurOffre ? "offer-erreur-creation" : undefined} onChange={(event) => { setTitre(event.target.value); setErreurOffre(null); }} />
          <label htmlFor="offer-description">Description courte</label>
          <textarea id="offer-description" required minLength={3} maxLength={280} rows={3} disabled={!peutGerer} title={titreLectureSeule} value={description} aria-invalid={erreurOffre?.champ === "description"} aria-describedby={erreurOffre?.champ === "description" ? "offer-erreur-creation" : undefined} onChange={(event) => { setDescription(event.target.value); setErreurOffre(null); }} />
          {erreurOffre ? <p className="notice warning" role="alert" id="offer-erreur-creation">{erreurOffre.texte}</p> : null}
          <button className="ui-bouton" disabled={busy || !peutGerer} title={titreLectureSeule} type="submit">{busy ? "Ajout…" : "Ajouter l’offre"}</button>
        </form>
      </PanneauConsole>

      <PanneauConsole
        className="pleine-largeur"
        titre={`Vos offres · ${visibles} visible(s) sur ${offres.length}`}
        description="Affichées dans « Nos autres services », dans l’ordre ci-dessous. Seules les offres visibles atteignent les boutiques clientes.">
        {offres.length ? (
          <SuiviDossiers type="offer" ids={offres.map((offer) => offer.id)}>
          {offres.map((offer, index) => (
          <AgencyOfferEditor
            key={offer.id}
            offer={offer}
            position={index + 1}
            busy={busy}
            peutGerer={peutGerer}
            peutGererSuivi={peutGererSuivi}
            isFirst={index === 0}
            isLast={index === offres.length - 1}
            onSave={enregistrerOffre}
            onToggle={basculerOffre}
            onMove={deplacerOffre}
            demanderSuppression={demanderSuppressionOffre}
            demanderMasquage={demanderMasquageOffre}
          />
          ))}
          </SuiviDossiers>
        ) : (
          <EtatVide
            titre="Aucune offre pour le moment."
            description="Ajoutez une offre pour qu’elle apparaisse sur les sites clients.">
            <Bouton
              variante="secondary"
              type="button"
              onClick={() => {
                const champ = document.getElementById("offer-title");
                if (!(champ instanceof HTMLElement)) return;
                champ.focus({ preventScroll: true });
                champ.scrollIntoView({ behavior: comportementDefilement(), block: "center" });
              }}>
              Ajouter la première offre
            </Bouton>
          </EtatVide>
        )}
      </PanneauConsole>
    </>
  );
}

export function AdminAgencyPanel({
  offres,
  busy,
  relecture,
  onReessayer,
  onAction,
  onMessage,
  confirmer,
  peutGerer = true,
  peutFacturer = true,
  peutGererSuivi = true,
  devisAOuvrirExterne = null,
}: {
  offres: AgencyOffer[] | null;
  busy: boolean;
  relecture: boolean;
  onReessayer: () => void;
  onAction: ActionAgence;
  onMessage: (texte: string) => void;
  confirmer: (demande: DemandeConfirmation) => void;
  /**
   * Faux = lecture seule pour les demandes, les devis (envoi/decision), la
   * configuration et les offres : ces ecritures exigent `agency.manage`.
   */
  peutGerer?: boolean;
  /**
   * Faux = pas de facturation : l'emission de la facture d'un contrat et son
   * encaissement exigent `billing.manage`, pas `agency.manage`. Un role
   * `accounting` garde donc ces deux gestes sans pouvoir gerer l'agence.
   */
  peutFacturer?: boolean;
  /** Faux = suivi de dossier en lecture seule : la route de suivi exige `dossier_tracking.manage`. */
  peutGererSuivi?: boolean;
  /**
   * Devis cree depuis le canal « Demandes agence » de Messages : il s'ouvre
   * dans le tiroir des devis ci-dessous, la ou son envoi prend le relais.
   */
  devisAOuvrirExterne?: string | null;
}) {
  // Devis cree depuis la file des demandes : il s'ouvre dans le panneau des
  // devis juste en dessous, la ou son envoi deja code prend le relais.
  const [devisCreeId, setDevisCreeId] = useState<string | null>(null);
  // Meme patron d'etat derive que les autres panneaux : un devis venu d'un
  // autre onglet (Messages) rejoint le meme etat que celui cree sur place.
  const [devisExterneVu, setDevisExterneVu] = useState<string | null>(null);
  if (devisAOuvrirExterne && devisAOuvrirExterne !== devisExterneVu) {
    setDevisExterneVu(devisAOuvrirExterne);
    setDevisCreeId(devisAOuvrirExterne);
  }

  return (
    <div className="console-page">
      <EnTeteConsole
        surtitre={surtitreOnglet("agency")}
        titre={libelleOnglet("agency")}
        description="Les devis et factures de prestation, la configuration, la couverture des formules et les offres marketing. Les demandes des clients se traitent dans « Messages », canal « Demandes »."
      />

      <AdminAgencyDevis peutGerer={peutGerer} peutFacturer={peutFacturer} peutGererSuivi={peutGererSuivi} devisAOuvrir={devisCreeId} />

      <AdminAgencyConfig confirmer={confirmer} peutGerer={peutGerer} />

      <AdminAgencyAbonnements />

      {offres !== null ? (
        <ReglagesAgence
          offres={offres}
          busy={busy}
          peutGerer={peutGerer}
          peutGererSuivi={peutGererSuivi}
          onAction={onAction}
          onMessage={onMessage}
          confirmer={confirmer}
        />
      ) : (
        <PanneauConsole
          titre="Offres"
          description="Le catalogue renvoyé par le serveur n’est pas disponible pour le moment.">
          <div className="notice warning" role="alert">
            <p>
              La configuration peut être absente ou la lecture a échoué. Les devis et la
              configuration de l’agence restent accessibles.
            </p>
            <Bouton
              variante="secondary"
              type="button"
              chargement={relecture}
              desactive={busy}
              onClick={onReessayer}
            >
              {relecture ? "Lecture en cours…" : "Réessayer la lecture"}
            </Bouton>
          </div>
        </PanneauConsole>
      )}
    </div>
  );
}
