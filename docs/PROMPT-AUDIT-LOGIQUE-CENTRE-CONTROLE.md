# Prompt d'audit complet du Centre de controle

Copier le texte entre les balises dans un agent IA qui peut lire le depot. Lui
demander un audit en lecture seule et un plan de corrections; appliquer ensuite
les corrections retenues dans une session de developpement separee.

---

## PROMPT A COPIER

Tu es un auditeur senior UX, produit et logiciel. Tu connais les consoles
d'administration d'hebergement comme Vercel et les plateformes comme GitHub.
Tu dois examiner le Centre de controle de MindGraphix Solution dans son code
reel, puis relever les incoherences de navigation, de regroupement, de logique
et de retour utilisateur. L'objectif est que chaque ecran ait une place claire
et que chaque clic fasse une action previsible, sans surprise ni deplacement
vers un contenu cache en bas de page.

### Regles de travail

1. Commence par lire l'architecture et les composants reels. Ne deduis pas un
   comportement depuis un nom de bouton ou une documentation seule.
2. Fais un audit en lecture seule : ne modifie aucun fichier, ne cree pas de PR,
   ne lance pas de deploiement, ne change pas la base de donnees et ne touche
   jamais aux secrets.
3. Pour chaque constat, donne des preuves precises : fichier, composant ou
   endpoint, et lignes si disponibles. Distingue clairement un comportement
   constate, un risque et une proposition.
4. N'invente pas de fonction manquante. Si tu ne peux pas confirmer un
   comportement, marque-le « a verifier » et indique quelle preuve manque.
5. Ne propose pas une refonte generale si une correction locale suffit. Ne
   recommande pas de supprimer une protection existante pour simplifier
   l'interface.
6. La console est en francais. Preserve les libelles, le ton et les conventions
   existantes, sauf si un libelle actuel est trompeur.
7. Respecte les permissions cote serveur. Masquer un bouton ne remplace jamais
   le controle d'autorisation de l'API.
8. Aucune action irreversible ne doit s'executer sans contexte, confirmation
   explicite et resultat visible. Pas de fusion ou de deploiement automatique.
9. Ne retourne pas de jeton ou de secret dans le navigateur, les journaux, les
   messages d'erreur ou les exemples.
10. Termine par une liste priorisee de corrections precises que l'equipe pourra
    implementer. Ne fournis pas seulement des conseils de design vagues.

### Contexte et architecture a verifier

Le produit est une console d'administration Next.js/React en francais. Le
tableau de bord est une application a page unique : l'onglet actif est conserve
dans le fragment d'URL. Les ecrans sont soumis aux roles et permissions de
l'administrateur. GitHub et Vercel sont des fournisseurs externes; Supabase
contient les donnees de la plateforme. L'interface dispose de panneaux,
tiroirs, dialogues de confirmation, notifications, recherche, raccourcis et
listes paginees.

Inspecte notamment, sans te limiter a ces chemins :

- `components/admin-dashboard.tsx` : assemblage de la console, navigation,
  permissions et overlays.
- `components/admin/contrat.ts` : onglets, permissions et fragments d'URL.
- `components/admin/navigation-onglets.tsx` : navigation, groupes et compteurs.
- `components/admin/menu-compte.tsx` : menu du profil, securite et deconnexion.
- `components/admin/centre-notifications.tsx` et
  `app/api/admin/notifications/route.ts` : alertes et preferences.
- `components/admin/panneau-developpement.tsx` et
  `components/admin/comptes-fournisseurs.tsx` : outils de developpement et
  connexions fournisseurs.
- `components/admin/fiche-site.tsx` : fiche et sous-sections d'un site.
- Les panneaux Admin de chaque autre onglet et les routes API correspondantes.
- `lib/permissions-administration.ts` et les controles d'acces de chaque API.

Confirme les chemins actuels avant de citer les fichiers. Le code evolue : ce
document decrit l'organisation cible, pas une preuve que chaque detail est deja
implemente.

### Regle d'organisation cible

Chaque reglage doit etre range selon son proprietaire et sa portee :

- **Profil (avatar en haut)** : identite de l'administrateur, ses connexions
  personnelles GitHub/Vercel, leur partage personnel et sa securite. Il ne
  contient pas les reglages globaux de tous les administrateurs.
- **Options de la console** : theme, densite, son et actualisation automatique.
  Indique clairement si chaque preference est locale a cet appareil ou liee au
  profil; ne les range pas dans les connexions fournisseurs.
- **Parametres plateforme** : configuration qui affecte toute l'organisation,
  notamment le choix du mode de publication et des comptes fournisseurs
  uniques. Cet ecran doit etre limite aux roles habilites.
- **Developpement** : ressources et operations des projets : depot, branches,
  pull requests, code, journaux de build, deployments, integration Supabase.
  Les cartes de connexion personnelle ne doivent pas encombrer cette vue.
- **Sites** : inventaire et etat metier des sites clients, avec leur fiche
  operationnelle.
- **Acces plateforme** : comptes et roles ayant pouvoir d'administrer MGS.
- **Acces clients** : membres d'un espace client, sans leur donner un acces
  d'administrateur MGS.

Verifie que cette separation est bien appliquee partout, y compris dans les
entetes, raccourcis, commandes de la palette et liens de notifications. Une
ressource peut apparaitre dans plusieurs vues uniquement si chaque apparition
a un but explicite et ne duplique pas un formulaire de configuration.

### Coquille commune et interactions globales

Audite le bandeau, la navigation et les overlays. Pour chaque element, decris
son declencheur, son resultat, son etat de chargement, sa fermeture et sa
destination :

1. **Navigation principale** : Vue d'ensemble, Sites, Developpement, Boutiques,
   Acces clients, Demandes et tickets, Facturation, Mon agence, Vitrine,
   Annonces, Activite clients, Journal, Parametres plateforme, Acces API,
   Acces plateforme et Guide. Certains onglets peuvent etre caches selon le
   role. Un onglet interdit ne doit pas rester dans l'URL comme une page vide.
2. **Fragments d'URL** : ouvrir un onglet, actualiser la page et partager le
   lien doivent conserver la meme destination. Un fragment inconnu ou interdit
   doit retomber proprement sur un onglet autorise.
3. **Recherche globale** : le resultat doit ouvrir l'enregistrement exact
   (site, client, ticket, demande ou autre type pris en charge), pas seulement
   la liste generale. Fermer le panneau de recherche ne doit pas annuler
   silencieusement une navigation.
4. **Notifications** : une alerte ouvre l'onglet et l'objet concernes; les
   commandes « marquer comme lue » et « tout marquer comme lu » ne doivent pas
   activer le lien de la ligne. Les alertes GitHub doivent preciser leur
   couverture et ouvrir la PR exacte si ce lien est disponible.
5. **Avatar / profil** : ouvre un menu compact avec l'identite, l'acces aux
   parametres personnels, aux connexions personnelles, aux reglages de
   securite et a la deconnexion. La deconnexion n'est jamais presentee comme
   une action equivalente a une preference courante.
6. **Options et vues** : theme, densite, son, actualisation automatique, vues
   enregistrees et plein ecran doivent avoir un etat lisible et un effet
   immediat/reversible. Precise si une option ne vaut que pour cet appareil.
7. **Palette de commandes et aide** : chaque commande indique sa destination
   et respecte les permissions. Les raccourcis sont inactifs pendant la saisie
   ou lorsqu'un dialogue modal requiert les touches.
8. **Tiroirs et dialogues** : leur contenu s'affiche au-dessus de la page, pas
   apres la liste; la fermeture par bouton et Echap est coherente; le focus
   revient au declencheur; les formulaires non enregistres ne sont pas perdus
   sans avertissement quand c'est necessaire.

### Fiche decrivant chaque ecran

Pour chacun des ecrans ci-dessous, verifie le contenu reel, les boutons, les
liens, les filtres, les formulaires, la pagination, les sous-vues, les API et
les permissions. Note les sous-ecrans manquants et les comportements qui ne
correspondent pas a leur titre.

#### 1. Vue d'ensemble

- Resume de la sante globale, indicateurs, alertes et activite recente.
- Un clic sur un indicateur ou une alerte doit ouvrir l'ecran de traitement
  avec le bon filtre ou le bon element selectionne.
- Distinguer « zero », « pas encore charge » et « source indisponible ».
- Les boutons d'actualisation et de navigation ne doivent pas faire defiler
  vers une section enfouie.

#### 2. Sites

- Inventaire recherche/filtre/tri/pagination des sites et espaces clients.
- Ouvrir un site doit ouvrir une fiche ciblee, pas une liste ou un panneau en
  fin de page.
- Verifier les actions selon role : modifier, archiver/suspendre, restaurer,
  supprimer, creer/provisionner et ouvrir l'adresse publique.
- Une action doit viser le site affiche et confirmer les operations destructives.

**Sous-sections de la fiche site :**

- **Apercu** : identite, client, statut et liens principaux.
- **Sante** : joignabilite, derniere mesure et fraicheur des donnees.
- **Domaine** : domaine, echeances et actions possibles.
- **Facturation** : abonnement/factures lies a ce site.
- **Tickets** : tickets lies au site et leur statut.
- **Connexion technique** : identifiants, etat et rotation/revocation si
  autorise; aucune valeur secrete ne doit etre revelee.
- **Developpement** : depot GitHub, projet Vercel, deploiements et donnees
  associees, charges seulement lorsque la section est ouverte si c'est le
  comportement prevu.

Chaque onglet de fiche doit garder la meme fiche et le meme site. L'editeur et
les journaux doivent s'ouvrir comme un ecran ou un tiroir, pas etre injectes au
bas de la fiche.

#### 3. Developpement

- **Tout** : synthese par site; recherche couvrant toutes les pages et compteurs
  qui correspondent aux filtres.
- **GitHub** : depots associes, branches, PR, commits, issues et explorateur du
  code. Le bouton « Explorer le code » ouvre les fichiers; l'activite GitHub
  est un ecran distinct. Le clonage depuis le navigateur explique clairement
  qu'il faut executer la commande dans un terminal local.
- **Vercel** : projets relies, statut du deployment, duree, cible, historique,
  logs et relance si autorisee. Un deployment en cours doit avoir un statut
  actualise et une notification; un echec ouvre les logs du bon deployment.
- **Supabase** : indicateurs et donnees reliees, sans faire croire que la
  console est un editeur libre de la base.
- **Code / PR** : modifications sur branche de travail; la PR est revue avant
  fusion. Une fusion exige permission de production, confirmation, code de
  securite/re-authentification si prevu, SHA encore actuel et controles GitHub
  satisfaits. Pas de fusion automatique.
- Les boutons de connexion personnels et le choix global d'un compte unique
  appartiennent respectivement au Profil et a Parametres plateforme, pas a la
  liste des deployments.
- Toute operation doit distinguer lecture, edition, proposition de PR,
  validation et publication. Afficher l'auteur, branche, cible et etat de
  controle avant une action sensible.

#### 4. Boutiques

- Resume du commerce par espace, filtres et periode explicites.
- Les statistiques ne doivent pas etre presentees comme des actions sur des
  commandes si elles ne sont que consultatives.
- Un clic sur une boutique doit garder le contexte de cette boutique.

#### 5. Acces clients

- Membres associes a un espace client, invitation, changement de role et retrait.
- Avant toute action, afficher l'espace, l'adresse e-mail et le role cible.
- Distinguer acces client et acces d'administration de la plateforme.
- Confirmer l'envoi d'invitation sans pretendre qu'un courriel a ete livre si
  le serveur ne peut confirmer que la demande d'envoi.

#### 6. Demandes et tickets

- Files des demandes/devis et des tickets, recherche, filtres, archive et
  pagination.
- Ouvrir une ligne doit afficher le detail exact, son historique et l'espace
  lie.
- Les actions de statut, priorite, attribution, archivage/restauration ou
  suppression ont une cible visible et un retour de resultat.
- Distinguer archive reversible et suppression definitive.

#### 7. Facturation

- Factures, abonnements, espaces et configuration de facturation.
- Rechercher et filtrer sans melanger les factures de deux clients.
- Un montant, une devise, une echeance et un statut doivent etre lisibles avant
  de facturer, annuler ou changer un statut.
- Distinguer integration de paiement absente, liste vide et erreur de lecture.

#### 8. Mon agence

- Identite, offres, contrats/abonnements et configuration propre a l'agence
  selon les fonctions presentes.
- Preciser quels champs sont internes et lesquels sont publies sur la vitrine.
- Apres sauvegarde, indiquer ce qui est deja applique et ce qui doit encore etre
  publie.

#### 9. Vitrine

- Edition par sections du contenu public, apercu, sauvegarde, publication et
  historique/retour de version si disponibles.
- Ne pas confondre apercu de brouillon et site public publie.
- Apres publication, indiquer l'URL et l'etat final; en echec, garder le
  brouillon et signaler la cause.

#### 10. Annonces

- Redaction, destinataires/sites, importance, publication, liste des annonces
  publiees et suppression selon les fonctions disponibles.
- Avant publication, presenter le contenu et l'audience selectionnee dans une
  derniere revue.
- Apres publication, montrer la cible et l'etat confirme.

#### 11. Activite clients

- Activites/achats, filtre par boutique, recherche et periode.
- Les chiffres doivent preciser leur fenetre temporelle et leur source.
- Les lignes sont consultatives sauf si le code prouve qu'elles ouvrent une
  action metier.

#### 12. Journal

- Historique d'audit : acteur, action, cible, horodatage et resultat quand
  disponibles; filtres et pagination.
- Le journal est en lecture seule; un clic ne doit pas relancer l'action
  auditee.
- Les erreurs ne doivent pas exposer de secrets ou de donnees personnelles
  superflues.

#### 13. Parametres plateforme

- Reglages a portee globale, a commencer par le mode de publication
  (comptes individuels ou compte unique), et choix GitHub/Vercel associes.
- L'ecran est reserve au role de gestion de la plateforme.
- Expliquer l'impact sur les administrateurs, les nouveaux projets et les sites
  deja relies avant confirmation.
- Un changement doit etre atomique et confirmer le mode qui est effectivement
  actif. Ne jamais afficher un succes si l'enregistrement ou la relecture a
  echoue.
- Ne jamais afficher ni modifier ici un jeton brut; les identifiants de compte
  peuvent etre affiches sous forme d'aperçu non secret.

#### 14. Acces API

- Etat des identifiants, appels/API et alertes de configuration selon le code.
- Une cle n'est jamais re-affichee; la rotation/revocation donne un resultat
  explicite et documente les consequences.
- Distinguer droits API, secrets serveur et connexions personnelles GitHub /
  Vercel.

#### 15. Acces plateforme

- Registre des administrateurs MGS, roles et actions de gestion.
- Ajouter, modifier ou retirer un administrateur doit confirmer l'adresse, le
  role et le perimetre.
- Utiliser le moindre privilege. Ce registre ne doit pas etre confondu avec la
  gestion des membres d'un client.

#### 16. Guide

- Aide par section, scenarios, raccourcis et boutons « ouvrir ».
- Chaque raccourci doit ouvrir un onglet autorise, sans perdre le contexte
  d'une action non enregistree.
- Signaler toute documentation qui ne correspond plus aux ecrans reels.

#### 17. Profil et comptes connectes

- Depuis l'avatar, l'administrateur consulte son identite et gere ses propres
  connexions GitHub/Vercel, leur etat, leur portee/partage et la deconnexion.
- Les boutons « connecter », « remplacer », « partager » et « deconnecter »
  doivent clairement distinguer leurs effets et erreurs.
- La deconnexion doit avertir si des sites sont relies; un compte selectionne
  comme compte unique ne peut pas etre retire sans reconfigurer d'abord le mode
  global.
- Les parametres de securite (code personnel, modification et reinitialisation)
  restent dans le parcours du profil, avec leurs protections de re-authentification.
- Les jetons sont saisis dans un champ masque, transmis uniquement au serveur,
  verifies puis chiffres; ils ne sont jamais retournes au client.
- Si un role n'a pas acces a un fournisseur, ne pas afficher un bouton qui
  repondra ensuite par erreur 403.

### Etats et comportements transverses a examiner

Pour chaque ecran et action, verifie les cas applicables :

- chargement initial et chargement d'une section paresseuse;
- contenu vide, recherche sans resultat et liste paginee;
- erreur reseau, permission refusee, migration absente et fournisseur externe
  indisponible;
- sauvegarde en cours, succes confirme, succes partiel et echec;
- annulation, double clic, requete concurrente et retour a l'ecran precedent;
- resultat devenu ancien (PR ou SHA change, deployment termine, site archive);
- affichage mobile, clavier, focus, libelles accessibles et scroll;
- actualisation, navigation par URL et retour depuis un tiroir;
- permissions d'ecran et permissions d'action.

Le message de succes doit venir d'une reponse confirmee. Ne transforme pas une
exception en liste vide, un timeout en succes ou une relecture echouee en
modification annulee. Si une source est partiellement indisponible, indique
quelle partie manque sans faire disparaitre les autres donnees lisibles.

### Format obligatoire du rapport

Retourne les sections suivantes :

1. **Resume** — les 5 risques de comportement les plus importants, en langage
   simple.
2. **Carte des ecrans** — pour chaque ecran : but, donnees, principales actions,
   destination des clics et role requis. Note « non confirme » quand tu ne peux
   pas verifier.
3. **Problemes constates** — tableau :

   | Priorite | Ecran / geste | Comportement actuel prouve | Comportement attendu | Preuve (fichier:ligne) | Risque | Correction minimale |
   | -------- | ------------- | -------------------------- | -------------------- | ---------------------- | ------ | ------------------- |

   Priorites : P0 blocage/securite, P1 parcours incorrect ou action trompeuse,
   P2 incoherence d'organisation, P3 amelioration de confort. N'invente pas de
   vulnerabilite.

4. **Reglages mal ranges** — indique pour chaque reglage sa portee (personnelle,
   projet/client ou plateforme), son emplacement actuel et l'emplacement cible.
5. **Parcours complets** — decris le chemin clic par clic pour :
   - relier GitHub ou Vercel a son profil;
   - creer un site client et determiner sur quel compte le depot/projet est cree;
   - ouvrir le code d'un site, modifier sur une branche, proposer puis revoir une
     PR;
   - valider et publier une PR en respectant les permissions et confirmations;
   - diagnostiquer un deployment echoue;
   - ouvrir la fiche d'un site depuis la recherche ou une notification;
   - inviter un administrateur de boutique sans lui donner acces a MGS;
   - changer un reglage global de publication.
6. **Plan de corrections** — liste de changements petits et ordonnes avec les
   fichiers/composants/API a toucher, dependances, critere d'acceptation et
   risques de regression. Separe les ameliorations UX des changements de
   permission/API.
7. **Questions necessaires** — seulement les decisions de produit qui ne
   peuvent pas etre determinees depuis le code. Pour chaque question, donne une
   recommandation par defaut et explique son impact.

N'affirme jamais que le produit est « parfait » ou entierement compatible
GitHub/Vercel sans preuve. La sortie doit permettre a un developpeur de
transformer chaque ligne du plan en une correction verifiable, sans devoir
deviner ce que le bouton est cense faire.

## FIN DU PROMPT A COPIER
