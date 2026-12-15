"use client";

/**
 * Fiche client en lecture seule, ouverte depuis le registre des membres.
 *
 * ---------------------------------------------------------------------------
 * PERIMETRE
 * ---------------------------------------------------------------------------
 * L'operateur voit, pour une personne nommee dans un espace, son identite, les
 * espaces et les sites qui lui sont rattaches, ses achats dans chaque boutique,
 * ses demarches et ses tickets. Tout vient de `GET /v1/admin/clients/:userId/overview`
 * relayee par la console : la console ne joint aucune table et n'invente aucune
 * valeur. Un champ absent s'affiche « Non renseigné », une liste absente vaut
 * liste vide explicite.
 *
 * Une section « Activité récente » fusionne les trois listes deja presentes
 * dans cette reponse (achats, demarches, tickets), triees par date : aucun
 * appel supplementaire, aucune ligne inventee quand une liste est absente.
 *
 * Le seul geste d'ecriture est le renvoi d'un lien de connexion, et il passe
 * par le chemin de nomination de membre existant — meme route, meme `kind`,
 * meme step-up — limite aux espaces ou le role du client se traduit sans
 * ecrasement dans les droits que la nomination accepte. Fermer et reessayer
 * la lecture restent les autres gestes.
 */

import { useEffect, useState } from "react";

import {
  Badge,
  Bouton,
  Drawer,
  EtatVide,
  ListeDeroulante,
  Squelette,
} from "@/components/ui";
import { decrireStatutAgent, estStatutConnu, formaterMontant } from "@/lib/agency-shared-contract";
import { libelleRoleEspace as libelleRoleEspacePartage } from "@/lib/espaces-libelles";
import { urlHttpExterne } from "@/lib/http-url";

import { displayDate, LIBELLES_ROLES } from "./affichage";
import { raisonDepuisErreur } from "./raison-erreur";
import { ETIQUETTE_STATUT_TICKET } from "./contrat";
import {
  activiteUnifiee,
  espacesEligiblesPourLien,
  roleNominationPourLien,
  type TypeActivite,
} from "./clients-logique";
import { estAnnulationStepUp, fetchAvecReauthentification, MESSAGE_SESSION_EXPIREE } from "./reauthentification";
import styles from "./fiche-client.module.css";
import { libelleTypeSite } from "./type-site";

type UtilisateurClient = {
  id?: string | null;
  email?: string | null;
  nom?: string | null;
  prenom?: string | null;
  email_verifie?: boolean | null;
  cree_le?: string | null;
  totp_active?: boolean | null;
};

type SiteClient = {
  id?: string | null;
  nom?: string | null;
  slug?: string | null;
  url?: string | null;
  statut?: string | null;
  type?: string | null;
};

type EspaceClient = {
  tenant?: { id?: string | null; slug?: string | null; nom?: string | null } | null;
  role?: string | null;
  sites?: SiteClient[] | null;
};

type AchatClient = {
  reference?: string | null;
  boutique?: string | null;
  montant?: number | string | null;
  montant_cents?: number | null;
  devise?: string | null;
  statut?: string | null;
  date?: string | null;
};

type LigneClient = {
  id?: string | null;
  objet?: string | null;
  status?: string | null;
  date?: string | null;
};

type ApercuClient = {
  utilisateur: UtilisateurClient;
  role_plateforme?: string | null;
  espaces?: EspaceClient[] | null;
  achats?: AchatClient[] | null;
  demandes?: LigneClient[] | null;
  tickets?: LigneClient[] | null;
};

export type CibleFicheClient = { userId: string; libelle?: string };

const NON_RENSEIGNE = "Non renseigné";

function texteOuNonRenseigne(valeur: string | null | undefined): string {
  const texte = typeof valeur === "string" ? valeur.trim() : "";
  return texte ? texte : NON_RENSEIGNE;
}

function dateOuNonRenseignee(valeur: string | null | undefined): string {
  return typeof valeur === "string" && valeur ? displayDate(valeur) : NON_RENSEIGNE;
}

function ouiNon(valeur: boolean | null | undefined): string {
  if (valeur === true) return "Oui";
  if (valeur === false) return "Non";
  return NON_RENSEIGNE;
}

function nomAffiche(utilisateur: UtilisateurClient): string {
  const assemble = [utilisateur.prenom, utilisateur.nom]
    .map((partie) => (typeof partie === "string" ? partie.trim() : ""))
    .filter((partie): partie is string => Boolean(partie))
    .join(" ");
  return assemble || texteOuNonRenseigne(utilisateur.email);
}

/** Initiales de l'en-tete d'identite : deux lettres au plus, jamais d'avatar vide. */
function initialesClient(nom: string): string {
  const parties = nom.trim().split(/[\s._-]+/).filter(Boolean);
  const lettres = parties
    .slice(0, 2)
    .map((partie) => partie[0] ?? "")
    .join("")
    .toUpperCase();
  return lettres || "?";
}

function libelleRoleEspace(role: string | null | undefined): string {
  // Une seule map de role (`espaces-libelles`) : « Membre » pour le role
  // `membre`, jamais « Client », qui designe la personne. Le suffixe nomme
  // l'espace dont il s'agit, comme avant.
  const partage = libelleRoleEspacePartage(role);
  return partage ? `${partage} de l’espace` : texteOuNonRenseigne(role);
}

function libelleRolePlateforme(role: string | null | undefined): string | null {
  const texte = typeof role === "string" ? role.trim() : "";
  if (!texte) return null;
  return (LIBELLES_ROLES as Record<string, string>)[texte] ?? texte;
}

/**
 * Montant d'un achat, formate comme le reste de la console.
 *
 * Unite reelle cote mgs-vps (`achats.montant`, alimente depuis
 * `commandes.montant`) : un entier en plus petite unite de la devise. Pour
 * le franc CFA (XOF/XAF), il n'y a pas de centime : l'entier affiche est
 * donc le montant lui-meme, sans division. Hors zone FCFA, la plus petite
 * unite est le centime et le montant passe par le formateur de la
 * facturation. Si la reponse porte en plus un montant en centimes
 * (`montant_cents`), il prime : c'est deja des centimes.
 */
const DEVISES_SANS_CENTIMES = new Set(["XOF", "XAF"]);

function formaterMontantEntier(valeur: number, devise: string): string {
  if (devise && /^[A-Z]{3}$/.test(devise)) {
    // Toujours le formateur du contrat partage : en zone FCFA l'entier est
    // deja des francs (×100 pour repasser en centimes), ailleurs ce sont
    // des centimes. Aucun format monetaire local dans ce fichier.
    return DEVISES_SANS_CENTIMES.has(devise)
      ? formaterMontant(valeur * 100, devise)
      : formaterMontant(valeur, devise);
  }
  const nombre = valeur.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
  return devise ? `${nombre} ${devise}` : nombre;
}

function formaterMontantAchat(achat: AchatClient): string {
  if (typeof achat.montant_cents === "number" && Number.isFinite(achat.montant_cents) && achat.montant_cents >= 0) {
    return formaterMontant(achat.montant_cents, achat.devise ?? null);
  }

  const devise = typeof achat.devise === "string" ? achat.devise.trim().toUpperCase() : "";
  const brut = achat.montant;

  if (typeof brut === "number" && Number.isFinite(brut)) {
    return formaterMontantEntier(brut, devise);
  }

  if (typeof brut === "string" && brut.trim()) {
    const valeur = Number(brut.trim().replace(/\s/g, "").replace(",", "."));
    if (Number.isFinite(valeur)) {
      return formaterMontantEntier(valeur, devise);
    }
    // Deja formate par l'API (par exemple « 25 000 FCFA ») : on le montre tel quel.
    return brut.trim();
  }

  return NON_RENSEIGNE;
}

function listeOuVide<T>(valeur: T[] | null | undefined): T[] {
  return Array.isArray(valeur) ? valeur.filter((element) => element !== null && element !== undefined) : [];
}

/**
 * Statuts affiches dans cette fiche, traduits — jamais le code brut.
 *
 * Chaque vocabulaire est celui lu dans le payload mgs : site
 * (`actif`/`suspendu`/`archive`, anciens `active`/`suspended`/`archived`
 * compris), achat (statuts de commande des deux generations), demande
 * (contrat partage, cote agence) et ticket (etiquette du contrat de liste).
 * Un code inconnu rend « Statut à vérifier » ; une absence rend
 * « Non renseigné », comme avant.
 */
const STATUT_A_VERIFIER = "Statut à vérifier";

function libelleStatutPresent(valeur: string | null | undefined, table: Record<string, string>): string {
  const texte = typeof valeur === "string" ? valeur.trim() : "";
  if (!texte) return NON_RENSEIGNE;
  return table[texte] ?? STATUT_A_VERIFIER;
}

const LIBELLES_STATUT_SITE_FICHE: Record<string, string> = {
  actif: "Actif",
  active: "Actif",
  suspendu: "Suspendu",
  suspended: "Suspendu",
  archive: "Archivé",
  archived: "Archivé",
};

const LIBELLES_STATUT_ACHAT: Record<string, string> = {
  brouillon: "Brouillon",
  en_attente: "En attente",
  confirmee: "Confirmée",
  en_preparation: "En préparation",
  expediee: "Expédiée",
  livree: "Livrée",
  annulee: "Annulée",
  awaiting_payment: "En attente de paiement",
  pending_payment: "En attente de paiement",
  pending: "En attente",
  payment_review: "Paiement à vérifier",
  pending_verification: "Paiement à vérifier",
  confirmed: "Confirmée",
  verified: "Paiement vérifié",
  preparing: "En préparation",
  ready_for_pickup: "Prête à retirer",
  shipped: "Expédiée",
  delivered: "Livrée",
  rejected: "Refusée",
  cancelled: "Annulée",
  paye: "Payé",
};

function libelleStatutDemande(valeur: string | null | undefined): string {
  const texte = typeof valeur === "string" ? valeur.trim() : "";
  if (!texte) return NON_RENSEIGNE;
  return estStatutConnu(texte) ? decrireStatutAgent(texte) : STATUT_A_VERIFIER;
}

function libelleStatutTicket(valeur: string | null | undefined): string {
  return libelleStatutPresent(valeur, ETIQUETTE_STATUT_TICKET);
}

function libelleStatutActivite(type: TypeActivite, valeur: string | null | undefined): string {
  if (type === "demande") return libelleStatutDemande(valeur);
  if (type === "ticket") return libelleStatutTicket(valeur);
  return libelleStatutPresent(valeur, LIBELLES_STATUT_ACHAT);
}

function SiteLigne({ site }: { site: SiteClient }) {
  const urlValide = urlHttpExterne(site.url);
  return (
    <li className={styles.site}>
      <strong>{texteOuNonRenseigne(site.nom)}</strong>
      <small>
        {urlValide
          ? (
            <a href={urlValide} target="_blank" rel="noreferrer noopener">
              {texteOuNonRenseigne(site.url)}
            </a>
          )
          : texteOuNonRenseigne(site.url)}
      </small>
      <span className={styles.siteMeta}>
        <Badge>{libelleStatutPresent(site.statut, LIBELLES_STATUT_SITE_FICHE)}</Badge>
        <Badge ton="bleu">{typeof site.type === "string" && site.type ? libelleTypeSite(site.type) : "Type non renseigné"}</Badge>
      </span>
    </li>
  );
}

const LIBELLES_ACTIVITE: Record<TypeActivite, string> = {
  achat: "Achat",
  demande: "Démarche",
  ticket: "Ticket",
};

function LignesSuivi({
  lignes,
  vide,
  nature,
  onOuvrir,
}: {
  lignes: LigneClient[];
  vide: string;
  nature: "demande" | "ticket";
  /** Ouvre le dossier exact (callback du tableau de bord) quand la ligne porte son identifiant. */
  onOuvrir?: (id: string) => void;
}) {
  if (!lignes.length) return <p className="muted">{vide}</p>;
  return (
    <ul className={styles.liste}>
      {lignes.map((ligne, index) => (
        <li key={ligne.id ?? `${ligne.objet ?? "ligne"}-${index}`} className={styles.ligneSuivi}>
          {ligne.id && onOuvrir ? (
            <Bouton
              variante="text"
              type="button"
              aria-label={`Ouvrir ${nature === "demande" ? "la démarche" : "le ticket"} : ${texteOuNonRenseigne(ligne.objet)}`}
              onClick={() => onOuvrir(ligne.id as string)}>
              <strong>{texteOuNonRenseigne(ligne.objet)}</strong>
            </Bouton>
          ) : (
            <strong>{texteOuNonRenseigne(ligne.objet)}</strong>
          )}
          <Badge>{nature === "demande" ? libelleStatutDemande(ligne.status) : libelleStatutTicket(ligne.status)}</Badge>
          <small>{dateOuNonRenseignee(ligne.date)}</small>
        </li>
      ))}
    </ul>
  );
}

export function FicheClient({
  client,
  onClose,
  onOuvrirDossier,
}: {
  client: CibleFicheClient | null;
  onClose: () => void;
  /** Ouvre demarche ou ticket dans sa file (callback `ouvrirDossier` du dashboard). */
  onOuvrirDossier?: (famille: "devis" | "tickets", id: string) => void;
}) {
  const [donnees, setDonnees] = useState<ApercuClient | null>(null);
  const [chargement, setChargement] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [tentative, setTentative] = useState(0);
  const [espaceLienId, setEspaceLienId] = useState("");
  const [lienEnCours, setLienEnCours] = useState(false);
  const [lienResultat, setLienResultat] = useState<
    { ton: "vert" | "orange" | "rouge"; message: string } | null
  >(null);

  const userId = client?.userId ?? null;

  useEffect(() => {
    if (!userId) return;
    const idClient = userId;
    const controleur = new AbortController();
    let actif = true;

    async function charger() {
      setChargement(true);
      setErreur(null);
      setDonnees(null);
      setEspaceLienId("");
      setLienEnCours(false);
      setLienResultat(null);
      try {
        const reponse = await fetch(`/api/admin/clients/${encodeURIComponent(idClient)}/overview`, {
          credentials: "same-origin",
          cache: "no-store",
          signal: controleur.signal,
        });
        const corps = await reponse.json().catch(() => null) as ApercuClient | { error?: unknown } | null;
        if (!reponse.ok) {
          throw new Error(
            reponse.status === 401
              ? MESSAGE_SESSION_EXPIREE
              : corps && typeof corps === "object" && "error" in corps && typeof corps.error === "string" && corps.error.trim()
              ? corps.error
              : "La fiche du client est indisponible.",
          );
        }
        if (!corps || typeof corps !== "object" || !("utilisateur" in corps) || !corps.utilisateur) {
          throw new Error("Réponse invalide lors du chargement de la fiche du client.");
        }
        if (!actif) return;
        setDonnees(corps);
      } catch (cause) {
        if (!actif || controleur.signal.aborted) return;
        setErreur(raisonDepuisErreur(cause, "La fiche du client est indisponible."));
      } finally {
        if (!controleur.signal.aborted) setChargement(false);
      }
    }

    void charger();
    return () => {
      actif = false;
      controleur.abort();
    };
  }, [userId, tentative]);

  const utilisateur = donnees?.utilisateur;
  const espaces = listeOuVide(donnees?.espaces);
  const achats = listeOuVide(donnees?.achats);
  const demandes = listeOuVide(donnees?.demandes);
  const tickets = listeOuVide(donnees?.tickets);
  const rolePlateforme = donnees ? libelleRolePlateforme(donnees.role_plateforme) : null;
  // La timeline ne lit que les listes deja presentes dans l'overview : une
  // liste absente ou null y est ignoree, jamais remplacee par une ligne.
  const activiteComplete = activiteUnifiee(
    {
      achats: donnees?.achats,
      demandes: donnees?.demandes,
      tickets: donnees?.tickets,
    },
    Number.MAX_SAFE_INTEGER,
  );
  const activite = activiteComplete.slice(0, 10);
  // Le bouton de renvoi n'existe que pour un espace ou le role du client se
  // traduit sans ecrasement dans les droits de la nomination : role absent
  // ou non traduisible, pas de bouton.
  const espacesLien = espacesEligiblesPourLien(donnees?.espaces, utilisateur?.email);
  const espaceLienChoisi =
    espacesLien.find((espace) => espace.tenantId === espaceLienId) ?? espacesLien[0] ?? null;
  // Sans espace eligible, la section reste affichee desactivee avec son motif
  // (« Lien de connexion » absent sans raison serait un bouton fantome) :
  // e-mail absent, ou aucun role traduisible par la nomination.
  const emailClientConnu =
    typeof utilisateur?.email === "string" && utilisateur.email.trim() ? utilisateur.email.trim() : null;
  const motifLienIndisponible = !emailClientConnu
    ? "Aucune adresse e-mail connue pour ce client : le lien ne peut pas être envoyé."
    : espaces.length && !espaces.some((espace) => roleNominationPourLien(espace.role))
      ? "Aucun rôle d’espace traduisible en droit de nomination (administrateur ou membre) : envoyer le lien écraserait le rôle actuel."
      : "Aucun espace éligible pour l’envoi d’un lien de connexion.";

  /**
   * Renvoi d'un lien de connexion par le chemin de nomination existant :
   * `POST /api/admin` avec `kind: "site_admin"`, step-up compris, exactement
   * comme le geste « Nommer » du registre. L'erreur du serveur s'affiche
   * telle quelle — y compris un 503 sans fournisseur e-mail.
   */
  async function envoyerLienConnexion() {
    const email = typeof utilisateur?.email === "string" ? utilisateur.email.trim() : "";
    if (!espaceLienChoisi || !email || lienEnCours) return;
    const espaceChoisi = espaceLienChoisi;
    setLienEnCours(true);
    setLienResultat(null);
    try {
      const reponse = await fetchAvecReauthentification("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "site_admin",
          tenant_id: espaceChoisi.tenantId,
          email,
          role: espaceChoisi.roleNomination,
        }),
      });
      if (estAnnulationStepUp(reponse)) return;
      const corps = (await reponse.json().catch(() => null)) as {
        error?: unknown;
        invitation_envoyee?: unknown;
        invitation_avertissement?: unknown;
      } | null;
      if (!reponse.ok) {
        setLienResultat({
          ton: "rouge",
          message:
            corps && typeof corps.error === "string" && corps.error.trim()
              ? corps.error
              : "L’envoi du lien de connexion a échoué.",
        });
        return;
      }
      const invitationEnvoyee = corps?.invitation_envoyee === true;
      const avertissement =
        corps && typeof corps.invitation_avertissement === "string" && corps.invitation_avertissement.trim()
          ? corps.invitation_avertissement
          : "L’envoi du lien n’a pas été confirmé.";
      setLienResultat(
        invitationEnvoyee
          ? {
              ton: "vert",
              message: `Lien de connexion envoyé à ${email} pour l’espace « ${espaceChoisi.nom} ».`,
            }
          : {
              ton: "orange",
              message: `Le lien de connexion de ${email} pour l’espace « ${espaceChoisi.nom} » n’a pas été confirmé. ${avertissement}`,
            },
      );
    } catch (cause) {
      setLienResultat({
        ton: "rouge",
        message: raisonDepuisErreur(cause, "L’envoi du lien de connexion a échoué."),
      });
    } finally {
      setLienEnCours(false);
    }
  }

  const titre = utilisateur ? nomAffiche(utilisateur) : (client?.libelle ?? "Fiche client");

  return (
    <Drawer
      open={Boolean(client)}
      title={titre}
      description="Espaces, sites, achats, démarches et tickets du client · renvoi de lien de connexion possible"
      onClose={onClose}
      size="wide">
      <div className={styles.contenu}>
        {chargement && <Squelette lignes={6} colonnes={3} />}

        {erreur && (
          <div>
            <p className="notice error" role="alert">
              {erreur}
              {erreur === MESSAGE_SESSION_EXPIREE ? (
                <>
                  {" "}
                  <a className="button-secondary" href="/connexion">
                    Se reconnecter
                  </a>
                </>
              ) : null}
            </p>
            <Bouton variante="secondary" type="button" onClick={() => setTentative((valeur) => valeur + 1)}>
              Réessayer
            </Bouton>
          </div>
        )}

        {!chargement && !erreur && utilisateur && (
          <>
            <section id="fiche-client-identite" className={`${styles.panneau} ${styles.heroClient}`} aria-labelledby="fiche-client-identite-titre">
              <h3 id="fiche-client-identite-titre">Identité</h3>
              <div className={styles.espaceEntete}>
                <span className={styles.avatarInitiales} aria-hidden="true">
                  {initialesClient(nomAffiche(utilisateur))}
                </span>
              </div>
              <dl>
                <div>
                  <dt>Adresse e-mail</dt>
                  <dd>
                    {typeof utilisateur.email === "string" && utilisateur.email.trim()
                      ? (
                        <a className={styles.emailLien} href={`mailto:${utilisateur.email.trim()}`}>
                          <svg className={styles.iconeEmail} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
                          {utilisateur.email.trim()}
                        </a>
                      )
                      : NON_RENSEIGNE}
                  </dd>
                </div>
                <div>
                  <dt>E-mail vérifié</dt>
                  <dd>{ouiNon(utilisateur.email_verifie)}</dd>
                </div>
                <div>
                  <dt>Membre depuis</dt>
                  <dd>{dateOuNonRenseignee(utilisateur.cree_le)}</dd>
                </div>
                <div>
                  <dt>Vérification en deux étapes</dt>
                  <dd>{ouiNon(utilisateur.totp_active)}</dd>
                </div>
                {rolePlateforme ? (
                  <div>
                    <dt>Rôle plateforme</dt>
                    <dd>{rolePlateforme}</dd>
                  </div>
                ) : null}
              </dl>
            </section>

            <nav className={styles.navigationClient} aria-label="Sections du client">
              <a href="#fiche-client-identite">Identité</a>
              <a href="#fiche-client-espaces">Espaces et sites</a>
              <a href="#fiche-client-lien">Lien de connexion</a>
              <a href="#fiche-client-achats">Achats</a>
              <a href="#fiche-client-demarches">Démarches et tickets</a>
              <a href="#fiche-client-activite">Activité récente</a>
            </nav>

            <section className={styles.panneau} aria-labelledby="fiche-client-espaces">
              <h3 id="fiche-client-espaces">Espaces et sites</h3>
              {espaces.length ? (
                <ul className={styles.liste}>
                  {espaces.map((espace, index) => {
                    const sites = listeOuVide(espace.sites);
                    const nomEspace = texteOuNonRenseigne(espace.tenant?.nom ?? espace.tenant?.slug);
                    return (
                      <li key={espace.tenant?.id ?? `${nomEspace}-${index}`} className={styles.espace}>
                        <div className={styles.espaceEntete}>
                          <strong>{nomEspace}</strong>
                          <Badge>{libelleRoleEspace(espace.role)}</Badge>
                        </div>
                        {espace.tenant?.slug ? <small>{espace.tenant.slug}</small> : null}
                        {sites.length ? (
                          <ul className={styles.sites}>
                            {sites.map((site, rang) => (
                              <SiteLigne key={site.id ?? `${site.nom ?? "site"}-${rang}`} site={site} />
                            ))}
                          </ul>
                        ) : (
                          <p className="muted">Aucun site dans cet espace</p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="muted">Aucun espace rattaché à ce client</p>
              )}
            </section>

            {espaceLienChoisi ? (
              <section className={styles.panneau} aria-labelledby="fiche-client-lien">
                <h3 id="fiche-client-lien">Lien de connexion</h3>
                <p className="muted">
                  Envoyer à {texteOuNonRenseigne(utilisateur.email)} un nouveau lien de connexion
                  pour l’espace où ce client est membre.
                </p>
                {espacesLien.length > 1 ? (
                  <ListeDeroulante
                    libelle="Espace du lien de connexion"
                    valeur={espaceLienChoisi.tenantId}
                    onChange={setEspaceLienId}
                    options={espacesLien.map((espace) => ({
                      valeur: espace.tenantId,
                      libelle: espace.nom,
                    }))}
                  />
                ) : (
                  <p className="muted">
                    Espace : <strong>{espaceLienChoisi.nom}</strong>
                  </p>
                )}
                <div>
                  <Bouton
                    variante="secondary"
                    type="button"
                    desactive={lienEnCours}
                    onClick={() => void envoyerLienConnexion()}>
                    {lienEnCours ? "Envoi en cours…" : "Envoyer un lien de connexion"}
                  </Bouton>
                </div>
                {lienResultat ? (
                  <p
                    className={
                      lienResultat.ton === "rouge"
                        ? "notice error"
                        : lienResultat.ton === "orange"
                          ? "notice warning"
                          : "notice"
                    }
                    role={lienResultat.ton === "rouge" ? "alert" : "status"}>
                    {lienResultat.message}
                    {lienResultat.message === MESSAGE_SESSION_EXPIREE ? (
                      <>
                        {" "}
                        <a className="button-secondary" href="/connexion">
                          Se reconnecter
                        </a>
                      </>
                    ) : null}
                  </p>
                ) : null}
              </section>
            ) : (
              <section className={styles.panneau} aria-labelledby="fiche-client-lien">
                <h3 id="fiche-client-lien">Lien de connexion</h3>
                <p className="muted">{motifLienIndisponible}</p>
                <div>
                  <Bouton variante="secondary" type="button" desactive title={motifLienIndisponible}>
                    Envoyer un lien de connexion
                  </Bouton>
                </div>
              </section>
            )}

            <section className={styles.panneau} aria-labelledby="fiche-client-achats">
              <h3 id="fiche-client-achats">Achats</h3>
              {achats.length ? (
                <ul className={styles.liste}>
                  {achats.map((achat, index) => (
                    <li
                      key={`${achat.reference ?? ""}|${achat.boutique ?? ""}|${achat.date ?? ""}|${String(achat.montant ?? achat.montant_cents ?? "")}-${index}`}
                      className={styles.achat}>
                      <span className={styles.achatPrincipal}>
                        <strong>{texteOuNonRenseigne(achat.boutique)}</strong>
                        <small>
                          {texteOuNonRenseigne(achat.reference)} · {dateOuNonRenseignee(achat.date)}
                        </small>
                      </span>
                      <span className={styles.achatMontant}>
                        <strong>{formaterMontantAchat(achat)}</strong>
                        <Badge>{libelleStatutPresent(achat.statut, LIBELLES_STATUT_ACHAT)}</Badge>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <EtatVide titre="Aucun achat enregistré pour ce client." />
              )}
            </section>

            <section className={styles.panneau} aria-labelledby="fiche-client-demarches">
              <h3 id="fiche-client-demarches">Démarches et tickets</h3>
              <h4 className={styles.sousTitre}>Démarches</h4>
              <LignesSuivi
                lignes={demandes}
                vide="Aucune démarche"
                nature="demande"
                onOuvrir={onOuvrirDossier ? (id) => onOuvrirDossier("devis", id) : undefined}
              />
              <h4 className={styles.sousTitre}>Tickets</h4>
              <LignesSuivi
                lignes={tickets}
                vide="Aucun ticket"
                nature="ticket"
                onOuvrir={onOuvrirDossier ? (id) => onOuvrirDossier("tickets", id) : undefined}
              />
            </section>
            <section className={styles.panneau} aria-labelledby="fiche-client-activite">
              <h3 id="fiche-client-activite">Activité récente</h3>
              {activite.length ? (
                <ul className={`${styles.liste} ${styles.timeline}`}>
                  {activite.map((entree) => (
                    <li key={entree.cle} className={styles.ligneSuivi}>
                      <strong>{entree.libelle}</strong>
                      <span className={styles.activiteBadges}>
                        <Badge>{LIBELLES_ACTIVITE[entree.type]}</Badge>
                        {entree.statut ? <Badge>{libelleStatutActivite(entree.type, entree.statut)}</Badge> : null}
                      </span>
                      <small>{dateOuNonRenseignee(entree.date)}</small>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">Aucune activité récente à afficher.</p>
              )}
              {activiteComplete.length > activite.length ? (
                <p className="muted">+{activiteComplete.length - activite.length} autres activités</p>
              ) : null}
            </section>
          </>
        )}
      </div>
    </Drawer>
  );
}
