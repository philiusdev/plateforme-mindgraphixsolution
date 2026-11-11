# Politiques et contrôles en place (état professionnel)

Ce document résume les contrôles déjà implémentés et les décisions/politiques restant à formaliser.

## Contrôles implémentés

### Authentification & session (admin/plateforme)
- **Garde centralisée** : routes admin protégées par gardes approuvées (`requirePlatformAdmin`, `requirePlatformPermission`, `exigerEspaceAdmin`, `exigerReauthentification`, `exigerCodePersonnel`) ; conformité vérifiée par `scripts/verifier-gardes-admin.sh`.
- **Expiration d’inactivité** : session admin avec preuve d’activité signée (HMAC), liée à l’adresse, cookie `httpOnly` ; durée glissante **30 minutes** sans appel autorisé et durée absolue **12 heures** depuis l’initiation de la session (`lib/admin-session-idle.ts`, appliqué via la garde/flux session).
- **Ré-authentification (step-up)** : mécanismes de revalidation pour actions sensibles (`exigerReauthentification`, `exigerCodePersonnel`).
- **Rate limiting / protection brute-force** : contrôles de tentatives sur flux d’auth admin (`lib/admin-rate-limit.ts`, journalisation associée).
- **2FA/TOTP** : infrastructure présente (`lib/auth/totp.ts`, `lib/auth/two-factor.ts`, table `users_2fa`, routes associées). L’obligation MFA par rôle sensible reste une décision/activation produit à confirmer.

### Clés API & webhooks
- **Clés API** : auth *fail-closed* (pas de contexte factice), validation stricte, projection/scoping explicites, `no-store` sur réponses sensibles.
- **Webhooks** : `secret` non exposé dans les réponses, projections/updates limitées, validation de destination/anti-SSRF conservée, `no-store`.

### Exposition & cache
- Réponses sensibles en `Cache-Control: no-store, private` (API v1/admin ciblées, messages, handlers admin).
- Réduction des `select("*")` vers projections explicites lorsque le contrat est prouvé/sûr (routes clés et libs internes ciblées).

### Journalisation, maintenance & rétention (existant)
- Purge/maintenance via `app/api/v1/maintenance/route.ts` (cron protégé) et fonctions associées (ex. `purger_journaux`).
- Rétention observée dans certains flux (ex. activité clients 90 jours) ; politique globale de rétention à formaliser par type de données.

### Base de données (état observé, diagnostic lecture seule)
- RLS activée sur tables auditées (`public/royal_shop/faso_mode`), tables sensibles souvent sans policy (deny-by-default), lectures publiques storefront intentionnelles identifiées. Aucun changement appliqué en production. Voir `docs/security/rls-diagnostic-prod-2026-11-11.md`.

### Chaîne d’approvisionnement
- `npm audit` à 0 (prod/dev, override `minimatch@^11.0.7`), `tsc`/`lint`/`migrations:verifier` OK.

## Décisions / politiques à formaliser puis appliquer
- **MFA obligatoire** : périmètre (owner/admin/support), parcours d’enrôlement/récupération, blocage ou step-up.
- **Session** : confirmer TTL absolue vs glissante, idle timeout global, révocation, couverture de tous les clients.
- **Rotation** : clés API, secrets webhook, clés de chiffrement, tokens intégrations (fréquence, chevauchement, révocation).
- **Rétention/suppression** : durées par catégorie (logs, sécurité, messages, demandes, backups, données personnelles), purge/anonymisation, demandes de suppression.
- **RLS durcissement** : appliquer en test/staging après validation des cas intentionnels (storefront) et revue `SECURITY DEFINER`/grants.

> Les changements de contrat de réponse et toute évolution RLS/policies doivent être validés en environnement de test avant production.