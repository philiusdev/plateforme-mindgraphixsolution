# Plan — Retirer le fallback Supabase des cookies d’activité

## Goal
Retirer la dépendance d’exécution au nom `SUPABASE_SERVICE_ROLE_KEY` dans la signature/validation du cookie d’activité du centre. Conserver le comportement actuel quand `MGS_ACTIVITE_SECRET` est configuré, sans toucher à l’authentification métier, aux sessions de compte ou aux autres références historiques.

## Architecture
- Limiter le changement à `lib/admin-session-idle.ts`: la clé dédiée `MGS_ACTIVITE_SECRET` reste l’unique secret utilisé pour HMAC et vérification. Secret absent: comportement fermé actuel (aucune session activité acceptée/créée), même si une variable Supabase historique est présente.
- Adapter les tests existants `tests/admin-session-idle.test.mjs` pour fournir le secret MGS et prouver la priorité, l’absence de fallback et l’échec fermé. Ne modifier aucun caller sauf si un test prouve une rupture réelle.
- Conserver `SUPABASE_SERVICE_ROLE_KEY` dans l’inventaire/denylist de sécurité et ne pas supprimer les convertisseurs d’anciennes URLs, tokens chiffrés, scripts d’import ou archive d’historique.
- Avant tout déploiement ultérieur, le propriétaire doit confirmer uniquement la présence/configuration de `MGS_ACTIVITE_SECRET` dans les environnements Vercel concernés (sans lire ni journaliser sa valeur). Si l’ancienne clé signait encore des cookies, prévoir une reconnexion des administrateurs; ne pas cacher ce risque avec un double fallback permanent.
- Cette tranche ne désactive ni ne supprime le projet Supabase et ne vérifie pas la production.

## Tech Stack
Next.js 16.4.6, TypeScript, Node test runner avec `--experimental-strip-types`, Web Crypto/HMAC déjà utilisés. Aucun service ou package ajouté.

## Spec
`docs/superpowers/specs/2026-12-16-centre-controle-vps-design.md`, sections Suppression graduelle de Supabase, Contraintes et preuve, Décision reportée.

## Global Constraints
- Aucun changement des données métier, migration destructive, arrêt de service ou déploiement sans validation et preuve explicite.
- Les appels admin restent same-origin; pas de secrets côté navigateur. Toute donnée de signature reste derrière les mêmes permissions et traces d’audit.
- S’appuyer sur les composants, styles, types et tests existants; ne pas ajouter de dépendance.
- Vérification finale ciblée puis générale: tests UI ciblés, tests du relais et autorisation/audit, `npm run lint`, `npx tsc --noEmit`, `npm run migrations:verifier`. Aucune vérification live de production n’est prétendue par ces contrôles.

## Review Focus
1. [ ] **Seul le secret MGS signe et valide.** Avec les deux noms présents, MGS est choisi; le test ciblé doit échouer avant correction puis passer après, tâche 1.
2. [ ] **L’ancien secret ne sert plus de fallback.** Avec uniquement `SUPABASE_SERVICE_ROLE_KEY`, aucune session n’est validée/créée; test fail-closed dans `admin-session-idle.test.mjs`, tâches 1–2.
3. [ ] **Aucun secret signifie refus sûr.** Le helper retourne son résultat d’échec sans valeur/secrets dans les messages; cas de test absent déjà présent, à conserver, tâche 1.
4. [ ] **Identité et limites de session restent inchangées.** HMAC lié à l’email, cookies altérés refusés, 12 h inactivité et durée absolue conservées; tests existants et intégration login/garde/logout, tâche 3.
5. [ ] **Déploiement sans perte d’accès imprévue.** Présence de la variable MGS confirmée par nom seulement avant déploiement; test unitaire montre l’effet si elle est absente, tâche 3. Aucun déploiement n’est autorisé par ce plan.

## Implementation Plan

### Task 1 — Écrire les tests de choix de clé et de session (TDD)
**Fichiers:** `tests/admin-session-idle.test.mjs`.
1. Faire évoluer le helper `avecCle` pour installer `MGS_ACTIVITE_SECRET`; ajouter d’abord les assertions rouge: MGS est utilisé si l’ancienne clé est également présente, l’ancienne clé seule ne suffit plus, l’absence de MGS reste fermée.
2. Conserver les cas existants HMAC/email, cookie altéré, parsing, expirations 12 h et intégration des routes.
3. Exécuter `node --experimental-strip-types --test tests/admin-session-idle.test.mjs`; résultat attendu avant code: rouge sur la priorité et l’ancien fallback encore accepté.

### Task 2 — Supprimer le fallback du helper (TDD)
**Fichiers:** `lib/admin-session-idle.ts`, `tests/admin-session-idle.test.mjs`.
1. Remplacer la sélection `MGS_ACTIVITE_SECRET || SUPABASE_SERVICE_ROLE_KEY` par la seule variable dédiée; garder le traitement HMAC, l’encodage, les bornes, le binding email et les sorties d’erreur inchangés.
2. Ne pas modifier les callers `lib/platform-admin-auth.ts`, `app/api/admin/session/route.ts`, `app/(console)/page.tsx`, `app/api/admin/deconnexion/route.ts`, `app/design-system/page.tsx`, `lib/duree-inactivite.ts` sans échec concret du test d’intégration.
3. Relancer `node --experimental-strip-types --test tests/admin-session-idle.test.mjs`; attendu: rouge→vert et aucune session émise/acceptée sur l’ancienne clé seule.

### Task 3 — Vérifier l’intégration et consigner le blocage de déploiement
**Fichiers:** tests existants `admin-session-idle.test.mjs`, éventuelles assertions de source dans `tests/admin-sans-supabase-ui.test.mjs` uniquement si elles couvrent ce helper; aucun secret/config modifié.
1. Vérifier par test les chemins login, garde, session, expiration et logout; ajouter l’assertion manquante au test existant plutôt qu’une nouvelle dépendance.
2. Vérifier que l’inventaire de noms (`lib/secret-inventory.ts`) et la denylist sécurité (`lib/github-source-safety.ts`) restent présents et ne contiennent aucune valeur de secret.
3. Exécuter `node --experimental-strip-types --test tests/admin-session-idle.test.mjs`, puis `npm run test:admin`, `npm run lint`, `npx tsc --noEmit`, `npm run migrations:verifier` et `npm run build`; attendu: tout passe.
4. Bloquer tout déploiement tant que le propriétaire n’a pas confirmé sans divulguer la valeur que `MGS_ACTIVITE_SECRET` existe dans chaque environnement Vercel actif et que la reconnexion éventuelle des sessions historiques est acceptée. Ne pas consulter Vercel ni lancer de déploiement dans cette tranche.

## Decision Gates
- Le retrait de cette variable ne vaut pas preuve que les mobiles, le stockage, la sauvegarde/restauration ou les bases ne dépendent plus de Supabase.
- Garder Supabase disponible en pause jusqu’à un plan ultérieur, approuvé séparément, couvrant configuration distribuée, stockage réellement utilisé et sauvegarde/restauration chiffrée DB+fichiers.