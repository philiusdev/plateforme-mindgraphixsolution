/**
 * Onglet « Administrateurs » : qui accede a quel espace.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI LES ESPACES PORTENT LE REGISTRE
 * ---------------------------------------------------------------------------
 * Le registre donne des appartenances ; il ne donne pas les espaces. Un espace
 * sans personne n'a aucune ligne dans un registre d'appartenances, donc une
 * liste construite depuis le registre ferait disparaitre les espaces vides — les
 * premiers interessants quand on cherche qui n'a pas ete nomme. La liste vient
 * donc des ESPACES affiches. Le registre alimente le detail de l'espace choisi :
 * l'operateur peut ainsi reperer « cet espace n'a personne » sans empiler une
 * carte et un formulaire pour chaque client.
 *
 * Deux portees distinctes, a ne pas confondre :
 *
 *   - la nomination ci-dessous donne acces a UN espace, et n'ouvre rien dans les
 *     autres ;
 *   - l'administrateur MGS garde l'ac partout, par le registre de la plateforme,
 *     et ce registre n'est pas modifiable d'ici. Retirer quelqu'un d'ici ne vous
 *     retire rien.
 */

import { Badge, Bouton, EtatVide, Pagination, Squelette, SelecteurModeAffichage, TableauDonnees, type ColonneTableau, type ModeAffichage } from "@/components/ui";
import { useEffect, useMemo, useRef, useState } from "react";

import styles from "../admin-dashboard.module.css";
import {
  compter,
  displayDate,
  espaceEstActif,
  libelleMembre,
  libelleStatutEspace,
  nombre,
  precisionMembre,
} from "./affichage";
import { EnTeteConsole, GrilleKpi, KpiConsole, PanneauConsole } from "./console-ui";
import { TAILLES_PAGE, libelleOnglet, surtitreOnglet, type FiltresEspaces, type Membre, type Page, type Tenant } from "./contrat";
import type { DemandeConfirmation } from "./etats";
import { FicheClient } from "./fiche-client";
import { BarreEspaces } from "./liste-espaces";
import { SelecteurSuivi, SuiviDossiers } from "./suivi-dossiers";
import { libelleRoleEspace } from "@/lib/espaces-libelles";

/** Les droits que la nomination peut donner, et rien d'autre. */
const DROITS = [
  { valeur: "admin", libelle: "Administrateur de l’espace" },
  { valeur: "customer", libelle: "Membre" },
] as const;

type Droit = (typeof DROITS)[number]["valeur"];

/**
 * Le droit d'un membre, nomme quand il est connu.
 *
 * `role` est nullable : une appartenance dont le droit n'a pas ete lu ne
 * devient pas « Client » sous peine de retirer a quelqu'un un acces qu'il avait.
 */
function droitMembre(membre: Membre): string {
  // Une seule map de role (`espaces-libelles`) : `membre` rend « Membre »,
  // jamais « Client », qui designe la personne. Role inconnu ou absent :
  // « Droit non lu », jamais un droit devine.
  const partage = libelleRoleEspace(membre.role);
  return partage ? `${partage} de l’espace` : "Droit non lu";
}

export function PanneauAdmins({
  espaces,
  pagination,
  filtres,
  onFiltres,
  adminEmail,
  chargement,
  busy,
  onNomme,
  onRetire,
  onInvite,
  onCreateTenant,
  confirmer,
}: {
  espaces: Tenant[];
  pagination: Page;
  filtres: FiltresEspaces;
  onFiltres: (patch: Partial<FiltresEspaces>) => void;
  adminEmail: string;
  chargement: boolean;
  busy: boolean;
  /** Rend `true` quand la nomination a ete ecrite. */
  onNomme: (tenantId: string, email: string, role: Droit) => Promise<boolean>;
  onRetire: (membre: Membre) => Promise<boolean>;
  /** Rend `true` quand l'e-mail d'invitation est parti. */
  onInvite: (tenantId: string, email: string, role: Droit) => Promise<boolean>;
  /** Crée un espace client sur MGS et rafraîchit la liste. */
  onCreateTenant: (nom: string, slug: string) => Promise<boolean>;
  confirmer: (demande: DemandeConfirmation) => void;
}) {
  // La saisie de nomination vit ici, et non dans l'ecran : elle est par espace,
  // et un dictionnaire d'adresses dans le composant parent ferait porter a tout
  // l'ecran un etat qui n'a de sens que dans ce panneau.
  const [modeAffichage, setModeAffichage] = useState<ModeAffichage>("liste");
  const [saisies, setSaisies] = useState<Record<string, string>>({});
  const [droits, setDroits] = useState<Record<string, Droit>>({});
  const [espaceSelectionne, setEspaceSelectionne] = useState<string | null>(null);
  const [espaceMemorise, setEspaceMemorise] = useState<Tenant | null>(null);
  const [rechercheMembres, setRechercheMembres] = useState("");
  const [rechercheMembresServeur, setRechercheMembresServeur] = useState("");
  const [pageMembres, setPageMembres] = useState(1);
  const [taillePageMembres, setTaillePageMembres] = useState(20);
  const [actualisationMembres, setActualisationMembres] = useState(0);
  const [nouveauClient, setNouveauClient] = useState({ nom: "", slug: "" });
  const [erreurNouveauClient, setErreurNouveauClient] = useState<{ champ: "nom" | "slug"; texte: string } | null>(null);
  const [erreurNomination, setErreurNomination] = useState<string | null>(null);
  const [ficheClient, setFicheClient] = useState<{ userId: string; libelle?: string } | null>(null);
  const [registre, setRegistre] = useState<{
    cle: string;
    page: number;
    membres: Membre[];
    pagination: Page;
  } | null>(null);
  const [erreurMembres, setErreurMembres] = useState<{ cle: string; message: string } | null>(null);
  const sequenceMembres = useRef(0);

  const rechercheNormalisee = rechercheMembres.trim().toLowerCase();
  useEffect(() => {
    const temporisateur = window.setTimeout(
      () => setRechercheMembresServeur(rechercheNormalisee),
      250,
    );
    return () => window.clearTimeout(temporisateur);
  }, [rechercheNormalisee]);

  const espaceActifId = espaceSelectionne ?? espaceMemorise?.id ?? espaces[0]?.id ?? null;
  const espaceActif = espaces.find((espace) => espace.id === espaceActifId)
    ?? (espaceMemorise?.id === espaceActifId ? espaceMemorise : null);
  const cleRequeteMembres = `${espaceActifId ?? ""}:${pageMembres}:${taillePageMembres}:${actualisationMembres}:${rechercheMembresServeur}`;
  const chargementMembres =
    Boolean(espaceActifId)
    && (
      rechercheNormalisee !== rechercheMembresServeur
      || (registre?.cle !== cleRequeteMembres && erreurMembres?.cle !== cleRequeteMembres)
    );
  const messageErreurMembres = erreurMembres?.cle === cleRequeteMembres ? erreurMembres.message : null;
  useEffect(() => {
    if (!espaceActifId) return;

    const sequence = ++sequenceMembres.current;
    const controleur = new AbortController();
    let actif = true;
    const cle = cleRequeteMembres;

    const parametres = new URLSearchParams({
      tenant_id: espaceActifId,
      page: String(pageMembres),
      taille: String(taillePageMembres),
    });
    if (rechercheMembresServeur) parametres.set("recherche", rechercheMembresServeur);
    void fetch(`/api/admin/membres?${parametres.toString()}`, {
      cache: "no-store",
      signal: controleur.signal,
    })
      .then(async (reponse) => {
        const corps = await reponse.json().catch(() => null);
        if (!reponse.ok) {
          throw new Error(typeof corps?.error === "string" ? corps.error : "Impossible de charger les membres.");
        }
        const paginationRecue = corps?.pagination;
        if (
          !Array.isArray(corps?.membres)
          || !paginationRecue
          || typeof paginationRecue.page !== "number"
          || typeof paginationRecue.taille !== "number"
          || typeof paginationRecue.total !== "number"
          || typeof paginationRecue.pages !== "number"
        ) {
          throw new Error("Réponse invalide lors du chargement des membres.");
        }
        if (!actif || sequence !== sequenceMembres.current) return;
        setRegistre({
          cle,
          page: paginationRecue.page,
          membres: corps.membres as Membre[],
          pagination: paginationRecue as Page,
        });
        if (paginationRecue.page !== pageMembres) setPageMembres(paginationRecue.page);
      })
      .catch((erreur: unknown) => {
        if (!actif || controleur.signal.aborted || sequence !== sequenceMembres.current) return;
        setErreurMembres({
          cle,
          message: erreur instanceof Error ? erreur.message : "Impossible de charger les membres.",
        });
      });

    return () => {
      actif = false;
      controleur.abort();
    };
  }, [espaceActifId, pageMembres, taillePageMembres, actualisationMembres, rechercheMembresServeur, cleRequeteMembres]);

  const membresActifs = useMemo(
    () => registre?.cle === cleRequeteMembres ? registre.membres : [],
    [registre, cleRequeteMembres],
  );
  const paginationMembres =
    registre?.cle === cleRequeteMembres ? registre.pagination : null;
  const membresFiltres = membresActifs;

  function selectionnerEspace(espace: Tenant) {
    setEspaceSelectionne(espace.id);
    setEspaceMemorise(espace);
    setRechercheMembres("");
    setRechercheMembresServeur("");
    setPageMembres(1);
  }

  /** Retirer quelqu'un demande confirmation : l'acces disparait, la personne ne le saura pas. */
  function demanderRetrait(espace: Tenant, membre: Membre) {
    const qui = libelleMembre(membre).principal;
    confirmer({
      titre: `Retirer ${qui} de l’espace « ${espace.name} » ?`,
      description:
        "Cette personne perdra l’accès à cet espace et à son administration. Elle garde les autres espaces où elle est nommée, et vous gardez le vôtre partout.",
      libelleConfirmer: `Retirer ${qui} de « ${espace.name} »`,
      ton: "orange",
      action: async () => {
        const reussi = await onRetire(membre);
        if (reussi) setActualisationMembres((valeur) => valeur + 1);
        return reussi;
      },
    });
  }

  const colonnes: ColonneTableau<Tenant>[] = [
    {
      cle: "espace",
      titre: "Espace",
      rendu: (espace) => (
        <>
          <strong>{espace.name}</strong>
          <small>{espace.slug}</small>
        </>
      ),
    },
    {
      cle: "etat",
      titre: "État",
      rendu: (espace) => (
        espaceEstActif(espace.status) ? <Badge ton="vert">Actif</Badge> : <Badge ton="orange">{libelleStatutEspace(espace.status)}</Badge>
      ),
    },
    {
      cle: "gestion",
      titre: "Gestion",
      rendu: (espace) => (
        <Bouton
          variante="text"
          type="button"
          aria-pressed={espace.id === espaceActifId}
          onClick={() => {
            selectionnerEspace(espace);
          }}>
          {espace.id === espaceActifId ? "Sélectionné" : "Gérer"}
        </Bouton>
      ),
    },
  ];

  const parametresExport = new URLSearchParams({ tenant_id: espaceActif?.id ?? "" });
  if (rechercheNormalisee) parametresExport.set("recherche", rechercheNormalisee);
  const lienExport = `/api/admin/membres/export?${parametresExport.toString()}`;

  return (
    <section className="console-page">
      <EnTeteConsole
        surtitre={surtitreOnglet("admins")}
        titre={libelleOnglet("admins")}
        compteur={nombre(pagination.total)}
        description={
          <>
            Vous ({adminEmail}) restez administrateur de tous les espaces, quoi que vous
            retiriez d’ici. Les personnes nommées ici n’accèdent qu’à l’espace indiqué :
            « Administrateur » donne accès à son administration, « Membre » donne un accès membre.
          </>
        }
      />
      <PanneauConsole
        titre="Nouveau client"
        description="Créez l’espace dans MGS. Votre compte devient son propriétaire initial ; les autres accès se gèrent ensuite dans le registre.">
        <form
          className={`stack ${styles.formulaireNomination}`}
          noValidate
          onSubmit={(evenement) => {
            evenement.preventDefault();
            const nom = nouveauClient.nom.trim();
            const slug = nouveauClient.slug.trim().toLowerCase();
            if (!nom) {
              setErreurNouveauClient({ champ: "nom", texte: "Indiquez le nom du client." });
              document.getElementById("nouveau-client-nom")?.focus();
              return;
            }
            if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
              setErreurNouveauClient({ champ: "slug", texte: "L’identifiant public doit contenir des minuscules, des chiffres et des tirets." });
              document.getElementById("nouveau-client-slug")?.focus();
              return;
            }
            setErreurNouveauClient(null);
            void onCreateTenant(nom, slug).then((reussi) => {
              if (reussi) setNouveauClient({ nom: "", slug: "" });
              else document.getElementById("nouveau-client-nom")?.focus();
            });
          }}>
          <div className={styles.champsNomination}>
            <label htmlFor="nouveau-client-nom">
              Nom du client
              <input id="nouveau-client-nom" required maxLength={120} placeholder="Ex. Atelier Koudougou" aria-invalid={erreurNouveauClient?.champ === "nom"} aria-describedby={erreurNouveauClient?.champ === "nom" ? "nouveau-client-erreur" : undefined} value={nouveauClient.nom} onChange={(evenement) => { setNouveauClient((valeur) => ({ ...valeur, nom: evenement.target.value })); setErreurNouveauClient(null); }} />
            </label>
            <label htmlFor="nouveau-client-slug">
              Identifiant public
              <input id="nouveau-client-slug" required maxLength={64} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" placeholder="atelier-koudougou" aria-invalid={erreurNouveauClient?.champ === "slug"} aria-describedby={erreurNouveauClient?.champ === "slug" ? "nouveau-client-erreur" : undefined} value={nouveauClient.slug} onChange={(evenement) => { setNouveauClient((valeur) => ({ ...valeur, slug: evenement.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-{2,}/g, "-").replace(/^-|-$/g, "") })); setErreurNouveauClient(null); }} />
            </label>
            <button type="submit" disabled={busy || !nouveauClient.nom.trim() || !nouveauClient.slug.trim()}>Créer l’espace client</button>
          </div>
          {erreurNouveauClient ? <p className="notice warning" role="alert" id="nouveau-client-erreur">{erreurNouveauClient.texte}</p> : null}
        </form>
      </PanneauConsole>
      <GrilleKpi auto>
        <KpiConsole icone="espaces" ton="bleu" libelle="Espaces affichés" valeur={nombre(espaces.length)} note={`sur ${nombre(pagination.total)} au total`} />
        <KpiConsole
          icone="users"
          ton="vert"
          libelle={rechercheNormalisee ? "Correspondances" : "Espace sélectionné"}
          valeur={espaceActif ? nombre(paginationMembres?.total ?? 0) : "—"}
          note={espaceActif
            ? `${espaceActif.name} · ${rechercheNormalisee ? "résultats de recherche" : "membres"}`
            : "aucun espace sélectionné"}
        />
        <KpiConsole
          icone="securite"
          ton={espaceActif && espaceEstActif(espaceActif.status) ? "vert" : "orange"}
          libelle="État de l’espace"
          valeur={espaceActif ? libelleStatutEspace(espaceActif.status) : "—"}
          note="les nominations ne rouvrent pas un espace suspendu"
        />
      </GrilleKpi>
      <p className="notice">
        « Nommer » ouvre l’accès tout de suite et envoie un lien de connexion. « Inviter »
        envoie un e-mail avec un lien à usage unique, valable 7 jours, qui crée l’accès quand
        la personne l’ouvre. Dans les deux cas, l’espace doit avoir une adresse HTTPS
        enregistrée. L’accès créé ne donne jamais un droit sur la plateforme.
      </p>

      <div className="master-detail">
        <PanneauConsole
          titre="Espaces affichés"
          description="Recherchez un espace par son nom ou son adresse, puis ouvrez son registre. La recherche porte sur tous les espaces, pas seulement sur la page affichée.">
          <BarreEspaces
            suffixe="admins"
            filtres={filtres}
            onFiltres={(patch) => {
              if (!espaceMemorise && espaceActif) setEspaceMemorise(espaceActif);
              onFiltres({ ...patch, page: 1 });
            }}
            placeholder="Nom ou identifiant de l’espace…"
          />
          <SelecteurModeAffichage value={modeAffichage} onChange={setModeAffichage} />

          {chargement ? (
            <Squelette lignes={6} colonnes={4} />
          ) : (
            <TableauDonnees
              colonnes={colonnes}
              lignes={espaces}
              cleLigne={(espace) => espace.id}
              resume="espaces"
              modeAffichage={modeAffichage}
              // Sur mobile, la colonne « Gestion » sortait du cadre : le seul
              // geste de la ligne demandait un defilement horizontal.
              carteMobile={{ titre: (espace) => espace.name, colonnes: ["etat", "gestion"] }}>
              <EtatVide
                titre={filtres.saisie || filtres.etat ? "Aucun espace ne correspond à cette recherche." : "Aucun espace client."}>
                {filtres.saisie || filtres.etat ? (
                  <Bouton variante="text" type="button" onClick={() => onFiltres({ saisie: "", etat: "" })}>
                    Effacer la recherche et le filtre
                  </Bouton>
                ) : null}
              </EtatVide>
            </TableauDonnees>
          )}

          <Pagination
            page={pagination.page}
            pages={pagination.pages}
            total={pagination.total}
            taille={pagination.taille}
            libelle="espaces"
            onPage={(page) => onFiltres({ page })}
            onTaille={(taille) => onFiltres({ taille })}
            tailles={TAILLES_PAGE}
          />
        </PanneauConsole>

        {espaceActif ? (
          <PanneauConsole>
            <div className={styles.enteteEspace}>
              <div>
                <h2>{espaceActif.name}</h2>
                <p className="muted">
                  {espaceActif.slug} ·{" "}
                  {paginationMembres
                    ? compter(paginationMembres.total, "membre", "membres")
                    : chargementMembres
                      ? "Comptage des membres…"
                      : "Total des membres indisponible"}
                </p>
              </div>
            </div>
            {libelleStatutEspace(espaceActif.status) === "Suspendu" && (
              <p className="notice warning">
                Cet espace est suspendu : son administration est coupée, et une nomination n’y
                redonnera pas l’accès.
              </p>
            )}

            <form
              className={`stack ${styles.formulaireNomination}`}
              noValidate
              onSubmit={(evenement) => {
                evenement.preventDefault();
                const adresse = (saisies[espaceActif.id] ?? "").trim();
                if (!/^[^\s@]+@[^\s@]+$/.test(adresse)) {
                  setErreurNomination("Indiquez une adresse e-mail valide.");
                  document.getElementById(`email-${espaceActif.id}`)?.focus();
                  return;
                }
                setErreurNomination(null);
                void onNomme(espaceActif.id, adresse, droits[espaceActif.id] ?? "admin").then((reussi) => {
                  if (reussi) {
                    setSaisies((actuelles) => ({ ...actuelles, [espaceActif.id]: "" }));
                    setActualisationMembres((valeur) => valeur + 1);
                  } else {
                    document.getElementById(`email-${espaceActif.id}`)?.focus();
                  }
                });
              }}>
              <div className={styles.enteteNomination}>
                <h3>Nommer une personne</h3>
                <p>Choisissez son adresse et le niveau d’accès à cet espace. « Nommer » ouvre l’accès tout de suite ; « Inviter » envoie un e-mail avec un lien à usage unique.</p>
              </div>
              <div className={styles.champsNomination}>
                <label htmlFor={`email-${espaceActif.id}`}>
                  Adresse e-mail
                  <input
                    id={`email-${espaceActif.id}`}
                    type="email"
                    required
                    maxLength={254}
                    placeholder="prenom.nom@exemple.com"
                    value={saisies[espaceActif.id] ?? ""}
                    disabled={!espaceEstActif(espaceActif.status)}
                    aria-invalid={erreurNomination !== null}
                    aria-describedby={erreurNomination !== null ? `nomination-erreur-${espaceActif.id}` : undefined}
                    onChange={(evenement) => {
                      setSaisies((actuelles) => ({ ...actuelles, [espaceActif.id]: evenement.target.value }));
                      setErreurNomination(null);
                    }}
                  />
                </label>
                <label htmlFor={`role-${espaceActif.id}`}>
                  Droit
                  <select
                    disabled={!espaceEstActif(espaceActif.status)}
                    id={`role-${espaceActif.id}`}
                    value={droits[espaceActif.id] ?? "admin"}
                    onChange={(evenement) =>
                      setDroits((actuelles) => ({ ...actuelles, [espaceActif.id]: evenement.target.value as Droit }))
                    }>
                    {DROITS.map((droit) => (
                      <option key={droit.valeur} value={droit.valeur}>
                        {droit.libelle}
                      </option>
                    ))}
                  </select>
                </label>
                <div className={styles.actionsNomination}>
                  <button type="submit" disabled={busy || !espaceEstActif(espaceActif.status)}>Nommer</button>
                  <button
                    className="button-secondary"
                    type="button"
                    disabled={busy || !espaceEstActif(espaceActif.status)}
                    onClick={() => {
                      const adresse = (saisies[espaceActif.id] ?? "").trim();
                      if (!/^[^\s@]+@[^\s@]+$/.test(adresse)) {
                        setErreurNomination("Indiquez une adresse e-mail valide.");
                        document.getElementById(`email-${espaceActif.id}`)?.focus();
                        return;
                      }
                      setErreurNomination(null);
                      void onInvite(espaceActif.id, adresse, droits[espaceActif.id] ?? "admin").then((reussi) => {
                        if (reussi) setSaisies((actuelles) => ({ ...actuelles, [espaceActif.id]: "" }));
                      }).catch((cause: unknown) => {
                        console.error("[registre-admins] Envoi de l’invitation échoué.", cause instanceof Error ? cause.message : cause);
                      });
                    }}>
                    Inviter par lien à usage unique
                  </button>
                </div>
              </div>
              {erreurNomination ? <p className="notice warning" role="alert" id={`nomination-erreur-${espaceActif.id}`}>{erreurNomination}</p> : null}
              <p className={styles.aideNomination}>
                L’invitation envoie un e-mail avec un lien valable 7 jours, à usage unique ;
                l’accès est créé quand la personne ouvre le lien. « Nommer » crée l’accès tout de suite.
              </p>
            </form>

            {((paginationMembres?.total ?? 0) > 0 || rechercheNormalisee) && (
              <section className={styles.registreMembres} aria-labelledby={`titre-membres-${espaceActif.id}`}>
                <header className={styles.enteteMembres}>
                  <div>
                    <h3 id={`titre-membres-${espaceActif.id}`}>Membres</h3>
                    <p>
                      {chargementMembres
                        ? "Recherche en cours…"
                        : rechercheNormalisee
                          ? compter(paginationMembres?.total ?? 0, "résultat", "résultats")
                          : compter(paginationMembres?.total ?? 0, "accès attribué", "accès attribués")}
                      {(paginationMembres?.pages ?? 1) > 1
                        ? ` · page ${paginationMembres?.page} sur ${paginationMembres?.pages}`
                        : ""}
                    </p>
                  </div>
                  {(paginationMembres?.total ?? 0) > 0 && !chargementMembres && !messageErreurMembres
                    ? (
                      <a
                        className="button-secondary"
                        href={lienExport}
                        download={`membres-${espaceActif.slug}.csv`}>
                        Exporter tout le CSV · {nombre(paginationMembres?.total ?? 0)}
                      </a>
                    )
                    : (
                      <button className="ui-bouton-fantome" type="button" disabled>
                        Exporter tout le CSV · {nombre(paginationMembres?.total ?? 0)}
                      </button>
                    )}
                </header>
                <div className={styles.outilsMembres}>
                  <label className={styles.rechercheMembres}>
                    <span>Rechercher dans tous les membres</span>
                    <input
                      type="search"
                      value={rechercheMembres}
                      onChange={(evenement) => {
                        setRechercheMembres(evenement.target.value);
                        setPageMembres(1);
                      }}
                      placeholder="E-mail ou droit"
                    />
                  </label>
                  {rechercheMembres && (
                    <Bouton variante="text" type="button" onClick={() => setRechercheMembres("")}>
                      Effacer
                    </Bouton>
                  )}
                  <p role="status" aria-live="polite">
                    {chargementMembres
                      ? "Recherche en cours…"
                      : rechercheNormalisee
                        ? `${compter(paginationMembres?.total ?? 0, "correspondance", "correspondances")} dans tout le registre`
                        : `${compter(membresActifs.length, "membre affiché", "membres affichés")} sur ${nombre(paginationMembres?.total ?? 0)} au total`}
                  </p>
                </div>
              </section>
            )}
            {paginationMembres && (paginationMembres.pages > 1 || rechercheNormalisee) && (
              <p className={styles.aideRechercheMembres}>
                La recherche porte sur tout l’espace. L’export télécharge tous les membres correspondants, pas seulement la page affichée.
              </p>
            )}

            {chargementMembres ? (
              <Squelette lignes={4} />
            ) : messageErreurMembres ? (
              <div className="notice warning" role="alert">
                <p>{messageErreurMembres}</p>
                <Bouton
                  variante="text"
                  type="button"
                  onClick={() => setActualisationMembres((valeur) => valeur + 1)}>
                  Réessayer
                </Bouton>
              </div>
            ) : membresActifs.length ? (
              <SuiviDossiers
                type="member"
                ids={membresFiltres.map((membre) => `${membre.tenant_id}:${membre.user_id}`)}>
              <div
                className={styles.listeMembres}
                role="region"
                aria-label={`Membres de ${espaceActif.name}`}>
                {membresFiltres.map((membre) => {
                  const identite = libelleMembre(membre);
                  const precision = precisionMembre(membre);
                  return (
                    <article key={membre.user_id} className={styles.carteMembre}>
                      <div className={styles.carteMembreTexte}>
                        <div className={styles.identiteMembre}>
                          <strong>{identite.principal}</strong>
                          <Badge ton={identite.ton}>{droitMembre(membre)}</Badge>
                        </div>
                        <div className={styles.detailsMembre}>
                          {precision ? <small>{precision}</small> : null}
                          <small>Depuis le {displayDate(membre.joined_at)}</small>
                          {identite.detail ? <small className="muted">{identite.detail}</small> : null}
                        </div>
                        <div className={styles.suiviMembre}>
                          <SelecteurSuivi
                            id={`${membre.tenant_id}:${membre.user_id}`}
                            libelle={`la nomination de ${identite.principal}`}
                          />
                        </div>
                      </div>
                      <div className={styles.actionsMembre}>
                        {membre.user_id ? (
                          <Bouton
                            variante="text"
                            type="button"
                            aria-label={`Voir la fiche de ${identite.principal}`}
                            onClick={() => setFicheClient({ userId: membre.user_id, libelle: identite.principal })}>
                            Voir la fiche
                          </Bouton>
                        ) : null}
                        <Bouton
                          variante="text"
                          danger
                          type="button"
                          disabled={busy}
                          onClick={() => demanderRetrait(espaceActif, membre)}>
                          Retirer
                        </Bouton>
                      </div>
                    </article>
                  );
                })}
                {membresFiltres.length === 0 && <p className="muted">Aucun membre ne correspond.</p>}
              </div>
              </SuiviDossiers>
            ) : (
              <p className="muted">
                {rechercheNormalisee
                  ? "Aucun membre ne correspond à cette recherche."
                  : paginationMembres?.total === 0
                    ? "Personne pour l’instant. L’administrateur MGS reste seul à y accéder."
                    : "Aucun membre ne correspond à cette recherche."}
              </p>
            )}
            {paginationMembres && paginationMembres.total > 0 ? (
              <Pagination
                page={paginationMembres.page}
                pages={paginationMembres.pages}
                total={paginationMembres.total}
                taille={paginationMembres.taille}
                libelle="membres"
                onPage={setPageMembres}
                onTaille={(taille) => {
                  setTaillePageMembres(taille);
                  setPageMembres(1);
                }}
                tailles={TAILLES_PAGE}
              />
            ) : null}

          </PanneauConsole>
        ) : null}
      </div>
      <FicheClient client={ficheClient} onClose={() => setFicheClient(null)} />
    </section>
  );
}