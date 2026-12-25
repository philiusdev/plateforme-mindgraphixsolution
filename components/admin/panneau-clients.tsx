"use client";

/**
 * Onglet « Clients » : tous les comptes de la famille MGS, au meme endroit.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CET ECRAN EXISTE
 * ---------------------------------------------------------------------------
 * La fiche client 360° existait deja, mais elle n'etait ouvrable que depuis
 * une carte de membre, au fond de l'onglet technique des acces : aux yeux de
 * l'operateur, rien ne montrait les comptes crees sur les sites clients
 * (FasoMode, Royal Shop, vitrine…). Cet onglet liste donc les comptes par
 * personne — rattaches a leur nom, leurs espaces et leurs roles, leurs sites
 * lies et leurs achats — et ouvre LA MEME fiche que le registre, sans la
 * recopier.
 *
 * ---------------------------------------------------------------------------
 * CE QUE LE SERVEUR RENVOIE, ET RIEN D'AUTRE
 * ---------------------------------------------------------------------------
 * Contrat appele : `GET /api/admin/clients?recherche=&page=&taille=&segment=&espace=`,
 * qui relaie `GET /v1/admin/clients` de `mgs-vps` apres la garde
 * `clients.view`. Reponse : `{ clients, total, page, pages }`. La console ne
 * filtre pas la liste aux administrateurs de plateforme : un compte dont
 * l'appartenance dans un espace est `membre` apparait des que le serveur le
 * renvoie. Aucun chiffre n'est calcule a partir de la page affichee : le
 * total, la page et le nombre de pages viennent de la reponse, et un champ
 * absent s'affiche « Non renseigné » plutot qu'un zero de remplacement.
 *
 * Les filtres de segment et d'espace partent au serveur comme la recherche :
 * changer de segment repart en page 1 et le filtrage porte sur toute la
 * liste avant pagination. Les badges de synthese d'une ligne (« À relancer »,
 * « Aucun achat », « Sans TOTP ») ne derivent que des champs renvoyés pour
 * cette ligne, avec la meme regle des 30 jours que le segment `a_relancer` :
 * ils nomment ce qui est affiche, ils ne filtrent rien.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";

import {
  Badge,
  Bouton,
  ChampRecherche,
  EtatVide,
  Pagination,
  Squelette,
  SelecteurModeAffichage,
  type ModeAffichage,
  type Ton,
} from "@/components/ui";

import { compter, displayDate, Horodatage, LIBELLES_ROLES, nombre } from "./affichage";
import { libelleRoleEspace } from "@/lib/espaces-libelles";
import {
  aucunAchatConnu,
  badgesClient,
  dateDernierAchatValeur,
  fusionnerEspacesVus,
  type EspaceVu,
} from "./clients-logique";
import { EnTeteConsole, GrilleKpi, KpiConsole, PanneauConsole } from "./console-ui";
import {
  bornerRecherche,
  libelleOnglet,
  surtitreOnglet,
  SEGMENT_CLIENT_DEFAUT,
  SEGMENTS_CLIENTS,
  TAILLES_PAGE,
  TAILLE_PAGE_DEFAUT,
  type SegmentClient,
} from "./contrat";
import { FicheClient } from "./fiche-client";
import { raisonDepuisErreur } from "./raison-erreur";
import { MESSAGE_SESSION_EXPIREE } from "./step-up";
import styles from "./panneau-clients.module.css";

type SiteLie = {
  id?: string | null;
  nom?: string | null;
  slug?: string | null;
  url?: string | null;
  statut?: string | null;
  type?: string | null;
};

type EspaceClientListe = {
  tenant?: { id?: string | null; slug?: string | null; nom?: string | null } | null;
  role?: string | null;
  sites?: SiteLie[] | null;
};

/** Total d'achats tel que renvoye : un compte, un montant deja formate, ou un objet de synthese. */
type AchatsTotal =
  | number
  | string
  | {
      nombre?: number | string | null;
      count?: number | string | null;
      achats?: number | string | null;
      commandes?: number | string | null;
      total_achats?: number | string | null;
      total?: number | string | null;
    }
  | null;

type DernierAchat =
  | string
  | {
      date?: string | null;
      cree_le?: string | null;
      created_at?: string | null;
      date_achat?: string | null;
    }
  | null;

type ClientListe = {
  id: string;
  email?: string | null;
  nom?: string | null;
  prenom?: string | null;
  email_verifie?: boolean | null;
  cree_le?: string | null;
  totp_active?: boolean | null;
  role_plateforme?: string | null;
  espaces?: EspaceClientListe[] | null;
  achats_total?: AchatsTotal;
  dernier_achat?: DernierAchat;
};

type ListeClients = {
  cle: string;
  clients: ClientListe[];
  total: number;
  page: number;
  pages: number;
  taille: number;
};

const NON_RENSEIGNE = "Non renseigné";

function texteOuNonRenseigne(valeur: string | null | undefined): string {
  const texte = typeof valeur === "string" ? valeur.trim() : "";
  return texte ? texte : NON_RENSEIGNE;
}

function dateOuNonRenseignee(valeur: string | null | undefined): string {
  return typeof valeur === "string" && valeur.trim() ? displayDate(valeur) : NON_RENSEIGNE;
}

/** Initiales de l'avatar d'annuaire : meme regle que la fiche client, deux lettres au plus. */
function initialesClient(nom: string): string {
  const parties = nom.trim().split(/[\s._-]+/).filter(Boolean);
  const lettres = parties
    .slice(0, 2)
    .map((partie) => partie[0] ?? "")
    .join("")
    .toUpperCase();
  return lettres || "?";
}

/** Prenom + nom, repli sur l'e-mail : jamais une ligne sans nom quand l'adresse est connue. */
function nomAffiche(client: ClientListe): string {
  const assemble = [client.prenom, client.nom]
    .map((partie) => (typeof partie === "string" ? partie.trim() : ""))
    .filter((partie): partie is string => Boolean(partie))
    .join(" ");
  return assemble || client.email?.trim() || NON_RENSEIGNE;
}

function libelleRolePlateforme(role: string | null | undefined): string | null {
  const texte = typeof role === "string" ? role.trim() : "";
  if (!texte) return null;
  return (LIBELLES_ROLES as Record<string, string>)[texte] ?? texte;
}

/**
 * Role dans un espace, en badge lisible.
 *
 * Codes reels de `mgs-vps` (`role_membership`) : proprietaire/admin/membre.
 * Les anciens codes owner/customer restent lus par compatibilite, comme dans
 * la fiche et le registre. Un role inconnu s'affiche tel quel plutot que
 * masque : un nouveau role cote serveur doit rester visible.
 */
function roleEspace(role: string | null | undefined): { libelle: string; ton: Ton } {
  // Le libelle vient de la seule map de role (`espaces-libelles`) ; la
  // couleur reste locale a ce badge. Role inconnu : texte recu, comme avant.
  const partage = libelleRoleEspace(role);
  if (!partage) return { libelle: texteOuNonRenseigne(role), ton: "neutre" };
  const ton: Ton = partage === "Propriétaire" ? "vert" : partage === "Administrateur" ? "bleu" : "neutre";
  return { libelle: partage, ton };
}

function lignesOuVides<T>(valeur: T[] | null | undefined): T[] {
  return Array.isArray(valeur) ? valeur.filter((element) => element !== null && element !== undefined) : [];
}

function nombreSitesLies(client: ClientListe): number | null {
  if (!Array.isArray(client.espaces)) return null;
  return lignesOuVides(client.espaces).reduce(
    (total, espace) => total + lignesOuVides(espace.sites).length,
    0,
  );
}

function nombreDepuisValeur(valeur: unknown): number | null {
  if (typeof valeur === "number" && Number.isFinite(valeur)) return valeur;
  if (typeof valeur === "string" && valeur.trim()) {
    const nombreLu = Number(valeur.trim().replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(nombreLu) ? nombreLu : null;
  }
  return null;
}

function texteDernierAchat(valeur: DernierAchat | undefined): string | null {
  if (typeof valeur === "string" && valeur.trim()) return dateOuNonRenseignee(valeur);
  if (valeur && typeof valeur === "object") {
    const date = valeur.date ?? valeur.cree_le ?? valeur.created_at ?? valeur.date_achat;
    if (typeof date === "string" && date.trim()) return dateOuNonRenseignee(date);
  }
  return null;
}

/**
 * Achats d'un client : le total renvoye par le serveur, et son dernier achat.
 *
 * `achats_total` est traite comme un compte d'achats (la seule agregation qui
 * ait un sens entre boutiques de devises differentes). Zero explicite, ou
 * total et dernier achat tous deux nuls, valent « Aucun achat ». Un total
 * absent ET un dernier achat absent ne deviennent pas un zero invente :
 * « Non renseigné ». Une chaine deja formatee par le serveur s'affiche telle
 * quelle.
 */
function renduAchats(client: ClientListe): ReactNode {
  const dernierTexte = texteDernierAchat(client.dernier_achat);
  const brut: unknown = client.achats_total;

  let principal: string | null = null;
  if (typeof brut === "number" || typeof brut === "string") {
    const compte = nombreDepuisValeur(brut);
    if (compte !== null) {
      principal = compte > 0 ? compter(compte, "achat", "achats") : null;
    } else if (typeof brut === "string" && brut.trim()) {
      principal = brut.trim();
    }
  } else if (brut && typeof brut === "object") {
    const objet = brut as Exclude<AchatsTotal, number | string | null>;
    const compte = nombreDepuisValeur(
      objet.nombre ?? objet.count ?? objet.achats ?? objet.commandes ?? objet.total_achats ?? objet.total,
    );
    principal = compte !== null && compte > 0 ? compter(compte, "achat", "achats") : null;
  }

  const aucunSignale =
    brut === null && (client.dernier_achat === null || client.dernier_achat === undefined);

  if (!principal && !dernierTexte) {
    if (aucunSignale || nombreDepuisValeur(brut) === 0) return "Aucun achat";
    if (brut !== null && typeof brut === "object" && nombreDepuisValeur((brut as { total?: unknown }).total) === 0) {
      return "Aucun achat";
    }
    return aucunAchatConnu(client) ? "Aucun achat" : NON_RENSEIGNE;
  }

  return (
    <>
      {principal ? <strong>{principal}</strong> : null}
      {dernierTexte ? <small>Dernier achat le {dernierTexte}</small> : null}
    </>
  );
}

function messageErreurReponse(corps: unknown, repli: string, statut?: number): string {
  if (statut === 401) return MESSAGE_SESSION_EXPIREE;
  if (corps && typeof corps === "object" && "error" in corps) {
    const erreur = (corps as { error?: unknown }).error;
    if (typeof erreur === "string" && erreur.trim()) return erreur;
  }
  return repli;
}

function paginationLue(corps: unknown, tailleDemandee: number): ListeClients | null {
  if (!corps || typeof corps !== "object") return null;
  const racine = corps as Record<string, unknown>;
  const imbriquee =
    racine.pagination && typeof racine.pagination === "object"
      ? (racine.pagination as Record<string, unknown>)
      : {};
  const total = racine.total ?? imbriquee.total;
  const page = racine.page ?? imbriquee.page;
  const pages = racine.pages ?? imbriquee.pages;
  const taille = racine.taille ?? imbriquee.taille;
  if (
    !Array.isArray(racine.clients)
    || typeof total !== "number" || !Number.isFinite(total)
    || typeof page !== "number" || !Number.isFinite(page)
    || typeof pages !== "number" || !Number.isFinite(pages)
  ) {
    return null;
  }
  const clients = (racine.clients as unknown[]).filter(
    (element): element is ClientListe =>
      Boolean(element) && typeof element === "object",
  );
  return {
    cle: "",
    clients,
    total,
    page,
    pages,
    taille:
      typeof taille === "number" && Number.isFinite(taille) && taille > 0 ? taille : tailleDemandee,
  };
}

export function PanneauClients({
  clientCible = null,
  onOuvrirDossier,
  relecture = 0,
}: {
  /**
   * Client vise depuis une alerte (« Nouveau client inscrit ») : la fiche
   * existante s'ouvre sur ce user_id des que la cible arrive. Un nouvel objet
   * a chaque clic : re-cliquer la meme alerte rouvre la fiche fermee.
   */
  clientCible?: { userId: string; libelle?: string } | null;
  /** Ouvre demarche ou ticket de la fiche dans sa file (callback du dashboard). */
  onOuvrirDossier?: (famille: "devis" | "tickets", id: string) => void;
  /** Compteur du bouton « Actualiser » global : l'inclure dans la cle relit la route. */
  relecture?: number;
} = {}) {
  const [modeAffichage, setModeAffichage] = useState<ModeAffichage>("liste");
  const [rechercheServeur, setRechercheServeur] = useState("");
  const [segment, setSegment] = useState<SegmentClient>(SEGMENT_CLIENT_DEFAUT);
  const [espace, setEspace] = useState("");
  const [espacesVus, setEspacesVus] = useState<EspaceVu[]>([]);
  const [page, setPage] = useState(1);
  const [taille, setTaille] = useState(TAILLE_PAGE_DEFAUT);
  const [actualisation, setActualisation] = useState(0);
  const [ficheClient, setFicheClient] = useState<{ userId: string; libelle?: string } | null>(null);
  const [liste, setListe] = useState<ListeClients | null>(null);
  const [erreurListe, setErreurListe] = useState<{ cle: string; message: string } | null>(null);
  const sequenceClients = useRef(0);

  const cleRequete = `${page}:${taille}:${actualisation}:${relecture}:${rechercheServeur}:${segment}:${espace}`;
  const chargement = liste?.cle !== cleRequete && erreurListe?.cle !== cleRequete;
  const messageErreur = erreurListe?.cle === cleRequete ? erreurListe.message : null;
  const clientsActifs = liste?.cle === cleRequete ? liste.clients : [];
  const pagination = liste?.cle === cleRequete ? liste : null;

  useEffect(() => {
    const sequence = ++sequenceClients.current;
    const controleur = new AbortController();
    let actif = true;
    const cle = cleRequete;

    const parametres = new URLSearchParams({
      page: String(page),
      taille: String(taille),
    });
    const recherche = rechercheServeur.trim();
    if (recherche) parametres.set("recherche", recherche);
    if (segment !== SEGMENT_CLIENT_DEFAUT) parametres.set("segment", segment);
    if (espace) parametres.set("espace", espace);

    void fetch(`/api/admin/clients?${parametres.toString()}`, {
      credentials: "same-origin",
      cache: "no-store",
      signal: controleur.signal,
    })
      .then(async (reponse) => {
        const corps: unknown = await reponse.json().catch(() => null);
        if (!reponse.ok) {
          throw new Error(
            messageErreurReponse(corps, "La liste des clients est momentanément indisponible.", reponse.status),
          );
        }
        const lue = paginationLue(corps, taille);
        if (!lue) {
          throw new Error("Réponse invalide lors du chargement des clients.");
        }
        if (!actif || sequence !== sequenceClients.current) return;
        setListe({ ...lue, cle });
        setEspacesVus((actuels) => fusionnerEspacesVus(actuels, lue.clients));
        if (lue.page !== page) setPage(lue.page);
      })
      .catch((cause: unknown) => {
        if (!actif || controleur.signal.aborted || sequence !== sequenceClients.current) return;
        setErreurListe({
          cle,
          message: raisonDepuisErreur(cause, "La liste des clients est momentanément indisponible."),
        });
      });

    return () => {
      actif = false;
      controleur.abort();
    };
  }, [cleRequete, espace, page, rechercheServeur, segment, taille]);

  // Ajustement au rendu (pas en effet) : une nouvelle cible — objet neuf a
  // chaque clic d'alerte — ouvre la fiche, sans rouvrir celle que l'operateur
  // vient de fermer tant que la cible n'a pas change.
  const [ciblePrecedente, setCiblePrecedente] = useState<{ userId: string; libelle?: string } | null>(null);
  if (clientCible !== ciblePrecedente) {
    setCiblePrecedente(clientCible);
    if (clientCible?.userId) setFicheClient({ userId: clientCible.userId, libelle: clientCible.libelle });
  }

  /** Changer de segment ou d'espace repart en page 1 : la page affichee ne vaut plus rien. */
  function changerSegment(valeur: SegmentClient) {
    setSegment(valeur);
    setPage(1);
  }

  function changerEspace(valeur: string) {
    setEspace(valeur);
    setPage(1);
  }

  function ouvrirFiche(client: ClientListe) {
    if (!client.id) return;
    setFicheClient({ userId: client.id, libelle: nomAffiche(client) });
  }

  /**
   * Ligne annuaire : un seul bouton par client (les deux anciens declencheurs
   * de fiche fusionnes, meme handler `ouvrirFiche`). Le contenu reprend les
   * champs deja rendus par l'ancien tableau : identite, e-mail et sa
   * verification, espaces et roles, sites lies, achats, TOTP, anciennete et
   * activite relative a droite. Sans identifiant, la ligne reste inerte.
   */
  function renduLigneClient(client: ClientListe) {
    const nom = nomAffiche(client);
    const rolePlateforme = libelleRolePlateforme(client.role_plateforme);
    const badges = badgesClient(client);
    const totalSites = nombreSitesLies(client);
    const dernier = dateDernierAchatValeur(client.dernier_achat);
    const espaces = Array.isArray(client.espaces) ? lignesOuVides(client.espaces) : null;
    const contenu = (
      <>
        <span className={styles.avatarInitiales} aria-hidden="true">
          {initialesClient(nom)}
        </span>
        <span className={styles.principal}>
          <strong className={styles.nomLigne}>
            {nom}
            {rolePlateforme ? <small>Plateforme : {rolePlateforme}</small> : null}
          </strong>
          <span className={styles.email}>
            {texteOuNonRenseigne(client.email)}
            {client.email_verifie === true ? <small>E-mail vérifié</small> : null}
            {client.email_verifie === false ? <small>E-mail non vérifié</small> : null}
          </span>
          <span className={styles.meta}>
            {espaces === null
              ? NON_RENSEIGNE
              : espaces.length
                ? espaces.map((espace, index) => {
                    const role = roleEspace(espace.role);
                    const nomEspace = texteOuNonRenseigne(espace.tenant?.nom ?? espace.tenant?.slug);
                    return (
                      <span key={espace.tenant?.id ?? `${nomEspace}-${index}`} className={styles.espaceMeta}>
                        <span>{nomEspace}</span>
                        <Badge ton={role.ton}>{role.libelle}</Badge>
                        {espace.tenant?.nom && espace.tenant?.slug ? <small>{espace.tenant.slug}</small> : null}
                      </span>
                    );
                  })
                : "Aucun espace"}
          </span>
          <span className={styles.meta}>
            <span>{totalSites === null ? NON_RENSEIGNE : compter(totalSites, "site lié", "sites liés")}</span>
            <span className={styles.achats}>{renduAchats(client)}</span>
            <span>Membre depuis : {dateOuNonRenseignee(client.cree_le)}</span>
          </span>
          <span className={styles.badges}>
            {badges.map((badge) => (
              <Badge key={badge.cle} ton={badge.ton}>
                {badge.libelle}
              </Badge>
            ))}
            {client.totp_active === true ? <Badge ton="vert">Code de vérification actif</Badge> : null}
          </span>
        </span>
        <span className={styles.activite}>
          <small>Activité</small>
          {dernier ? <Horodatage valeur={dernier} /> : aucunAchatConnu(client) ? "Jamais" : NON_RENSEIGNE}
        </span>
      </>
    );
    return client.id ? (
      <button
        type="button"
        className={styles.ligneClient}
        aria-label={`Voir la fiche de ${nom}`}
        onClick={() => ouvrirFiche(client)}>
        {contenu}
      </button>
    ) : (
      <div className={`${styles.ligneClient} ${styles.ligneInerte}`}>{contenu}</div>
    );
  }

  const rechercheEnCours = rechercheServeur.trim();
  const filtresActifs = Boolean(
    rechercheEnCours || segment !== SEGMENT_CLIENT_DEFAUT || espace,
  );
  const totalAffiche = pagination ? nombre(pagination.total) : "—";

  return (
    <section className="console-page">
      <EnTeteConsole
        surtitre={surtitreOnglet("clients")}
        titre={libelleOnglet("clients")}
        compteur={totalAffiche}
        description="Tous les comptes clients de la famille MGS, y compris ceux créés sur FasoMode, Royal Shop ou la vitrine dès lors qu’ils appartiennent à un espace. Ouvrez la fiche d’un client pour ses sites, achats, démarches et tickets."
      />
      <GrilleKpi auto>
        <KpiConsole
          icone="users"
          ton="bleu"
          libelle="Comptes clients"
          valeur={totalAffiche}
          note={filtresActifs ? "selon les filtres" : "dans toute la liste"}
        />
        <KpiConsole
          icone="horloge"
          ton="neutre"
          libelle="Sur cette page"
          valeur={pagination ? nombre(clientsActifs.length) : "—"}
          note={pagination ? `page ${nombre(pagination.page)} sur ${nombre(pagination.pages)}` : "page en cours de lecture"}
        />
        <KpiConsole
          icone="activite"
          ton="vert"
          libelle="Espaces dans la liste affichée"
          valeur={pagination ? nombre(espacesVus.length) : "—"}
          note="choisissables dans le filtre"
        />

      </GrilleKpi>
      <PanneauConsole
        titre="Comptes clients"
        description="Recherchez par e-mail ou par nom dans toute la liste, puis ouvrez la fiche du client.">
        <div className={styles.outils}>
          <div data-champ-recherche="clients">
            <ChampRecherche
              valeur={rechercheServeur}
              onChange={(valeur) => {
                setRechercheServeur(bornerRecherche(valeur));
                setPage(1);
              }}
              libelle="Rechercher un client par e-mail ou par nom"
              placeholder="E-mail ou nom du client…"
            />
          </div>
          <p role="status" aria-live="polite">
            {chargement
              ? "Recherche en cours…"
              : messageErreur
                ? "La liste des clients n’a pas pu être chargée."
                : rechercheEnCours
                  ? `${compter(pagination?.total ?? 0, "correspondance", "correspondances")} dans toute la liste`
                  : `${compter(clientsActifs.length, "client affiché", "clients affichés")} sur ${nombre(pagination?.total ?? 0)} au total`}
          </p>
        </div>

        <div className={styles.filtres}>
          <div role="group" aria-label="Filtrer les clients par groupe" className={styles.segments}>
            {SEGMENTS_CLIENTS.map((segmentChoisi) => (
              <button
                key={segmentChoisi.valeur}
                type="button"
                className={
                  segment === segmentChoisi.valeur
                    ? `${styles.segment} ${styles.segmentActif}`
                    : styles.segment
                }
                aria-pressed={segment === segmentChoisi.valeur}
                onClick={() => changerSegment(segmentChoisi.valeur)}>
                {segmentChoisi.libelle}
              </button>
            ))}
          </div>
          <label className={styles.filtreEspace}>
            <span>Espace</span>
            <select
              value={espace}
              aria-label="Filtrer les clients par espace"
              onChange={(evenement) => changerEspace(evenement.target.value)}>
              <option value="">Tous les espaces</option>
              {espacesVus.map((espaceVu) => (
                <option key={espaceVu.id} value={espaceVu.id}>
                  {espaceVu.nom}
                </option>
              ))}
            </select>
          </label>
          <p className={styles.aideFiltre}>
            Le groupe filtre toute la liste. L’espace se choisit parmi les espaces
            des clients déjà affichés.
          </p>
        </div>
        <SelecteurModeAffichage value={modeAffichage} onChange={setModeAffichage} />

        {chargement ? (
          <Squelette lignes={6} colonnes={2} titre="Chargement des clients" />
        ) : messageErreur ? (
          <div>
            <p className="notice error" role="alert">{messageErreur}</p>
            {messageErreur === MESSAGE_SESSION_EXPIREE ? (
              <a className="button-secondary" href="/connexion">
                Se reconnecter
              </a>
            ) : null}
            <Bouton
              variante="secondary"
              taille="small"
              onClick={() => setActualisation((valeur) => valeur + 1)}>
              Réessayer
            </Bouton>
          </div>
        ) : (
          <>
            {clientsActifs.length ? (
              <ul className={modeAffichage === "grille" ? `${styles.listeClients} ${styles.grilleClients}` : styles.listeClients} aria-label="Clients affichés">
                {clientsActifs.map((client) => (
                  <li
                    key={
                      client.id
                        ? `client-${client.id}`
                        : `client-${client.email ?? ""}|${client.nom ?? ""}|${client.prenom ?? ""}`
                    }>
                    {renduLigneClient(client)}
                  </li>
                ))}
              </ul>
            ) : (
              <EtatVide
                titre={
                  rechercheEnCours
                    ? "Aucun résultat pour cette recherche"
                    : filtresActifs
                      ? "Aucun client pour ces filtres"
                      : "Aucun client"
                }
                description={
                  rechercheEnCours
                    ? "Aucun compte client ne correspond à cette recherche dans toute la liste."
                    : filtresActifs
                      ? "Aucun compte client ne correspond au groupe ou à l’espace choisi."
                      : "Aucun compte client n’a encore été renvoyé par le serveur."
                }>
                {filtresActifs ? (
                  <Bouton
                    variante="text"
                    onClick={() => {
                      setRechercheServeur("");
                      setSegment(SEGMENT_CLIENT_DEFAUT);
                      setEspace("");
                      setPage(1);
                    }}>
                    Effacer les filtres
                  </Bouton>
                ) : null}
              </EtatVide>
            )}

            {pagination && pagination.total > 0 ? (
              <Pagination
                page={pagination.page}
                pages={pagination.pages}
                total={pagination.total}
                taille={pagination.taille}
                libelle="clients"
                onPage={setPage}
                onTaille={(nouvelleTaille) => {
                  setTaille(nouvelleTaille);
                  setPage(1);
                }}
                tailles={TAILLES_PAGE}
              />
            ) : null}
          </>
        )}
      </PanneauConsole>
      <FicheClient client={ficheClient} onClose={() => setFicheClient(null)} onOuvrirDossier={onOuvrirDossier} />
    </section>
  );
}
