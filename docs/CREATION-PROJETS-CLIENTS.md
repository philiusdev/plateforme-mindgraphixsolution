# Creer et deployer un projet client

La section **Clients et sites** peut provisionner un espace et un site MGS.
Pour automatiser aussi la creation du depot, le projet Vercel, ses variables
serveur et l'invitation de l'administrateur, configurer les acces suivants sur
le deploiement serveur de la plateforme.

## Secrets serveur requis

| Variable | Valeur |
|---|---|
| `MGS_GITHUB_TOKEN` | Jeton GitHub a duree limitee, autorise a lire le depot modele et a creer des depots prives sous le proprietaire configure |
| `MGS_GITHUB_OWNER` | Utilisateur ou organisation qui recevra les depots clients |
| `MGS_GITHUB_TEMPLATE_REPO` | Depot modele au format `proprietaire/depot`; ce depot doit etre marque comme template |
| `MGS_VERCEL_TOKEN` | Jeton Vercel autorise a creer les projets et variables d'environnement |
| `MGS_VERCEL_TEAM_ID` | Identifiant de l'equipe Vercel si le compte est une equipe |
| `SUPABASE_ACCESS_TOKEN` | Jeton Supabase Management autorise a lire et modifier la configuration Auth du projet partage |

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

1. Dans la console MGS, ouvrir **Clients et sites**, choisir le client, le nom
   du site et son type, indiquer l'email de son premier administrateur et
   selectionner un forfait compatible si necessaire.
2. Le nom du site est normalise en nom de depot, de projet Vercel et en domaine
   `https://<nom>.vercel.app`. Le nom doit etre unique chez GitHub et Vercel ;
   s'il existe deja, choisir un nom de site distinct. Aucune URL publique
   preexistante n'est requise.
3. La plateforme cree le depot prive depuis le modele, cree le projet Vercel
   avec son dossier racine `templates/next-generic`, et installe les variables
   serveur du connecteur, l'URL Supabase partagee, la cle anonyme et l'email
   d'administration.
4. Elle ajoute le domaine exact du nouveau projet a l'allow-list Auth Supabase,
   puis invite le premier administrateur. Les OTP et liens sont envoyes par le
   fournisseur Auth configure.
5. Vercel lance le build depuis le depot. Le premier deploiement doit atteindre
   l'etat **Ready** dans Vercel avant que l'administrateur puisse ouvrir le
   site. Copier les liens fournis dans le resultat de la console.

Le depot contient un site vitrine generique, pas un site personnalise termine.
Le contenu, les images, les produits et les regles metier du client sont a
adapter dans son depot. Le domaine `.vercel.app` est cree automatiquement ;
un domaine propre au client se rattache ensuite dans les reglages Vercel, puis
l'URL exacte doit etre ajoutee a Auth Supabase avant d'utiliser ce domaine pour
les liens de connexion.

Les sites de type **application/mobile** ne peuvent pas utiliser le gabarit
Next.js : le parcours n'active pas la generation Vercel pour cette categorie.
Un gabarit Expo et sa passerelle serveur sont a realiser a part.

## Echec ou disponibilite partielle

La route `GET /api/admin/sites/deploy` indique quels secrets sont presents
sans renvoyer leurs valeurs. Si elle signale une configuration incomplete,
la console conserve le provisionnement simple du client/site et des identifiants
MGS, mais la creation GitHub/Vercel reste desactivee.

Une collision de nom est refusee, pas contournee silencieusement. Si le depot et
le projet sont crees mais que l'enregistrement d'Auth Supabase echoue, la
console conserve les ressources et montre l'erreur : ne pas supprimer le projet
Vercel ou le depot GitHub tant que le domaine figure dans l'allow-list Auth.
L'administrateur doit corriger les droits Management puis terminer la
configuration.

Les identifiants MGS bruts ne sont jamais conserves dans les tables. Ils sont
transmis au projet Vercel comme variables protegees et le depot GitHub ne les
contient pas. La cle secrete est montree une seule fois dans la console MGS.
