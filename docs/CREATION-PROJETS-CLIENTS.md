# Creer et deployer un projet client

La section **Clients et sites** peut provisionner un espace et un site MGS.
Pour automatiser aussi la creation du depot, le projet Vercel, ses variables
serveur et l'invitation de l'administrateur, configurer les acces suivants sur
le deploiement serveur de la plateforme. L'authentification des nouveaux sites
utilise un relais fixe heberge par MGS; aucun jeton Supabase Management n'est
necessaire.

## Secrets serveur requis

| Variable                   | Valeur                                                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `MGS_GITHUB_TOKEN`         | Jeton GitHub a duree limitee, autorise a lire le depot modele et a creer des depots prives sous le proprietaire configure |
| `MGS_GITHUB_OWNER`         | Utilisateur ou organisation qui recevra les depots clients                                                                |
| `MGS_GITHUB_TEMPLATE_REPO` | Depot modele au format `proprietaire/depot`; ce depot doit etre marque comme template                                     |
| `MGS_VERCEL_TOKEN`         | Jeton Vercel autorise a creer les projets et variables d'environnement                                                    |
| `MGS_VERCEL_TEAM_ID`       | Identifiant de l'equipe Vercel si le compte est une equipe                                                                |

Les variables Supabase publiques et `SUPABASE_SERVICE_ROLE_KEY` sont aussi
requises par l'application MGS. Aucun jeton GitHub, Vercel, Management ou cle de
service ne doit etre ajoute au navigateur ni au depot du client. Ne pas saisir
les secrets dans une commande shell ou un ticket.

Le jeton GitHub doit pouvoir generer un depot depuis le modele et creer un
depot prive sous `MGS_GITHUB_OWNER`. Le depot modele doit contenir le gabarit a
`templates/next-generic`; synchroniser le connecteur avant de le publier comme
template. L'integration GitHub du compte Vercel doit avoir acces aux depots
prives crees.

## Parcours de creation

1. Dans la console MGS, ouvrir **Clients et sites**, choisir le client, son
   identifiant, le nom et le type du site, puis selectionner un forfait
   compatible si necessaire. L'identifiant client est propose depuis le nom,
   reste modifiable et doit etre unique dans MGS.
2. Pour un site web, lorsque les prerequis GitHub/Vercel sont prets et que la
   creation automatique est activee, le nom du site est normalise en nom de
   depot, de projet Vercel et en domaine `https://<nom>.vercel.app`. Le nom de
   projet est limite a 50 caracteres; la console affiche le domaine prevu mais
   ne le reserve pas avant confirmation de la creation Vercel. Avant toute
   ecriture en base, la plateforme verifie que le depot et le projet sont
   libres : si l'un existe deja, la reponse est `409 NOM_DEJA_UTILISE`, aucun
   espace ni site n'est cree, et la console propose trois variantes deja
   verifiees des deux cotes. Si GitHub ou Vercel ne repond pas, la creation est
   refusee en `503` plutot que de laisser un site sans depot. Un nom libere par
   le renommage d'un depot est de nouveau disponible : GitHub repond encore
   `301` vers le nouveau nom, et la verification traite cette redirection comme
   un nom libre. Aucune URL publique preexistante n'est requise.
3. L'email de l'administrateur devient requis uniquement si la creation
   automatique est activee. Il reçoit l'invitation apres la creation du projet.
4. La plateforme cree le depot prive depuis le modele, cree le projet Vercel
   avec son dossier racine `templates/next-generic`, et installe les variables
   serveur du connecteur, le nom et le type du site, l'identifiant du site, l'URL
   Supabase partagee, la cle anonyme et l'email d'administration. Le modele
   affiche un squelette distinct pour boutique, vitrine et plateforme
   personnalisee. Il inclut aussi le relais securise des connexions/deconnexions
   vers « Clients · Activité » ; les secrets MGS restent côté serveur. Le
   catalogue, les paiements et les parcours métier restent à personnaliser.
5. La plateforme invite le premier administrateur. L'OTP ou le lien arrive
   d'abord sur le callback fixe de MGS; celui-ci retrouve l'URL HTTPS depuis
   l'enregistrement du site et y transmet le code. Aucun domaine Vercel client
   n'est ajoute dynamiquement a la liste Auth.
6. Vercel lance le build depuis le depot. Le premier deploiement doit atteindre
   l'etat **Ready** dans Vercel avant que l'administrateur puisse ouvrir le
   site. Copier les liens fournis dans le resultat de la console.

La création de l'espace client initialise aussi son identité e-mail : nom de la
boutique dans l'expéditeur et les messages, identité visuelle MGS, adresse de
réponse et couleurs par défaut. Les liens et boutons varient selon l'action
attendue (connexion, confirmation d'adresse, invitation ou récupération du
mot de passe); aucune configuration manuelle n'est nécessaire pour qu'un
nouveau site ait un modèle cohérent dès sa création.

Si le provisionnement de l'espace reussit mais que GitHub ou Vercel est
momentanement indisponible, la console conserve les identifiants techniques et
propose **Réessayer la création du projet** sans recréer le client. La requête
de reprise réutilise le nom du site et l'adresse administrateur saisis lors du
premier essai. Si le projet était déjà lié en base, la reprise renvoie ses liens
existants au lieu de créer un second dépôt ou projet. Vérifier l'invitation
initiale avant d'en demander une autre.

Le bouton de création est désactivé après le premier provisionnement pour
éviter de créer un doublon et de perdre l'affichage unique du secret. Copier et
enregistrer les identifiants immédiatement dans le gestionnaire de secrets du
projet client; ne pas compter sur la console pour les afficher à nouveau.

Le depot contient un squelette adapte au type choisi, pas un site personnalise
termine. Le contenu, les images, les produits et les regles metier du client
sont a adapter dans son depot. Le domaine `.vercel.app` est cree automatiquement ;
un domaine propre au client se rattache ensuite dans les reglages Vercel, puis
le domaine doit etre inscrit dans `sites.url` avant de l'utiliser pour les
liens de connexion. Le callback central lit cette valeur en base et n'accepte
jamais une URL de retour fournie par le navigateur.

Les sites de type **application/mobile** ne peuvent pas utiliser le gabarit
Next.js : le parcours n'active pas la generation automatique pour cette
categorie. Le modele Expo et sa passerelle serveur sécurisée restent à réaliser.

## Echec ou disponibilite partielle

La route `GET /api/admin/sites/deploy` indique quels secrets sont presents
sans renvoyer leurs valeurs. Si elle signale une configuration incomplete,
la console conserve le provisionnement simple du client/site et des identifiants
MGS, mais la creation GitHub/Vercel reste desactivee.

Une collision de nom est refusee, pas contournee silencieusement. Le callback
recherche le site par UUID dans la base et n'utilise jamais une destination
fournie par le navigateur; le domaine d'arrivee doit etre HTTPS. Le callback
MGS fixe doit rester autorise dans la configuration Auth Supabase (`site_url`
ou `additional_redirect_urls`). Les changements a cette allow-list sont geres
une fois dans la configuration Supabase, pas site par site.

Les identifiants MGS bruts ne sont jamais conserves dans les tables. Ils sont
transmis au projet Vercel comme variables protegees et le depot GitHub ne les
contient pas. La cle secrete est montree une seule fois dans la console MGS.
