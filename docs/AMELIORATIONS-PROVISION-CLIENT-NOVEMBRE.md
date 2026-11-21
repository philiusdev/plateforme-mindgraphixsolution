# Améliorations — « Nouveau client depuis un dépôt » — novembre 2026

Ce document rend compte des améliorations appliquées au flux de création de
nouveaux clients, avec preuves et état de vérification. Précédents lots (centre
de contrôle, reprise de connexion) : merges sur les PRs #215, #216, #217.

## Améliorations mises en œuvre

### 1. Reprise lorsqu'un dépôt existant est déjà rattaché à un site

**Problème** : l'API refuse le rattachement (`409 Ce dépôt GitHub est déjà
associé à un site`), aucun site identifié pour l'utilisateur.

**Solution** : la route renvoie `code: "REPOS_ASSEZ_SITE"` + `site_id`, et le
modal affiche « Ouvrir le site client » (lié à l'onglet `#sites`).

**Preuves** : `tests/admin-provision-recovery.test.mjs` sur les deux fichiers.

### 2. Propositions de reprendre un identifiant pris

**Problème** : au 409 (`23505`), l'utilisateur doit finder lui-même
un autre identifiant de client.

**Solution** : le serveur vérifie automatiquement les slugs libres et en renvoie
dans la réponse 409 (`suggestions` : `slug-2`, `slug-3`, … jusqu'à 5). Le modal
affiche un bouton « Reprendre un nom disponible » par suggestion.

### 3. Retentative après erreur de création

**Problème** : suite à une erreur d'API, le message apparaissait sans qu'aucune
action n'aille à répondre — l'utilisateur devait rouvrir le modal.

**Solution** : un bouton « Réessayer » dans la zone d'erreur, avec
`provisionner(event?)` réutilisable.

### 4. Avertissement proactif si aucun connecteur GitHub n'est visible

**Problème** : l'erreur survenait à la création (messages nettes mais tardives).

**Solution** : aperçu prioritaire dans le formulaire — dès qu'aucun connecteur
GitHub visible et le déploiement Vercel est demandé, un avertissement
explique que l'hébergement ne pourra pas fonctionner sans connecteur (Développement
» Comptes fournisseurs, ou le compte unique serveur).

### 5. Audit des boutons (accessibilité — type explicite)

`tests/admin-panneaux-ux.test.mjs` rend accessible deux vérifications sur les
panneaux : tous les boutons spécifient un `type` attribut (`button`, `submit`,
`reset`), et le type est toujours dans cet ensemble — scan statique présent
sur tous les composants `components/admin-*.tsx` et `components/admin/*.tsx`.
Résultat : audit vert, no changes nécessaires sur la branche actuelle.

## Preuves reproductibles

```
npm run test:admin        # 756/756 pass, 0 fail (tests/admin-*.test.mjs)
npx tsc --noEmit          # 0 erreur
npm run lint              # 0 erreur
npm run migrations:verifier  # symétrie respectée
npm run build             # builds OK
```

## Interprétation retenue de « nouveau site de démo »

Aucun concept de site de démo autonome n'existe dans la plateforme — le flux
qui crée les sites par défaut d'un nouveau client provisionné est le flux
« Nouveau client depuis un dépôt » étudié dans cette note (le nouveau client
est associé par défaut à un site public, publié sur Vercel quand possible).

## Suivi

Suivi des améliorations du centre de contrôle : `docs/ETAT-DU-PROJET.md`.
