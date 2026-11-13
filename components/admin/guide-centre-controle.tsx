"use client";

import type { NiveauAdministration } from "@/lib/niveaux-administration";

import { Bouton } from "@/components/ui";
import { LIBELLES_ROLES } from "./affichage";
import { EnTeteConsole, PanneauConsole } from "./console-ui";
import type { Tab } from "./contrat";
import styles from "./guide-centre-controle.module.css";

type Destination = { id: Tab; label: string; group: string };

const ETAPES = [
  {
    titre: "1. Lire la situation",
    description: "Commencez par la Vue d’ensemble. Repérez les alertes, les sites injoignables et les demandes en attente.",
  },
  {
    titre: "2. Ouvrir la bonne section",
    description: "Utilisez la navigation à gauche ou la recherche globale. Les sections et les actions visibles dépendent de votre rôle.",
  },
  {
    titre: "3. Vérifier avant d’agir",
    description: "Contrôlez le client, le site et le statut concernés. Lisez le texte de confirmation avant toute opération sensible.",
  },
  {
    titre: "4. Confirmer le résultat",
    description: "Attendez le message de réussite ou d’erreur. En cas de doute, actualisez la section et vérifiez le journal si votre rôle y donne accès.",
  },
];

const SCENARIOS = [
  {
    titre: "Relier un compte GitHub ou Vercel",
    etapes: [
      "Ouvrez le menu de votre avatar, puis « Profil et comptes connectés ».",
      "Choisissez le fournisseur et vérifiez les droits demandés avant de créer un jeton.",
      "Collez le jeton dans le formulaire : il est vérifié puis chiffré côté serveur.",
      "Le choix d’un compte unique pour toute la plateforme est un réglage séparé, réservé aux responsables dans Paramètres plateforme.",
    ],
  },
  {
    titre: "Un site semble indisponible",
    etapes: [
      "Repérez l’alerte dans la Vue d’ensemble.",
      "Dans Sites, retrouvez le site et vérifiez son état et la dernière mesure disponible.",
      "Dans Développement, consultez l’intégration et les journaux du dernier déploiement si vous y avez accès.",
      "N’utilisez pas la suspension ou la suppression comme dépannage; transmettez les éléments observés si une action dépasse vos droits.",
    ],
  },
  {
    titre: "Traiter un ticket",
    etapes: [
      "Ouvrez Demandes et tickets et choisissez la file des tickets.",
      "Lisez le sujet et le message, puis recherchez dans les pages si le ticket n’est pas dans la première liste.",
      "Mettez à jour le statut, la priorité ou l’attribution selon le traitement convenu.",
      "Archivez un ticket terminé si vous souhaitez le retirer de la file active; la suppression est différente et définitive.",
    ],
  },
  {
    titre: "Donner un accès à un client",
    etapes: [
      "Confirmez l’identité de la personne et l’espace client à administrer.",
      "Dans Accès clients, choisissez cet espace, puis nommez la personne avec le rôle nécessaire.",
      "Vérifiez que le panneau confirme l’envoi de l’invitation et que la personne apparaît dans la liste.",
      "N’utilisez pas Accès plateforme pour un accès boutique : ce registre ouvre l’administration MGS.",
    ],
  },
  {
    titre: "Publier une modification de la vitrine",
    etapes: [
      "Utilisez Mon agence pour vérifier les informations et les offres; utilisez Vitrine pour les textes et sections du site public.",
      "Modifiez uniquement les champs concernés et relisez le contenu avant de publier.",
      "Enregistrez et publiez, puis vérifiez le résultat sur le site public.",
      "Consultez l’historique de la vitrine pour retrouver une version précédente ou comprendre un changement.",
    ],
  },
];

const RUBRIQUES: {
  onglet: Tab;
  titre: string;
  resume: string;
  gestes: string[];
  vigilance?: string;
}[] = [
  {
    onglet: "home",
    titre: "Vue d’ensemble",
    resume: "Le tableau de bord résume la santé de la plateforme et les éléments qui demandent votre attention.",
    gestes: [
      "Commencez par les indicateurs et les alertes, puis ouvrez la section liée au problème.",
      "Utilisez les raccourcis proposés pour aller directement vers les sites, demandes ou tickets concernés.",
      "Un tiret indique une donnée indisponible ou non encore lue, pas nécessairement une valeur nulle.",
    ],
  },
  {
    onglet: "sites",
    titre: "Sites",
    resume: "Consultez les sites et les espaces clients, leur disponibilité et leurs paramètres opérationnels.",
    gestes: [
      "Recherchez le site ou l’espace, puis vérifiez son statut et les informations affichées avant de le modifier.",
      "Les listes sont paginées; appliquez les filtres puis parcourez les pages pour ne pas manquer un résultat.",
      "Les actions de gestion, de suspension ou de suppression sont protégées par les droits et les confirmations.",
    ],
    vigilance: "Suspendre un site le désactive dans la plateforme tout en conservant ses ressources; l’effet sur l’hébergement dépend de sa configuration. Vérifiez toujours le nom du site ou de l’espace ciblé.",
  },
  {
    onglet: "development",
    titre: "Développement",
    resume: "Suivez les intégrations GitHub, Vercel et Supabase, les demandes de fusion et les déploiements.",
    gestes: [
      "Filtrez par site ou par fournisseur, puis lisez le statut et l’horodatage avant d’intervenir.",
      "Ouvrez les détails ou les journaux d’un déploiement pour comprendre un échec plutôt que de relancer à l’aveugle.",
      "L’édition, la fusion et le déploiement dépendent de permissions distinctes; l’accès à une section ne les accorde pas automatiquement.",
    ],
    vigilance: "Un déploiement en file d’attente n’est pas encore une mise en ligne réussie. Vérifiez son état final et ses journaux.",
  },
  {
    onglet: "commerce",
    titre: "Boutiques",
    resume: "Consultez l’activité commerciale agrégée par espace client.",
    gestes: [
      "Choisissez l’espace à examiner et vérifiez que les chiffres correspondent bien à cette boutique.",
      "Utilisez les filtres, la recherche et la pagination pour parcourir les données disponibles.",
      "Cette vue sert au suivi; pour les actions sur une commande, utilisez les outils métier du site concerné.",
    ],
  },
  {
    onglet: "admins",
    titre: "Accès clients",
    resume: "Gérez les personnes autorisées à accéder aux espaces clients.",
    gestes: [
      "Sélectionnez le bon espace avant de nommer ou retirer une personne.",
      "Vérifiez l’adresse e-mail et le rôle choisi; le panneau confirme si l’invitation a bien été envoyée à cette adresse.",
      "Après une modification, vérifiez le message de résultat et la liste actualisée.",
    ],
    vigilance: "Ces droits concernent un espace client. Ils ne donnent pas accès à l’administration de la plateforme MGS.",
  },
  {
    onglet: "support",
    titre: "Demandes et tickets",
    resume: "Traitez les demandes de devis et les tickets d’assistance depuis leurs files respectives.",
    gestes: [
      "Choisissez la file, examinez le contenu et l’historique avant de changer un statut.",
      "Pour un ticket, ajustez la priorité ou l’attribution lorsque cela facilite le suivi.",
      "La recherche locale concerne les éléments de la page affichée; changez de page pour élargir la recherche.",
      "Vous pouvez exporter la page affichée en CSV pour un suivi complémentaire.",
    ],
    vigilance: "Archiver retire un élément de la file active et permet de le restaurer. La suppression le retire définitivement.",
  },
  {
    onglet: "billing",
    titre: "Facturation",
    resume: "Consultez les abonnements, factures et paramètres de facturation des espaces.",
    gestes: [
      "Recherchez l’espace concerné et vérifiez la facture ou l’abonnement avant de modifier son état.",
      "Utilisez les filtres et les pages pour repérer les éléments à traiter.",
      "Si la facturation n’est pas configurée, la console l’indique; ne confondez pas cette situation avec une absence de factures.",
    ],
    vigilance: "Une action de facturation peut avoir des conséquences financières. Vérifiez le client et le document avant de confirmer.",
  },
  {
    onglet: "agency",
    titre: "Mon agence",
    resume: "Gérez les informations de l’agence et les offres présentées aux clients.",
    gestes: [
      "Relisez les libellés, montants et détails avant d’enregistrer une modification.",
      "Vérifiez ensuite la présentation publiée et la cohérence avec les offres affichées sur la vitrine.",
    ],
  },
  {
    onglet: "vitrine",
    titre: "Vitrine",
    resume: "Modifiez le contenu public de la vitrine MGS par sections.",
    gestes: [
      "Choisissez la section à modifier; les champs correspondent aux textes et contenus du site public.",
      "Enregistrez et publiez lorsque le brouillon est prêt, puis contrôlez le résultat sur la vitrine.",
      "Consultez l’historique si vous devez comprendre une modification précédente.",
    ],
    vigilance: "L’aperçu vérifie le contenu et sa hiérarchie, pas le thème final du site. Relisez le site public après publication.",
  },
  {
    onglet: "announcements",
    titre: "Annonces",
    resume: "Publiez des communications destinées aux sites clients.",
    gestes: [
      "Rédigez un titre et un message explicites, sélectionnez le niveau d’importance et les sites destinataires.",
      "Relisez la cible et le texte avant de publier; supprimez une annonce uniquement si elle ne doit plus être conservée.",
    ],
  },
  {
    onglet: "client_activity",
    titre: "Activité clients",
    resume: "Suivez l’activité métier des boutiques, notamment les événements et les achats disponibles.",
    gestes: [
      "Choisissez les achats ou toutes les actions, puis filtrez par boutique ou par recherche. Les indicateurs précisent la période couverte.",
      "Utilisez les statistiques comme un résumé; ouvrez les lignes pour vérifier le détail avant toute décision.",
    ],
  },
  {
    onglet: "journal",
    titre: "Journal",
    resume: "Consultez les opérations d’administration enregistrées pour comprendre qui a fait quoi et quand.",
    gestes: [
      "Filtrez la période et recherchez l’action ou la cible concernée.",
      "Après une modification importante, vérifiez le journal si votre rôle y donne accès.",
    ],
  },
  {
    onglet: "security",
    titre: "Accès API",
    resume: "Surveillez les appels authentifiés des sites, l’état des identifiants et les alertes de configuration.",
    gestes: [
      "Choisissez une période cohérente avec l’incident que vous recherchez.",
      "Examinez les accès refusés et l’état des identifiants; cette vue ne révèle pas les secrets.",
      "Si une variable ou un identifiant manque, faites appel à la personne habilitée plutôt que de partager une clé.",
    ],
    vigilance: "Ne copiez jamais un secret dans un ticket, une annonce ou un message. Cette console n’affiche pas les valeurs des clés.",
  },
  {
    onglet: "registre",
    titre: "Accès plateforme",
    resume: "Gérez les comptes administrateurs et le mode de publication global de la plateforme MGS.",
    gestes: [
      "Attribuez à chaque personne le rôle le plus limité qui lui permet d’effectuer son travail.",
      "Vérifiez l’adresse et le rôle avant d’ajouter, modifier ou retirer un administrateur.",
      "Pour la publication, lisez l’impact du mode de compte et vérifiez les comptes sélectionnés après enregistrement.",
      "Le journal permet ensuite de retrouver les changements d’accès.",
    ],
    vigilance: "Cette section donne accès aux réglages globaux de publication et au registre des administrateurs. L’inscription à ce registre est un privilège élevé; ne l’utilisez pas pour nommer un simple administrateur de boutique.",
  },
];

const RACCOURCIS: { touche: string; description: string }[] = [
  { touche: "/", description: "Placer le curseur dans la recherche de la section ouverte ou, à défaut, la recherche globale si votre rôle y donne accès." },
  { touche: "Ctrl/Cmd + K", description: "Ouvrir la recherche globale si elle est autorisée pour votre profil." },
  { touche: "Ctrl/Cmd + Maj + K", description: "Ouvrir la palette de commandes." },
  { touche: "Alt + 1…9", description: "Ouvrir l’un des neuf premiers onglets visibles pour votre rôle." },
  { touche: "R", description: "Actualiser les mesures et la section ouverte." },
  { touche: "?", description: "Afficher l’aide détaillée des raccourcis clavier." },
];

export function GuideCentreControle({
  destinations,
  role,
  onNaviguer,
}: {
  destinations: Destination[];
  role: NiveauAdministration;
  onNaviguer: (onglet: Tab) => void;
}) {
  const sectionsDisponibles = destinations.filter((destination) => destination.id !== "guide");
  const estDisponible = (onglet: Tab) => sectionsDisponibles.some((destination) => destination.id === onglet);

  return (
    <div className={`console-page ${styles.conteneur}`}>
      <EnTeteConsole
        surtitre="Parcours administrateur"
        titre="Guide du centre de contrôle"
        description="Un cours pratique pour comprendre la navigation, traiter les opérations courantes et protéger les accès de la plateforme."
      />

      <section className={styles.intro} aria-labelledby="guide-demarrage">
        <div>
          <h3 id="guide-demarrage">Commencer sans risque</h3>
          <p>
            Le centre de contrôle rassemble la supervision de la plateforme et ses outils d’administration.
            Les informations sont organisées par section; vos droits déterminent les sections et les actions
            auxquelles vous avez accès.
          </p>
          <ul>
            <li>Une section masquée ou une action absente peut simplement être hors de votre rôle.</li>
            <li>Une donnée affichée comme « — » est indisponible ou pas encore lue; ce n’est pas un zéro.</li>
            <li>En cas de doute, ne confirmez pas une opération et demandez validation à la personne responsable.</li>
          </ul>
        </div>
        <aside className={styles.profil}>
          <strong>Votre profil : {LIBELLES_ROLES[role]}</strong>
          <p>
            Les accès sont limités par rôle. Si une tâche nécessite une section ou une action que vous ne voyez pas,
            demandez le droit précis nécessaire plutôt qu’un accès général.
          </p>
        </aside>
      </section>

      <PanneauConsole
        titre="Votre parcours de travail"
        description="Suivez ces étapes pour une opération quotidienne ou une demande d’assistance."
      >
        <div className={styles.grilleParcours}>
          {ETAPES.map((etape, index) => (
            <article className={styles.etape} key={etape.titre}>
              <span className={styles.numero} aria-hidden="true">{index + 1}</span>
              <div>
                <h3>{etape.titre}</h3>
                <p>{etape.description}</p>
              </div>
            </article>
          ))}
        </div>
      </PanneauConsole>

      <PanneauConsole
        titre="Mises en situation"
        description="Parcours de bout en bout pour les demandes les plus courantes."
      >
        <div className={styles.grilleScenarios}>
          {SCENARIOS.map((scenario, index) => (
            <article className={styles.scenario} key={scenario.titre}>
              <h3><span>{String(index + 1).padStart(2, "0")}</span>{scenario.titre}</h3>
              <ol>
                {scenario.etapes.map((etape) => <li key={etape}>{etape}</li>)}
              </ol>
            </article>
          ))}
        </div>
      </PanneauConsole>

      <PanneauConsole
        titre="Accès rapides"
        description="Ces boutons ouvrent uniquement les sections disponibles avec votre profil."
      >
        <div className={styles.acces}>
          {sectionsDisponibles.map((destination) => (
            <Bouton
              variante="secondary"
              key={destination.id}
              onClick={() => onNaviguer(destination.id)}
            >
              Ouvrir {destination.label}
            </Bouton>
          ))}
        </div>
      </PanneauConsole>

      <PanneauConsole
        titre="Cours par section"
        description="Repérez le bon outil, ses usages principaux et les vérifications à faire avant d’agir."
      >
        <div className={styles.grilleRubriques}>
          {RUBRIQUES.map((rubrique) => (
            <PanneauConsole
              className={styles.rubrique}
              key={rubrique.onglet}
              titre={rubrique.titre}
              description={rubrique.resume}
            >
              <ul>
                {rubrique.gestes.map((geste) => <li key={geste}>{geste}</li>)}
              </ul>
              {rubrique.vigilance ? <p className={styles.vigilance}>{rubrique.vigilance}</p> : null}
              {estDisponible(rubrique.onglet) ? (
                <p className={styles.acces}>
                  <Bouton
                    variante="secondary"
                    onClick={() => onNaviguer(rubrique.onglet)}
                  >
                    Ouvrir {rubrique.titre}
                  </Bouton>
                </p>
              ) : null}
            </PanneauConsole>
          ))}
        </div>
      </PanneauConsole>

      <PanneauConsole
        titre="Navigation, actualisation et raccourcis"
        description="La console conserve l’onglet dans l’adresse et propose une aide clavier accessible avec « ? »."
      >
        <ul className={styles.raccourcis}>
          {RACCOURCIS.map((raccourci) => (
            <li key={raccourci.touche}>
              <kbd>{raccourci.touche}</kbd>
              <span>{raccourci.description}</span>
            </li>
          ))}
          <li>
            <kbd>Flèches</kbd>
            <span>Parcourir les onglets lorsque le focus est dans la navigation.</span>
          </li>
        </ul>
        <p className={styles.vigilance}>
          L’actualisation automatique est facultative et peut être mise en pause hors ligne. Les vues enregistrées
          restent sur cet appareil; utilisez « Copier le lien » pour partager l’adresse de la section ouverte.
          Les raccourcis de commande sont ignorés pendant la saisie dans un champ.
        </p>
      </PanneauConsole>
    </div>
  );
}
