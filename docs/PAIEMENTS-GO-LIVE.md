# Mise en production des paiements (Wave et Orange Money)

Note d'honnêteté : aucun paiement n'est déclaré réussi sans notification **signée** par le prestataire. Tant que les credentials ne sont pas posés, le code refuse explicitement — c'est le comportement prévu, pas un bug.

## Ce qui existe déjà et fonctionne

- `lib/billing/wave.ts` — Wave Business, Checkout API : création de session, vérification de la signature webhook, lecture d'état.
- `lib/billing/orange-money.ts` — Orange Money Web Payment : même implémentation.
- `app/api/v1/billing/notification` — webhook signé des deux fournisseurs.
- `app/api/v1/billing/paiement/checkout` — création d'une session côté client.
- `app/api/v1/billing/paiement-preuve` — preuve de paiement côté client (déjà en production).
- `tests/wave-paiement.test.mjs` — 14/14 tests verts.

**Le code est un seul prestataire actif à la fois** via `MGS_BILLING_PROVIDER` (`aucun` | `wave` | `orange_money`). Choisir à la fois Wave et Orange Money dans la même facture n'existe pas aujourd'hui.

## Étape 0 — avant de commencer

1. Décide : wave, orange_money ou aucun.
2. État des lieux :
   ```
   node --experimental-strip-types scripts/verifier-prestataires-paiement.mjs
   ```
3. Sauvegarde de production :
   ```
   gh workflow run sauvegarde-production.yml --ref master -f confirmer=true
   ```

## Étape 1 — credentials Wave Business

1. Compte Wave Business (KYC entreprise).
2. Paramètres → Développeurs / API → créer une clé d'API (`WAVE_API_KEY`).
3. Webhook : URL à enregistrer —
   `https://plateforme-mindgraphixsolution.vercel.app/api/v1/billing/notification`
   Wave livre le secret de signature (`WAVE_WEBHOOK_SECRET`).
4. Optionnel : `WAVE_DIVISEUR_MONTANT=100` (francs entiers) ou `1` (plus petite unité).
5. Pose dans Vercel (Production) : `WAVE_API_KEY`, `WAVE_WEBHOOK_SECRET`.
6. Redéploye, relance le script : Wave affiche COMPLET.
7. Test réel en 10 CFA sur un espace jetable → vérifie la cascade en payée.

## Étape 2 — credentials Orange Money

1. Compte marchand Orange Money Business.
2. Portail développeurs Orange Money : application Web Payment → récupère `ORANGE_MONEY_MERCHANT_KEY` et `ORANGE_MONEY_CLIENT_SECRET`.
3. URL de notification : `https://plateforme-mindgraphixsolution.vercel.app/api/v1/billing/notification`
4. Tu reçois le `ORANGE_MONEY_NOTIFICATION_SECRET` et la spécification du schéma (`ORANGE_MONEY_SCHEMA_SIGNATURE=hmac_sha256` — obligatoire).
5. Pose dans Vercel (Production) :
   `ORANGE_MONEY_MERCHANT_KEY`, `ORANGE_MONEY_CLIENT_SECRET`,
   `ORANGE_MONEY_URL_NOTIFICATION=https://plateforme-mindgraphixsolution.vercel.app/api/v1/billing/notification`,
   `ORANGE_MONEY_NOTIFICATION_SECRET`, `ORANGE_MONEY_SCHEMA_SIGNATURE=hmac_sha256`.
6. Redéploye, relance le script : Orange Money COMPLET. Test 10 CFA.

## Étape 3 — basculer

```
MGS_BILLING_PROVIDER=wave   # ou orange_money
```

Redéploye. Vérifie `/api/health` status ok, crée une facture test, signe un paiement.

## Étape 4 — si ça rate

1. `/api/admin` → Journal → recherche "notification".
2. Si la signature échoue, le paiement n'est pas crédité (c'est prévu).
3. Vérifie `ORANGE_MONEY_SCHEMA_SIGNATURE` (doit être `hmac_sha256`) ou la rotation de `WAVE_WEBHOOK_SECRET`.
4. Rollback : `MGS_BILLING_PROVIDER=aucun`, redéploye.

## Variables

| Variable                           | Wave   | Orange Money           |
| ---------------------------------- | ------ | ---------------------- |
| `MGS_BILLING_PROVIDER`             | requis | requis                 |
| `WAVE_API_KEY`                     | requis | —                      |
| `WAVE_WEBHOOK_SECRET`              | requis | —                      |
| `ORANGE_MONEY_MERCHANT_KEY`        | —      | requis                 |
| `ORANGE_MONEY_CLIENT_SECRET`       | —      | requis                 |
| `ORANGE_MONEY_URL_NOTIFICATION`    | —      | requis                 |
| `ORANGE_MONEY_NOTIFICATION_SECRET` | —      | requis                 |
| `ORANGE_MONEY_SCHEMA_SIGNATURE`    | —      | requis (`hmac_sha256`) |

`MGS_BILLING_SUCCESS_URL` / `MGS_BILLING_CANCEL_URL` optionnels si la boutique enregistrée sert par défaut.

## État au 2026-11-16

- Wave : INCOMPLET (2 variables absentes)
- Orange Money : INCOMPLET (5 variables absentes)
- `MGS_BILLING_PROVIDER=aucun` (paiement manuel)
- Code prêt, testé (14/14), en attente de credentials réels — refus explicite à toute tentative de paiement.
