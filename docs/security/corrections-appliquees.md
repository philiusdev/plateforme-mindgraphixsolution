# Corrections sécurité/performance appliquées (code, local)

Date: 2026-11-10 (session d’audit/correction). Aucune modification de base de données, aucun déploiement, aucun secret lu/exposé.

## Correctifs appliqués

1. **`middleware/api-key-auth.ts`** — authentification clé API fail-closed.
   - Suppression du contexte factice (`apiKeyId/siteId/permissions` inconnus).
   - Borne de longueur clé (`16..512`) ; refus si la vérification ne fournit pas une identité explicite et valide.
   - Aucun handler ne reçoit d’identité inventée (retour `503` si la vérification ne fournit pas de contexte explicite).

2. **`app/api/v1/api-keys/route.ts`** — suppression de données/handlers factices, création uniquement sur clé réellement émise, `Cache-Control: no-store, private`.

3. **`app/api/v1/api-keys/[id]/route.ts`** — projection explicite (plus de `select("*")`), validation stricte PATCH (`.strict()`), vérification d’appartenance avant révocation, en-têtes `no-store`.

4. **`app/api/v1/webhooks/route.ts`**, **`app/api/v1/webhooks/[id]/route.ts`**, **`app/api/v1/webhooks/test/route.ts`** — réponses sans `secret` webhook, projections explicites, mises à jour limitées aux champs fournis, `Cache-Control: no-store, private`.

5. **`app/api/v1/analytics/export/route.ts`** — projection explicite `id,type,site_id,tenant_id,created_at` (alignée CSV), scoped `site_id`, `no-store`.

6. **`app/api/v1/jobs/[id]/route.ts`**, **`app/api/v1/backup/restore/route.ts`** (export), **`app/api/v1/admin/keys/rotate/route.ts`** — `Cache-Control: no-store, private`.

7. **`app/api/v1/sites/sync/route.ts`** — lecture paramètres GET robuste (query + compat JSON), validation/normalisation, `no-store`; projections explicites pour `agency_requests`, `agence_settings`, `agency_services`, `agency_offers`, `agency_subscriptions` (basées sur `lib/agency-shared-contract`, avec `updated_at` ajouté lorsque nécessaire pour la synchro incrémentale). Calcul d’ETag corrigé/durci (max `updated_at` réel, tri par `updated_at`) pour prestations/offres/demandes.

8. **`app/api/admin/agency/devis/[id]/route.ts`** — projections explicites contrat/factures, `no-store` sur GET.

9. **`lib/agency-facturation.ts`** — projections explicites pour devis, lignes de devis et facture émise (alignées sur les types).

10. **`app/api/admin/agency/demandes/[id]/messages/route.ts`** et **`app/api/v1/agency/requests/[id]/messages/route.ts`** — réponses sensibles explicitées en `Cache-Control: no-store, private` (GET et POST 201).

11. **`app/api/admin/route.ts`** — ajout systématique de `Cache-Control: no-store, private` sur les réponses JSON du handler admin générique (tableau de bord/modifications sensibles) afin d’éviter toute mise en cache de données d’administration.

## Outils/artefacts ajoutés

- **`scripts/verifier-gardes-admin.sh`** — contrôle de conformité des gardes sur `app/api/admin/**/route.ts` (exceptions documentées : connexion/session/déconnexion/security-phrase/verify-login).
  - **Résultat vérifié en local :** `Routes admin verifiees: 54` ; `OK: aucune route admin sans garde approuvee detectee.`
- **`docs/security/rls-inventaire-extrait.md`** — extrait automatique RLS/policies/grants depuis les migrations.
- **`docs/security/rls-diagnostic-prod-2026-11-11.md`** — diagnostic en lecture seule exécuté via `supabase db query --linked` sur le projet lié `cfzkeffycmwcigznmjgj` (aucune modification appliquée) : 0 table sans RLS dans `public/royal_shop/faso_mode`, 6 policies `USING (true)` principalement lectures publiques storefront, nombreuses tables RLS sans policy (deny-by-default), inventaire complet des tables sans policy, grants/public et fonctions `SECURITY DEFINER` à revue ciblée. **À valider avant toute migration.**
- **`supabase/migrations_draft/README.md`**, **`supabase/migrations_draft/202611120000_durcissement_rls_a_verifier.sql`**, **`supabase/migrations_draft/202611120001_proposition_rls_revue_pro.md`** — canevas/proposition de revue RLS (non appliqués).

## Vérifications effectuées

- `scripts/verifier-gardes-admin.sh` : 54 routes vérifiées, OK.
- `npx tsc --noEmit -p tsconfig.json` : aucune erreur `TS` reportée.
- `npm audit --omit=dev` : 0 vulnérabilité.
- `npm audit` : **0 vulnérabilité** (prod et dev). Un override `minimatch@^11.0.7` a été ajouté dans `package.json` pour corriger l’avis sur la chaîne dev `typescript-eslint`/`@typescript-eslint/*` (validé : `tsc` et `lint` OK).

## Réductions `select("*")` supplémentaires (prouvables)

- `lib/analytics/reports.ts` : `evenements_analytics` → `type,donnees,created_at,site_id`.
- `lib/analytics/tracker.ts` : `lireEvenementsAnalytics` → `id,type,site_id,tenant_id,donnees,created_at`.
- `lib/jobs/queue.ts` : lectures jobs → colonnes explicites `jobDepuisLigne`.
- `lib/webhooks/registry.ts`, `lib/webhooks/index.ts` : `webhooks_config` → colonnes explicites de configuration.
- `lib/workflow/rules.ts` : `factures` et `agency_subscriptions` → colonnes utilisées.
- `lib/monitoring/collector.ts` : `monitoring_metrics` → colonnes lues/mappées.
- `lib/monitoring/alerter.ts` : `monitoring_alertes` → colonnes explicites (alertes non résolues).
- `lib/backup/scheduler.ts` : `backups` → colonnes utilisées par `sauvegardeDepuisLigne`.
- `lib/graphql/resolvers.ts` : `factures` → colonnes exposées.
- `lib/jobs/worker.ts` : lectures jobs → colonnes explicites `jobDepuisLigne`.

## Points restant à traiter (validation/risque plus élevé) & solutions

- **RLS en base** : diagnostics/propositions prêts ; migrations distantes `202611090001-003` **synchronisées en local** et `DERNIERE_MIGRATION_ATTENDUE` = `202611090003`. **Décision prod (2026-11-12)** : `APPLIQUER EN PROD: aucun changement RLS/policies/grants (état actuel accepté selon diagnostic 2026-11-11)` — aucune migration RLS appliquée. Pour tout durcissement ultérieur : périmètre concret + migration ciblée idempotente validée. Voir `docs/security/rls-diagnostic-prod-2026-11-11.md`, `supabase/migrations_draft/202611120001_proposition_rls_revue_pro.md`, `docs/security/solutions-reste.md`.
- **`select("*")` résiduels (intentionnels/génériques)** : `lib/backup/exporter.ts` (export complet) et `app/api/admin/route.ts` (handlers dynamiques multi-tables/audit/diff/retours). Conserver ou refonte par kind/table avec contrats (voir `docs/security/solutions-reste.md`).
- **Performance mesurée** : le chunk éditeur contenant CodeMirror passe de 1 436 387 octets (425 438 gzip) à 623 060 octets (210 266 gzip), environ 57 % de moins en brut et 51 % en gzip ; il est différé jusqu’à l’ouverture d’un éditeur. Les mesures runtime (Web Vitals, index/latences, timeouts/retries) restent à réaliser en environnement exécutable (voir `docs/security/solutions-reste.md`).
- **Échantillon Web Vitals local** : la page `/connexion` rendue par Chromium headless après build répond en TTFB 52 ms, FCP 192 ms, LCP 560 ms, CLS 0 (18 ressources, 284 890 octets transférés). Mesure synthétique d'une page non authentifiée ; elle ne permet pas de conclure sur l'espace admin ni l'INP.
- **MFA/session admin** : code e-mail + code personnel individuel obligatoires, code maître partagé supprimé du parcours d’autorisation ; 12 h absolues et 30 min d’inactivité appliquées côté serveur. Le verrouillage permanent du propriétaire fondateur reste exclu par la migration existante, avec limite temporaire conservée.
- **Rotation/rétention** : suivi visuel de l’échéance à 90 jours des jetons GitHub/Vercel et alerte dans les 7 derniers jours ajoutés au Centre. Le remplacement reste manuel via le fournisseur, sans révocation automatique ; rétention globale par catégorie à formaliser. Voir `docs/security/politiques-et-controles.md`, `docs/security/solutions-reste.md`.
- **CI et journaux** : workflow de validation sans secret ajouté sur push/PR, droits de lecture seule, checkout sans persistance du jeton ; réponses brutes SMTP/Auth et liste des comptes supprimées des journaux de diagnostic. La protection de branche et les approbations de production restent des réglages GitHub à confirmer.
- **Validation runtime** : tests d’intégration/staging recommandés pour changements de contrat de réponse.

## Remarques

- Aucune modification de base de données, aucun déploiement, aucun secret lu/exposé, aucune requête externe réelle.
- Des changements de forme de réponse (suppression de champs non nécessaires/factices, ex. `secret` webhook, projections plus strictes) peuvent impacter des consommateurs dépendant de champs non prévus ; à valider en test.
- Les corrections privilégient la sûreté (fail-closed, moindre exposition, validation stricte, `no-store` sur données sensibles) sans affaiblir les protections existantes.
