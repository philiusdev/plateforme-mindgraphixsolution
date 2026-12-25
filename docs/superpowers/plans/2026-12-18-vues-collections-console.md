# Plan — Vues Liste/Grille des collections du centre

## Goal
Donner un choix explicite Liste/Grille aux collections administratives prévues par le design, sans changer les données, filtres, permissions ni actions métier. Préserver le rendu initial de chaque écran et ses adaptations responsive.

## Architecture
- Ajouter un petit sélecteur partagé `ModeAffichage` dans `components/ui`, contrôlé par le composant appelant, avec deux boutons MGS accessibles (`role="group"`, `aria-pressed`) et le libellé « Mode d’affichage ».
- Ajouter à `TableauDonnees` un mode contrôlé facultatif. En mode Liste, rendre le tableau et conserver les cartes compactes uniquement aux breakpoints où le fallback existant les utilise; en mode Grille, rendre les cartes et ne pas exposer le tableau. Sans nouveau mode, les appels hors portée gardent leur comportement actuel.
- Chaque collection garde un état local temporaire (pas de stockage global/localStorage). Les écrans actuellement en cartes forcées commencent en Grille; Clients et les écrans `carteMobile` commencent en Liste, avec le fallback responsive existant. Sites et Propositions commencent en Grille.
- Ajouter le contrôle aux collections: Sites, Journal, Espaces, Clients, Devis (liste seulement), Facturation, Registre, Propositions, Sécurité et Sessions. Dans Sécurité et Facturation, chaque collection est indépendante. Les filtres, tris, pagination, recherche, expansion, menus et actions restent dans leurs composants actuels.
- Sites, Clients et Propositions gardent leurs vues personnalisées. Réutiliser leurs données et callbacks; la Grille est réellement en cartes, la Liste en lignes compactes. Ne pas ajouter de requête GitHub/Vercel ou changer la portée des API.
- Exclure Messages, Activité, formulaires, tableaux de bord et les tableaux de lignes dans les fiches/détails (dont les lignes du devis/contrat).
- Garder le fallback actuel des `carteMobile`, notamment Espaces à 1280px; à chaque viewport, une seule présentation doit être perceptible et exposée dans l’arbre accessible.

## Tech Stack
Next.js 16.4.6, React 19.3.1, TypeScript, composants MGS existants (`Bouton`, `TableauDonnees`), CSS global/modules et tests Node `.mjs` avec `--experimental-strip-types`. Aucune dépendance de test ou UI nouvelle.

## Spec
`docs/superpowers/specs/2026-12-16-centre-controle-vps-design.md`, sections Goals, Présentation des collections, contraintes et preuves.

## Global Constraints
- Aucun changement des données métier, migration destructive, arrêt de service ou déploiement sans validation et preuve explicite.
- Les appels admin restent same-origin; pas de secrets côté navigateur. Toute donnée de signature reste derrière les mêmes permissions et traces d’audit.
- S’appuyer sur les composants, styles, types et tests existants; ne pas ajouter de dépendance.
- Vérification finale ciblée puis générale: tests UI ciblés, tests du relais et autorisation/audit, `npm run lint`, `npx tsc --noEmit`, `npm run migrations:verifier`. Aucune vérification live de production n’est prétendue par ces contrôles.

## Review Focus
1. [ ] **Une seule variante accessible.** La sélection et le rendu n’exposent pas simultanément table et cartes; vérifier le nouveau contrat dans `tests/admin-mode-affichage.test.mjs` (Task 1).
2. [ ] **Actions et autorisations inchangées.** Les deux modes gardent les mêmes callbacks/menus et masquages par rôle; vérifier les tests des écrans touchés (Tasks 2–3).
3. [ ] **Modes initiaux et responsive conservés.** Cartes forcées en Grille par défaut, Espaces/Registre-administrateurs gardent leur fallback de largeur; vérifier `admin-console-responsive.test.mjs` et `admin-site-menu.test.mjs` (Task 3).
4. [ ] **Filtres, recherche et pagination indépendants du mode.** Vérifier `admin-journal-ui.test.mjs`, `admin-clients-liste.test.mjs` et `admin-propositions.test.mjs` (Tasks 2–3).
5. [ ] **Lisibilité et accessibilité MGS préservées.** Groupe nommé, boutons `aria-pressed`, focus clavier visible, cartes/contrastes existants; vérifier `admin-cartes-sobres.test.mjs`, `admin-design-console-coherence.test.mjs` et la vérification manuelle (Task 4).

## Implementation Plan

### Task 1 — Poser le contrat du sélecteur et du tableau (TDD)
**Fichiers:** nouveaux `components/ui/mode-affichage.tsx` et `components/ui/mode-affichage.module.css`; `components/ui/tableau.tsx`; nouveau `tests/admin-mode-affichage.test.mjs`.
1. Ajouter d’abord les assertions rouge du test Node pour le groupe « Mode d’affichage », boutons Liste/Grille accessibles, prop de mode contrôlée, rendu exclusif et comportement historique lorsque la prop est absente. Exécuter `node --experimental-strip-types --test tests/admin-mode-affichage.test.mjs`; échec attendu sur les contrats absents.
2. Ajouter le sélecteur minimal en réutilisant `Bouton` et les tokens/styles existants; aucune persistance ni dépendance requise.
3. Ajouter le mode facultatif à `TableauDonnees`; conserver `carteMobile`/`cartesToujours` sans changement pour les appels non migrés, et laisser le fallback responsive actif uniquement en mode Liste quand il est nécessaire.
4. Relancer la commande; résultat attendu: tests verts et aucune représentation non sélectionnée visible/accessible.

### Task 2 — Ajouter le sélecteur au Journal et aux tableaux administratifs partagés (TDD)
**Fichiers:** `components/admin-journal.tsx`, `components/admin-journal.module.css`, `components/admin-billing.tsx`, `components/admin-billing.module.css`, `components/admin-agency-devis.tsx` (liste devis seulement), `components/admin-agency-devis.module.css`, `components/admin-registre.tsx`, `components/admin-registre.module.css`, `components/admin-securite.tsx`, `components/admin-securite.module.css`, `components/admin/liste-espaces.tsx`, `components/admin/vue-sessions.tsx`, `components/admin/vue-sessions.module.css`, `components/admin/registre-admins.tsx`.
1. Étendre d’abord `admin-cartes-sobres.test.mjs` et `admin-console-responsive.test.mjs` pour échouer si les collections cibles n’offrent pas les deux modes, et pour exclure les lignes de contrat/détail du sélecteur. Lancer `node --experimental-strip-types --test tests/admin-cartes-sobres.test.mjs tests/admin-console-responsive.test.mjs`; échec attendu avant implémentation.
2. Ajouter l’état local et le sélecteur à chaque collection: par défaut Grille pour les usages `cartesToujours`, Liste pour Espaces et Registre-administrateurs (avec fallback responsive conservé); ne pas toucher à l’API ni au tableau de lignes de contrat.
3. Rendre uniquement le mode choisi, en gardant les colonnes, cartes, états vides/chargement, recherche, tri, pagination, actions et autorisations existants.
4. Relancer la commande ciblée puis `node --experimental-strip-types --test tests/admin-journal-ui.test.mjs`; résultats attendus: assertions vertes, pagination/CSV/menus du Journal inchangés.

### Task 3 — Ajouter les deux modes aux vues spécifiques Sites, Clients et Propositions (TDD)
**Fichiers:** `components/admin/tableau-sites.tsx`, `components/admin/panneau-sites.module.css`, `components/admin/panneau-clients.tsx`, `components/admin/panneau-clients.module.css`, `components/admin/panneau-propositions.tsx`, `components/admin/panneau-propositions.module.css`.
1. Ajouter des assertions rouge sur le sélecteur, les deux rendus et la préservation des interactions; lancer `node --experimental-strip-types --test tests/admin-site-menu.test.mjs tests/admin-clients-liste.test.mjs tests/admin-propositions.test.mjs tests/admin-design-console-coherence.test.mjs`.
2. Réutiliser le sélecteur partagé. Dans Sites, réutiliser le même calcul de propositions primaires/secondaires, les données déjà chargées, tri et filtres; aucune requête fournisseur additionnelle. Dans Clients, garder `renduLigneClient`/`FicheClient`, filtres et pagination serveur. Dans Propositions, garder expansion, portée par rôle et décisions owner-only.
3. Ajouter le rendu Liste compact et la Grille sans retirer de champs ou d’actions; mode initial: Sites/Propositions Grille, Clients Liste.
4. Relancer la commande ciblée; résultat attendu: anciens contrats fonctionnels verts et assertions de présentation vertes.

### Task 4 — Revue consolidée et validation
1. Vérifier manuellement dans un centre de contrôle déjà autorisé les modes, l’état initial, filtres/menus/focus clavier et les largeurs mobile/tablette/desktop; les tests E2E actuels n’ont pas de fixture authentifiée et ne prouvent pas ces interactions.
2. Exécuter les tests ciblés précédents, puis `npm run test:admin`, `npm run lint`, `npx tsc --noEmit`, `npm run migrations:verifier` et `npm run build`; résultat attendu: toutes les commandes passent. Aucun test ni déploiement de production n’est compris dans cette validation.

## Decision Gates
- Toute collection supplémentaire découverte pendant l’implémentation est signalée avant extension de portée.
- Si un mode ne peut pas préserver à la fois l’action métier et le fallback responsive/accessibilité sans dupliquer l’interface, arrêter et proposer la décision plutôt que masquer les contrôles.
