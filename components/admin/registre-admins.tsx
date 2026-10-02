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
import { useMemo, useState } from "react";

import styles from "../admin-dashboard.module.css";
import { displayDate, libelleMembre, nombre, precisionMembre } from "./affichage";
import { TAILLES_PAGE, type FiltresEspaces, type Membre, type Page, type Tenant } from "./contrat";
import type { DemandeConfirmation } from "./etats";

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
  membres,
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
  membres: Membre[];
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

  /**
   * Les membres, groupes par espace, UNE fois.
   *
   * Le code d'avant faisait `membres.filter(...)` a l'interieur de la boucle des
   * espaces : a dix mille espaces, cela voulait dire cent millions de comparaisons
   * a chaque rendu, dans le navigateur, avant meme d'afficher la premiere ligne.
   * Un `Map` se construit en un parcours.
   */
  const membresParEspace = useMemo(() => {
    const index = new Map<string, Membre[]>();
    for (const membre of membres) {
      const liste = index.get(membre.tenant_id);
      if (liste) liste.push(membre);
      else index.set(membre.tenant_id, [membre]);
    }
    return index;
  }, [membres]);

  const espaceActifId = espaces.find((espace) => espace.id === espaceSelectionne)?.id
    ?? espaces[0]?.id
    ?? null;
  const espaceActif = espaces.find((espace) => espace.id === espaceActifId) ?? null;
  const membresActifs = useMemo(
    () => espaceActif ? membresParEspace.get(espaceActif.id) ?? [] : [],
    [espaceActif, membresParEspace],
  );
  const membresFiltres = useMemo(() => {
    const terme = rechercheMembres.trim().toLowerCase();
    if (!terme) return membresActifs;
    return membresActifs.filter((membre) =>
      [membre.email, droitMembre(membre), libelleMembre(membre).principal]
        .some((valeur) => valeur?.toLowerCase().includes(terme)),
    );
  }, [membresActifs, rechercheMembres]);

  /** Retirer quelqu'un demande confirmation : l'acces disparait, la personne ne le saura pas. */
  function demanderRetrait(espace: Tenant, membre: Membre) {
    const qui = libelleMembre(membre).principal;
    confirmer({
      titre: `Retirer ${qui} de l’espace « ${espace.name} » ?`,
      description:
        "Cette personne perdra l’accès à cet espace et à son administration. Elle garde les autres espaces où elle est nommée, et vous gardez le vôtre partout.",
      libelleConfirmer: "Retirer",
      ton: "orange",
      action: () => onRetire(membre),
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
        espace.status === "active" ? <Badge ton="vert">Actif</Badge> : <Badge ton="orange">Suspendu</Badge>
      ),
    },
    {
      cle: "membres",
      titre: "Personnes nommées",
      rendu: (espace) => {
        const presents = membresParEspace.get(espace.id) ?? [];
        return <strong>{nombre(presents.length)}</strong>;
      },
      aligne: "droite",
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
          }}>
          {espace.id === espaceActifId ? "Sélectionné" : "Gérer"}
        </button>
      ),
    },
  ];

  return (
    <>
      <section className="panel">
        <h2>Qui peut administrer</h2>
        <p className="muted">
          Vous ({adminEmail}) restez administrateur de tous les espaces, quoi que vous retiriez d’ici. Les
          personnes nommées ici n’accèdent qu’à l’espace indiqué.
        </p>
        <p className="notice">
          Nommer quelqu’un qui n’a pas encore de compte en crée un. La personne devra ouvrir un lien de
          connexion une première fois pour l’activer.
        </p>
      </section>

      <section className="panel">
        <h2>Espaces affichés</h2>
        <p className="muted">
          Choisissez un espace pour consulter ses membres et gérer ses accès. Un seul registre est
          affiché à la fois, même lorsque la liste des boutiques grandit.
        </p>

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
      </section>

      {espaceActif ? (
        <section className="panel">
          <div className={styles.enteteEspace}>
            <div>
              <h2>{espaceActif.name}</h2>
              <p className="muted">
                {espaceActif.slug} · {nombre(membresActifs.length)} membre(s)
              </p>
            </div>
            <label className={styles.selecteurEspace}>
              Espace à gérer
              <select
                value={espaceActif.id}
                onChange={(evenement) => {
                  setEspaceSelectionne(evenement.target.value);
                  setRechercheMembres("");
                }}>
                {espaces.map((espace) => (
                  <option key={espace.id} value={espace.id}>
                    {espace.name} · {nombre(membresParEspace.get(espace.id)?.length ?? 0)}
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

          {membresActifs.length > 5 && (
            <label className={`stack ${styles.rechercheMembres}`}>
              Rechercher dans les membres
              <input
                type="search"
                value={rechercheMembres}
                onChange={(evenement) => setRechercheMembres(evenement.target.value)}
                placeholder="E-mail ou droit"
              />
            </label>
          )}

          {membresActifs.length ? (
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
          ) : (
            <p className="muted">Personne pour l’instant. L’administrateur MGS reste seul à y accéder.</p>
          )}

          <form
            className={`stack ${styles.pileEtroite}`}
            onSubmit={(evenement) => {
              evenement.preventDefault();
              const adresse = (saisies[espaceActif.id] ?? "").trim();
              if (!adresse) return;
              void onNomme(espaceActif.id, adresse, droits[espaceActif.id] ?? "admin").then((reussi) => {
                if (reussi) setSaisies((actuelles) => ({ ...actuelles, [espaceActif.id]: "" }));
              });
            }}>
            <label htmlFor={`email-${espaceActif.id}`}>Nommer quelqu’un dans cet espace</label>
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
        </section>
      ) : null}
    </>
  );
}