"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import {
  Alerte,
  Badge,
  Bouton,
  Carte,
  ChargementConsole,
  EtatVide,
  Pagination,
  TableauDonnees,
  type ColonneTableau,
} from "@/components/ui";
import {
  coteMessage,
  formaterDateEspace,
  formaterMontantAchat,
  libelleAuteurMessage,
  libelleRoleEspace,
  libelleStatutAchat,
  libelleStatutDemande,
  libelleStatutSite,
  libelleStatutTicket,
  lienAdministrationSite,
  lienHttpsSite,
  MESSAGE_DEMANDE_MAX,
  rolePeutAdministrer,
  VALEURS_STATUT_ACHAT,
  type MeMgs,
} from "@/lib/espace-client-affichage";

import styles from "./mon-espace.module.css";

/**
 * « Mon espace » du compte clientconnecte dans la console.
 *
 * Une seule porte d'entree : la racine n'affiche ce composant que si
 * `GET /v1/me` a repondu un membre non administrateur plateforme, et
 * chaque section relit ses donnees via `/api/espace-client/*`, garde par
 * la session cote serveur. Aucune navigation d'administration, aucun
 * compteur de plateforme, aucun libelle de role plateforme : tout ce qui
 * s'affiche est scope a ce compte.
 *
 * Les refus sont explicites et jamais maquilles en vide : une lecture en
 * erreur dit « indisponible » avec son message et un bouton pour
 * reessayer ; un vide reel dit « aucun » via `EtatVide`.
 */

type SiteMgs = { id: string; nom: string; slug: string; url: string | null; statut: string | null; type: string | null };
type EspaceMgs = {
  tenant: { id: string; slug: string; nom: string };
  role: string;
  sites: SiteMgs[];
};
type AchatMgs = { reference: string; boutique: string; montant: number; devise: string; statut: string; date: string };
type DemandeMgs = {
  id: string;
  objet: string;
  status: string;
  date: string;
  service: string | null;
  dernier_message: string | null;
  nombre_messages: number;
};
type TicketMgs = { id: string; objet: string; status: string; date: string; site_id: string };
type MessageFil = { id: string; auteur: string; message: string; date: string };
type DetailDemande = {
  demande: { id: string; objet: string; status: string; date: string; service: string | null; description: string | null };
  messages: MessageFil[];
};
type AbonnementAgence = {
  actif?: unknown;
  statut_libelle?: unknown;
  formule?: unknown;
  formule_code?: unknown;
  tarif_libelle?: unknown;
  periode_libelle?: unknown;
  periode_debut?: unknown;
  periode_fin?: unknown;
  fin_libelle?: unknown;
  jours_restants?: unknown;
  se_renouvelle?: unknown;
};
type PrestationAgence = { id?: unknown; titre?: unknown; title?: unknown; code?: unknown; active?: unknown };
type AgencyCorps = { abonnement?: AbonnementAgence | null; prestations?: PrestationAgence[] };

const URL_ESPACE_CLIENT_VITRINE = "https://mindgraphix.com/espace-client";
const TAILLE_PAGE_ACHATS = 20;

function messageDepuis(corps: unknown, defaut: string): string {
  if (corps && typeof corps === "object") {
    const erreur = (corps as { error?: unknown }).error;
    if (typeof erreur === "string" && erreur.trim()) return erreur;
    if (erreur && typeof erreur === "object") {
      const message = (erreur as { message?: unknown }).message;
      if (typeof message === "string" && message.trim()) return message;
    }
  }
  return defaut;
}

async function lireJson(url: string): Promise<{ statut: number; corps: unknown }> {
  const reponse = await fetch(url, { headers: { Accept: "application/json" }, cache: "no-store" });
  const corps: unknown = await reponse.json().catch(() => null);
  return { statut: reponse.status, corps };
}

function texte(valeur: unknown): string {
  return typeof valeur === "string" ? valeur : "";
}

function prenomAffiche(me: MeMgs): string {
  const prenom = me.profil?.prenom?.trim();
  if (prenom) return prenom;
  const nom = me.utilisateur.nom.trim();
  if (nom) return nom.split(/\s+/)[0] ?? nom;
  return me.utilisateur.email.split("@")[0] ?? me.utilisateur.email;
}

export function MonEspaceClient({ me }: { me: MeMgs }) {
  const [deconnexionOccupee, setDeconnexionOccupee] = useState(false);
  const [erreurDeconnexion, setErreurDeconnexion] = useState<string | null>(null);
  const sessionExpireeRef = useRef(false);

  const redirigerSiExpiree = useCallback((statut: number) => {
    if (statut !== 401 || sessionExpireeRef.current) return;
    sessionExpireeRef.current = true;
    window.location.replace("/connexion");
  }, []);

  const agence = useEspaceAgence(redirigerSiExpiree);

  async function seDeconnecter() {
    if (deconnexionOccupee) return;
    setDeconnexionOccupee(true);
    setErreurDeconnexion(null);
    try {
      // La route existante ne refuse pas les non-administrateurs : elle
      // revoque la session aupres de mgs pour tout compte connecte.
      const reponse = await fetch("/api/admin/deconnexion", { method: "POST" });
      const corps: unknown = await reponse.json().catch(() => null);
      if (!reponse.ok || (corps as { ok?: unknown } | null)?.ok !== true) {
        throw new Error(messageDepuis(corps, "La déconnexion n’a pas été confirmée. Réessayez."));
      }
      window.location.replace("/connexion");
    } catch (cause) {
      setErreurDeconnexion(
        cause instanceof Error && cause.message
          ? cause.message
          : "La déconnexion n’a pas abouti. Vérifiez votre connexion puis réessayez.",
      );
      setDeconnexionOccupee(false);
    }
  }

  return (
    <main className={styles.page} id="contenu">
      <header className={styles.entete}>
        <div>
          <p className="eyebrow">Espace client</p>
          <h1 className={styles.enteteTitre}>Bonjour, {prenomAffiche(me)}</h1>
          <p className={styles.enteteEmail}>{me.utilisateur.email}</p>
        </div>
        <Bouton variante="secondary" onClick={() => void seDeconnecter()} desactive={deconnexionOccupee}>
          {deconnexionOccupee ? "Déconnexion…" : "Déconnexion"}
        </Bouton>
      </header>
      {erreurDeconnexion ? (
        <p className="notice error" role="alert">{erreurDeconnexion}</p>
      ) : null}

      <div className={styles.sections}>
        <SectionSites redirigerSiExpiree={redirigerSiExpiree} />
        <SectionAchats redirigerSiExpiree={redirigerSiExpiree} />
        <SectionDemarches redirigerSiExpiree={redirigerSiExpiree} agence={agence} />
        <SectionAbonnement agence={agence} />
        <SectionSecurite me={me} />
      </div>
    </main>
  );
}

/* ------------------------------------------------------------------ */
/* Mes sites                                                           */
/* ------------------------------------------------------------------ */

function SectionSites({ redirigerSiExpiree }: { redirigerSiExpiree: (statut: number) => void }) {
  const [etat, setEtat] = useState<"chargement" | "erreur" | "ok">("chargement");
  const [espaces, setEspaces] = useState<EspaceMgs[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [reessai, setReessai] = useState(0);

  useEffect(() => {
    let actif = true;
    void (async () => {
      try {
        const { statut, corps } = await lireJson("/api/espace-client/sites");
        if (!actif) return;
        redirigerSiExpiree(statut);
        if (statut < 200 || statut >= 300) throw new Error(messageDepuis(corps, "Vos sites sont momentanément indisponibles."));
        const liste = (corps as { espaces?: unknown } | null)?.espaces;
        setEspaces(Array.isArray(liste) ? (liste as EspaceMgs[]) : []);
        setEtat("ok");
      } catch (cause) {
        if (!actif) return;
        setErreur(cause instanceof Error && cause.message ? cause.message : "Vos sites sont momentanément indisponibles.");
        setEtat("erreur");
      }
    })();
    return () => {
      actif = false;
    };
  }, [reessai, redirigerSiExpiree]);

  const totalSites = espaces.reduce((total, espace) => total + (espace.sites?.length ?? 0), 0);

  return (
    <Carte titre="Mes sites">
      {etat === "chargement" ? (
        <ChargementConsole variante="ligne" titre="Chargement de vos sites" description="Lecture de vos espaces et de leurs sites…" />
      ) : etat === "erreur" ? (
        <div>
          <Alerte ton="rouge" titre="Sites momentanément indisponibles">{erreur}</Alerte>
          <div className="actions">
            <Bouton variante="secondary" onClick={() => { setEtat("chargement"); setReessai((n) => n + 1); }}>Réessayer</Bouton>
          </div>
        </div>
      ) : espaces.length === 0 || totalSites === 0 ? (
        <EtatVide
          titre="Aucun site pour le moment"
          description="Aucun espace n’est encore rattaché à ce compte, ou vos espaces n’ont pas encore de site lié. Si un site devait apparaître ici, contactez l’équipe qui vous l’a fourni."
        />
      ) : (
        espaces.map((espace) => {
          const peutAdministrer = rolePeutAdministrer(espace.role);
          return (
            <article className={styles.espace} key={espace.tenant?.id ?? espace.tenant?.slug}>
              <div className={styles.espaceEntete}>
                <h3 className={styles.espaceNom}>{espace.tenant?.nom || "Espace sans nom"}</h3>
                <Badge>{libelleRoleEspace(espace.role)}</Badge>
                <span className="muted">Votre rôle : {libelleRoleEspace(espace.role)}</span>
              </div>
              {espace.sites.length === 0 ? (
                <p className="muted">Aucun site lié à cet espace pour le moment.</p>
              ) : (
                <ul className={styles.liste}>
                  {espace.sites.map((site) => {
                    const lien = lienHttpsSite(site.url);
                    const lienAdmin = peutAdministrer ? lienAdministrationSite(lien) : null;
                    const statutLibelle = libelleStatutSite(site.statut);
                    return (
                      <li className={styles.site} key={site.id}>
                        <span className={styles.siteNom}>{site.nom || site.slug || "Site sans nom"}</span>
                        {lien ? (
                          <a href={lien} target="_blank" rel="noreferrer noopener">{lien}</a>
                        ) : (
                          <span className="muted">{site.url?.trim() ? site.url : "Adresse non renseignée"}</span>
                        )}
                        {statutLibelle ? <Badge ton="vert">{statutLibelle}</Badge> : null}
                        {site.type?.trim() ? <Badge ton="bleu">{site.type}</Badge> : null}
                        {lienAdmin ? (
                          <a href={lienAdmin} target="_blank" rel="noreferrer noopener">Administrer</a>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </article>
          );
        })
      )}
    </Carte>
  );
}

/* ------------------------------------------------------------------ */
/* Mes achats                                                          */
/* ------------------------------------------------------------------ */

const COLONNES_ACHATS: ColonneTableau<AchatMgs>[] = [
  { cle: "boutique", titre: "Boutique", rendu: (ligne) => ligne.boutique || "—" },
  { cle: "reference", titre: "Référence", rendu: (ligne) => ligne.reference || "—" },
  { cle: "montant", titre: "Montant", rendu: (ligne) => formaterMontantAchat(ligne.montant, ligne.devise) },
  { cle: "statut", titre: "Statut", rendu: (ligne) => <Badge>{libelleStatutAchat(ligne.statut)}</Badge> },
  { cle: "date", titre: "Date", rendu: (ligne) => formaterDateEspace(ligne.date) },
];

function SectionAchats({ redirigerSiExpiree }: { redirigerSiExpiree: (statut: number) => void }) {
  const [boutique, setBoutique] = useState("");
  const [statutFiltre, setStatutFiltre] = useState("");
  const [page, setPage] = useState(1);
  const [etat, setEtat] = useState<"chargement" | "erreur" | "ok">("chargement");
  const [lignes, setLignes] = useState<AchatMgs[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [erreur, setErreur] = useState<string | null>(null);
  const [reessai, setReessai] = useState(0);
  const [boutiquesConnues, setBoutiquesConnues] = useState<string[]>([]);

  useEffect(() => {
    let actif = true;
    void (async () => {
      const params = new URLSearchParams();
      if (boutique) params.set("boutique", boutique);
      if (statutFiltre) params.set("statut", statutFiltre);
      params.set("page", String(page));
      try {
        const { statut, corps } = await lireJson(`/api/espace-client/achats?${params.toString()}`);
        if (!actif) return;
        redirigerSiExpiree(statut);
        if (statut < 200 || statut >= 300) throw new Error(messageDepuis(corps, "Vos achats sont momentanément indisponibles."));
        const donnees = corps as { achats?: AchatMgs[]; total?: number; pages?: number } | null;
        const achats = Array.isArray(donnees?.achats) ? donnees.achats : [];
        setLignes(achats);
        setTotal(typeof donnees?.total === "number" ? donnees.total : achats.length);
        setPages(typeof donnees?.pages === "number" && donnees.pages >= 1 ? donnees.pages : 1);
        setBoutiquesConnues((connues) => {
          const nouvelles = achats.map((achat) => achat.boutique).filter(Boolean);
          return [...new Set([...connues, ...nouvelles])];
        });
        setEtat("ok");
      } catch (cause) {
        if (!actif) return;
        setErreur(cause instanceof Error && cause.message ? cause.message : "Vos achats sont momentanément indisponibles.");
        setEtat("erreur");
      }
    })();
    return () => {
      actif = false;
    };
  }, [boutique, statutFiltre, page, reessai, redirigerSiExpiree]);

  return (
    <Carte titre="Mes achats">
      <div className={styles.filtresAchats}>
        <label>
          Boutique{" "}
          <select
            value={boutique}
            onChange={(event) => {
              setBoutique(event.target.value);
              setPage(1);
              setEtat("chargement");
            }}>
            <option value="">Toutes les boutiques</option>
            {boutiquesConnues.map((nom) => (
              <option key={nom} value={nom}>{nom}</option>
            ))}
          </select>
        </label>
        <label>
          Statut{" "}
          <select
            value={statutFiltre}
            onChange={(event) => {
              setStatutFiltre(event.target.value);
              setPage(1);
              setEtat("chargement");
            }}>
            <option value="">Tous les statuts</option>
            {VALEURS_STATUT_ACHAT.map((valeur) => (
              <option key={valeur} value={valeur}>{libelleStatutAchat(valeur)}</option>
            ))}
          </select>
        </label>
      </div>

      {etat === "chargement" ? (
        <ChargementConsole variante="ligne" titre="Chargement de vos achats" description="Lecture de votre historique…" />
      ) : etat === "erreur" ? (
        <div>
          <Alerte ton="rouge" titre="Achats momentanément indisponibles">{erreur}</Alerte>
          <div className="actions">
            <Bouton variante="secondary" onClick={() => { setEtat("chargement"); setReessai((n) => n + 1); }}>Réessayer</Bouton>
          </div>
        </div>
      ) : (
        <>
          <TableauDonnees
            colonnes={COLONNES_ACHATS}
            lignes={lignes}
            cleLigne={(ligne) => `${ligne.boutique}-${ligne.reference}-${ligne.date}`}
            resume="Vos achats">
            <EtatVide
              titre="Aucun achat"
              description="Aucun achat ne correspond à ce compte pour le moment. Si vous avez commandé avec une autre adresse, connectez-vous avec celle utilisée lors de la commande."
            />
          </TableauDonnees>
          <Pagination
            page={page}
            pages={pages}
            total={total}
            taille={TAILLE_PAGE_ACHATS}
            libelle="achats"
            onPage={(suivante) => {
              setPage(suivante);
              setEtat("chargement");
            }}
          />
        </>
      )}
    </Carte>
  );
}

/* ------------------------------------------------------------------ */
/* Mes demarches                                                       */
/* ------------------------------------------------------------------ */

type EtatAgence = { corps: AgencyCorps | null; chargee: boolean };

/**
 * Lecture unique de l'espace agence (`GET /v1/me/agency` via le relais
 * garde), partagee entre l'abonnement et le formulaire de nouvelle
 * demande. Sans reponse (403 sans espace, erreur) : `corps` reste null,
 * les deux sections degradent proprement — abonnement masque, repli
 * vitrine pour la demande — jamais un envoi simule.
 */
function useEspaceAgence(redirigerSiExpiree: (statut: number) => void): EtatAgence {
  const [etat, setEtat] = useState<EtatAgence>({ corps: null, chargee: false });

  useEffect(() => {
    let actif = true;
    void (async () => {
      try {
        const { statut, corps } = await lireJson("/api/espace-client/agency");
        if (!actif) return;
        redirigerSiExpiree(statut);
        if (statut >= 200 && statut < 300) setEtat({ corps: corps as AgencyCorps, chargee: true });
        else setEtat({ corps: null, chargee: true });
      } catch {
        if (actif) setEtat({ corps: null, chargee: true });
      }
    })();
    return () => {
      actif = false;
    };
  }, [redirigerSiExpiree]);

  return etat;
}

function SectionDemarches({
  redirigerSiExpiree,
  agence,
}: {
  redirigerSiExpiree: (statut: number) => void;
  agence: EtatAgence;
}) {
  const [etat, setEtat] = useState<"chargement" | "erreur" | "ok">("chargement");
  const [demandes, setDemandes] = useState<DemandeMgs[]>([]);
  const [tickets, setTickets] = useState<TicketMgs[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [reessai, setReessai] = useState(0);

  const recharger = useCallback(async () => {
    const { statut, corps } = await lireJson("/api/espace-client/demandes");
    redirigerSiExpiree(statut);
    if (statut < 200 || statut >= 300) {
      throw new Error(messageDepuis(corps, "Vos démarches sont momentanément indisponibles."));
    }
    const donnees = corps as { demandes?: DemandeMgs[]; tickets?: TicketMgs[] } | null;
    setDemandes(Array.isArray(donnees?.demandes) ? donnees.demandes : []);
    setTickets(Array.isArray(donnees?.tickets) ? donnees.tickets : []);
    setEtat("ok");
  }, [redirigerSiExpiree]);

  useEffect(() => {
    let actif = true;
    // L'appel est encapsule comme dans les autres sections : les etats ne
    // changent qu'apres la reponse reseau, jamais pendant le rendu.
    void (async () => {
      try {
        await recharger();
      } catch (cause) {
        if (!actif) return;
        setErreur(cause instanceof Error && cause.message ? cause.message : "Vos démarches sont momentanément indisponibles.");
        setEtat("erreur");
      }
    })();
    return () => {
      actif = false;
    };
  }, [recharger, reessai]);

  return (
    <Carte titre="Mes démarches">
      {etat === "chargement" ? (
        <ChargementConsole variante="ligne" titre="Chargement de vos démarches" description="Lecture de vos demandes et tickets…" />
      ) : etat === "erreur" ? (
        <div>
          <Alerte ton="rouge" titre="Démarches momentanément indisponibles">{erreur}</Alerte>
          <div className="actions">
            <Bouton variante="secondary" onClick={() => { setEtat("chargement"); setReessai((n) => n + 1); }}>Réessayer</Bouton>
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", gap: 20 }}>
          {demandes.length === 0 && tickets.length === 0 ? (
            <EtatVide
              titre="Aucune démarche pour le moment"
              description="Vous n’avez encore aucune demande ni ticket. Vous pouvez en créer une ci-dessous lorsque l’agence est rattachée à votre espace."
            />
          ) : (
            <>
              <ul className={styles.liste}>
                {demandes.map((demande) => (
                  <FilDemande
                    key={demande.id}
                    demande={demande}
                    redirigerSiExpiree={redirigerSiExpiree}
                    surEnvoye={(message) => {
                      setDemandes((actuelles) =>
                        actuelles.map((item) =>
                          item.id === demande.id
                            ? { ...item, dernier_message: message, nombre_messages: item.nombre_messages + 1 }
                            : item,
                        ),
                      );
                    }}
                  />
                ))}
              </ul>
              {tickets.length > 0 ? (
                <div>
                  <h3>Vos tickets</h3>
                  <ul className={styles.liste}>
                    {tickets.map((ticket) => (
                      <li className={styles.site} key={ticket.id}>
                        <span className={styles.siteNom}>{ticket.objet || "Ticket sans objet"}</span>
                        <Badge>{libelleStatutTicket(ticket.status)}</Badge>
                        <span className="muted">{formaterDateEspace(ticket.date)}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="muted">Les tickets sont en lecture seule ici.</p>
                </div>
              ) : null}
            </>
          )}
          <SectionNouvelleDemande
            redirigerSiExpiree={redirigerSiExpiree}
            agence={agence}
            surCreee={() => {
              void recharger().catch(() => undefined);
            }}
          />
        </div>
      )}
    </Carte>
  );
}

function FilDemande({
  demande,
  redirigerSiExpiree,
  surEnvoye,
}: {
  demande: DemandeMgs;
  redirigerSiExpiree: (statut: number) => void;
  surEnvoye: (message: string) => void;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [fil, setFil] = useState<DetailDemande | null>(null);
  const [chargement, setChargement] = useState(false);
  const [erreurFil, setErreurFil] = useState<string | null>(null);
  const [brouillon, setBrouillon] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [erreurEnvoi, setErreurEnvoi] = useState<string | null>(null);
  const [confirme, setConfirme] = useState(false);

  async function ouvrir() {
    if (ouvert) {
      setOuvert(false);
      setFil(null);
      setErreurFil(null);
      setErreurEnvoi(null);
      setConfirme(false);
      return;
    }
    setOuvert(true);
    setFil(null);
    setErreurFil(null);
    setErreurEnvoi(null);
    setConfirme(false);
    setBrouillon("");
    setChargement(true);
    try {
      const { statut, corps } = await lireJson(`/api/espace-client/demandes/${encodeURIComponent(demande.id)}`);
      redirigerSiExpiree(statut);
      if (statut < 200 || statut >= 300 || !(corps as DetailDemande | null)?.demande) {
        throw new Error(messageDepuis(corps, "La conversation n’a pas pu être chargée. Réessayez dans quelques instants."));
      }
      const donnees = corps as DetailDemande;
      setFil({ demande: donnees.demande, messages: Array.isArray(donnees.messages) ? donnees.messages : [] });
    } catch (cause) {
      setErreurFil(cause instanceof Error && cause.message ? cause.message : "La conversation n’a pas pu être chargée.");
    } finally {
      setChargement(false);
    }
  }

  async function envoyer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (envoi) return;
    const message = brouillon.trim();
    if (!message) {
      setErreurEnvoi("Écrivez un message avant de l’envoyer.");
      return;
    }
    if (message.length > MESSAGE_DEMANDE_MAX) {
      setErreurEnvoi("Le message est trop long : 2 000 caractères maximum.");
      return;
    }
    setEnvoi(true);
    setErreurEnvoi(null);
    setConfirme(false);
    try {
      const reponse = await fetch(`/api/espace-client/demandes/${encodeURIComponent(demande.id)}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ message }),
      });
      const corps: unknown = await reponse.json().catch(() => null);
      redirigerSiExpiree(reponse.status);
      if (!reponse.ok) {
        throw new Error(messageDepuis(corps, "Votre message n’a pas pu être envoyé. Réessayez dans quelques instants."));
      }
      const envoye: MessageFil = {
        id: `local-${Date.now()}`,
        auteur: "client",
        message,
        date: new Date().toISOString(),
      };
      setFil((actuel) => (actuel ? { ...actuel, messages: [...actuel.messages, envoye] } : actuel));
      surEnvoye(message);
      setBrouillon("");
      setConfirme(true);
    } catch (cause) {
      setErreurEnvoi(
        cause instanceof Error && cause.message
          ? cause.message
          : "Votre message n’a pas pu être envoyé. Vérifiez votre connexion et réessayez.",
      );
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <li className={styles.demarche}>
      <button type="button" className={styles.demarcheOuvrir} aria-expanded={ouvert} onClick={() => void ouvrir()}>
        <span className={styles.demarchePrincipal}>
          <strong>{demande.objet || "Demande sans objet"}</strong>
          {demande.service ? <span className="muted">{demande.service}</span> : null}
          {demande.dernier_message ? <span className={styles.demarcheDernier}>{demande.dernier_message}</span> : null}
          <span className={styles.meta}>
            <Badge>{libelleStatutDemande(demande.status)}</Badge>
            <time dateTime={demande.date}>{formaterDateEspace(demande.date)}</time>
            <span>
              {demande.nombre_messages} {demande.nombre_messages === 1 ? "message" : "messages"}
            </span>
          </span>
        </span>
        <span>{ouvert ? "Masquer la conversation" : "Voir la conversation"}</span>
      </button>

      {ouvert ? (
        <div>
          {chargement ? (
            <p role="status">Chargement de la conversation…</p>
          ) : erreurFil ? (
            <p className="notice error" role="alert">{erreurFil}</p>
          ) : fil ? (
            <div style={{ display: "grid", gap: 14 }}>
              {fil.demande.description ? <p style={{ whiteSpace: "pre-wrap" }}>{fil.demande.description}</p> : null}
              {fil.messages.length === 0 ? (
                <p className="muted">Aucun message pour le moment dans cette conversation.</p>
              ) : (
                <ul className={styles.filMessages}>
                  {fil.messages.map((message) => {
                    const cote = coteMessage(message.auteur);
                    return (
                      <li
                        key={message.id || `${message.date}-${message.message}`}
                        className={`${styles.filMessage} ${cote === "client" ? styles.filMessageMien : ""}`}>
                        <span className={styles.filAuteur}>
                          {libelleAuteurMessage(message.auteur, cote)}
                          {message.date ? <> · <time dateTime={message.date}>{formaterDateEspace(message.date)}</time></> : null}
                        </span>
                        <span className={styles.filTexte}>{message.message}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
              <form className={styles.reponse} onSubmit={(event) => void envoyer(event)}>
                <label>
                  Votre réponse
                  <textarea
                    name="message"
                    rows={3}
                    maxLength={MESSAGE_DEMANDE_MAX}
                    value={brouillon}
                    onChange={(event) => setBrouillon(event.currentTarget.value)}
                    placeholder="Écrivez votre message à l’équipe…"
                  />
                </label>
                <span className={styles.compteur}>{brouillon.length} / {MESSAGE_DEMANDE_MAX}</span>
                <div className="actions">
                  <Bouton type="submit" desactive={envoi}>{envoi ? "Envoi…" : "Envoyer"}</Bouton>
                </div>
                {confirme ? <p className="notice success" role="status">Votre message est envoyé. L’équipe vous répondra ici.</p> : null}
                {erreurEnvoi ? <p className="notice error" role="alert">{erreurEnvoi}</p> : null}
              </form>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function SectionNouvelleDemande({
  redirigerSiExpiree,
  agence,
  surCreee,
}: {
  redirigerSiExpiree: (statut: number) => void;
  agence: EtatAgence;
  surCreee: () => void;
}) {
  const agency = agence.corps;
  const agencyChargee = agence.chargee;
  const [objet, setObjet] = useState("");
  const [description, setDescription] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [telephone, setTelephone] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [confirme, setConfirme] = useState<string | null>(null);

  async function envoyer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (envoi) return;
    if (objet.trim().length < 3) {
      setErreur("L’objet doit contenir au moins 3 caractères.");
      return;
    }
    if (description.trim().length < 10) {
      setErreur("La description doit contenir au moins 10 caractères.");
      return;
    }
    setEnvoi(true);
    setErreur(null);
    setConfirme(null);
    try {
      const corps: Record<string, string> = {
        objet: objet.trim(),
        description: description.trim(),
      };
      if (serviceId) corps.service_id = serviceId;
      if (telephone.trim()) corps.requester_phone = telephone.trim();
      const reponse = await fetch("/api/espace-client/demandes", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(corps),
      });
      const resultats: unknown = await reponse.json().catch(() => null);
      redirigerSiExpiree(reponse.status);
      if (!reponse.ok) {
        throw new Error(messageDepuis(resultats, "Votre demande n’a pas pu être envoyée. Réessayez dans quelques instants."));
      }
      const message = (resultats as { message?: unknown } | null)?.message;
      setConfirme(typeof message === "string" && message.trim() ? message : "Votre demande a bien été envoyée.");
      setObjet("");
      setDescription("");
      setServiceId("");
      setTelephone("");
      surCreee();
    } catch (cause) {
      setErreur(
        cause instanceof Error && cause.message
          ? cause.message
          : "Votre demande n’a pas pu être envoyée. Vérifiez votre connexion et réessayez.",
      );
    } finally {
      setEnvoi(false);
    }
  }

  if (!agencyChargee) {
    return (
      <div>
        <h3>Nouvelle demande</h3>
        <ChargementConsole variante="compact" titre="Préparation du formulaire" description="Vérification de votre espace agence…" />
      </div>
    );
  }

  if (!agency) {
    return (
      <div>
        <h3>Nouvelle demande</h3>
        <p className="muted">
          Aucun espace agence n’est rattaché à ce compte ici : faites votre demande depuis
          l’espace client de la vitrine, où elle sera rattachée à votre compte.
        </p>
        <div className="actions">
          <Bouton href={URL_ESPACE_CLIENT_VITRINE} target="_blank" rel="noreferrer noopener" variante="secondary">
            Faire une demande sur la vitrine
          </Bouton>
        </div>
      </div>
    );
  }

  const prestations = (Array.isArray(agency.prestations) ? agency.prestations : []).filter(
    (prestation) => typeof prestation.id === "string" && prestation.id && prestation.active !== false,
  );

  return (
    <div>
      <h3>Nouvelle demande</h3>
      <form className={`stack ${styles.formNouvelle}`} onSubmit={(event) => void envoyer(event)}>
        <label>
          Objet
          <input type="text" name="objet" required minLength={3} maxLength={160} value={objet} onChange={(event) => setObjet(event.target.value)} />
        </label>
        <label>
          Description
          <textarea name="description" required minLength={10} maxLength={4000} rows={4} value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        <label>
          Prestation (optionnel)
          <select value={serviceId} onChange={(event) => setServiceId(event.target.value)}>
            <option value="">Sans prestation précise</option>
            {prestations.map((prestation) => {
              const id = texte(prestation.id);
              const libelle = texte(prestation.titre) || texte(prestation.title) || texte(prestation.code) || id;
              return (
                <option key={id} value={id}>{libelle}</option>
              );
            })}
          </select>
        </label>
        <label>
          Téléphone (optionnel)
          <input type="tel" name="requester_phone" maxLength={24} value={telephone} onChange={(event) => setTelephone(event.target.value)} />
        </label>
        {confirme ? <p className="notice success" role="status">{confirme}</p> : null}
        {erreur ? <p className="notice error" role="alert">{erreur}</p> : null}
        <div className="actions">
          <Bouton type="submit" desactive={envoi}>{envoi ? "Envoi…" : "Envoyer ma demande"}</Bouton>
        </div>
      </form>
    </div>
  );
}

/**
 * Abonnement de l'espace agence, en lecture seule. Section masquee
 * proprement tant que `GET /v1/me/agency` ne repond pas (403 sans
 * espace agence, erreur) : rien n'est invente a la place.
 */
function SectionAbonnement({ agence }: { agence: EtatAgence }) {
  const corps = agence.corps;
  const abonnement = corps?.abonnement;
  if (!agence.chargee || !corps || !abonnement || typeof abonnement !== "object") return null;
  const statut =
    texte(abonnement.statut_libelle) ||
    (typeof abonnement.actif === "boolean" ? (abonnement.actif ? "Actif" : "Abonnement à vérifier") : null);
  const formule = texte(abonnement.formule);
  const tarif = texte(abonnement.tarif_libelle);
  const periode =
    texte(abonnement.periode_libelle) ||
    [formaterDateEspace(abonnement.periode_debut), formaterDateEspace(abonnement.periode_fin)]
      .filter((valeur) => valeur !== "—")
      .join(" → ");
  const fin = texte(abonnement.fin_libelle);
  const jours = typeof abonnement.jours_restants === "number" ? abonnement.jours_restants : null;
  const renouvelle = typeof abonnement.se_renouvelle === "boolean" ? abonnement.se_renouvelle : null;

  return (
    <Carte titre="Mon abonnement agence">
      <dl className={styles.definition}>
        {statut ? (
          <div>
            <dt>Statut</dt>
            <dd>
              {statut}{" "}
              {abonnement.actif === true ? <Badge ton="vert">Actif</Badge> : <Badge>Aucun abonnement actif</Badge>}
            </dd>
          </div>
        ) : null}
        {formule ? (
          <div>
            <dt>Formule</dt>
            <dd>{formule}{tarif ? ` · ${tarif}` : ""}</dd>
          </div>
        ) : null}
        {periode ? (
          <div>
            <dt>Période</dt>
            <dd>{periode}</dd>
          </div>
        ) : null}
        {fin ? (
          <div>
            <dt>Fin</dt>
            <dd>{fin}</dd>
          </div>
        ) : null}
        {jours !== null ? (
          <div>
            <dt>Jours restants</dt>
            <dd>{jours}</dd>
          </div>
        ) : null}
        {renouvelle !== null ? (
          <div>
            <dt>Renouvellement</dt>
            <dd>{renouvelle ? "Renouvellement automatique prévu" : "Pas de renouvellement automatique prévu"}</dd>
          </div>
        ) : null}
      </dl>
    </Carte>
  );
}

/* ------------------------------------------------------------------ */
/* Securite du compte                                                  */
/* ------------------------------------------------------------------ */

function SectionSecurite({ me }: { me: MeMgs }) {
  const totp = me.totpActif;
  const estAdminEspace =
    me.memberships.some((appartenance) => rolePeutAdministrer(appartenance.role));
  const sansTotp = totp === false;
  const [lienPremierSiteAdmin, setLienPremierSiteAdmin] = useState<string | null>(null);

  // Le lien de la notice pointe vers le premier site administre dont
  // l'adresse HTTPS est reelle. Lecture seulement si la notice doit
  // s'afficher : aucun appel sinon.
  useEffect(() => {
    if (!sansTotp || !estAdminEspace) return;
    let actif = true;
    void (async () => {
      try {
        const { statut, corps } = await lireJson("/api/espace-client/sites");
        if (!actif || statut < 200 || statut >= 300) return;
        const espaces = (corps as { espaces?: EspaceMgs[] } | null)?.espaces;
        if (!Array.isArray(espaces)) return;
        for (const espace of espaces) {
          if (!rolePeutAdministrer(espace.role)) continue;
          for (const site of espace.sites ?? []) {
            const lien = lienHttpsSite(site.url);
            if (lien) {
              setLienPremierSiteAdmin(lien);
              return;
            }
          }
        }
      } catch {
        // Sans lien lisible, la notice reste du texte : aucune adresse
        // n'est inventee pour la remplacer.
      }
    })();
    return () => {
      actif = false;
    };
  }, [sansTotp, estAdminEspace]);

  return (
    <Carte titre="Sécurité du compte">
      <dl className={styles.definition}>
        <div>
          <dt>Adresse e-mail vérifiée</dt>
          <dd>{me.utilisateur.emailVerifie ? "Oui" : "Non"}</dd>
        </div>
        <div>
          <dt>Second facteur (TOTP)</dt>
          <dd>
            {totp === true ? "Actif" : totp === false ? "Inactif" : "Non indiqué par la plateforme"}
          </dd>
        </div>
      </dl>
      {sansTotp && estAdminEspace ? (
        <p className="notice warning" role="status">
          Activez le second facteur depuis l’administration de votre site
          {lienPremierSiteAdmin ? (
            <>
              {" — "}
              <a href={lienPremierSiteAdmin} target="_blank" rel="noreferrer noopener">
                ouvrir l’administration de votre site
              </a>
            </>
          ) : null}
          {" "}: la console ne peut pas inscrire un second facteur à votre place.
        </p>
      ) : null}
    </Carte>
  );
}
