# Plan — Libellés MGS dans la fiche site

## Goal
Retirer les mentions visibles de Supabase dans la fiche site et nommer fidèlement les compteurs issus de PostgreSQL MGS, sans casser le champ API historique ni prétendre que la dépendance technique a disparu.

## Architecture
- Limiter le changement au texte rendu par `components/admin/fiche-site.tsx` et à ses tests.
- Remplacer le titre « Supabase » par « Base MGS partagée » et le fallback local de configuration par un message MGS cohérent avec le panneau Développement.
- Garder `Integrations.supabase`, `SupabaseEtat`, `libelleSupabase`, `tonSupabase`, `supabase.counts` et le champ wire API `supabase` inchangés. Ils restent des noms internes de compatibilité; le backend calcule ici des compteurs via PostgreSQL MGS.
- Conserver les compteurs, le badge de statut, le chargement/erreur, la route de lecture, les permissions et le nombre de requêtes. Ne pas modifier le panneau Développement, qui affiche déjà « Base MGS partagée ».

## Tech Stack
Next.js 16.4.6, React 19.3.1, TypeScript, composants MGS existants, tests Node `.mjs` statiques avec `--experimental-strip-types`. Aucune dépendance nouvelle.

## Spec
`docs/superpowers/specs/2026-12-16-centre-controle-vps-design.md`, sections Suppression graduelle de Supabase, Anti-goals et Contraintes et preuve.

## Global Constraints
- Aucun changement des données métier, migration destructive, arrêt de service ou déploiement sans validation et preuve explicite.
- Les appels admin restent same-origin; pas de secrets côté navigateur. Toute donnée de signature reste derrière les mêmes permissions et traces d’audit.
- S’appuyer sur les composants, styles, types et tests existants; ne pas ajouter de dépendance.
- Vérification finale ciblée puis générale: tests UI ciblés, tests du relais et autorisation/audit, `npm run lint`, `npx tsc --noEmit`, `npm run migrations:verifier`. Aucune vérification live de production n’est prétendue par ces contrôles.

## Review Focus
1. [ ] **Aucun libellé fournisseur trompeur dans la fiche.** Le titre et le fallback sont libellés MGS; test `admin-site-development.test.mjs`, tâche 1.
2. [ ] **Contrat wire intact.** Les compteurs et `Integrations.supabase` restent lus sans renommage d’API; assertions de compteurs/route dans `admin-site-development.test.mjs`, tâche 1.
3. [ ] **État absent/partiel toujours exact.** Le badge et les états d’erreur restent distincts et ne revendiquent pas une migration complète; tests de statut dans `admin-site-development.test.mjs`, tâche 1.
4. [ ] **Pas d’effet de bord réseau ou permissions.** La lecture développement garde la route et les gardes actuelles, sans requête additionnelle; tests d’intégration de fiche dans `admin-site-development.test.mjs`, tâche 1.
5. [ ] **Pas de purge des noms de compatibilité ni d’archives.** Les tests du panneau Développement continuent de confirmer les textes MGS et le champ interne; `admin-sans-supabase-ui.test.mjs`, tâche 2.

## Implementation Plan

### Task 1 — Exprimer le contrat d’affichage dans le test existant (TDD)
**Fichiers:** `tests/admin-site-development.test.mjs`.
1. Faire échouer le test qui nomme aujourd’hui la fiche « Supabase »: attendre le titre visible « Base MGS partagée » et le fallback local « La base MGS partagée n’est pas configurée. »; conserver les assertions sur `supabase.counts`, `supabase.project` et `/api/admin/sites/integrations`.
2. Mettre à jour le fixture d’intégration non configurée pour refléter le message générique MGS réellement envoyé par le backend; ne pas exiger que les identifiants internes disparaissent du code.
3. Lancer `node --experimental-strip-types --test tests/admin-site-development.test.mjs`; résultat attendu: échec avant le changement des textes, tout en confirmant le contrat data/API.

### Task 2 — Corriger uniquement les libellés rendus (TDD)
**Fichiers:** `components/admin/fiche-site.tsx`, `tests/admin-site-development.test.mjs`, éventuellement `tests/admin-sans-supabase-ui.test.mjs` si une assertion ciblée y est ajoutée.
1. Remplacer le titre et le fallback JSX par les libellés MGS convenus; conserver les helpers et champs internes Supabase, le badge, les compteurs, les erreurs backend génériques et le rendu configuré.
2. Ajouter/adapter l’assertion ciblée d’absence des anciens textes visibles, sans interdire les identifiants internes, la denylist sécurité ou les archives.
3. Relancer `node --experimental-strip-types --test tests/admin-site-development.test.mjs tests/admin-sans-supabase-ui.test.mjs`; résultat attendu: les textes visibles sont MGS, la route et les compteurs restent inchangés, tests verts.

### Task 3 — Validation consolidée
Exécuter `npm run test:admin`, `npm run lint`, `npx tsc --noEmit`, `npm run migrations:verifier` et `npm run build`; résultat attendu: commandes vertes. Ne lancer aucune vérification ou modification live et ne retirer aucun secret/alias en production.

## Decision Gates
- Le nom wire `supabase` et les helpers internes restent jusqu’à coordination et validation de tous les consommateurs.
- Le renommage visible ne constitue pas une preuve d’indépendance technique ni une décision d’arrêt de Supabase; cette décision demeure un plan ultérieur.