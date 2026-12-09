# Centre de contrôle et IDE MGS — cible VPS

## Principe

Le VPS devient le plan de contrôle et l’atelier d’exécution. Vercel reste la publication des interfaces, GitHub la copie de code et la revue externe. Aucun code fourni par un client ne s’exécute directement dans le processus API principal.

## Expérience attendue

1. Sélecteur d’espace client et de projet.
2. Explorateur de fichiers avec recherche globale, favoris et fichiers récemment ouverts.
3. Éditeur multi-onglets avec coloration, autocomplétion, formatage, recherche/remplacement et raccourcis clavier.
4. Brouillon local puis brouillon serveur versionné.
5. Diff avant chaque écriture.
6. Commit atomique sur une branche dédiée au client.
7. Prévisualisation isolée avant publication.
8. Journaux de build, tests et déploiement visibles dans la console.
9. Pull request ou validation manuelle avant production.
10. Historique, restauration et comparaison de versions.

## Architecture VPS

- `mgs-vps` authentifie l’utilisateur, vérifie le tenant, la permission et le code personnel pour les mutations sensibles.
- Un workspace isolé par tenant/projet est créé dans un volume temporaire non partagé.
- Le worker d’exécution utilise un conteneur éphémère sans accès au réseau interne, sans secrets du VPS et avec CPU, mémoire, disque et durée plafonnés.
- Les sorties sont journalisées, nettoyées des secrets et conservées selon une durée limitée.
- Le processus API ne lance jamais `shell`, `eval` ou une commande arbitraire.
- Le stockage durable des fichiers de travail est versionné et sauvegardé ; les fichiers temporaires sont supprimés après expiration.

## Garde-fous obligatoires

- Les `.env`, clés privées, tokens, certificats et fichiers de credentials ne sont jamais affichés ni exécutés.
- Le terminal ne propose que des commandes de projet explicitement autorisées (`npm test`, `npm run lint`, `npm run build`, outils de formatage et diagnostics).
- Les commandes doivent être exécutées dans le workspace du tenant, jamais dans `/srv/mgs` ou dans le conteneur API.
- Les quotas sont appliqués côté serveur, pas dans le navigateur.
- Tout changement de production exige une revue, un diff, une confirmation récente et un plan de retour arrière.
- Une erreur de build bloque la publication et reste visible ; elle ne devient jamais un succès local.
- Chaque mutation produit une entrée d’audit avec tenant, utilisateur, branche, fichiers et résultat, sans secret ni contenu sensible.

## Phases de réalisation

### Phase 1 — cohérence du centre de contrôle

- Une route MGS/VPS par ressource.
- Création client transactionnelle : tenant + propriétaire + invitation facultative.
- Permissions `clients.view` et `clients.manage` séparées.
- Fiches client, membres, sites, abonnement, statut et journal reliés au même tenant.
- États chargement, vide, erreur, suspendu et archivé cohérents.

### Phase 2 — IDE de lecture et brouillons

- Déplacer l’exploration et la lecture vers un service VPS de workspace.
- Recherche de fichiers serveur avec limites.
- Brouillons versionnés et verrouillage optimiste.
- Diff fiable, restauration et historique.

### Phase 3 — validation isolée

- Worker conteneurisé dédié par exécution.
- Commandes autorisées et quotas.
- Tests, lint, build et aperçu temporaire.
- Logs filtrés et téléchargement de rapports.

### Phase 4 — publication contrôlée

- Branche de développement par espace/projet.
- Commit atomique.
- Revue obligatoire.
- Déploiement Vercel ou cible autorisée uniquement après validation.
- Sonde post-déploiement et rollback vérifié.

## Ce qui nécessite l’intervention du propriétaire

- Fournir DNS et fournisseur e-mail.
- Autoriser les comptes GitHub/Vercel lorsque l’intégration est nécessaire.
- Valider les premières publications de production.
- Enrôler les administrateurs TOTP.

Tout le reste — code, API, contrats, permissions, interface, tests, workers, journaux et déploiement — peut être préparé et vérifié par l’agent.
