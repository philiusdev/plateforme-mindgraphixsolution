/**
 * Le jeu d'onglets de la console.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER
 * ---------------------------------------------------------------------------
 * La navigation et les panneaux formaient un seul contrat ARIA — `onglet-*`
 * Annonce par `aria-labelledby`, `panneau-*` Annonce par `aria-controls`, un
 * seul point de tabulation, navigation aux fleches — mais ils etaient ecrits a
 * dix metres l'un de l'autre, dans le meme composant. Le commentaire qui
 * expliquait pourquoi un panneau doit avoir un point de tabulation etait
 * recopie six fois, a l'identique, et le recopier une septieme fois etait le
 * signe que la regle n'etait pas la ou elle devait etre.
 *
 * Les deux pieces sont donc ici, et l'ecran ne garde que le choix de l'onglet
 * courant.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";

import { roleAutorisePermission } from "@/lib/permissions-administration";
import type { NiveauAdministration } from "@/lib/niveaux-administration";

import { compter } from "./affichage";
import { lireAgregatsDevis, lireCompteurMessagesEnAttente, PERMISSION_PAR_ONGLET, TABS, famillesVisibles, type EtatFacturation, type Mesures, type Tab } from "./contrat";
import { hintRaccourciOnglet } from "./clavier";
import { OngletErrorBoundary } from "./onglet-error-boundary";
import styles from "../admin-dashboard.module.css";

// Re-export types for consumers
export type { Tab, EtatFacturation, Mesures };
export { TABS };

function IconeOnglet({ id }: { id: Tab }) {
  const contenu = (() => {
    switch (id) {
      case "home":
        return <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>;
      case "guide":
        return <><circle cx="12" cy="12" r="9" /><path d="M9.6 9a2.5 2.5 0 1 1 4.5 1.5c-1.3 1.4-2.1 1.5-2.1 3.5M12 17.5h.01" /></>;
      case "sites":
        return <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" /></>;
      case "realisations":
        return <><path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1L3.2 9.4l6.1-.9L12 3z" /></>;
      case "clients":
        return <><circle cx="12" cy="8" r="4" /><path d="M4 21v-1.5a8 8 0 0 1 16 0V21" /></>;
      case "development":
        return <><path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 4l-4 16" /></>;
      case "commerce":
        return <><path d="M5 8h14l-1 12H6L5 8z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></>;
      case "admins":
        return <><path d="M16 20v-1.5a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4V20" /><circle cx="9" cy="7" r="4" /><path d="M22 20v-1.5a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>;
      case "support":
        return <><path d="M20 15a3 3 0 0 1-3 3H8l-4 3V6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v9z" /><path d="M8 9h8M8 13h5" /></>;
      case "billing":
        return <><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20M6 15h3" /></>;
      case "agency":
        return <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18" /></>;
      case "vitrine":
        return <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M9 9v11" /></>;
      case "announcements":
        return <><path d="m3 11 18-5v12L3 14v-3z" /><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" /></>;
      case "client_activity":
        return <><path d="M3 12h4l3-8 4 16 3-8h4" /></>;
      case "journal":
        return <><path d="M4 6h16M4 12h16M4 18h10" /></>;
      case "security":
        return <><circle cx="8" cy="15" r="4" /><path d="m10.8 12.2 8.2-8.2M17 4l3 3M15 6l3 3" /></>;
      case "registre":
        return <><path d="M12 3 4 6v6c0 5 3.4 8 8 9 4.6-1 8-4 8-9V6l-8-3z" /><path d="m9 12 2 2 4-4" /></>;
      default:
        return <circle cx="12" cy="12" r="8" />;
    }
  })();

  return (
    <svg className={styles.iconeOnglet} aria-hidden="true" viewBox="0 0 24 24" focusable="false">
      {contenu}
    </svg>
  );
}

/**
 * Les onglets reellement affichables.
 *
 * Deux filtres, dans cet ordre : ce que le role permet de voir, puis ce que la
 * base permet d'afficher.
 *
 * Le role d'abord parce qu'un onglet interdit se lirait comme une panne. Le
 * registre des comptes de la plateforme exige `superadmin`, et un compte
 * `lecture` qui le verrait cliquerait sur un panneau qui repond 403 : il
* comprendrait que la console est cassee, pas qu'il n'a pas le droit.
 * Les onglets suivent la matrice de permissions explicite par rôle, sans
 * supposer que les rôles spécialisés forment une hiérarchie.
 * Ce module n'a aucune dependance serveur, donc la console peut comparer deux
 * niveaux sans trainner `next/headers` dans son bundle.
 *
 * La facturation ensuite, pour la raison qu'elle donnait deja : la section a
 * repondu que les tables n'existent pas dans cette base, et un onglet qui
 * mraine a un panneau vide n'explique rien. Tant que la section n'a pas ete
 * lue, l'onglet reste visible : le cacher pendant la lecture ferait disparaitre
 * puis revenir un onglet sous le curseur, et l'operateur enverrait un message
 * sur un panneau qu'il n'a jamais ouvert.
 */
export function ongletsVisibles(facturation: EtatFacturation, role: NiveauAdministration) {
  const autorises = TABS.filter((item) => {
    // L'inbox unifiee « Messages » porte aussi les demandes d'agence : un
    // role qui a `agency.view` sans `support.view` (comptable) doit pouvoir
    // l'ouvrir. Le panneau filtre ensuite chaque canal par son droit propre,
    // donc aucun canal interdit ne devient visible par cette union.
    if (item.id === "support") {
      return roleAutorisePermission(role, "support.view") || roleAutorisePermission(role, "agency.view");
    }
    const permission = PERMISSION_PAR_ONGLET[item.id];
    return !permission || roleAutorisePermission(role, permission);
  });
  if (facturation === "absente") {
    return autorises.filter((item) => item.id !== "billing");
  }
  return autorises;
}

/** Ce qu'un onglet signale a cote de son nom : un nombre, un ton, une phrase. */
export type CompteurOnglet = { valeur: number; ton: "rouge" | "orange"; libelle: string };

/**
 * Les compteurs de la navigation, tires des mesures du bandeau.
 *
 * La vue d'ensemble disait deja « 1 site injoignable » et « 3 tickets
 * ouverts », mais depuis n'importe quel autre onglet rien n'indiquait ou se
 * trouvait le travail en attente : il fallait revenir a l'accueil pour le
 * savoir. Les mesures sont deja lues avec chaque relecture et deja filtrees par
 * role cote serveur (`filtrerMesuresParRole`) : une mesure interdite vaut
 * `null` et ne produit donc aucun compteur. Aucun appel supplementaire.
 *
 * Seuls les etats qui demandent un geste ont un compteur. Un total de sites ou
 * de clients serait un chiffre de plus a lire sans rien a faire.
 */
export function compteursOnglets(
  mesures: Mesures | null,
  facturesImpayeesTotal?: number | null,
  role?: NiveauAdministration,
): Partial<Record<Tab, CompteurOnglet>> {
  if (!mesures) return {};
  // Droits par canal, aussi sur le badge : une mesure que le role ne peut pas
  // ouvrir (canal cache dans l'inbox) ne doit jamais gonfler son compteur.
  // Le serveur filtre deja les mesures par role ; ceci est le garde-fou si
  // un champ arrive malgre tout.
  const mesuresDuRole: Mesures = role
    ? {
        ...mesures,
        open_tickets: roleAutorisePermission(role, "support.view") ? mesures.open_tickets : null,
        open_leads: roleAutorisePermission(role, "support.view") ? mesures.open_leads : null,
        agency_waiting_replies: roleAutorisePermission(role, "agency.view")
          ? mesures.agency_waiting_replies
          : null,
        quotes_envoye_count: roleAutorisePermission(role, "agency.view")
          ? mesures.quotes_envoye_count
          : null,
      }
    : mesures;
  const compteurs: Partial<Record<Tab, CompteurOnglet>> = {};
  const injoignables = mesures.unreachable_sites ?? 0;
  if (injoignables > 0) {
    compteurs.sites = {
      valeur: injoignables,
      ton: "rouge",
      libelle: compter(injoignables, "site injoignable", "sites injoignables"),
    };
  }
  // Meme source que l'accueil (`lireCompteurMessagesEnAttente`) : tickets,
  // devis vitrine ET demandes d'agence ou le client attend une reponse. Le
  // badge Messages ne peut donc plus etre a zero avec des messages agence en
  // attente. Champ absent = partie exclue, jamais un zero invente.
  const messagesEnAttente = lireCompteurMessagesEnAttente(mesuresDuRole);
  if (messagesEnAttente !== null && messagesEnAttente > 0) {
    compteurs.support = {
      valeur: messagesEnAttente,
      ton: "orange",
      libelle: compter(messagesEnAttente, "message client en attente", "messages clients en attente"),
    };
  }
  // Perimetre dit : ce sont les factures d'abonnement. Les factures de
  // prestation vivent dans le tiroir devis de « Devis et prestations », hors de ce
  // compteur — le libelle ne promet donc jamais « toutes les factures ».
  if (typeof facturesImpayeesTotal === "number" && Number.isFinite(facturesImpayeesTotal) && facturesImpayeesTotal > 0) {
    const total = Math.trunc(facturesImpayeesTotal);
    compteurs.billing = {
      valeur: total,
      ton: "orange",
      libelle: compter(total, "facture d’abonnement impayée", "factures d’abonnement impayées"),
    };
  }
  // Meme patron que ci-dessus : les devis envoyes en attente de reponse du client,
  // sur le seul onglet agence. Champ absent ou nul = aucun badge. Les factures
  // de prestation echues ne rejoignent pas ce compteur : leur ligne dediee
  // vit sur l'accueil, et le badge Argent garde son perimetre « factures
  // d'abonnement ».
  const devisEnvoyes = lireAgregatsDevis(mesuresDuRole).quotes_envoye_count;
  if (devisEnvoyes !== null && devisEnvoyes > 0) {
    compteurs.agency = {
      valeur: devisEnvoyes,
      ton: "orange",
      libelle: compter(devisEnvoyes, "devis envoyé", "devis envoyés"),
    };
  }
  return compteurs;
}

/**
 * La navigation aux fleches du jeu d'onglets, comme l'exige le motif ARIA.
 *
 * Les touches promises sont les quatre directions et `Origine`/`Fin`, plus
 * `Entree` et `Espace` pour l'activation. Les fleches font les trois choses
 * attendues : elles activent, elles deplacent le focus, et elles bouclent — la
 * derniere fleche ramene au premier onglet, ce qui evite d'etre bloque en fin
 * de liste.
 *
 * `preventDefault` est indispensable : sans lui, la fleche droite fait aussi
 * defiler la page, et la touche Espace fait defiler puis active — le comportement
 * par defaut d'un `<button>`, qui n'a de sens que pour un bouton isole.
 */
export function NavigationOnglets({
  onglet,
  facturation,
  role,
  compteurs = {},
  toutesLesSousEntrees = false,
  navigationRepliee = false,
  onChange,
}: {
  onglet: Tab;
  facturation: EtatFacturation;
  role: NiveauAdministration;
  compteurs?: Partial<Record<Tab, CompteurOnglet>>;
  // Feuille mobile ouverte : chaque famille deplie ses sous-entrees, au lieu
  // de la seule famille active — sinon une sous-entree d'une autre famille
  // n'est ouvrable qu'en deux temps, invisible depuis la feuille.
  toutesLesSousEntrees?: boolean;
  // Navigation laterale repliee (bureau) : le CSS masque les sous-entrees,
  // meme celles de la famille active rendues dans le DOM.
  navigationRepliee?: boolean;
  onChange: (onglet: Tab) => void;
}) {
  // Les boutons d'onglet, indexes par identifiant, pour la navigation aux
  // fleches. Une `Map` et non un tableau : un `useRef` qui recoit une fonction
  // de rappel est vide puis re-rempli a chaque rendu, et un tableau construit a
  // partir de `TABS` chaque fois donnerait un tableau neuf a chaque fois, donc
  // une dependance d'effet qui ne se stabilise jamais.
  const boutons = useRef(new Map<Tab, HTMLButtonElement>());
  // Barre basse mobile (<= 900 px) fermee : le CSS masque aussi les
  // sous-entrees rendues dans le DOM. Meme seuil que le module dashboard.
  const [barreMobile, setBarreMobile] = useState(false);
  useEffect(() => {
    const fenetreMobile = window.matchMedia("(max-width: 900px)");
    const maj = () => setBarreMobile(fenetreMobile.matches);
    maj();
    fenetreMobile.addEventListener("change", maj);
    return () => fenetreMobile.removeEventListener("change", maj);
  }, []);

  useEffect(() => {
    // `center` en ligne : avec `nearest`, l'onglet actif de la barre basse
    // arrivait colle au bord droit et coupe. Centre puis cale par l'accroche
    // de la barre, il reste entier.
    boutons.current.get(onglet)?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [onglet]);

  const visibles = ongletsVisibles(facturation, role);
  const parId = new Map(visibles.map((item) => [item.id, item]));
  const familles = famillesVisibles(visibles);
  const familleActive = (famille: { membres: Tab[] }) => famille.membres.includes(onglet);
  // Les boutons reellement rendus : les sept entrees, puis les sous-entrees de
  // la famille ouverte juste apres la sienne. La navigation aux fleches suit
  // cet ordre affiche, jamais la liste complete des onglets declares.
  const affiches: Tab[] = familles.flatMap((famille) => [
    famille.defaut,
    ...(toutesLesSousEntrees || familleActive(famille) ? famille.membres.filter((id) => id !== famille.defaut) : []),
  ]);
  // La position dans les entrees visibles vaut « Alt + suivant » : c'est la
  // position qui compte, pas l'adresse dans TABS, parce qu'un role ne voit pas
  // toutes les familles declarees.
  const positionsPrimaires = new Map(familles.map((famille, position) => [famille.defaut, position]));

  function surTouche(evenement: React.KeyboardEvent<HTMLDivElement>) {
    const touches = ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"];
    if (!touches.includes(evenement.key)) return;

    const position = affiches.indexOf(onglet);
    if (position < 0) return;

    let cible = position;
    if (evenement.key === "Home") cible = 0;
    else if (evenement.key === "End") cible = affiches.length - 1;
    else if (evenement.key === "ArrowRight" || evenement.key === "ArrowDown") cible = (position + 1) % affiches.length;
    else cible = (position - 1 + affiches.length) % affiches.length;

    evenement.preventDefault();
    const suivant = affiches[cible];
    onChange(suivant);
    boutons.current.get(suivant)?.focus();
  }

  // Le compteur d'une entree ne fusionne jamais deux natures : Argent porte
  // des factures d'abonnement et des devis envoyes, qui ne se somment pas.
  // Chaque sous-entree garde son compteur propre ; la famille n'affiche un
  // compteur que si une seule nature est lisible.
  function compteurFamille(membres: Tab[]): CompteurOnglet | undefined {
    const presents = membres.map((id) => compteurs[id]).filter((compteur) => compteur !== undefined);
    if (presents.length !== 1) return undefined;
    return presents[0];
  }

  function renduCompteur(compteur: CompteurOnglet | undefined) {
    return compteur ? (
      <>
        <span className={styles.compteurOnglet} data-ton={compteur.ton} aria-hidden="true">
          {compteur.valeur > 99 ? "99+" : compteur.valeur}
        </span>
        <span className="visually-hidden">, {compteur.libelle}</span>
      </>
    ) : null;
  }

  function boutonOnglet(id: Tab, libelleVisible: string, compteur: CompteurOnglet | undefined, primaire: boolean) {
    const item = parId.get(id);
    if (!item) return null;
    const hint = primaire ? hintRaccourciOnglet(positionsPrimaires.get(id) ?? Infinity) : null;
    const nom = compteur ? `${item.label} · ${compteur.libelle}` : item.label;
    return (
      <button
        key={id}
        id={`onglet-${id}`}
        type="button"
        role="tab"
        aria-selected={onglet === id}
        aria-current={onglet === id ? "page" : undefined}
        aria-controls={`panneau-${id}`}
        tabIndex={onglet === id ? 0 : -1}
        className={onglet === id ? "active" : ""}
        data-famille-active={primaire && familles.some((famille) => famille.defaut === id && familleActive(famille)) ? "true" : undefined}
        title={hint ? `${nom} (${hint})` : nom}
        ref={(bouton) => {
          if (bouton) boutons.current.set(id, bouton);
          else boutons.current.delete(id);
        }}
        onClick={() => onChange(id)}
      >
        {primaire ? <IconeOnglet id={id} /> : null}
        <span className={styles.libelleOnglet}>{libelleVisible}</span>
        {renduCompteur(compteur)}
      </button>
    );
  }

  return (
    <div className="tabs" role="tablist" aria-label="Sections du centre de contrôle" onKeyDown={surTouche}>
      {familles.map((famille) => {
        const ouverte = familleActive(famille) || toutesLesSousEntrees;
        const sousEntrees = famille.membres.filter((id) => id !== famille.defaut);
        // Le compteur agrege du primaire ne reste que si les sous-entrees
        // sont masquees : famille fermee, navigation repliee (bureau) ou
        // barre mobile fermee. Ouvertes, elles portent leurs compteurs et
        // le total compterait le meme chiffre deux fois.
        const sousMasquees =
          sousEntrees.length === 0 ||
          !ouverte ||
          (barreMobile ? !toutesLesSousEntrees : navigationRepliee);
        const compteurPrimaire = sousMasquees ? compteurFamille(famille.membres) : undefined;
        return (
          <div key={famille.label} className={styles.groupeOnglets} role="group" aria-label={famille.label}>
            {boutonOnglet(famille.defaut, famille.label, compteurPrimaire, true)}
            {ouverte && sousEntrees.length > 0 ? (
              <div className={styles.sousOngletsOnglets}>
                {sousEntrees.map((id) => boutonOnglet(id, parId.get(id)?.label ?? id, compteurs[id], false))}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Le contenu d'un onglet.
 *
 * `tabIndex={0}` rend le panneau atteignable par Tab. Un panneau sans point de
 * tabulation est saute : la personne qui vient de changer d'onglet avec la
 * fleche se retrouve ailleurs, sans jamais passer par le contenu qu'elle vient
 * d'ouvrir.
 *
 * L'anneau de focus est conserve — `outline: none` le supprimerait, et l'onglet
 * actif ne serait plus identifiable au clavier.
 *
 * La frontiere d'erreur est ici, et non dans chaque panneau : un onglet fautif
 * affiche son message a la place de son contenu sans emporter la navigation ni
 * les autres onglets.
 */
export function PanneauOnglet({
  id,
  occupe,
  onReessayer,
  children,
}: {
  id: Tab;
  occupe: boolean;
  onReessayer?: () => void;
  children: ReactNode;
}) {
  return (
    <section
      className="panneau"
      id={`panneau-${id}`}
      role="tabpanel"
      aria-labelledby={`onglet-${id}`}
      tabIndex={0}
      aria-busy={occupe}
      data-onglet-console={id}>
      <div className="panel-contenu">
        <OngletErrorBoundary onReessayer={onReessayer}>{children}</OngletErrorBoundary>
      </div>
    </section>
  );
}
