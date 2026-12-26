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

import { useState } from "react";

import { Badge, Bouton, ChampRecherche, EtatVide, Pagination, SelecteurModeAffichage, TableauDonnees, type ColonneTableau, type ModeAffichage } from "@/components/ui";
import {
  estEspaceAgence,
  libelleDateCreationEspace,
  libellePrefixeResponsable,
  libelleRoleEspace,
  libelleStatutSiteLie,
  TITRE_DATE_CREATION_ESPACE,
  TITRE_STATUT_SITE_LIE,
  TITRE_SUIVI_INTERNE_DOSSIER,
} from "@/lib/espaces-libelles";
import { urlHttpExterne } from "@/lib/http-url";
import { ResumeFacturationBadge } from "./facturation-ligne";

import { BarreFiltres, classesConsole } from "./console-ui";
import { nonRenseigneAccorde } from "./console-pro";
import { compter, displayDate, espaceEstActif, etatEspaceBadge } from "./affichage";
import {
  bornerRecherche,
  ETATS_ESPACE,
  prochainTri,
  TAILLES_PAGE,
  type FiltresEspaces,
  type Page,
  type ResponsableEspace,
  type SiteEspace,
  type Tenant,
} from "./contrat";
import type { DemandeConfirmation } from "./etats";
import type { CibleFicheClient } from "./fiche-client";
import { adressePubliqueInvalide } from "./liaison-site";
import { LIBELLE_COMMENTAIRE_SUSPENSION, LIBELLE_MOTIF_SUSPENSION, MOTIFS_SUSPENSION } from "./suspension";
import { SelecteurSuivi, SuiviDossiers } from "./suivi-dossiers";
import { libelleTypeSite } from "./type-site";

/** Suffixe d'un espace dans un onglet donne : il rend les champs uniques. */
export type SuffixeEspaces = "sites" | "commerce" | "admins" | "facturation";

export type PropsBarreEspaces = {
  suffixe: SuffixeEspaces;
  filtres: FiltresEspaces;
  onFiltres: (patch: Partial<FiltresEspaces>) => void;
  placeholder?: string;
  libelleVisible?: string;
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
export function BarreEspaces({ suffixe, filtres, onFiltres, placeholder, libelleVisible }: PropsBarreEspaces) {
  return (
    <BarreFiltres>
      <div style={{ flex: "1 1 var(--ui-card-min-width)", minWidth: 0, display: "grid", gap: "var(--espace-2)", alignContent: "start" }} data-champ-recherche={`espaces-${suffixe}`}>
        {libelleVisible ? <span className={classesConsole.groupeLabel}>{libelleVisible}</span> : null}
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
  onStatut: (espace: Tenant, statut: string, motif?: string, commentaire?: string) => void | Promise<unknown>,
): DemandeConfirmation {
  return {
    titre: `Suspendre l’espace « ${espace.name} » ?`,
    description:
      "Les API de la plateforme seront refusées et les URL publiques de tous ses sites seront protégées par Vercel. La suspension sera refusée si un site public n’a pas de projet ou d’identifiants Vercel gérables. Les données, factures et projets restent conservés ; l’abonnement et la facturation continuent.",
    libelleConfirmer: "Suspendre l’espace",
    ton: "orange",
    // Motif ferme obligatoire, grave dans le journal : meme patron que
    // l'archivage d'un site. La fraicheur de session reste exigee cote
    // serveur pour cette action destructive.
    selectMotif: {
      libelle: LIBELLE_MOTIF_SUSPENSION,
      libelleCommentaire: LIBELLE_COMMENTAIRE_SUSPENSION,
      options: [...MOTIFS_SUSPENSION],
    },
    action: (_options, motif, commentaire) => onStatut(espace, "suspended", motif, commentaire),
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
    titre: `Sécuriser les liens publics de « ${espace.name} » ?`,
    description:
      "L’espace restera suspendu. Tous ses sites publics seront protégés par Vercel, en conservant leur politique d’origine pour une future réactivation. L’opération échouera si un site public n’a pas de projet ou d’identifiants Vercel gérables.",
    libelleConfirmer: "Sécuriser les liens publics",
    ton: "orange",
    action: () => onStatut(espace, "suspended"),
  };
}

/**
 * Le droit du responsable, nomme comme dans la fiche client et le registre.
 *
 * Les roles reels de mgs-vps sont `proprietaire`/`admin`/`membre` ; les anciens
 * codes `owner`/`customer` restent lus par compatibilite, comme ailleurs. Un
 * role inconnu se montre tel quel plutot que masque.
 */
function libelleRoleResponsable(role: string | null | undefined): string {
  // Une seule map de role (`espaces-libelles`) : `membre` rend « Membre »,
  // jamais « Client », qui designe la personne responsable elle-meme.
  const partage = libelleRoleEspace(role);
  if (partage) return partage;
  const texte = typeof role === "string" ? role.trim() : "";
  return texte || "Non renseigné";
}

/**
 * Le nom affiche du responsable : son nom quand il existe, sinon son adresse.
 *
 * Jamais l'inverse, et jamais un nom fabrique a partir de l'adresse : un
 * `nom` absent affiche l'`email` tel quel, et un responsable sans ni nom ni
 * adresse est « Non renseigne », pas une ligne vide.
 */
function nomResponsable(responsable: ResponsableEspace): string {
  const nom = typeof responsable.nom === "string" ? responsable.nom.trim() : "";
  if (nom) return nom;
  const adresse = typeof responsable.email === "string" ? responsable.email.trim() : "";
  return adresse || "Non renseigné";
}

/**
 * Le lien cliquable d'un site lie, ou `null` quand l'adresse doit rester du
 * texte : meme garde que la fiche site — une adresse fictive (`.invalid`,
 * illisible, non HTTPS reelle) s'affiche telle quelle, jamais en lien.
 */
function lienSiteExterne(url: string | null | undefined): string | null {
  if (adressePubliqueInvalide(url)) return null;
  return urlHttpExterne(url);
}

/** La liaison GitHub ou Vercel d'un site lie, en deux mots et deux tons. */
function badgeLiaison(service: "GitHub" | "Vercel", valeur: string | null | undefined) {
  const lie = typeof valeur === "string" && valeur.trim() !== "";
  return lie ? <Badge ton="vert">{service} lié</Badge> : <Badge>{service} non lié</Badge>;
}

/**
 * Un site lie, avec ses vrais liens et infos : nom, adresse cliquable
 * seulement si reelle, statut et type quand ils se lisent, liaisons nommees.
 */
function ligneSiteLie(site: SiteEspace) {
  const nom = (typeof site.name === "string" && site.name.trim()) || (typeof site.slug === "string" && site.slug.trim()) || "Non renseigné";
  const lien = lienSiteExterne(site.url);
  const adresse = typeof site.url === "string" && site.url.trim() ? site.url.trim() : null;
  const statut = libelleStatutSiteLie(site.status);
  const type = typeof site.type === "string" && site.type.trim() ? site.type.trim() : null;
  return (
    <div key={site.id} style={{ marginBottom: "var(--ui-space-3)" }}>
      <strong>{nom}</strong>
      {site.slug && site.slug !== nom ? <small>{site.slug}</small> : null}
      <small>
        {lien ? (
          <a href={lien} target="_blank" rel="noreferrer noopener">
            {adresse}
          </a>
        ) : adresse ?? "Non renseigné"}
      </small>
      <span style={{ display: "inline-flex", flexWrap: "wrap", gap: "var(--ui-space-2)" }}>
        {statut ? (
          <span title={TITRE_STATUT_SITE_LIE}>
            <Badge>{statut}</Badge>
          </span>
        ) : null}
        {type ? <Badge ton="bleu">{libelleTypeSite(type)}</Badge> : null}
        {badgeLiaison("GitHub", site.github_repository)}
        {badgeLiaison("Vercel", site.vercel_project_id)}
      </span>
    </div>
  );
}

export type PropsListeEspaces = {
  suffixe: SuffixeEspaces;
  filtres: FiltresEspaces;
  onFiltres: (patch: Partial<FiltresEspaces>) => void;
  pagination: Page;
  lignes: Tenant[];
  busy: boolean;
  peutGerer?: boolean;
  onStatut: (espace: Tenant, statut: string, motif?: string, commentaire?: string) => void | Promise<unknown>;
  confirmer: (demande: DemandeConfirmation) => void;
  /**
   * Ouvre la fiche du responsable rattache a un espace.
   *
   * Le panneau qui monte la liste fournit l'action, comme le registre et
   * l'onglet Clients fournissent la leur : la fiche unique (`FicheClient`)
   * vit dans le panneau, jamais recopiee dans la liste. Absente, aucun bouton
   * « Fiche du responsable » ne s'affiche.
   */
  onVoirFicheResponsable?: (cible: CibleFicheClient) => void;
};

/**
 * La liste des espaces, avec ses colonnes triables.
 *
 * Le tri porte sur ce que la ligne affiche : le nom et la date de creation. La
 * colonne « Etat » n'est pas triable, alors que le serveur l'accepterait — son
 * contenu est un mot, pas la valeur de la colonne, et trier un mot redonne un
 * ordre different de celui de la base.
 *
 * La famille de l'espace vient des champs additifs du contrat enrichi
 * (`responsable`, `membres_total`, `sites`) : presents, ils nomment le
 * responsable rattache, le nombre de membres et les sites directement lies ;
 * absents (ancien backend), chaque cellule dit « Non renseigne » et la vue
 * reste fonctionnelle. `responsable: null` est un fait — aucun responsable
 * rattache — distinct d'une absence de lecture.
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
  onVoirFicheResponsable,
}: PropsListeEspaces) {
  const [modeAffichage, setModeAffichage] = useState<ModeAffichage>("liste");
  const filtre = filtres.saisie || filtres.etat;

  const colonnes: ColonneTableau<Tenant>[] = [
    {
      cle: "espace",
      titre: "Espace",
      rendu: (espace) => {
        const responsable = espace.responsable;
        const libelleResponsable = responsable ? nomResponsable(responsable) : null;
        return (
          <>
            <strong>{espace.name}</strong>
            {estEspaceAgence(espace.slug) ? <Badge ton="bleu">Agence &amp; démos</Badge> : null}
            <small>{espace.slug}</small>
            {responsable === undefined ? (
              <small>Responsable : Non renseigné</small>
            ) : responsable === null ? (
              <small>Aucun responsable rattaché</small>
            ) : (
              <>
                <small>
                  {libellePrefixeResponsable(responsable.role)} : {libelleResponsable} · {libelleRoleResponsable(responsable.role)}
                </small>
                {onVoirFicheResponsable && responsable.user_id ? (
                  <Bouton
                    variante="text"
                    type="button"
                    aria-label={`Voir la fiche du responsable de ${espace.name}`}
                    onClick={() =>
                      onVoirFicheResponsable({ userId: responsable.user_id, libelle: libelleResponsable ?? undefined })
                    }>
                    Fiche du responsable
                  </Bouton>
                ) : null}
              </>
            )}
          </>
        );
      },
      triable: true,
      triActif: filtres.tri === "name",
      sensTri: filtres.sens,
      onTri: () => onFiltres(prochainTri(filtres.tri, filtres.sens, "name", "name")),
    },
    {
      cle: "membres",
      titre: "Membres",
      rendu: (espace) =>
        typeof espace.membres_total === "number" && Number.isFinite(espace.membres_total)
          ? compter(espace.membres_total, "membre", "membres")
          : nonRenseigneAccorde("Membres"),
    },
    {
      cle: "sites",
      titre: "Sites liés",
      rendu: (espace) => {
        if (espace.sites === undefined) return nonRenseigneAccorde("Sites");
        if (!espace.sites.length) return "Aucun site";
        return <>{espace.sites.map((site) => ligneSiteLie(site))}</>;
      },
    },
    {
      cle: "cree",
      titre: "Créé le",
      rendu: (espace) => (
        <span title={TITRE_DATE_CREATION_ESPACE}>
          {libelleDateCreationEspace(displayDate(espace.created_at))}
        </span>
      ),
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
          <SelecteurSuivi id={espace.id} libelle={`l’espace ${espace.name}`} lectureSeule={!peutGerer} aide={TITRE_SUIVI_INTERNE_DOSSIER} />
        </>
      ),
    },
    {
      cle: "facturation",
      titre: "Facturation",
      rendu: (espace) => <ResumeFacturationBadge resume={espace.billing} afficherAbsent />,
    },
    {
      cle: "action",
      titre: "",
      rendu: (espace) => (
        peutGerer ? (
          <div style={{ display: "inline-flex", alignItems: "center", gap: "var(--ui-space-3)" }}>
            {espaceEstActif(espace.status) ? (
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
      <SelecteurModeAffichage value={modeAffichage} onChange={setModeAffichage} />

      <div className="tableau-espaces-cartes">
      <TableauDonnees
        colonnes={colonnes}
        lignes={lignes}
        cleLigne={(espace) => espace.id}
        resume="espaces affichés"
        modeAffichage={modeAffichage}
        carteMobile={{
          titre: (espace) => espace.name,
          colonnes: ["espace", "membres", "sites", "cree", "etat", "facturation", "action"],
        }}>
        <EtatVide
          titre={filtre ? "Aucun espace ne correspond à cette recherche." : "Aucun espace client."}
          description={filtre ? "Le nom, l’identifiant ou l’état filtrent la liste côté serveur." : undefined}>
          {filtre ? (
            <Bouton variante="text" type="button" onClick={() => onFiltres({ saisie: "", etat: "" })}>
              Effacer la recherche et le filtre
            </Bouton>
          ) : null}
        </EtatVide>
      </TableauDonnees>
      </div>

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
