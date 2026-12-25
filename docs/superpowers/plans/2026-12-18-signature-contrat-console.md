# Plan — Consultation sécurisée de la signature de contrat

## Goal
Permettre à un utilisateur déjà autorisé à voir l’agence de consulter la signature d’un contrat depuis son tiroir, au moyen du flux privé MGS existant. Ne pas publier l’image, créer d’URL signée, changer les permissions ni modifier l’API métier backend.

## Architecture
- Ajouter un relais same-origin `GET /api/admin/agency/contrats/[id]/signature`, au même niveau que le relais facture. Appeler `requirePlatformPermission(request, "agency.view")` avant de lire/encoder `id`, puis relayer vers `/v1/admin/agency/contrats/${encodeURIComponent(id)}/signature` avec `proxyAdmin` en réponse standard. Ne pas forcer `brut`: `proxyAdmin` transfère déjà les réponses non-JSON comme flux brut et garde la normalisation JSON des erreurs.
- Ajouter dans le bloc contrat de `components/admin-agency-devis.tsx` un bouton explicite « Afficher la signature ». Charger l’image seulement après activation, en pointant vers le relais same-origin; rendre un `<img>` avec texte alternatif. Masquer/vider la prévisualisation à la fermeture ou au changement de contrat et afficher un état neutre si le flux répond 404/503.
- La visibilité UI ne remplace jamais l’autorisation serveur: le relais requiert `agency.view`; MGS conserve session, permission, UUID, stockage privé et audit PII. La zone `SelecteurSuivi` reste contrôlée par `peutGererSuivi` et n’est pas modifiée.

## Tech Stack
Next.js 16.4.6 App Router, React 19.3.1, TypeScript, `requirePlatformPermission`, `proxyAdmin`, tests Node `.mjs` statiques. Backend MGS Fastify existant; aucune dépendance nouvelle ni modification backend.

## Spec
`docs/superpowers/specs/2026-12-16-centre-controle-vps-design.md`, sections Goals, Capacités administratives, Contraintes et preuve, Décisions confirmées.

## Global Constraints
- Aucun changement des données métier, migration destructive, arrêt de service ou déploiement sans validation et preuve explicite.
- Les appels admin restent same-origin; pas de secrets côté navigateur. Toute donnée de signature reste derrière les mêmes permissions et traces d’audit.
- S’appuyer sur les composants, styles, types et tests existants; ne pas ajouter de dépendance.
- Vérification finale ciblée puis générale: tests UI ciblés, tests du relais et autorisation/audit, `npm run lint`, `npx tsc --noEmit`, `npm run migrations:verifier`. Aucune vérification live de production n’est prétendue par ces contrôles.

## Review Focus
1. [ ] **Pas de fuite sans permission.** GET relais exige `agency.view`; rôle `read_only` reste autorisé et rôle sans permission est refusé. Test dans `admin-agence-gating.test.mjs`, tâche 1.
2. [ ] **Pas d’élargissement ou mutation.** Route signature demeure GET; aucun step-up de mutation ni droit `agency.manage` ajouté; contrat testé dans `admin-agence-gating.test.mjs`, tâche 1.
3. [ ] **Flux privé intact.** Type MIME et `content-disposition` passent, `cache-control: no-store, private` demeure et aucune URL publique n’est créée. Test du relais dans `admin-signature-proxy.test.mjs` et test existant `csp-nonce.test.mjs`, tâche 2.
4. [ ] **Consultation volontaire et accessible.** L’image ne charge qu’après activation du bouton, a un alt utile, erreurs 404/503 sont neutres et l’état est nettoyé à la fermeture/changement. Test `admin-signature-ui.test.mjs`, tâche 3.
5. [ ] **Garde des fonctions voisines.** `SelecteurSuivi` garde `peutGererSuivi`; la fiche devis et les transitions ne changent pas. Assertions du test `admin-signature-ui.test.mjs` et `admin-agence-gating.test.mjs`, tâche 3.

## Implementation Plan

### Task 1 — Protéger le nouveau relais GET (TDD)
**Fichiers:** nouveau `app/api/admin/agency/contrats/[id]/signature/route.ts`; `tests/admin-agence-gating.test.mjs`.
1. Ajouter d’abord le contrat test rouge: le GET du relais doit appeler `requirePlatformPermission(request, "agency.view")`, ne pas déclarer de mutation, et conserver la matrice où `read_only` a `agency.view` sans `agency.manage`. Commande: `node --experimental-strip-types --test tests/admin-agence-gating.test.mjs`; échec attendu car le fichier route n’existe pas.
2. Implémenter le handler GET en reprenant l’ordre du relais facture: autoriser avant `await context.params`, valider/encoder l’ID via `encodeURIComponent`, puis `proxyAdmin` vers le chemin MGS existant. Garder la réponse standard pour les erreurs JSON; le type image non-JSON est déjà streamé par `proxyAdmin`.
3. Relancer la commande ciblée; attendu: le test de permissions passe, l’ID reste dans le chemin encodé et aucune autre permission n’est utilisée.

### Task 2 — Vérifier le contrat du flux relayé (TDD)
**Fichiers:** nouveau `tests/admin-signature-proxy.test.mjs`; éventuellement `tests/csp-nonce.test.mjs` uniquement si un invariant route/CSP existant doit être étendu; `lib/mgs-api/admin-proxy.ts` reste inchangé.
1. Ajouter les assertions rouge que le relais vise exactement le GET MGS de signature et utilise `proxyAdmin`; inclure un test du passage du flux MIME privé sans buffering ou fuite `content-length`, au même niveau que le test PDF existant.
2. Implémenter uniquement la route si le test échoue; ne pas modifier la logique générique du proxy ou les en-têtes CSP, déjà adaptés aux fichiers non-JSON.
3. Exécuter `node --experimental-strip-types --test tests/admin-signature-proxy.test.mjs tests/csp-nonce.test.mjs`; attendu: flux/entêtes privés vérifiés et tests CSP verts.

### Task 3 — Ajouter l’aperçu au tiroir du contrat (TDD)
**Fichiers:** `components/admin-agency-devis.tsx`, styles propres à ce composant si nécessaires; nouveau `tests/admin-signature-ui.test.mjs`.
1. Ajouter les assertions rouge: bouton accessible uniquement pour un contrat signé, aucune requête image avant activation, `src` same-origin avec `contrat.id`, alt présent, état d’erreur neutre et aucun changement à `peutGererSuivi`.
2. Ajouter un état local d’affichage explicite; ne rendre l’image qu’après activation; nettoyer l’état quand le tiroir/contrat change. Le type `Contrat` existant suffit (`id`, `signed_by_name`, `signed_at`); ne pas demander de champ fournisseur/API supplémentaire.
3. Ajouter un fallback lisible pour 404/503 sans afficher de détails réseau ou de stockage. Ne pas journaliser côté navigateur.
4. Exécuter `node --experimental-strip-types --test tests/admin-signature-ui.test.mjs tests/admin-agence-gating.test.mjs`; attendu: assertions vertes, follow-up toujours uniquement géré par `peutGererSuivi`.

### Task 4 — Validation consolidée
1. Si une session locale autorisée est déjà disponible, vérifier manuellement: utilisateur avec `agency.view` affiche l’image après clic; `read_only` peut consulter; utilisateur sans permission est bloqué; 404/503 ne cassent pas le tiroir. Ne pas demander, afficher ou stocker de mot de passe/jeton pour créer cette session.
2. Exécuter `npm run test:admin`, `npm run lint`, `npx tsc --noEmit`, `npm run migrations:verifier` et `npm run build`; résultat attendu: tout passe. Aucun accès live, test de production ou déploiement n’est inclus.

## Decision Gates
- Le backend MGS est une dépendance déjà existante et reste l’autorité; s’il change de contrat, arrêter et réviser le plan avant d’adapter les permissions.
- Si l’état d’erreur image ne peut pas être distingué sans élargir le type/API, afficher une indisponibilité neutre et ne pas ajouter de point d’accès public.