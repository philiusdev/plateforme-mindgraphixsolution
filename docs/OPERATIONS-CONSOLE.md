# Opérations depuis le centre de contrôle

Guide d'exploitation de tout ce qui se fait depuis la console MGS, sans ouvrir
Vercel, GitHub ni Supabase. Les secrets ne figurent pas ici.

## Principes non négociables

1. **Aucun SQL n'est exécuté depuis le serveur de la console.** Les écritures
   de schéma passent par des workflows protégés (`workflow_dispatch`, confirmation
   manuelle explicite dans le formulaire GitHub), jamais par un `rpc` arbitraire.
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

| Opération                      | Effet                                                                                 | Garde-fous                       | Permission          |
| ------------------------------ | ------------------------------------------------------------------------------------- | -------------------------------- | ------------------- |
| Appliquer les migrations       | Lance `Base de donnees MGS` (`appliquer_migrations_production=true`)                  | code personnel ; saisie `migrer` | `production.deploy` |
| Sauvegarde complète (snapshot) | Lance `Sauvegarde production` : `pg_dump` complet, artifact privé du dépôt (30 jours) | code personnel                   | `production.deploy` |

L'état des derniers runs est affiché sur la carte (lien vers Actions), pour
vérifier le résultat plutôt que faire confiance au clic.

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

1. **Ne jamais** relancer les migrations à l'aveugle : les migrations sont
   rejouables (idempotentes par construction), mais une migration cassée doit
   être corrigée avant d'être réappliquée.
2. S'il faut revenir en arrière : restaurer l'artifact de sauvegarde manuellement
   **sur un projet Supabase séparé** (voir ci-dessous), comparer, puis planifier
   la bascule. La console n'exécute pas de restauration automatique — une
   restauration écrasant la production exige un cheval de paix humain supplémentaire.
3. Journaliser l'incident (qui, quoi, quand).

### « Restaurer un snapshot sur un projet séparé » (hors console, manuellement)

```bash
# 1. Télécharger l'artifact Actions → fichier sauvegarde-production.dump
# 2. Créer un projet Supabase temporaire (région identique de préférence), puis :
pg_restore --list sauvegarde-production.dump | head          # sanity check
pg_restore -h db.<REF>.supabase.co -U postgres -d postgres --no-owner -v sauvegarde-production.dump
# 3. Vérifier (counts, tables) puis basculer les secrets Vercel si besoin.
```

### « Une PR est-elle prête à fusionner ? »

La vue détail GitHub affiche désormais l'état CI de chaque PR ouverte
(CI verte / en cours / échouée / pas de CI), issu des check-runs et des commit
statuses de GitHub. Ne jamais fusionner une PR avec « CI échouée ».

## Commandes de contrôle

- `GET /api/health` — sonde complète (base, migrations, RLS, boutiques).
- **Actions → Base de donnees MGS** / **Actions → Sauvegarde production** —
  suivre les runs déclenchés depuis la carte.
- Journal d'audit (rôles autorisés) — chaque opération de la table ci-dessus y
  laisse une entrée (`site_redeploie_production`, `variable_env_*`,
  `domaine_projet_*`, `branche_developpement_supprimee`, `pull_request_fermee`,
  `production_retablie_sur_deploiement`, `deploiement_annule`,
  `migrations_production_lancees`, `sauvegarde_production_lancee`).

## Limites connues (honnêteté)

- Le `MGS_GITHUB_TOKEN` doit porter la portée `workflow` ; sinon le lancement
  d'un workflow depuis la carte renvoie un 403 explicite avec la marche à suivre.
- Un artifact de sauvegarde contient TOUTES les données de production ; il
  n'est lisible que par les personnes ayant accès au dépôt, et expire au bout
  de 30 jours.
- Une restauration de production n'est pas automatisée par conception.
