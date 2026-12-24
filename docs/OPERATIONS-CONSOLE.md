# Opérations depuis le centre de contrôle

Guide d'exploitation de tout ce qui se fait depuis la console MGS, sans ouvrir
Vercel, GitHub ni le VPS. Les secrets ne figurent pas ici.

## Principes non négociables

1. **Aucune opération de base de données depuis la console.** Le schéma, les
   migrations et les sauvegardes vivent dans `mgs-vps` ; la console relaie
   seulement l'état de la base via `/api/admin/development/base-de-donnees`.
   Aucun SQL arbitraire n'est exécuté depuis Vercel.
2. **Le code personnel** (phrase de sécurité, 8 caractères) est exigé par toutes
   les opérations qui modifient quelque chose ; un simple « oui » dans un modal
   n'accorde rien.
3. **Les valeurs des variables d'environnement ne quittent jamais le serveur.**
   La console affiche la clé, les cibles, le type et les dates — jamais le contenu.
   Création : toujours en `encrypted` ; lecture : Vercel chiffre au repos.
4. **Le journal d'audit** (visible par les rôles qui y ont accès) enregistre
   chaque opération, avec l'avant/après quand il est lisible.
5. **Une saisie exacte est exigée** pour les opérations destructives : nom du
   site, clé de variable, `#numéro` de PR, `migrer`.

## Carte des opérations

### Par site — fiche du site → onglet « Développement »

| Opération                     | Effet                                                                                  | Garde-fous                                                       | Permission                                                                     |
| ----------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Redéployer en production      | Reconstruit le dernier déploiement READY (config courante)                             | code personnel ; saisie : oui (confirmation)                     | `vercel.deploy`                                                                |
| Rétablir                      | Repinte les alias de production vers un déploiement READY existant ; **aucun rebuild** | code personnel ; saisie du nom du site                           | `production.deploy`                                                            |
| Annuler un déploiement        | Stoppe une mise en file / une construction ; irréversible                              | code personnel ; suffixe de l'identifiant                        | `vercel.deploy`                                                                |
| Variables d'environnement     | Lister (jamais les valeurs), ajouter, remplacer, supprimer — toujours `encrypted`      | code personnel ; écritures : double contrôle credentials+secrets | lecture `vercel.view` ; écrire : `sites.credentials.manage` + `secrets.manage` |
| Domaines personnalisés        | Lister, ajouter (challenge TXT affiché), vérifier, retirer (DNS jamais modifié)        | code personnel ; écritures                                       | `vercel.view` ; écrire : `sites.manage`                                        |
| Suppression de branche GitHub | Retire une branche du dépôt ; la branche par défaut est refusée                        | code personnel ; nom exact                                       | `github.manage`                                                                |
| Fermeture de PR               | Ferme une pull request sans fusionner                                                  | code personnel ; `#numéro`                                       | `github.manage`                                                                |

### Plateforme — panneau « Développement » → carte « Base de données de production »

La console affiche l'état relayé par `mgs-vps`
(`GET /api/admin/development/base-de-donnees` → `GET /v1/admin/development/base-de-donnees`).
Les migrations, sauvegardes et restaurations s'exécutent côté `mgs-vps`
(voir `mgs-vps/docs/runbook.md` et `mgs-vps/docs/sauvegardes.md`). La console
n'expose ni lancement de migration, ni snapshot, ni restauration.

## Déroulés types

### « Le site client est cassé après un déploiement »

1. Ouvrir la fiche du site → Développement → lire le dernier déploiement et
   ses logs (« Lire les logs »).
2. Si le code est bon et le projet est resté sain : **Rétablir** la version
   précédente READY. La production suit en quelques secondes, sans rebuild.
3. Si la config (variable) a changé : corriger la variable d'environnement,
   puis **Redéployer**.
4. Vérifier `/api/health` et l'URL publique en navigation privée.

### « J'ai fait une erreur sur la base »

1. **Ne jamais** rejouer une migration à l'aveugle : corriger la migration dans
   `mgs-vps` avant de la réappliquer.
2. S'il faut revenir en arrière : suivre `mgs-vps/docs/sauvegardes.md` et
   restaurer un dump dans une base temporaire sur le VPS avant toute bascule.
   La console n'exécute ni migration ni restauration — une restauration de
   production exige une intervention humaine sur le VPS.
3. Journaliser l'incident (qui, quoi, quand).

### « Une PR est-elle prête à fusionner ? »

La vue détail GitHub affiche désormais l'état CI de chaque PR ouverte
(CI verte / en cours / échouée / pas de CI), issu des check-runs et des commit
statuses de GitHub. Ne jamais fusionner une PR avec « CI échouée ».

## Commandes de contrôle

- `GET /api/health` — sonde de la console (API MGS et base joignables).
- `GET /v1/admin/development/base-de-donnees` — état de la base relayé par
  `mgs-vps`.
- Logs et migrations : `mgs-vps/docs/runbook.md` ; sauvegardes :
  `mgs-vps/docs/sauvegardes.md`.
- Journal d'audit (rôles autorisés) — chaque opération de la table ci-dessus y
  laisse une entrée (`site_redeploie_production`, `variable_env_*`,
  `domaine_projet_*`, `branche_developpement_supprimee`, `pull_request_fermee`,
  `production_retablie_sur_deploiement`, `deploiement_annule`).

## Limites connues (honnêteté)

- Le `MGS_GITHUB_TOKEN` doit porter la portée `workflow` ; sinon le lancement
  d'un workflow depuis la carte renvoie un 403 explicite avec la marche à suivre.
- Les sauvegardes de production sont gérées par `mgs-vps` (voir
  `mgs-vps/docs/sauvegardes.md`) ; aucune n'est déclenchée ni restaurée depuis
  la console.
