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

import { Badge, EtatVide, Pagination, Squelette, TableauDonnees, type ColonneTableau } from "@/components/ui";
import { useEffect, useMemo, useRef, useState } from "react";

import styles from "../admin-dashboard.module.css";
import { displayDate, libelleMembre, nombre, precisionMembre } from "./affichage";
import { EnTeteConsole, GrilleKpi, KpiConsole, PanneauConsole } from "./console-ui";
import { exporterListeCsv } from "./export-csv";
import { TAILLES_PAGE, type FiltresEspaces, type Membre, type Page, type Tenant } from "./contrat";
import type { DemandeConfirmation } from "./etats";
import { SelecteurSuivi, SuiviDossiers } from "./suivi-dossiers";

/** Les droits que la nomination peut donner, et rien d'autre. */
const DROITS = [
  { valeur: "admin", libelle: "Administrateur de l’espace" },
  { valeur: "customer", libelle: "Client" },
] as const;

type Droit = (typeof DROITS)[number]["valeur"];

/**
 * Le droit d'un membre, nomme quand il est connu.
 *
 * `role` est nullable : une appartenance dont le droit n'a pas ete lu ne
 * devient pas « Client » sous peine de retirer a quelqu'un un acces qu'il avait.
 */
function droitMembre(membre: Membre): string {
  if (membre.role === "admin") return "Administrateur de l’espace";
  if (membre.role === "customer") return "Client";
  return "Droit non lu";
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
  confirmer: (demande: DemandeConfirmation) => void;
}) {
  // La saisie de nomination vit ici, et non dans l'ecran : elle est par espace,
  // et un dictionnaire d'adresses dans le composant parent ferait porter a tout
  // l'ecran un etat qui n'a de sens que dans ce panneau.
  const [saisies, setSaisies] = useState<Record<string, string>>({});
  const [droits, setDroits] = useState<Record<string, Droit>>({});
  const [espaceSelectionne, setEspaceSelectionne] = useState<string | null>(null);
  const [rechercheMembres, setRechercheMembres] = useState("");
  const [pageMembres, setPageMembres] = useState(1);
  const [taillePageMembres, setTaillePageMembres] = useState(20);
  const [actualisationMembres, setActualisationMembres] = useState(0);
  const [registre, setRegistre] = useState<{
    cle: string;
    page: number;
    membres: Membre[];
    pagination: Page;
  } | null>(null);
  const [erreurMembres, setErreurMembres] = useState<{ cle: string; message: string } | null>(null);
  const sequenceMembres = useRef(0);

  const espaceActifId = espaces.find((espace) => espace.id === espaceSelectionne)?.id
    ?? espaces[0]?.id
    ?? null;
  const espaceActif = espaces.find((espace) => espace.id === espaceActifId) ?? null;
  const cleRequeteMembres = `${espaceActifId ?? ""}:${pageMembres}:${taillePageMembres}:${actualisationMembres}`;
  const chargementMembres =
    Boolean(espaceActifId)
    && registre?.cle !== cleRequeteMembres
    && erreurMembres?.cle !== cleRequeteMembres;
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
  }, [espaceActifId, pageMembres, taillePageMembres, actualisationMembres, cleRequeteMembres]);

  const membresActifs = useMemo(
    () => registre?.cle === cleRequeteMembres ? registre.membres : [],
    [registre, cleRequeteMembres],
  );
  const paginationMembres =
    registre?.cle === cleRequeteMembres ? registre.pagination : null;
  const membresFiltres = useMemo(() => {
    const terme = rechercheMembres.trim().toLowerCase();
    if (!terme) return membresActifs;
    return membresActifs.filter((membre) =>
      [membre.email, droitMembre(membre), libelleMembre(membre).principal]
        .some((valeur) => valeur?.toLowerCase().includes(terme)),
    );
  }, [membresActifs, rechercheMembres]);

  /** Exporte uniquement les membres actuellement visibles dans ce registre. */
  function exporterMembres() {
    if (!espaceActif || !membresFiltres.length) return;
    exporterListeCsv(
      `membres-espace-page-${pageMembres}`,
      ["Espace", "E-mail", "Identité", "Droit", "Depuis le"],
      membresFiltres.map((membre) => [
        espaceActif.name,
        membre.email ?? "",
        libelleMembre(membre).principal,
        droitMembre(membre),
        displayDate(membre.joined_at),
      ]),
    );
  }

  /** Retirer quelqu'un demande confirmation : l'acces disparait, la personne ne le saura pas. */
  function demanderRetrait(espace: Tenant, membre: Membre) {
    const qui = libelleMembre(membre).principal;
    confirmer({
      titre: `Retirer ${qui} de l’espace « ${espace.name} » ?`,
      description:
        "Cette personne perdra l’accès à cet espace et à son administration. Elle garde les autres espaces où elle est nommée, et vous gardez le vôtre partout.",
      libelleConfirmer: "Retirer",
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
        espace.status === "active" ? <Badge ton="vert">Actif</Badge> : <Badge ton="orange">Clôturé · archivé</Badge>
      ),
    },
    {
      cle: "gestion",
      titre: "Gestion",
      rendu: (espace) => (
        <button
          className="text-button"
          type="button"
          aria-pressed={espace.id === espaceActifId}
          onClick={() => {
            setEspaceSelectionne(espace.id);
            setRechercheMembres("");
            setPageMembres(1);
          }}>
          {espace.id === espaceActifId ? "Sélectionné" : "Gérer"}
        </button>
      ),
    },
  ];

  return (
    <section className="console-page">
      <EnTeteConsole
        surtitre="Console · Accès clients"
        titre="Accès clients"
        compteur={nombre(pagination.total)}
        description={
          <>
            Vous ({adminEmail}) restez administrateur de tous les espaces, quoi que vous
            retiriez d’ici. Les personnes nommées ici n’accèdent qu’à l’espace indiqué :
            « Administrateur » donne accès à son administration, « Client » donne un accès client.
          </>
        }
      />
      <GrilleKpi>
        <KpiConsole icone="espaces" ton="bleu" libelle="Espaces affichés" valeur={nombre(espaces.length)} note={`sur ${nombre(pagination.total)} au total`} />
        <KpiConsole
          icone="users"
          ton="vert"
          libelle="Espace sélectionné"
          valeur={espaceActif ? nombre(paginationMembres?.total ?? 0) : "—"}
          note={espaceActif ? `${espaceActif.name} · membre(s)` : "aucun espace sélectionné"}
        />
        <KpiConsole
          icone="securite"
          ton={espaceActif?.status === "active" ? "vert" : "orange"}
          libelle="État de l’espace"
          valeur={espaceActif ? (espaceActif.status === "active" ? "Actif" : "Clôturé") : "—"}
          note="les nominations ne rouvrent pas un espace suspendu"
        />
        <KpiConsole icone="check" ton="neutre" libelle="Droit proposé" valeur="2" note="Administrateur ou Client" />
      </GrilleKpi>
      <p className="notice">
        Le lien de connexion est envoyé automatiquement après la nomination. Le client doit
        avoir une adresse de site HTTPS enregistrée pour recevoir son lien. Si l’envoi échoue,
        l’accès reste attribué et un avertissement vous indique comment réessayer.
      </p>

      <div className="master-detail">
        <PanneauConsole
          titre="Espaces affichés"
          description="Choisissez un espace pour consulter ses membres et gérer ses accès. Un seul registre est affiché à la fois, même lorsque la liste des boutiques grandit. Le total exact n’est demandé que pour l’espace sélectionné ; le tableau n’affiche pas de comptes partiels.">

          {chargement ? (
            <Squelette lignes={6} colonnes={4} />
          ) : (
            <TableauDonnees colonnes={colonnes} lignes={espaces} cleLigne={(espace) => espace.id} resume="espaces">
              <EtatVide
                titre={filtres.saisie || filtres.etat ? "Aucun espace ne correspond à cette recherche." : "Aucun espace client."}>
                {filtres.saisie || filtres.etat ? (
                  <button className="text-button" type="button" onClick={() => onFiltres({ saisie: "", etat: "" })}>
                    Effacer la recherche et le filtre
                  </button>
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
                    ? `${nombre(paginationMembres.total)} membre(s)`
                    : chargementMembres
                      ? "Comptage des membres…"
                      : "Total des membres indisponible"}
                </p>
              </div>
              <label className={styles.selecteurEspace}>
                Espace à gérer
                <select
                  value={espaceActif.id}
                  onChange={(evenement) => {
                    setEspaceSelectionne(evenement.target.value);
                    setRechercheMembres("");
                    setPageMembres(1);
                  }}>
                  {espaces.map((espace) => (
                    <option key={espace.id} value={espace.id}>
                      {espace.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {espaceActif.status !== "active" && (
              <p className="notice warning">
                Cet espace est suspendu : son administration est coupée, et une nomination n’y
                redonnera pas l’accès.
              </p>
            )}

            {(paginationMembres?.total ?? 0) > 5 && (
              <label className={`stack ${styles.rechercheMembres}`}>
                Rechercher dans cette page de membres
                <input
                  type="search"
                  value={rechercheMembres}
                  onChange={(evenement) => setRechercheMembres(evenement.target.value)}
                  placeholder="E-mail ou droit"
                />
              </label>
            )}

            {paginationMembres && paginationMembres.total > 0 ? (
              <button
                className="ui-bouton-fantome"
                type="button"
                disabled={!membresFiltres.length || chargementMembres || Boolean(messageErreurMembres)}
                onClick={exporterMembres}>
                Exporter les membres affichés en CSV ({membresFiltres.length})
              </button>
            ) : null}

            {chargementMembres ? (
              <Squelette lignes={4} />
            ) : messageErreurMembres ? (
              <div className="notice warning" role="alert">
                <p>{messageErreurMembres}</p>
                <button
                  className="text-button"
                  type="button"
                  onClick={() => setActualisationMembres((valeur) => valeur + 1)}>
                  Réessayer
                </button>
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
                    <div key={membre.user_id} className={styles.carteMembre}>
                      <div className={styles.carteMembreTexte}>
                        <strong>{identite.principal}</strong>{" "}
                        <Badge ton={identite.ton}>{droitMembre(membre)}</Badge>
                        {precision ? <small>{precision}</small> : null}
                        <small>Depuis le {displayDate(membre.joined_at)}</small>
                        {identite.detail ? <small className="muted">{identite.detail}</small> : null}
                        <SelecteurSuivi
                          id={`${membre.tenant_id}:${membre.user_id}`}
                          libelle={`la nomination de ${identite.principal}`}
                        />
                      </div>
                      <button
                        className="text-button danger"
                        type="button"
                        disabled={busy}
                        onClick={() => demanderRetrait(espaceActif, membre)}>
                        Retirer
                      </button>
                    </div>
                  );
                })}
                {membresFiltres.length === 0 && <p className="muted">Aucun membre ne correspond.</p>}
              </div>
              </SuiviDossiers>
            ) : (
              <p className="muted">
                {paginationMembres?.total === 0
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

            <form
              className={`stack ${styles.pileEtroite}`}
              onSubmit={(evenement) => {
                evenement.preventDefault();
                const adresse = (saisies[espaceActif.id] ?? "").trim();
                if (!adresse) return;
                void onNomme(espaceActif.id, adresse, droits[espaceActif.id] ?? "admin").then((reussi) => {
                  if (reussi) {
                    setSaisies((actuelles) => ({ ...actuelles, [espaceActif.id]: "" }));
                    setActualisationMembres((valeur) => valeur + 1);
                  }
                });
              }}>
              <label htmlFor={`email-${espaceActif.id}`}>Adresse e-mail de la personne à nommer</label>
              <input
                id={`email-${espaceActif.id}`}
                type="email"
                required
                maxLength={254}
                placeholder="prenom.nom@exemple.com"
                value={saisies[espaceActif.id] ?? ""}
                onChange={(evenement) =>
                  setSaisies((actuelles) => ({ ...actuelles, [espaceActif.id]: evenement.target.value }))
                }
              />
              <label htmlFor={`role-${espaceActif.id}`}>Droit</label>
              <select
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
              <button type="submit" disabled={busy}>Nommer</button>
            </form>
          </PanneauConsole>
        ) : null}
      </div>
    </section>
  );
}