# Politiques et contrôles en place (état professionnel)

Ce document résume les contrôles déjà implémentés et les décisions/politiques restant à formaliser.

## Contrôles implémentés

### Authentification & session (admin/plateforme)

- **Garde centralisée** : routes admin protégées par gardes approuvées (`requirePlatformAdmin`, `requirePlatformPermission`, `exigerEspaceAdmin`, `exigerReauthentification`, `exigerCodePersonnel`) ; conformité vérifiée par `scripts/verifier-gardes-admin.sh`.
- **Expiration d’inactivité** : session admin avec preuve d’activité signée (HMAC), liée à l’adresse, cookie `httpOnly` ; durée glissante **30 minutes** sans appel autorisé et durée absolue **12 heures** depuis l’initiation de la session (`lib/admin-session-idle.ts`, appliqué via la garde/flux session).
- **MFA admin obligatoire** : chaque administrateur de plateforme doit confirmer l’accès par code e-mail puis configurer/saisir son propre code personnel ; le code du propriétaire n’est pas un code partagé (`app/api/admin/session/route.ts`, `app/api/admin/security-phrase/verify-login/route.ts`, `lib/admin-step-up-http.ts`).
- **Ré-authentification (step-up)** : les actions critiques exigent un code e-mail récent puis le code personnel du compte concerné (`exigerReauthentification`, `exigerCodePersonnel`).
- **Rate limiting / protection brute-force** : contrôles de tentatives sur flux d’auth admin (`lib/admin-rate-limit.ts`, journalisation associée).
- **Session** : preuve d’activité HMAC, liée à l’adresse et conservant son heure d’origine ; expiration après 30 minutes d’inactivité ou 12 heures absolues. Tous les comptes admin sont soumis au verrouillage/limiteur applicable.

### Clés API & webhooks

- **Clés API** : auth _fail-closed_ (pas de contexte factice), validation stricte, projection/scoping explicites, `no-store` sur réponses sensibles.
- **Webhooks** : `secret` non exposé dans les réponses, projections/updates limitées, validation de destination/anti-SSRF conservée, `no-store`.

### Exposition & cache

- Réponses sensibles en `Cache-Control: no-store, private` (API v1/admin ciblées, messages, handlers admin).
- Réduction des `select("*")` vers projections explicites lorsque le contrat est prouvé/sûr (routes clés et libs internes ciblées).

### Journalisation, maintenance & rétention (existant)

- Purge/maintenance via `app/api/v1/maintenance/route.ts` (cron protégé) et fonctions associées (ex. `purger_journaux`).

| Données                                                                 |                      Rétention codée | Effacement automatique constaté                                      |
| ----------------------------------------------------------------------- | -----------------------------------: | -------------------------------------------------------------------- |
| Journaux de requêtes API                                                |                             30 jours | Oui, purge par lots du cron de maintenance                           |
| Activité clients                                                        |                             90 jours | Oui, purge par lots du cron de maintenance                           |
| Demandes clôturées du site MGS                                          |       24 mois après le dernier suivi | Oui, limitée au site MGS ; les lignes sans `site_id` sont conservées |
| Compteurs d’essais / limitation fournisseur                             |                            24 heures | Oui, nettoyage dans les fonctions de limitation                      |
| Journal d’audit admin, tickets/messages, factures/contrats, sauvegardes | Non confirmé comme politique globale | Aucun nouveau job de suppression ajouté                              |

Les durées ci-dessus décrivent le code observé, pas une validation légale. Ne pas ajouter de purge aux catégories non confirmées avant décision sur les obligations applicables et le besoin d’audit.

### Base de données (état observé, diagnostic lecture seule)

- RLS activée sur tables auditées (`public/royal_shop/faso_mode`), tables sensibles souvent sans policy (deny-by-default), lectures publiques storefront intentionnelles identifiées. Aucun changement appliqué en production. Voir `docs/security/rls-diagnostic-prod-2026-11-11.md`.

### Chaîne d’approvisionnement

- `npm audit` à 0 (prod/dev, override `minimatch@^11.0.7`), `tsc`/`lint`/`migrations:verifier` OK.

## Décisions / politiques restantes

- **Rotation à 90 jours** : le Centre affiche l’échéance des jetons GitHub/Vercel à partir de `verified_at`, avec un avertissement dans les 7 derniers jours et un état explicite si la date est inconnue. Leur remplacement reste manuel et nécessite une nouvelle autorisation auprès du fournisseur ; aucune révocation automatique n’est faite.
- **Rétention/suppression** : décision du 2026-11-12 — aucune nouvelle purge automatique pour les journaux d’audit admin, tickets/messages, factures/contrats ou sauvegardes avant validation métier/juridique. Les règles déjà codées et listées dans le tableau ci-dessus restent inchangées. La procédure d’effacement/anonymisation des données personnelles reste à définir après validation métier/juridique.
- **RLS durcissement** : appliquer en test/staging après validation des cas intentionnels (storefront) et revue `SECURITY DEFINER`/grants.

> Les changements de contrat de réponse et toute évolution RLS/policies doivent être validés en environnement de test avant production.
