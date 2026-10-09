# Terminal de site sur runner GitHub ephemere

Le terminal MGS lance a la demande le workflow
`.github/workflows/site-runner.yml` sur un runner Linux GitHub-hosted standard.
Chaque execution utilise une VM GitHub ephemere et un conteneur projet
temporaire. Aucun VPS ni daemon Docker de MGS n'est necessaire.

## Isolation et limites

- Le workflow n'accepte que les commandes `npm` et `node`, avec arguments
  separes et sans shell. La route MGS reste reservee a `development.terminal`.
- Un identifiant opaque est passe au workflow. Un secret partage entre MGS et
  GitHub Actions signe la requete de snapshot; il n'apparait jamais parmi les
  entrees du workflow et n'est jamais transmis au conteneur de projet. Le ticket
  est consomme une seule fois en base et expire apres cinq minutes.
- Les snapshots sont limites a 128 fichiers, 2 Mio par fichier et 3 Mio au
  total. Les fichiers d'environnement d'exemple sont omis; seuls les medias
  binaires reconnus sous `public/` sont transmis tels quels. Les chemins
  sensibles et secrets probables sont refuses. Le code source n'est ni pousse
  dans le depot MGS ni conserve en artefact.
- La VM construit l'image runtime fixe a partir du Dockerfile versionne dans
  MGS, puis execute le projet avec `--network=none`, memoire 768 Mio, CPU 1,
  64 processus maximum, racine en lecture seule, capabilities supprimees,
  `no-new-privileges` et utilisateur non-root. La commande est arretee apres
  45 secondes.
- La VM est detruite par GitHub a la fin du job. Seul le fichier de resultat,
  sans secret injecte, est conserve en artefact prive pendant un jour.
- Sans reseau, `npm install` et les commandes qui telechargent des dependances
  ne fonctionneront pas. Les modifications du snapshot sont jetees.

Ces controles reduisent le risque mais ne constituent pas une preuve contre
une vulnerabilite du noyau ou du daemon Docker du runner GitHub. L'execution
peut lire et modifier le snapshot propre au site.

## Configuration requise

1. Le depot MGS doit etre prive, inclure le workflow et avoir Actions active.
   Restreindre les collaborateurs qui peuvent lire les executions et artefacts,
   et proteger la branche qui contient le workflow contre les modifications
   non approuvees.
2. Dans les variables Actions du depot runner, definir
   `MGS_SITE_RUNNER_BASE_URL` a l'origine HTTPS publique de MGS, sans chemin.
3. Dans l'environnement serveur MGS, definir :
   - `MGS_SITE_RUNNER_REPOSITORY` au format `proprietaire/depot-runner`;
   - `MGS_SITE_RUNNER_BRANCH` a la branche contenant le workflow (par defaut
     `master`);
   - `MGS_SITE_RUNNER_HMAC_SECRET` a une valeur aleatoire d'au moins 32 octets.
4. Le `MGS_GITHUB_TOKEN` serveur doit pouvoir lire les depots des sites,
   declencher le workflow (`Actions: write`) et lire les executions et
   artefacts (`Actions: read`). Garder ce jeton uniquement dans le gestionnaire
   de secrets MGS; il n'est jamais passe au workflow ou au conteneur projet.
   Ajouter la meme valeur HMAC comme secret Actions `MGS_SITE_RUNNER_HMAC_SECRET`
   dans le depot runner. Ne pas l'ajouter aux variables d'entree du workflow.
5. Pour rester sans frais, la commande doit consommer uniquement les minutes
   standard incluses dans le forfait GitHub du proprietaire du depot. Le depot
   prive consomme ce quota; GitHub Free inclut actuellement 2 000 minutes Linux
   par mois. Le service ne peut pas lire le quota restant ni controler les
   depenses globales du compte : regler la limite de depenses Actions du compte
   a 0 avant d'activer le terminal. Si le quota gratuit est epuise, GitHub doit
   bloquer les jobs plutot que de basculer vers un runner payant.
   La limite de depenses a zero doit etre verifiee dans les parametres de
   facturation GitHub avant d'activer cette integration; le code ne peut pas
   modifier ce reglage de compte.

## Flux et exploitation

La route MGS declenche le workflow puis le navigateur interroge son etat. Le
runner telecharge un ticket signe, recupere le snapshot, execute la commande,
publie un artefact prive a retention d'un jour et termine. Les commandes sont
limitees a cinq par minute et par administrateur/site. Le job GitHub a une
duree maximale de quatre minutes; un suivi qui depasse trois minutes est
annule par MGS.

Le worker Docker prive de l'ancienne conception n'est plus requis par cette
voie. Les fichiers Docker restent le runtime de projet versionne utilise par
le workflow GitHub.

## Assistant de code (optionnel)

L'editeur MGS peut demander une proposition de modification pour un maximum de
cinq fichiers texte (24 Kio chacun, 64 Kio au total). Le fichier ouvert est
inclus automatiquement; l'administrateur peut charger d'autres fichiers de la
meme branche de developpement. Rien n'est envoye avant confirmation dans
l'interface; les fichiers choisis et la demande sont transmis au fournisseur
configure. Les changements sont presentes par fichier comme brouillons et ne
sont jamais appliques sans action explicite de l'administrateur. Il peut
appliquer une proposition aux brouillons locaux, puis creer un commit atomique
pour un maximum de cinq fichiers (512 Kio au total) sur la branche de
developpement. Les chemins et secrets probables sont controles; chaque SHA est
reverifie avant l'ecriture pour refuser les fichiers modifies entre-temps.
Le commit n'atteint pas la branche de production et ne cree pas de pull request
ni de deploiement automatique.

L'assistant est desactive par defaut. Pour l'activer, renseigner cote serveur
MGS `MGS_CODE_AGENT_PROVIDER`, `MGS_CODE_AGENT_MODEL` et
`MGS_CODE_AGENT_API_KEY`. Les fournisseurs compatibles pris en charge sont
`openai`, `groq`, `openrouter`, `deepseek` et `together`. Verifier les tarifs,
quotas et conditions de confidentialite du fournisseur avant de le configurer :
aucune option gratuite ni limite de facturation n'est garantie par MGS. Aucun
appel IA n'est effectue tant que les trois variables ne sont pas configurees.
