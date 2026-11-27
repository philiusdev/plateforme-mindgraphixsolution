/**
 * La liste des espaces clients : une seule implementation pour quatre onglets.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER
 * ---------------------------------------------------------------------------
 * Les espaces sont filtres, pagines et bordes dans quatre onglets — sites,
 * boutiques, administrateurs, facturation — parce que c'est la meme ressource :
 * la chercher une fois sert a tous, et la facturation comme le registre des
 * administrateurs se bornent a ce qui est affiche. Le code d'avant recopiait le
 * meme bloc de filtres et le meme `ListePaginee` quatre fois, avec deux suffixes
 * differents : une correction d'etat vide ou de borne de page devait etre
 * ecrite quatre fois, et l'a ete trois fois puis une de moins.
 *
 * Deux exports, pas un : `BarreEspaces` seule pour l'onglet « Boutiques », dont
 * le contenu n'est pas une liste d'espaces mais des cartes de boutique. Lui
 * imposer la liste entiere l'aurait oblige a dupliquer sa barre.
 */

import { Bouton, ChampRecherche, EtatVide, Pagination, TableauDonnees, type ColonneTableau } from "@/components/ui";

import { BarreFiltres, classesConsole } from "./console-ui";
import { displayDate, etatEspaceBadge } from "./affichage";
import {
  bornerRecherche,
  ETATS_ESPACE,
  prochainTri,
  TAILLES_PAGE,
  type FiltresEspaces,
  type Page,
  type Tenant,
} from "./contrat";
import type { DemandeConfirmation } from "./etats";
import { SelecteurSuivi, SuiviDossiers } from "./suivi-dossiers";

/** Suffixe d'un espace dans un onglet donne : il rend les champs uniques. */
export type SuffixeEspaces = "sites" | "commerce" | "admins" | "facturation";

export type PropsBarreEspaces = {
  suffixe: SuffixeEspaces;
  filtres: FiltresEspaces;
  onFiltres: (patch: Partial<FiltresEspaces>) => void;
  placeholder?: string;
};

/**
 * Recherche et filtre d'etat d'une liste d'espaces.
 *
 * La recherche et le filtre d'etat sont de vrais controles de formulaire : ils
 * portent chacun un libelle, donc ils existent pour un lecteur d'ecran, et pas
 * seulement pour la vue. Le conteneur porte en plus `data-champ-recherche` : c'est
 * lui que le raccourci « / » vise (voir `clavier.ts`), et il est donc nomme une
 * fois ici plutot qu'a chaque fois dans les panneaux.
 */
export function BarreEspaces({ suffixe, filtres, onFiltres, placeholder }: PropsBarreEspaces) {
  return (
    <BarreFiltres>
      <div style={{ flex: "1 1 var(--ui-card-min-width)", minWidth: 0 }} data-champ-recherche={`espaces-${suffixe}`}>
        <ChampRecherche
          valeur={filtres.saisie}
          onChange={(valeur) => onFiltres({ saisie: bornerRecherche(valeur) })}
          libelle="Rechercher un espace"
          placeholder={placeholder}
        />
      </div>
      <div className={classesConsole.groupeFiltre}>
        <label className={classesConsole.groupeLabel} htmlFor={`etat-espaces-${suffixe}`}>État</label>
        <select
          id={`etat-espaces-${suffixe}`}
          value={filtres.etat}
          onChange={(evenement) => onFiltres({ etat: evenement.target.value })}>
          {ETATS_ESPACE.map((option) => (
            <option key={option.valeur} value={option.valeur}>{option.libelle}</option>
          ))}
        </select>
      </div>
    </BarreFiltres>
  );
}

/**
 * Suspendre un espace coupe les acces, sans supprimer ses donnees.
 *
 * Elle n'avait aucune confirmation, alors que supprimer une annonce en avait une.
 * La boite nomme l'espace — un espace sans son nom dans la question est une
 * question a laquelle on repond « oui » par reflexe.
 *
 * Reactiver rend aussi les URL publiques accessibles : l’administrateur doit
 * confirmer explicitement le retour des protections Vercel enregistrées.
 */
function suspendre(
  espace: Tenant,
  onStatut: (espace: Tenant, statut: string) => void | Promise<unknown>,
): DemandeConfirmation {
  return {
    titre: `Suspendre l’espace « ${espace.name} » ?`,
    description:
      "Les API de la plateforme seront refusées et les URL publiques de tous ses sites seront protégées par Vercel. La suspension sera refusée si un site public n’a pas de projet ou d’identifiants Vercel gérables. Les données, factures et projets restent conservés ; l’abonnement et la facturation continuent.",
    libelleConfirmer: "Suspendre l’espace",
    ton: "orange",
    action: () => onStatut(espace, "suspended"),
  };
}

function reactiver(
  espace: Tenant,
  onStatut: (espace: Tenant, statut: string) => void | Promise<unknown>,
): DemandeConfirmation {
  return {
    titre: `Réactiver l’espace « ${espace.name} » ?`,
    description:
      "Les API seront réouvertes et les protections Vercel d’origine restaurées. Les sites déjà archivés resteront protégés. Pour une ancienne suspension, sécurisez d’abord les liens publics. La réactivation sera refusée si les identifiants ou l’état Vercel ne peuvent pas être vérifiés.",
    libelleConfirmer: "Réactiver l’espace",
    ton: "neutre",
    action: () => onStatut(espace, "active"),
  };
}

function securiserLiensPublics(
  espace: Tenant,
  onStatut: (espace: Tenant, statut: string) => void | Promise<unknown>,
): DemandeConfirmation {
  return {
    titre: `Vérifier les liens publics de « ${espace.name} » ?`,
    description:
      "L’espace restera suspendu. Tous ses sites publics seront protégés par Vercel, en conservant leur politique d’origine pour une future réactivation. L’opération échouera si un site public n’a pas de projet ou d’identifiants Vercel gérables.",
    libelleConfirmer: "Sécuriser les liens publics",
    ton: "orange",
    action: () => onStatut(espace, "suspended"),
  };
}

export type PropsListeEspaces = {
  suffixe: SuffixeEspaces;
  filtres: FiltresEspaces;
  onFiltres: (patch: Partial<FiltresEspaces>) => void;
  pagination: Page;
  lignes: Tenant[];
  busy: boolean;
  peutGerer?: boolean;
  onStatut: (espace: Tenant, statut: string) => void | Promise<unknown>;
  confirmer: (demande: DemandeConfirmation) => void;
};

/**
 * La liste des espaces, avec ses colonnes triables.
 *
 * Le tri porte sur ce que la ligne affiche : le nom et la date de creation. La
 * colonne « Etat » n'est pas triable, alors que le serveur l'accepterait — son
 * contenu est un mot, pas la valeur de la colonne, et trier un mot redonne un
 * ordre different de celui de la base.
 */
export function ListeEspaces({
  suffixe,
  filtres,
  onFiltres,
  pagination,
  lignes,
  busy,
  peutGerer = false,
  onStatut,
  confirmer,
}: PropsListeEspaces) {
  const filtre = filtres.saisie || filtres.etat;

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
      triable: true,
      triActif: filtres.tri === "name",
      sensTri: filtres.sens,
      onTri: () => onFiltres(prochainTri(filtres.tri, filtres.sens, "name", "name")),
    },
    {
      cle: "cree",
      titre: "Créé le",
      rendu: (espace) => displayDate(espace.created_at),
      triable: true,
      triActif: filtres.tri === "created_at",
      sensTri: filtres.sens,
      onTri: () => onFiltres(prochainTri(filtres.tri, filtres.sens, "created_at", "name")),
    },
    {
      cle: "etat",
      titre: "État",
      rendu: (espace) => (
        <>
          {etatEspaceBadge(espace.status)}
          <SelecteurSuivi id={espace.id} libelle={`l’espace ${espace.name}`} lectureSeule={!peutGerer} />
        </>
      ),
    },
    {
      cle: "action",
      titre: "",
      rendu: (espace) => (
        peutGerer ? (
          <div style={{ display: "inline-flex", alignItems: "center", gap: "var(--ui-space-3)" }}>
            {espace.status === "active" ? (
              <Bouton variante="text" desactive={busy} onClick={() => confirmer(suspendre(espace, onStatut))}>
                Suspendre
              </Bouton>
            ) : (
              <>
                <Bouton variante="text" desactive={busy} onClick={() => confirmer(securiserLiensPublics(espace, onStatut))}>
                  Sécuriser les liens
                </Bouton>
                <Bouton variante="text" desactive={busy} onClick={() => confirmer(reactiver(espace, onStatut))}>
                  Réactiver
                </Bouton>
              </>
            )}
          </div>
        ) : (
          <span className="muted" aria-label="Aucune action disponible">—</span>
        )
      ),
    },
  ];

  return (
    <SuiviDossiers type="tenant" ids={lignes.map((espace) => espace.id)}>
    <>
      <BarreEspaces suffixe={suffixe} filtres={filtres} onFiltres={onFiltres} />

      <TableauDonnees
        colonnes={colonnes}
        lignes={lignes}
        cleLigne={(espace) => espace.id}
        resume="espaces affichés">
        <EtatVide
          titre={filtre ? "Aucun espace ne correspond à cette recherche." : "Aucun espace client."}
          description={filtre ? "Le nom, l’identifiant ou l’état filtrent la liste côté serveur." : undefined}>
          {filtre ? (
            <button className="text-button" type="button" onClick={() => onFiltres({ saisie: "", etat: "" })}>
              Effacer la recherche et le filtre
            </button>
          ) : null}
        </EtatVide>
      </TableauDonnees>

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
    </>
    </SuiviDossiers>
  );
}
