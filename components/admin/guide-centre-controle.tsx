"use client";

import type { NiveauAdministration } from "@/lib/niveaux-administration";

import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { Bouton } from "@/components/ui";
import { LIBELLES_ROLES } from "./affichage";
import { EnTeteConsole, PanneauConsole } from "./console-ui";
import type { Tab } from "./contrat";
import styles from "./guide-centre-controle.module.css";

type Destination = { id: Tab; label: string; group: string };

/* =========================================================================
   Classement de maitrise — uniquement local a cet appareil.
   ========================================================================= */

const CLE_MAITRISE = "mgs-guide-maitrise-v1";
const CLE_NOTES = "mgs-guide-notes-v1";
const CLE_ETAPES = "mgs-guide-etapes-v1";
const CLE_SCENARIOS = "mgs-guide-scenarios-v1";

const QUESTIONS: { question: string; options: string[]; bon: number; xp: number }[] = [
  {
    question: "Qu'est-ce qui peut empêcher la suspension d'un site ?",
    options: ["Une attente de paiement", "Le téléphone du commerçant", "Un code personnel indésirable"],
    bon: 0,
    xp: 25,
  },
  {
    question: "Quand une clé API ne peut-elle pas être transmise ?",
    options: ["Dans un ticket d'assistance", "Dans l'espace Développement", "Dans le menu de compte"],
    bon: 0,
    xp: 25,
  },
  {
    question: "Qui doit valider un accès à la section « Accès plateforme » ?",
    options: ["L'owner de la plateforme", "Tout le monde", "Un agent de support"],
    bon: 0,
    xp: 25,
  },
  {
    question: "Qui peut voir le bouton flottant « Mon agence » sur un site client ?",
    options: [
      "Toute personne visitant le site, si l'agence ne l'a pas désactivé et a un contact, une prestation publiée ou un abonnement en cours",
      "Uniquement les administrateurs du site connecté",
      "Uniquement les clients connectés",
    ],
    bon: 0,
    xp: 25,
  },
];

const ETAPES = [
  {
    titre: "1. Lire la situation",
    description: "Commencez par Aujourd’hui, puis « À traiter ». Repérez les alertes, les sites injoignables et les demandes en attente.",
    xp: 20,
  },
  {
    titre: "2. Ouvrir la bonne section",
    description: "Utilisez la navigation à gauche ou la recherche globale. Les sections et les actions visibles dépendent de votre rôle.",
    xp: 20,
  },
  {
    titre: "3. Vérifier avant d’agir",
    description: "Contrôlez le client, le site et le statut concernés. Lisez le texte de confirmation avant toute opération sensible.",
    xp: 20,
  },
  {
    titre: "4. Confirmer le résultat",
    description: "Attendez le message de réussite ou d’erreur. En cas de doute, actualisez la section et vérifiez le journal si votre rôle y donne accès.",
    xp: 20,
  },
];

const SCENARIOS = [
  {
    titre: "Relier un compte GitHub ou Vercel",
    xp: 30,
    etapes: [
      "Ouvrez le menu de votre avatar, puis « Profil et comptes connectés ».",
      "Choisissez le fournisseur et vérifiez les droits demandés avant de créer une clé d’accès.",
      "Collez la clé dans le formulaire : elle est vérifiée puis gardée chiffrée côté serveur.",
      "Le choix d’un compte unique pour toute la plateforme est un réglage séparé, réservé aux responsables dans Paramètres plateforme.",
    ],
  },
  {
    titre: "Un site semble indisponible",
    xp: 30,
    etapes: [
      "Repérez l’alerte dans « À traiter » sur Aujourd’hui.",
      "Dans Sites, retrouvez le site et vérifiez son état et la dernière mesure disponible.",
      "Dans « Déploiements », consultez l’intégration et les journaux du dernier déploiement si vous y avez accès.",
      "N’utilisez pas la suspension ou la suppression comme dépannage; transmettez les éléments observés si une action dépasse vos droits.",
    ],
  },
  {
    titre: "Traiter un ticket",
    xp: 30,
    etapes: [
      "Ouvrez « Messages » et choisissez le canal des tickets.",
      "Lisez le sujet et le message, puis recherchez dans les pages si le ticket n’est pas dans la première liste.",
      "Mettez à jour le statut, la priorité ou l’attribution selon le traitement convenu.",
      "Archivez un ticket terminé si vous souhaitez le retirer de la file active; la suppression est différente et définitive.",
    ],
  },
  {
    titre: "Donner un accès à un client",
    xp: 30,
    etapes: [
      "Confirmez l’identité de la personne et l’espace client à administrer.",
      "Dans « Accès boutiques », choisissez cet espace, puis nommez la personne avec le rôle nécessaire.",
      "Vérifiez que le panneau confirme l’envoi de l’invitation et que la personne apparaît dans la liste.",
      "N’utilisez pas « Équipe » pour un accès boutique : ce registre ouvre l’administration MGS.",
    ],
  },
  {
    titre: "Publier une modification de la vitrine",
    xp: 30,
    etapes: [
      "Utilisez « Devis et prestations » pour vérifier les informations et les offres; utilisez « Votre vitrine » pour les textes et sections du site public.",
      "Modifiez uniquement les champs concernés et relisez le contenu avant de publier.",
      "Enregistrez et publiez, puis vérifiez le résultat sur le site public.",
      "Consultez l’historique de la vitrine pour retrouver une version précédente ou comprendre un changement.",
    ],
  },
];

const RUBRIQUES: {
  id: string;
  onglet: Tab;
  titre: string;
  resume: string;
  gestes: string[];
  vigilance?: string;
  xp: number;
}[] = [
  { id: "home", onglet: "home", titre: "Aujourd’hui", resume: "Le résumé du jour : les points à traiter en premier, puis les chiffres de la plateforme.", xp: 25,
    gestes: [
      "Commencez par les indicateurs et les alertes, puis ouvrez la section liée au problème.",
      "Utilisez les raccourcis proposés pour aller directement vers les sites, demandes ou tickets concernés.",
      "Un tiret indique une donnée indisponible ou non encore lue, pas nécessairement une valeur nulle.",
    ],
  },
  { id: "resume", onglet: "resume", titre: "Clients en ligne", resume: "Lisez la présence client (clients distincts vus dans les fenêtres indiquées) et la synthèse exécutive de la plateforme.", xp: 25,
    gestes: [
      "Lisez les fenêtres telles qu’elles sont nommées : ce sont des clients distincts connectés dans la fenêtre, pas une présence en temps réel.",
      "Les sites joignables se lisent au dernier sondage connu ; une mesure absente reste indisponible plutôt que zéro.",
    ],
  },
  { id: "sites", onglet: "sites", titre: "Sites", resume: "Consultez les sites et les espaces clients, leur disponibilité et leurs paramètres opérationnels.", xp: 25,
    gestes: [
      "Recherchez le site ou l’espace, puis vérifiez son statut et les informations affichées avant de le modifier.",
      "Les listes sont paginées; appliquez les filtres puis parcourez les pages pour ne pas manquer un résultat.",
      "Les actions de gestion, d’archivage ou de suppression sont protégées par les droits et les confirmations.",
    ],
    vigilance: "Archiver un site le désactive dans la plateforme tout en conservant ses ressources; l’effet sur l’hébergement dépend de sa configuration. Vérifiez toujours le nom du site ou de l’espace ciblé.",
  },
  { id: "realisations", onglet: "realisations", titre: "Réalisations", resume: "Retrouvez les sites vitrines conçus par l’agence, leur aperçu et leur état en ligne.", xp: 25,
    gestes: [
      "Parcourez la vitrine des réalisations pour comparer les univers et ouvrir chaque site public.",
      "Le badge de disponibilité reflète la dernière mesure ; actualisez pour relire l’état des sites.",
      "Utilisez « Voir dans Sites » pour retrouver un site dans son espace de gestion.",
    ],
  },
  { id: "clients", onglet: "clients", titre: "Clients", resume: "Retrouvez tous les comptes clients de la famille MGS, leurs espaces, leurs sites liés et leurs achats.", xp: 25,
    gestes: [
      "Recherchez un client par son e-mail ou son nom, puis parcourez les pages pour élargir la recherche.",
      "Ouvrez la fiche d’un client pour voir le détail de ses espaces, sites, achats, démarches et tickets.",
      "Un compte créé sur un site client (FasoMode, Royal Shop, vitrine…) apparaît dès qu’il appartient à un espace.",
    ],
  },
  { id: "development", onglet: "development", titre: "Déploiements", resume: "Suivez les intégrations GitHub, Vercel et les données MGS, les demandes de fusion et les mises en ligne.", xp: 25,
    gestes: [
      "Filtrez par site ou par fournisseur, puis lisez le statut et l’horodatage avant d’intervenir.",
      "Ouvrez les détails ou les journaux d’un déploiement pour comprendre un échec plutôt que de relancer à l’aveugle.",
      "L’édition, la fusion et le déploiement dépendent de permissions distinctes; l’accès à une section ne les accorde pas automatiquement.",
      "Le redéploiement, le rétablissement (alias sur un déploiement READY existant) et l’annulation d’un déploiement exigent le code personnel et laissent une trace dans le journal ; le rétablissement ne touche jamais le code.",
      "Les variables d’environnement et les domaines personnalisés exigent le code personnel et laissent une trace dans le journal.",
      "« Base de données de production » affiche les sauvegardes quotidiennes du VPS et les migrations appliquées, en lecture seule : aucun SQL ni déclenchement depuis la console.",
      "Les tâches en arrière-plan et la charge du serveur se lisent en tête de cet onglet, en lecture seule : une mesure absente s’affiche « Non renseigné ».",
    ],
    vigilance: "Un déploiement en file d’attente n’est pas encore une mise en ligne réussie. Vérifiez son état final et ses journaux.",
  },
  { id: "commerce", onglet: "commerce", titre: "Boutiques", resume: "Consultez l’activité commerciale par espace client.", xp: 25,
    gestes: [
      "Choisissez l’espace à examiner et vérifiez que les chiffres correspondent bien à cette boutique.",
      "Utilisez les filtres, la recherche et la pagination pour parcourir les données disponibles.",
      "Cette vue sert au suivi; pour les actions sur une commande, utilisez les outils métier du site concerné.",
    ],
  },
  { id: "admins", onglet: "admins", titre: "Accès boutiques", resume: "Gérez les personnes autorisées à accéder aux espaces clients.", xp: 25,
    gestes: [
      "Sélectionnez le bon espace avant de nommer ou retirer une personne.",
      "Vérifiez l’adresse e-mail et le rôle choisi; le panneau confirme si l’invitation a bien été envoyée à cette adresse.",
      "Après une modification, vérifiez le message de résultat et la liste actualisée.",
    ],
    vigilance: "Ces droits concernent un espace client. Ils ne donnent pas accès à l’administration de la plateforme MGS.",
  },
  { id: "support", onglet: "support", titre: "Messages", resume: "Traitez au même endroit les demandes d’agence (réponse dans la conversation), les tickets et les devis du site vitrine (réponse par e-mail).", xp: 25,
    gestes: [
      "Choisissez le canal, examinez le contenu et l’historique avant de changer un statut.",
      "Pour un ticket, ajustez la priorité ou l’attribution lorsque cela facilite le suivi.",
      "La recherche locale concerne les éléments de la page affichée; changez de page pour élargir la recherche.",
      "Vous pouvez exporter la page affichée en CSV pour un suivi complémentaire.",
    ],
    vigilance: "Archiver retire un élément de la file active et permet de le restaurer. La suppression le retire définitivement.",
  },
  { id: "billing", onglet: "billing", titre: "Factures d'abonnement", resume: "Consultez les factures d’abonnement impayées, les encaissements, les abonnements et les forfaits des espaces.", xp: 25,
    gestes: [
      "Recherchez l’espace concerné et vérifiez la facture ou l’abonnement avant de modifier son état.",
      "Utilisez les filtres et les pages pour repérer les éléments à traiter.",
      "Si la facturation n’est pas configurée, la console l’indique; ne confondez pas cette situation avec une absence de factures.",
    ],
    vigilance: "Une action de facturation peut avoir des conséquences financières. Vérifiez le client et le document avant de confirmer.",
  },
  { id: "agency", onglet: "agency", titre: "Devis et prestations", resume: "Gérez les devis et factures de prestation, les informations de l’agence et les offres présentées aux clients. Les demandes des clients se traitent dans « Messages ».", xp: 25,
    gestes: [
      "Relisez les libellés, montants et détails avant d’enregistrer une modification.",
      "Vérifiez ensuite la présentation publiée et la cohérence avec les offres affichées sur la vitrine.",
    ],
  },
  { id: "vitrine", onglet: "vitrine", titre: "Votre vitrine", resume: "Modifiez le contenu public de votre site par sections.", xp: 25,
    gestes: [
      "Choisissez la section à modifier; les champs correspondent aux textes et contenus du site public.",
      "Enregistrez et publiez lorsque le brouillon est prêt, puis contrôlez le résultat sur la vitrine.",
      "Consultez l’historique si vous devez comprendre une modification précédente.",
    ],
    vigilance: "L’aperçu vérifie le contenu et sa hiérarchie, pas le thème final du site. Relisez le site public après publication.",
  },
  { id: "announcements", onglet: "announcements", titre: "Annonces", resume: "Publiez des communications destinées aux sites clients.", xp: 25,
    gestes: [
      "Rédigez un titre et un message explicites, sélectionnez le niveau d’importance et les sites destinataires.",
      "Relisez la cible et le texte avant de publier; supprimez une annonce uniquement si elle ne doit plus être conservée.",
    ],
  },
  { id: "client_activity", onglet: "client_activity", titre: "Activité des boutiques", resume: "Suivez qui s’est connecté et les actions récentes des boutiques, notamment les achats disponibles.", xp: 25,
    gestes: [
      "Choisissez les achats ou toutes les actions, puis filtrez par boutique ou par recherche. Les indicateurs précisent la période couverte.",
      "Utilisez les statistiques comme un résumé; ouvrez les lignes pour vérifier le détail avant toute décision.",
    ],
  },
  { id: "journal", onglet: "journal", titre: "Journal", resume: "Consultez les opérations d’administration enregistrées pour comprendre qui a fait quoi et quand.", xp: 25,
    gestes: [
      "Filtrez la période et recherchez l’action ou la cible concernée.",
      "Après une modification importante, vérifiez le journal si votre rôle y donne accès.",
    ],
  },
  { id: "security", onglet: "security", titre: "Sécurité", resume: "Surveillez les connexions des sites, l’état des identifiants et les alertes de configuration.", xp: 25,
    gestes: [
      "Choisissez une période cohérente avec l’incident que vous recherchez.",
      "Examinez les accès refusés et l’état des identifiants; cette vue ne révèle pas les secrets.",
      "Si une variable ou un identifiant manque, faites appel à la personne habilitée plutôt que de partager une clé.",
      "Les sessions actives se révoquent depuis cette section, après confirmation ; votre session actuelle ne peut pas être révoquée ici.",
    ],
    vigilance: "Ne copiez jamais un secret dans un ticket, une annonce ou un message. Cette console n’affiche pas les valeurs des clés.",
  },
  { id: "registre", onglet: "registre", titre: "Équipe", resume: "Gérez les comptes administrateurs et le mode de publication global de la plateforme MGS.", xp: 25,
    gestes: [
      "Attribuez à chaque personne le rôle le plus limité qui lui permet d’effectuer son travail.",
      "Vérifiez l’adresse et le rôle avant d’ajouter, modifier ou retirer un administrateur.",
      "Pour la publication, lisez l’impact du mode de compte et vérifiez les comptes sélectionnés après enregistrement.",
      "Le journal permet ensuite de retrouver les changements d’accès.",
    ],
    vigilance: "Cette section donne accès aux réglages globaux de publication et au registre des administrateurs. L’inscription à ce registre est un privilège élevé; ne l’utilisez pas pour nommer un simple administrateur de boutique.",
  },
  { id: "propositions", onglet: "propositions", titre: "Suggestions", resume: "Proposez une correction à l’équipe et suivez son statut : ouverte, traitée ou refusée.", xp: 25,
    gestes: [
      "Décrivez le défaut observé avec une catégorie, un titre et un détail concret plutôt qu’une remarque vague.",
      "Vous voyez vos propositions ; le compte propriétaire voit toutes les lignes et tranche leur statut.",
    ],
  },
];

const RACCOURCIS: { touche: string; description: string }[] = [
  { touche: "/", description: "Placer le curseur dans la recherche de la section ouverte ou, à défaut, la recherche globale si votre rôle y donne accès." },
  { touche: "Ctrl/Cmd + K", description: "Ouvrir la recherche globale si elle est autorisée pour votre profil." },
  { touche: "Ctrl/Cmd + Maj + K", description: "Ouvrir la palette de commandes." },
  { touche: "H", description: "Ouvrir le diagnostic de santé de la plateforme." },
  { touche: "Alt + 1…7", description: "Ouvrir l’une des sept entrées visibles (Aujourd’hui, Sites, Réalisations, Clients, Messages, Argent, Réglages) pour votre rôle." },
  { touche: "R", description: "Actualiser les mesures et la section ouverte." },
  { touche: "F", description: "Basculer en mode plein écran / Kiosk pour monitoring." },
  { touche: "M", description: "Activer ou couper le son des alertes et notifications." },
  { touche: "Échap", description: "Fermer une boîte de dialogue ou quitter le champ de recherche." },
  { touche: "?", description: "Afficher l’aide détaillée des raccourcis clavier." },
];

function lireEnsemble(cle: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const brut = window.localStorage.getItem(cle);
    if (!brut) return new Set();
    const parsed = JSON.parse(brut);
    return new Set(Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

function lireMaitrise(): Set<string> {
  return lireEnsemble(CLE_MAITRISE);
}

function lireNoteParAppareil(): number {
  if (typeof window === "undefined") return 0;
  try {
    return Number(window.localStorage.getItem(CLE_NOTES) ?? "0");
  } catch {
    return 0;
  }
}

export function GuideCentreControle({
  destinations,
  role,
  onNaviguer,
}: {
  destinations: Destination[];
  role: NiveauAdministration;
  onNaviguer: (onglet: Tab) => void;
}) {
  const [maitrise, setMaitrise] = useState<Set<string>>(() => lireMaitrise());
  const [etapesFaites, setEtapesFaites] = useState<Set<string>>(() => lireEnsemble(CLE_ETAPES));
  const [scenariosFaites, setScenariosFaites] = useState<Set<string>>(() => lireEnsemble(CLE_SCENARIOS));
  const [note, setNote] = useState<number>(() => lireNoteParAppareil());
  const [quizReponses, setQuizReponses] = useState<Record<number, number | null>>({});
  const [quizFeedback, setQuizFeedback] = useState<Record<number, boolean | null>>({});

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(CLE_MAITRISE, JSON.stringify([...maitrise]));
    } catch {
      /* ignore storage errors */
      /* volontaire : best-effort */
      console.debug("[guide-centre-controle] Progression de maîtrise non enregistrée ; stockage indisponible.");
    }
  }, [maitrise]);

  // Meme persistance locale que les certifications : les etapes et les
  // scenarios accomplis sont des drapeaux sur cet appareil, jamais transmis.
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(CLE_ETAPES, JSON.stringify([...etapesFaites]));
    } catch {
      /* ignore storage errors */
      /* volontaire : best-effort */
      console.debug("[guide-centre-controle] Etapes accomplies non enregistrées ; stockage indisponible.");
    }
  }, [etapesFaites]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(CLE_SCENARIOS, JSON.stringify([...scenariosFaites]));
    } catch {
      /* ignore storage errors */
      /* volontaire : best-effort */
      console.debug("[guide-centre-controle] Scénarios accomplis non enregistrés ; stockage indisponible.");
    }
  }, [scenariosFaites]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(CLE_NOTES, String(note));
    } catch {
      /* ignore storage errors */
      /* volontaire : best-effort */
      console.debug("[guide-centre-controle] Note de l’appareil non enregistrée ; stockage indisponible.");
    }
  }, [note]);

  const sectionsDisponibles = destinations.filter((destination) => destination.id !== "guide");
  const estDisponible = (onglet: Tab) => sectionsDisponibles.some((destination) => destination.id === onglet);

  const correctReponses = Object.entries(quizFeedback).filter(([, ok]) => ok === true).length;
  const xpEtapesTotal = ETAPES.reduce((somme, etape) => somme + etape.xp, 0);
  const xpScenariosTotal = SCENARIOS.reduce((somme, scenario) => somme + scenario.xp, 0);
  const xpEtoiles = RUBRIQUES.length * 25 + QUESTIONS.length * 25 + xpEtapesTotal + xpScenariosTotal;
  const xpAcquis =
    [...maitrise].length * 25
    + correctReponses * 25
    + ETAPES.reduce((somme, etape) => somme + (etapesFaites.has(etape.titre) ? etape.xp : 0), 0)
    + SCENARIOS.reduce((somme, scenario) => somme + (scenariosFaites.has(scenario.titre) ? scenario.xp : 0), 0);
  const total = RUBRIQUES.length;
  const completd = maitrise.size;

  const toggleMaitrise = (id: string) => {
    setMaitrise((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const basculerDans = (setState: Dispatch<SetStateAction<Set<string>>>, cle: string) => {
    setState((previous) => {
      const next = new Set(previous);
      if (next.has(cle)) next.delete(cle); else next.add(cle);
      return next;
    });
  };

  const correctCount = Object.entries(quizFeedback).filter(([, ok]) => ok === true).length;
  const answerAttempted = Object.keys(quizReponses).length;
  const quizFinish = answerAttempted === QUESTIONS.length;

  return (
    <div className={`console-page ${styles.conteneur}`}>
      <EnTeteConsole
        surtitre="CONSOLE · RÉGLAGES"
        titre="Aide"
        description="Un cours pratique pour comprendre la navigation, traiter les opérations courantes et protéger les accès de la plateforme."
      />

      <section className={styles.hero} aria-labelledby="guide-progres">
        <div className={styles.heroCorps}>
          <div className={styles.heroTexte}>
            <p className={styles.badgeTour}>MODE PARCOURS</p>
            <h2 id="guide-progres" className={styles.heroTitre}>Maîtrisez le centre de contrôle à votre rythme</h2>
            <p className={styles.heroLegende}>
              Complétez les sections disponibles, validez les bonnes réponses du quiz, et remportez les
              XP affichés dans le panneau de bord de votre rôle.
            </p>
            <div className={styles.heroActions}>
              <Bouton
                variante="primary"
                onClick={() => onNaviguer(sectionsDisponibles[0]?.id ?? "home")}
              >
                Commencer tout de suite
              </Bouton>
              <Bouton
                variante="secondary"
                onClick={() => {
                  maitrise.clear();
                  setMaitrise(new Set());
                  setEtapesFaites(new Set());
                  setScenariosFaites(new Set());
                  setQuizReponses({});
                  setQuizFeedback({});
                  setNote(0);
                }}
              >
                Réinitialiser mon parcours
              </Bouton>
            </div>
          </div>
          <aside className={styles.jauge} aria-label="Progression du parcours">
            <strong className={styles.jaugeLibelle}>XP de maîtrise</strong>
            <span className={styles.jaugeAccru}>{xpAcquis} / {xpEtoiles} XP</span>
            <div className={styles.jaugeRail} aria-hidden="true">
              <div className={styles.jaugeRemplissage} style={{ width: `${xpEtoiles > 0 ? (xpAcquis / xpEtoiles) * 100 : 0}%` }} />
            </div>
            <span className={styles.jaugeCompte}>{completd}/{total} sections certifiées</span>
          </aside>
        </div>
      </section>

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
          {ETAPES.map((etape, index) => {
            const accomplie = etapesFaites.has(etape.titre);
            return (
              <article className={styles.etape} key={etape.titre}>
                <span className={styles.numero} aria-hidden="true">{index + 1}</span>
                <div>
                  <h3>{etape.titre}</h3>
                  <p>{etape.description}</p>
                  <div className={styles.etapeXP} aria-hidden="true">+{etape.xp} XP</div>
                  <button
                    type="button"
                    className={styles.boutonCertifier + (accomplie ? ` ${styles.boutonCertifie}` : "")}
                    aria-pressed={accomplie}
                    onClick={() => basculerDans(setEtapesFaites, etape.titre)}>
                    {accomplie ? "✓  Accomplie" : `Marquer comme accomplie (+${etape.xp} XP)`}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </PanneauConsole>

      <PanneauConsole
        titre="Mises en situation"
        description="Parcours de bout en bout pour les demandes les plus courantes."
      >
        <div className={styles.grilleScenarios}>
          {SCENARIOS.map((scenario, index) => {
            const termine = scenariosFaites.has(scenario.titre);
            return (
              <article className={styles.scenario} key={scenario.titre}>
                <h3><span>{String(index + 1).padStart(2, "0")}</span>{scenario.titre}</h3>
                <ol>
                  {scenario.etapes.map((etape) => <li key={etape}>{etape}</li>)}
                </ol>
                <p className={styles.situation}>+{scenario.xp} XP par scénario mené jusqu’au bout</p>
                <button
                  type="button"
                  className={styles.boutonCertifier + (termine ? ` ${styles.boutonCertifie}` : "")}
                  aria-pressed={termine}
                  onClick={() => basculerDans(setScenariosFaites, scenario.titre)}>
                  {termine ? "✓  Terminé" : `Marquer comme terminé (+${scenario.xp} XP)`}
                </button>
              </article>
            );
          })}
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
        description="Repérez le bon outil, ses usages principaux et les vérifications à faire avant d’agir. Clic droit sur une section pour la certifier."
      >
        <div className={styles.grilleRubriques}>
          {RUBRIQUES.map((rubrique) => {
            const validee = maitrise.has(rubrique.id);
            const disponible = estDisponible(rubrique.onglet);
            return (
              <PanneauConsole
                className={styles.rubrique + (validee ? ` ${styles.rubriqueValidee}` : "")}
                key={rubrique.id}
                titre={rubrique.titre}
                description={rubrique.resume}
              >
                <ul>
                  {rubrique.gestes.map((geste) => <li key={geste}>{geste}</li>)}
                </ul>
                {rubrique.vigilance ? <p className={styles.vigilance}>{rubrique.vigilance}</p> : null}
                <div className={styles.rubriqueActions}>
                  {disponible ? (
                    <Bouton
                      variante="secondary"
                      onClick={() => onNaviguer(rubrique.onglet)}
                    >
                      Ouvrir {rubrique.titre}
                    </Bouton>
                  ) : null}
                  <button
                    type="button"
                    className={styles.boutonCertifier + (validee ? ` ${styles.boutonCertifie}` : "")}
                    aria-pressed={validee}
                    onClick={() => toggleMaitrise(rubrique.id)}
                  >
                    {validee ? "✓  Certifiée" : "+ Certifier la section (+25 XP)"}
                  </button>
                </div>
              </PanneauConsole>
            );
          })}
        </div>
      </PanneauConsole>

      <PanneauConsole
        titre="Quiz de certification"
        description="Trouvez la bonne réponse pour chaque question. Les bonnes réponses rapportent 25 XP."
      >
        <ol className={styles.quizListe}>
          {QUESTIONS.map((question, index) => {
            const choisi = quizReponses[index];
            const feedback = quizFeedback[index];
            return (
              <li key={question.question} className={styles.quizItem + (feedback === true ? ` ${styles.quizItemBon}` : feedback === false ? ` ${styles.quizItemMauvais}` : "")}>
                <span className={styles.quizNumero}>{index + 1}</span>
                <div className={styles.quizContenu}>
                  <p className={styles.quizQuestion}>{question.question}</p>
                  <div className={styles.quizOptions}>
                    {question.options.map((option, i) => (
                      <button
                        type="button"
                        key={option}
                        className={styles.quizOption + (choisi === i ? ` ${styles.quizOptionSelected}` : "")}
                        aria-pressed={choisi === i}
                        onClick={() => {
                          setQuizReponses((state) => ({ ...state, [index]: i }));
                          setQuizFeedback((state) => ({ ...state, [index]: i === question.bon }));
                        }}
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                  {feedback !== undefined && feedback !== null ? (
                    <p className={styles.quizFeedback + (feedback ? ` ${styles.quizFeedbackBon}` : ` ${styles.quizFeedbackMauvais}`)}>
                      {feedback ? `Bonne réponse — +${question.xp} XP` : "Mauvaise réponse — réessayez ou demandez avis à une personne habilitée."}
                    </p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>

        {quizFinish ? (
          <div className={styles.quizBilan}>
            <strong>Bilan : {correctCount}/{QUESTIONS.length} bonnes réponses</strong>
            <p>
              {correctCount === QUESTIONS.length
                ? " Certification réussie : vous maîtrisez les règles critiques de la console."
                : " Une ou plusieurs réponses sont fausses. Relisez les sections concernées avant d’utiliser les outils en production."}
            </p>
          </div>
        ) : null}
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

      <PanneauConsole
        titre="Évaluer votre expérience"
        description="Votre note reste sur cet appareil uniquement : elle n’est transmise nulle part."
      >
        <div className={styles.evaluation}>
          <div className={styles.noteRow} role="radiogroup" aria-label="Note de 1 à 5">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={note === n}
                className={styles.noteEtoile + (n <= note ? ` ${styles.noteEtoileAcquise}` : "")}
                onClick={() => setNote(n)}
              >
                ★
              </button>
            ))}
          </div>
          <p>
            {note === 0 && "Cliquez sur une étoile pour noter le guide."}
            {note === 1 && "Excellent-faible : manque peut-être d'exemples concrets."}
            {note === 2 && "Bon point de départ : plus d'action visuelle aiderait."}
            {note === 3 && "Solide : les rubriques sont claires."}
            {note === 4 && "Très utile : entrée rapide dans les sections importantes."}
            {note === 5 && "Indispensable : le guide prépare à l'action dans la console."}
          </p>
          <p className="muted">Note conservée sur cet appareil uniquement ; elle n’est envoyée nulle part.</p>
        </div>
      </PanneauConsole>
    </div>
  );
}
