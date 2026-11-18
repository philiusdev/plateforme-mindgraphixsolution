# Direction artistique du cockpit

Ce document décrit la refonte visuelle du centre de contrôle
(`plateforme-mindgraphixsolution`) : les références retenues, la grammaire
commune, la couverture écran par écran, et les garde-fous d'accessibilité et de
performance. Il ne remplace pas [`ETAT-DU-PROJET.md`](ETAT-DU-PROJET.md) pour
l'état fonctionnel de la plateforme.

## 1. Intention

La console n'est pas une vitrine : c'est un poste de conduite. L'opérateur y lit
des états, compare des chiffres, ouvre des dossiers et prend des décisions. La
refonte cherche donc trois choses, dans cet ordre :

1. **La lisibilité instrumentale** — chaque trait, chaque couleur et chaque
   mouvement doit porter une information ou guider l'œil. Rien de décoratif ne
   prend la place d'une donnée.
2. **La continuité de lecture** — un même vocabulaire visuel relie la connexion,
   la navigation, les panneaux, les tableaux, les formulaires et les dialogues.
   L'opérateur n'apprend pas une nouvelle interface à chaque écran.
3. **La crédibilité cinématographique** — l'interface emprunte aux cockpits de
   _Interstellar_, de _The 100_ et de _The Ark_ sans devenir un décor : les
   références servent la lecture, elles ne la remplacent pas.

## 2. Références et ce qui en est retenu

| Référence      | Ce qui est emprunté                                                                                 | Ce qui est écarté                                                         |
| -------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| _Interstellar_ | sobriété instrumentale, cadres fins, informations techniques en petites capitales, hiérarchie calme | les écrans presque vides, les polices trop larges pour un tableau de bord |
| _The 100_      | terminaux d'ingénierie, voyants de liaison, tableaux compacts, vert/ambre de statut                 | le côté rustique, les contrastes volontairement dégradés                  |
| _The Ark_      | cyan holographique, panneaux translucides, balayages radar, lignes de balayage                      | l'accumulation d'effets, le texte lumineux sur fond clair                 |

La synthèse retenue est donc : **structure calme d'_Interstellar_, lecture
d'ingénierie de _The 100_, signal cyan de _The Ark_.**

## 3. Grammaire visuelle

### Couleurs

| Rôle            | Jeton                            | Usage                                                                  |
| --------------- | -------------------------------- | ---------------------------------------------------------------------- |
| Signal          | `--hud-cyan`                     | télémétrie, filets, état de liaison, focus, onglet actif               |
| Marque / action | `--primary` (orange)             | boutons principaux, marque, accents d'action                           |
| Succès          | `--hud-vert`                     | liaison nominale, états sains                                          |
| Attention       | `--hud-ambre`                    | latence dégradée, avertissements doux                                  |
| Incident        | `--hud-rouge`                    | liaison perdue, erreurs, cadre d'alerte                                |
| Lecture         | `--ink`, `--ink-doux`, `--muted` | texte porteur d'information, jamais remplacé par une couleur de signal |

Le cyan ne remplace pas l'orange : il porte l'état et la mesure. L'orange reste
la couleur d'action et d'identité. Cette séparation évite qu'un simple filet
cyan se lise comme un bouton.

Les micro-libellés ont deux registres. Le surtitre qui nomme une page ou un
panneau porte l'accent dans sa variante vive (`--hud-cyan-vif`), parce que
l'accent de base n'atteint pas 4,5:1 sur le fond noir à 10,5 px. Les libellés de
rangement — groupes de navigation, libellés d'indicateurs, en-têtes de tableau,
libellés de filtre et de champ — restent neutres (`--muted`, `--ink-doux`) :
répétés partout, ils couvraient l'écran d'orange et retiraient à l'accent sa
valeur de signal.

Les jetons sont définis deux fois, pour le thème sombre et pour le thème clair
(`[data-theme="light"]`). En thème clair, le cyan est assombri
(`#0e7490`) et les décors (étoiles, halos) sont neutralisés ou atténués.

### Typographie

- **Geist Sans** pour le texte de lecture.
- **Geist Mono** pour les micro-libellés, les clés de télémétrie, les chiffres,
  les codes, les états et les en-têtes de tableau.
- Les micro-libellés sont en capitales, avec un interlignage de lettres mesuré.
  Ils restent à **11 px minimum** pour les libellés de formulaire et de
  télémétrie, et ne descendent pas sous **10,5 px** pour les pieds de navigation.
- Les libellés de connexion sont remontés à **12 px** : la connexion est lue une
  fois, dans un moment où l'attention est ailleurs.

### Géométrie

- Filets fins, coins légèrement arrondis, cadres d'angle sur le pourtour du
  `main`.
- Grille tactique très discrète et poussière d'étoiles fixes en fond de page.
- Les panneaux, cartes, KPI, tableaux et dialogues partagent la même peau :
  filet cyan, fond légèrement teinté, ombre profonde, liseré supérieur.
- Le cadre du viseur suit la liaison : cyan quand la console parle au serveur,
  rouge quand le poste est hors ligne.

### Mouvement

| Mouvement              | Rôle                                          | Durée / règle                                   |
| ---------------------- | --------------------------------------------- | ----------------------------------------------- |
| Balayage vertical      | rappelle un écran balayé, donne la profondeur | lent, désactivé sous `prefers-reduced-motion`   |
| Radar du hero          | occupe le vide du panneau d'accueil           | rotation continue, coupée sous mouvement réduit |
| Pouls de liaison       | signale une mesure vivante                    | court, coupé sous mouvement réduit              |
| Arrivée de panneau     | accompagne un changement d'onglet             | 360 ms, décalage de 45 ms par bloc              |
| Ouverture de dialogue  | confirme l'apparition                         | 200 ms                                          |
| Toast                  | glisse depuis la droite                       | court                                           |
| Progression de lecture | montre la position dans la page               | liée au défilement, pas une animation autonome  |

Aucune animation ne dépasse quelques centaines de millisecondes. La console
reste un outil : le mouvement confirme une action, il ne retarde pas la
suivante.

## 4. Télémétrie réelle

La bande de télémétrie vit dans la barre d'état, à côté de l'heure de dernière
lecture : dans le bandeau, elle disputait la place au fil d'Ariane et à la
recherche, et repoussait les outils de compte sur une seconde ligne. Elle
n'affiche que des valeurs réelles :

| Champ           | Source                                                           |
| --------------- | ---------------------------------------------------------------- |
| État de liaison | `useEnLigne()` du shell                                          |
| Latence         | mesure de la dernière requête de la console                      |
| Heure UTC       | horloge du poste, formatée en `fr-FR`, fuseau `UTC`              |
| Cadence auto    | intervalle d'actualisation déjà choisi par l'opérateur, ou `off` |

Aucun chiffre n'est simulé. Le bloc est `aria-hidden` : une horloge qui change
chaque seconde dans une région lue par un lecteur d'écran serait du bruit. L'état
de la plateforme reste annoncé par le témoin de l'en-tête, qui possède déjà son
libellé accessible.

La télémétrie est masquée à **1280 px et moins** : elle disparaît avant que
l'en-tête ne manque de place, sans provoquer de débordement horizontal.

## 5. Couverture des écrans

La refonte est une **couche globale** (`app/cockpit-design.css`), pas une
réécriture des composants métier. Elle s'applique à tous les écrans qui
partagent les jetons et les classes de la console.

### Coque et navigation

| Élément                | Traitement                                                    |
| ---------------------- | ------------------------------------------------------------- |
| Navigation latérale    | rail de secteurs, groupes, onglet actif avec filet et lueur   |
| En-tête                | fil d'Ariane, recherche, télémétrie, statut, outils de compte |
| Barre d'outils         | filet haut, fond teinté, actions alignées                     |
| Fil d'Ariane           | marque, groupe et page courante en mono, contraste vérifié    |
| Pied de navigation     | état de liaison et version, en micro-libellé                  |
| Progression de lecture | filet cyan en haut de page, `aria-hidden`                     |

### Onglets métier

| Onglet              | Écrans et composants couverts                                                 |
| ------------------- | ----------------------------------------------------------------------------- |
| Vue d'ensemble      | hero d'accueil, radar, KPI, mesures, santé de la plateforme                   |
| Sites               | tableaux, filtres, fiche site, renouvellement d'identifiants, provisionnement |
| Boutiques           | panneau commerce, offres, abonnements                                         |
| Accès clients       | registre des accès, invitations, rôles                                        |
| Demandes et tickets | demandes, tickets, suivi de dossiers, filtres                                 |
| Facturation         | factures, encaissements, états de prestataire, dialogues de confirmation      |
| Mon agence          | configuration d'agence, offres, disponibilité du bouton flottant              |
| Vitrine             | contenu de vitrine, aperçus, éditeur                                          |
| Annonces            | brouillons, publication, historique                                           |
| Activité clients    | vues de suivi, graphiques et historiques                                      |
| Journal             | journal d'audit, filtres, pagination                                          |
| Accès API           | clés, secrets, états de sécurité                                              |
| Accès plateforme    | registre des comptes, rôles, confirmations fortes                             |
| Plateforme          | panneau superadmin, réauthentification, phrase de sécurité                    |

### Composants transverses

| Composant               | Traitement                                                                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Panneaux et cartes      | peau technique commune, liseré supérieur, fond teinté                                                                                                        |
| KPI                     | chiffre en mono, libellé neutre sur une ligne, lueur courte au survol                                                                                        |
| Tableaux                | en-têtes neutres en mono, chiffres alignés, ligne active avec filet cyan ; la colonne d'actions des sites reste collée au bord droit quand le tableau défile |
| Formulaires             | champs instrumentés, focus cyan, labels en petites capitales à l'encre douce ; les filtres d'état ont la hauteur du champ de recherche voisin                |
| Contrôles natifs        | cases, radios, curseurs et fichiers gardent leur apparence système                                                                                           |
| Boutons                 | gestes nets, lueur courte, jamais de texte en couleur faible ; un lien d'action (`.text-button`) reste en texte courant souligné                             |
| Badges et pastilles     | couleur + libellé, jamais la couleur seule ; fond à peine teinté, ton porté par le texte et le filet, largeur du libellé                                     |
| Notifications et toasts | glissement court, région live conservée                                                                                                                      |
| États vides             | message utile, pas un simple blanc                                                                                                                           |
| Dialogues et tiroirs    | verre de cockpit, voile flouté, liseré supérieur                                                                                                             |
| Palette de commandes    | champ de saisie en ligne, item actif avec filet cyan                                                                                                         |
| Menus options et compte | panneaux en verre, en-têtes séparés                                                                                                                          |
| Aide des raccourcis     | dialogue lisible, pas un calque décoratif                                                                                                                    |
| Chargement              | séquence d'initialisation orbitale, pas une attente anonyme                                                                                                  |

### Écrans publics

| Écran                | Traitement                                                                     |
| -------------------- | ------------------------------------------------------------------------------ |
| `/connexion`         | coque sans navigation, carte en verre, libellés à 12 px, balayage désactivable |
| `/connexion/termine` | même coque, transitions d'état                                                 |
| Chargement global    | marque orbitale, titre et détail de séquence                                   |
| 404                  | cadre de cockpit, message explicite, retour à la console                       |
| Erreur applicative   | même cadre, action de reprise                                                  |
| Impression           | cadres, balayages, télémétrie et progression masqués                           |

## 6. Accessibilité

- **Contraste** : le texte porteur d'information utilise `--ink`,
  `--ink-doux` ou `--muted`, jamais une couleur de signal seule. Les micro-libellés
  cyan sont réservés aux étiquettes courtes et aux mesures.
- **Focus** : `:focus-visible` est conservé et renforcé (filet cyan, halo). Les
  champs, boutons, onglets et dialogues restent atteignables au clavier.
- **Cibles tactiles** : les contrôles natifs ne sont pas redessinés ; les boutons
  conservent leur taille et leur espacement.
- **Information sans couleur** : les états de liaison, de santé et de statut
  portent toujours un libellé en plus de la couleur.
- **Mouvement réduit** : sous `prefers-reduced-motion: reduce`, les balayages, le
  radar, les pouls, les arrivées de panneaux, les animations de dialogue et les
  transitions de survol sont coupés. Les changements d'état restent immédiats et
  lisibles.
- **Lecteurs d'écran** : la télémétrie et les décors sont `aria-hidden` ; les
  régions live existantes (toasts, états d'action) sont conservées.
- **Zoom et largeur** : aucun débordement horizontal n'a été relevé à 1440,
  1281, 1024, 768, 390 et 320 px. Les décors s'effacent avant que le contenu ne
  manque de place.

## 7. Performance

- La couche est **un seul fichier CSS**, sans image de fond ni police
  supplémentaire : les décors sont des dégradés et des pseudo-éléments.
- Les animations sont portées par `transform` et `opacity` lorsque c'est
  possible, pour rester composées par le GPU.
- La télémétrie ne déclenche qu'un intervalle d'une seconde, nettoyé au
  démontage.
- Les décors coûteux (balayage, radar, étoiles) sont désactivés sous mouvement
  réduit, sous 900 px, et à l'impression.
- Aucune bibliothèque d'animation n'a été ajoutée.

## 8. Règles d'implémentation

1. **Ne pas réécrire les composants métier.** La refonte habille les classes et
   les jetons existants. Un besoin fonctionnel nouveau se traite dans le
   composant, pas dans la couche de design.
2. **Cibler les classes de modules sans dépendre de leur nom.** En production,
   Next.js hache les noms (`zMZ4bW_navigationConsole`) ; en développement, il
   conserve le chemin (`admin-dashboard-module__zMZ4bW__navigationConsole`). Les
   sélecteurs `[class*="_navigationConsole"]` fonctionnent dans les deux cas. Un
   sélecteur qui contient le nom du fichier (`palette-commandes`) ne fonctionne
   qu'en développement : il est interdit.
3. **Battre la spécificité des CSS modules.** Les modules sont chargés après
   `cockpit-design.css` ; à spécificité égale, le module gagne. Les overrides du
   shell sont donc préfixés par `main.dashboard`, ceux des dialogues par `body`.
4. **Ne pas cibler les contrôles natifs.** Les cases, radios, curseurs, fichiers
   et couleurs gardent leur apparence système : un fond HUD les rendrait moins
   reconnaissables.
5. **Une couleur ne porte jamais seule une information.** Ajouter un libellé,
   une icône ou un motif.
6. **Tout mouvement doit pouvoir s'arrêter.** Toute nouvelle animation entre
   dans le bloc `prefers-reduced-motion: reduce`.
7. **Les commentaires du code restent en français sans accents**, conformément
   à `AGENTS.md`. Ce document, lui, est accentué.

## 9. Validation

La refonte a été vérifiée avec :

```bash
npm run lint
npx tsc --noEmit
npm run migrations:verifier
npm run build
```

Puis par audits CDP sur un serveur de développement :

- balayage des 13 onglets (Vue d'ensemble, Sites, Boutiques, Accès clients,
  Demandes et tickets, Facturation, Mon agence, Vitrine, Annonces, Activité
  clients, Journal, Accès API, Accès plateforme) en thème sombre à 1440 et
  390 px et en thème clair à 1440 px : chaque onglet s'ouvre, un seul panneau
  est actif, aucun débordement de page et aucune erreur console ;
- absence de débordement horizontal à 1440, 1281, 1024, 768, 390 et 320 px ;
- télémétrie masquée à 1280 px sans débordement ;
- bande d'onglets défilante à 390 px : les cibles restent lisibles et
  atteignables sans réduire la taille du texte ;
- contrôles d'accessibilité de base : aucun bouton, lien ou champ sans nom
  accessible, aucun identifiant dupliqué, toutes les images ont un `alt`, un
  seul `h1` par écran ;
- thèmes clair et sombre ;
- état `hors-ligne` : cadre rouge et balayage en pause ;
- `prefers-reduced-motion` : radar, voyants, balayages et transitions coupés ;
- connexion et 404 : cadre, carte, libellés et absence de débordement ;
- palette de commandes, menus options et compte : panneaux en verre, focus et
  maintien dans l'écran à 1440 et 390 px ;
- aucun message d'erreur dans la console du navigateur.

## 10. Limites connues

- La couche habille l'existant : elle n'unifie pas les structures HTML propres à
  chaque panneau. Une refonte de composition reste un travail séparé.
- Les captures de référence ne sont pas versionnées ; ce document décrit les
  principes, pas une maquette pixel par pixel.
- Le rendu dépend des jetons de `app/globals.css` et de
  `components/ui/tokens.css`. Un changement de ces jetons doit être revalidé sur
  les deux thèmes.
