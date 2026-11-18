# Solutions pour le reste (RLS, `select("*")`, performance, politiques)

Document de solution/action — état au 2026-11-11. Tout ce qui est faisable localement et sans risque a été appliqué (voir `docs/security/corrections-appliquees.md`).

## 1) RLS — synchroniser, valider, appliquer

### Déjà fait

- Diagnostics lecture seule sur la base liée `cfzkeffycmwcigznmjgj` (ACTIVE_HEALTHY) : 0 table sans RLS, deny-by-default sur tables sensibles sans policy, policies publiques storefront cohérentes, grants/`SECURITY DEFINER` à revue ciblée (`docs/security/rls-diagnostic-prod-2026-11-11.md`).
- **Migrations distantes synchronisées en local** : `supabase/migrations/202611090001_configurer_authentificateurs_admin.sql`, `202611090002_centraliser_acces_administrateurs_boutiques.sql`, `202611090003_proteger_liens_publics_suspendus.sql` (contenu issu de `supabase_migrations.schema_migrations`).
- `DERNIERE_MIGRATION_ATTENDUE` mise à jour à `202611090003` (`app/api/health/route.ts`) ; `npm run migrations:verifier` OK.
- Brouillons/proposition : `supabase/migrations_draft/202611120000_durcissement_rls_a_verifier.sql`, `supabase/migrations_draft/202611120001_proposition_rls_revue_pro.md` (**non appliqués**).

### Solution d’exécution (pro, sans casse)

1. **Environnement de validation** (recommandé avant prod) : base Supabase locale (`supabase start`, nécessite accès Docker) ou staging.
2. **Diagnostics** : exécuter les requêtes du draft/proposition ; confirmer intention des lectures publiques et scoping des accès `anon/authenticated`.
3. **Migration ciblée idempotente** : créer `supabase/migrations/202611120001_durcissement_rls.sql` (ou numéro suivant) contenant uniquement les changements validés (ex. revue `SECURITY DEFINER` search_path/privilèges EXECUTE si manquants, ajustements grants/policies prouvés). Ne pas modifier les policies storefront publiques sans validation fonctionnelle.
4. **Tester** : appliquer en local/staging, rejouabilité, parcours storefront/admin/API critiques.
5. **Appliquer** : `supabase db push --linked` (ou flux staging→prod) après validation.
6. **Finaliser** : mettre à jour `DERNIERE_MIGRATION_ATTENDUE` si nouvelle migration, exécuter `npm run migrations:verifier`, `tsc`, `lint`, tests.

> **Note prod** : appliquer directement en production sans validation reste risqué même si données fictives (disponibilité/fonctionnalité). Si tu assumes ce risque avec périmètre explicite (`APPLIQUER EN PROD: ...`), préparer la migration ciblée et pousser après confirmation.

## 2) `select("*")` résiduels intentionnels

### État actuel

- Réductions prouvables effectuées (routes v1/admin ciblées, sync, agence/facturation, libs `analytics`, `jobs`, `webhooks`, `workflow`, `monitoring`, `graphql`, `backup/scheduler`).
- **Résiduels** :
  - `lib/backup/exporter.ts:59,143` — **intentionnel** (export/sauvegarde complète par conception). À conserver.
  - `app/api/admin/route.ts:1754,1845,2418,2419` — handlers **dynamiques multi-tables** (`sites`, `tenants`, `leads`, `tickets`, `agency_offers`) utilisés pour lecture avant modification, diff/audit (`avant`/`apres`, journal), et retours de suppression/mise à jour.

### Solution

- **Option A (recommandée, sans risque)** : conserver ces `select("*")` comme choix documenté (backup complet + audit/diff générique multi-table). Le risque d’exposition est maîtrisé par les gardes admin, `no-store, private`, et l’absence de retour de champs sensibles non nécessaires au client.
- **Option B (refonte par table/kind)** : introduire une map de colonnes par `kind`/table pour (1) lecture `avant`, (2) `select` après update/delete, et (3) instantané d’audit si différent du besoin UI. Étapes :
  1. Lister les champs réellement consommés par le journal, l’UI admin et la logique métier pour chaque kind (`site`, `tenant`, `lead`, `ticket`, `agency_offers`).
  2. Remplacer `select("*")` par projections explicites par kind.
  3. Valider avec tests d’intégration/UI et audit trail.
- Ne pas réduire `backup/exporter.ts` (casserait l’intégrité des sauvegardes).

## 3) Performance mesurée

### Mesures disponibles (build statique)

- `npm run build` exécuté avec succès (Next.js 16.4.3, Turbopack). Routes majoritairement dynamiques (`ƒ`), middleware/proxy présent.
- Le chunk client CodeMirror passe de 1 436 387 octets (425 438 gzip) à 623 060 octets (210 266 gzip) après chargement différé des éditeurs à l’ouverture. Le total de tous les chunks émis n’est pas assimilable au JavaScript transféré au premier affichage.
- Recommandation : capturer `npm run build` en CI et suivre les variations de taille des chunks/routes.

### Solution pour mesures manquantes (nécessite exécution)

1. **Bundle** : le CodeMirror est désormais chargé à la demande ; un bundle analyzer peut encore aider à repérer les autres dépendances ou panneaux lourds.
2. **Web Vitals (LCP/INP/CLS)** : `/connexion` mesurée localement en Chromium headless (TTFB 52 ms, FCP 192 ms, LCP 560 ms, CLS 0, 18 ressources, 284 890 octets). Ce n'est pas un parcours authentifié ni une mesure de production ; dashboard, interactions/INP et données représentatives restent à mesurer en local/staging.
3. **Base/latences** : `EXPLAIN ANALYZE` sur requêtes lentes, vérifier N+1/pagination/index (Supabase logs/staging). Ajouter index via migrations ciblées **après mesure**.
4. **Résilience** : vérifier timeouts, retries/backoff, idempotence, caches explicites sur intégrations externes ; conserver `no-store` sur données sensibles.

## 4) Politiques (décisions → activation)

### État implémenté

- Session admin : inactivité glissante **30 min** et TTL absolue **12 h**, preuve HMAC signée ; MFA par code e-mail puis code personnel individuel ; step-up e-mail + code personnel pour actions sensibles.
- Protection des codes : rate limiting et verrouillage par compte ; le propriétaire fondateur n’a pas de verrouillage permanent, mais reste soumis à la limite temporaire. Son code personnel n’est plus accepté pour un autre administrateur.
- Rétention/purge : maintenance/cron existants (ex. purge journaux, activité clients observée à 90j selon flux).
- Voir `docs/security/politiques-et-controles.md`.

### Décisions et travaux restants

| Politique     | Proposition par défaut                                                                                                            | Implémentation                                                                                                                                                                                                             |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **MFA admin** | Obligatoire pour chaque compte inscrit au registre de la plateforme                                                               | Appliquée par code e-mail et code personnel individuel à la connexion ; step-up sur actions critiques                                                                                                                      |
| **Session**   | 30 min d’inactivité, 12 h absolues                                                                                                | Appliquée dans `lib/admin-session-idle.ts` et `lib/platform-admin-auth.ts`                                                                                                                                                 |
| **Rotation**  | Secrets et jetons d’intégration tous les 90 jours, rotation immédiate en cas d’incident                                           | Le Centre suit visuellement les jetons GitHub/Vercel d’après `verified_at`, alerte dans les 7 derniers jours et signale une date inconnue. Remplacement manuel requis auprès du fournisseur ; aucune rotation automatique. |
| **Rétention** | Sécurité/auth/journaux selon besoin audit (ex. 90-365j) ; données personnelles/messages selon base légale ; backups selon RPO/RTO | Formaliser par table/catégorie, jobs de purge/anonymisation idempotents, documentation conformité                                                                                                                          |

### Prochaine étape concrète

- Mesurer les durées de conservation nécessaires par catégorie, puis implémenter des purges idempotentes avec tests. Les notifications automatiques de rotation et le suivi de secrets autres que les comptes GitHub/Vercel restent à définir.

## Vérifications globales

- `scripts/verifier-gardes-admin.sh` (54/54), `npx tsc --noEmit`, `npm run lint`, `npm run migrations:verifier`, `npm audit` 0, `npm run build` OK.
- Aucune migration RLS appliquée, aucun déploiement, aucun secret manipulé. Validation intégration/staging recommandée pour changements de contrat de réponse.
