# Billing Wave / Orange Money — procédures d'encaissement automatique

> **État : code complet et vérifié hors ligne. AUCUN test live n'a été effectué —
> il n'y a pas de clé Wave ni d'identifiants Orange Money sur cet environnement.**
> Tout ce qui est écrit ici sur le comportement réel des prestataires est basé sur
> la documentation publique disponible et sur des hypothèses explicites, listées en
> § 9 et § 10. Avant toute mise en service, il faut un compte réel et un test de
> bout en bout avec un petit montant (§ 11).

Ce document décrit l'encaissement automatique des factures (`billing_invoices`) via
les deux prestataires du marché burkinabè : **Wave (Wave Business, Checkout API)** et
**Orange Money (Web Payment, parcours de redirection — et endpoint « checkout
wave-like non éprouvé », § 9)**. Il couvre : quels réglages poser, quelle URL
enregistrer chez le prestataire, ce qui se passe quand le client paie ou n'abandonne
pas, comment les signatures sont vérifiées, et ce que le système fait — ou refuse de
faire — en cas d'erreur.

---

## 1. Vue d'ensemble — les pièces en jeu

| Pièce                             | Fichier                                         | Rôle                                                                                                                                                             |
| --------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ouverture de paiement (référence) | `app/api/v1/billing/paiement/route.ts`          | Route historique. Montant pris en base, facture limitée au tenant, renvoie `pay_url`. **Non modifiée.**                                                          |
| Ouverture de paiement (checkout)  | `app/api/v1/billing/paiement/checkout/route.ts` | Variante propre : tout passe par `encaisserViaProvider()` ; appel Wave/Orange Money direct en mode wave-like.                                                    |
| Service prestataire               | `lib/billing/payments.ts`                       | `encaisserViaProvider()` (ouvre une session) et `confirmerEncaissementViaProvider()` (relecture **en lecture seule**).                                           |
| Prestataire Wave                  | `lib/billing/wave.ts`                           | Classe `PrestataireWave` + fonctions `verifyingWaveWebhookSignature()`, `analyserSessionWave()`, `recupererSessionWave()`.                                       |
| Prestataire Orange Money          | `lib/billing/orange-money.ts`                   | Classe `PrestataireOrangeMoney` (redirections, historique) + `verifyingOrangeMoneySignature()`, `analyserSessionOrangeMoney()`, `recupererSessionOrangeMoney()`. |
| Interface commune                 | `lib/billing/provider.ts`                       | `prestataireActif()`, `situationFacturation()`, `analyserNotification()`. **Porte unique** de la décision « quel prestataire, est-il configuré ? ».              |
| Notification signée               | `app/api/v1/billing/notification/route.ts`      | **Seul** endroit où une facture devient `paid`, sur signature vérifiée.                                                                                          |
| Schéma SQL                        | `supabase/migrations/202609290010_billing.sql`  | Tables `billing_invoices` (`status: draft                                                                                                                        | open | paid | void | uncollectible`), `provider_invoice_ref`. |

### Flux complet

```
Boutique (client final)                Plateforme MGS                 Prestataire
       |                                    |                             |
       |  POST /api/v1/billing/paiement/checkout                         |
       |  { invoice_id ou number }          |                             |
       |----------------------------------->|                             |
       |                                    | 1. authenticateSite()        |
       |                                    | 2. facture lue EN BASE       |
       |                                    |    (tenant de la clé)        |
       |                                    | 3. encaisserViaProvider()    |
       |                                    | 4. POST /v1/checkout/sessions|
       |                                    |---------------------------->|
       |                                    |  <--------- { id, pay_url }  |
       |                                    | 5. provider_invoice_ref = id |
       |  <--------- { pay_url, can_pay_online: true }                  |
       |                                    |                             |
       |  (redirection navigateur — forgeable, ne prouve RIEN)            |
       |--------------------------------------------------------------->  |
       |                                    |                             |
       |                                    |  6. POST /api/v1/billing/notification
       |                                    |     (Wave-Signature / x-orange-signature)
       |                                    |<----------------------------|
       |                                    | 7. signature vérifiée (HMAC) |
       |                                    | 8. rapprochement par          |
       |                                    |    provider_invoice_ref      |
       |                                    | 9. status -> 'paid' (idempotent)
```

Règle cardinale, partout dans le système : **une facture ne devient `paid` que sur
notification signée et vérifiée** (étape 7). Un retour navigateur (`success_url`) est
forgeable et n'est jamais une preuve. Un prestataire incomplet ou une signature
invalide ne soldent rien — le système préfère le refus explicite à un paiement inventé.

---

## 2. Variables d'environnement

`MGS_BILLING_PROVIDER` choisit le prestataire : `aucun` (défaut, encaissement manuel),
`wave` ou `orange_money`. Ce n'est pas suffisant : il faut **tous** les secrets du
prestataire, sinon `prestataireActif()` renvoie un prestataire « incomplet » et les
routes répondent par un refus explicite (`pay_url: null`, jamais un succès simulé).

### 2.1 Wave

| Variable                | Obligatoire | Rôle / défaut                                                                                                                                         |
| ----------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MGS_BILLING_PROVIDER`  | oui         | `wave` pour activer Wave.                                                                                                                             |
| `WAVE_API_KEY`          | oui         | Jeton porteur (`Authorization: Bearer …`) du portail Wave Business.                                                                                   |
| `WAVE_WEBHOOK_SECRET`   | oui         | Secret de signature des notifications, délivré à l'enregistrement du webhook. **Sans lui, Wave est non configuré** : aucun encaissement n'est ouvert. |
| `WAVE_API_BASE_URL`     | non         | Défaut `https://api.wave.com`.                                                                                                                        |
| `WAVE_CHECKOUT_PATH`    | non         | Défaut `/v1/checkout/sessions` (POST de création, GET `/{id}` de relecture).                                                                          |
| `WAVE_DIVISEUR_MONTANT` | non         | Défaut `100`. Conversion centimes → unité Wave (100 = francs entiers ; le CFA n'a pas de sous-unité pratique). À confirmer sur un compte réel.        |
| `WAVE_DELAI_MS`         | non         | Défaut `15000`. Délai max des appels Wave.                                                                                                            |

### 2.2 Orange Money

Orange Money a **deux parcours** :

**a) Parcours historique de redirection** (implémenté dans `orange-money.ts`, hors
périmètre de l'endpoint cible) : variables `ORANGE_MONEY_MERCHANT_KEY`,
`ORANGE_MONEY_CLIENT_SECRET`, `ORANGE_MONEY_URL_NOTIFICATION`,
`ORANGE_MONEY_NOTIFICATION_SECRET`, `ORANGE_MONEY_API_BASE_URL`,
`ORANGE_MONEY_PAIEMENT_PATH`, `ORANGE_MONEY_SCHEMA_SIGNATURE`. Tant que le schéma de
signature n'est pas déclaré (`hmac_sha256`), Orange Money est non configuré et toute
notification est refusée — il n'existe **pas** d'algorithme de signature public publié
par Orange ; sans contrat, aucune formule ne peut être vérifiée.

**b) Parcours « checkout wave-like »** (cible de `encaisserViaProvider` pour
`orange_money`) :

| Variable                           | Obligatoire   | Rôle / défaut                                                                                                                                        |
| ---------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MGS_BILLING_PROVIDER`             | oui           | `orange_money`.                                                                                                                                      |
| `ORANGE_MONEY_API_KEY`             | oui           | Jeton porteur de l'endpoint checkout (`Authorization: Bearer …`).                                                                                    |
| `ORANGE_MONEY_CHECKOUT_BASE_URL`   | non           | Défaut `https://api.orangemoney.com`.                                                                                                                |
| `ORANGE_MONEY_CHECKOUT_PATH`       | non           | Défaut `/v1/checkout/sessions`.                                                                                                                      |
| `ORANGE_MONEY_DIVISEUR_MONTANT`    | non           | Défaut `100`. Mêmes conventions que Wave.                                                                                                            |
| `ORANGE_MONEY_DELAI_MS`            | non           | Défaut `15000`.                                                                                                                                      |
| `ORANGE_MONEY_SCHEMA_SIGNATURE`    | oui (webhook) | `aucun` (défaut, refus systématique) ou `hmac_sha256` — voir § 5.3. Sans elle, aucune notification n'est acceptée, donc aucune facture n'est soldée. |
| `ORANGE_MONEY_NOTIFICATION_SECRET` | oui (webhook) | Secret de signature des notifications (contrat partenaire).                                                                                          |

> **Orange Money n'est PAS testé réellement.** L'endpoint
> `https://api.orangemoney.com/v1/checkout/sessions` est implémenté de la même
> structure wave-like que Wave (mêmes champs `amount`, `currency`, `success_url`,
> `cancel_url`, `client_reference_id`, même lecture de réponse `id` + `pay_url`, même
> relecture `GET {chemin}/{id}`), mais la validation des credentials **n'a pas pu être
> faite** : il n'y a pas de clé sur cet environnement et l'enregistrement chez Orange
> passe par un contrat partenaire (KYC marchand), pas par de la self-service. À
> valider impérativement sur un compte réel avant mise en service — voir § 9 et § 10.

### 2.3 Adresses de retour (success/cancel URL)

`encaisserViaProvider()` doit recevoir une `successUrl` absolue (http/https). Ordre de
résolution :

1. argument `options.successUrl` (ce que fait la route checkout : l'URL de la boutique
   enregistrée, avec `?facture=<numéro>` ajouté) ;
2. sinon la variable `MGS_BILLING_SUCCESS_URL` ;
3. sinon **refus** (`ok: false`, « Adresse de retour manquante ») — jamais un appel au
   prestataire sans URL de retour valide.

L'URL d'annulation (`cancel_url`) suit la même logique : `options.cancelUrl` →
`MGS_BILLING_CANCEL_URL` → dérivée de la success URL (paramètre `?paiement=annule`).
La route checkout construit `cancel` depuis l'URL de la boutique avec
`?facture=<numéro>&paiement=annule`.

Format attendu : URL absolue `https://…`. Le prestataire y ramène le **navigateur** du
client après paiement — c'est un retour cosmétique. Ce qui décide de l'état de la
facture, c'est la notification signée (§ 6). Un client qui modifie `success_url` ne
peut donc pas solder sa facture ni celle d'autrui.

### 2.4 Webhook (notification) à enregistrer

À enregistrer chez le prestataire comme URL de notification / webhook :

```
https://<votre-domaine>/api/v1/billing/notification
```

C'est la **même** URL pour Wave et Orange Money. Elle est la seule route de
`app/api/v1/` autorisée à écrire sans authentifier un site, précisément parce qu'elle
ne fait confiance à rien sauf à la signature (voir `AGENTS.md` — les exceptions sont
explicites et auditées).

---

## 3. Configuration Wave, pas à pas

1. **Compte** : disposer d'un compte Wave Business (portail Wave) avec le module
   encaissement activé.
2. **Clé d'API** : créer une clé d'API dans le portail → `WAVE_API_KEY` (Vercel →
   Project → Settings → Environment Variables, jamais dans un fichier commité, jamais
   dans un `NEXT_PUBLIC_*`).
3. **Secret de notification** : enregistrer l'URL de notification du § 2.4 ; le portail
   délivre un secret de signature → `WAVE_WEBHOOK_SECRET`.
4. **Variables** : `MGS_BILLING_PROVIDER=wave` + les deux secrets ; recharger/redéployer.
5. **Vérification hors ligne** : `npm run lint`, `npx tsc --noEmit`,
   `node --experimental-strip-types --test tests/wave-paiement.test.mjs`,
   `npm run build`.
6. **Vérification réelle** (obligatoire, § 11) : passer une facture de test à petit
   montant, payer, observer la notification arriver et la facture passer `paid`.

Tant que l'étape 6 n'a pas été faite sur le compte réel, `MGS_BILLING_PROVIDER` reste
sur `aucun` (ou le chemin reste en refus explicite) en production.

---

## 4. Ouverture d'une session (checkout)

`POST /api/v1/billing/paiement/checkout` — corps `{ "invoice_id": "<uuid>" }` ou
`{ "number": "MGS-2026-0001" }`, en-têtes `x-site-key` +
`Authorization: Bearer <secret technique du site>`.

Séquence exacte :

1. `authenticateSite()` — la boutique doit être valide ; seules les factures du
   **tenant de la clé** sont visibles.
2. Si le prestataire est absent/incomplet → **200** +
   `{ pay_url: null, can_pay_online: false, billing_message }` : la boutique affiche un
   règlement à la main. Ce n'est pas une erreur 500, c'est le comportement attendu.
3. Lecture de la facture (montant, devise, statut depuis la base — jamais depuis le
   corps). Statut ∉ {`open`, `uncollectible`} → **409**.
4. Lecture de l'URL de la boutique (`sites.url`) → construction de `success_url`
   (`?facture=<numéro>`) et `cancel_url` (`?facture=<numéro>&paiement=annule`).
5. `encaisserViaProvider(facture.id, tenantId, facture.amount_cents, facture.currency, { successUrl, cancelUrl })` :
   - vérifie les entrées (uuid non vides, centimes entiers > 0, devise ISO-4217
     3 lettres) ;
   - **Wave** : `POST {WAVE_API_BASE_URL}/v1/checkout/sessions`
     `{ amount: "<centimes/WAVE_DIVISEUR_MONTANT>", currency, success_url, cancel_url, client_reference_id: <invoiceId> }`
     avec `Authorization: Bearer WAVE_API_KEY`. Réponse attendue :
     `{ id: "cos-…", wave_launch_url: "…" }` (la lecture est tolérante :
     `pay_url`/`launch_url`/`redirect_url` sont aussi acceptés) ;
   - **Orange Money** : même structure sur `https://api.orangemoney.com/v1/checkout/sessions`
     (voir § 2.2 b) ;
   - erreur/refus/réseau → **200** + `{ pay_url: null, can_pay_online: false, billing_message }`.
6. `provider_invoice_ref = <session id>` écrit sur la facture (avant renvoi au
   client — sans elle, le rapprochement de la notification est impossible).
7. Réponse : `{ pay_url, can_pay_online: true, invoice: "<numéro>", billing_message }`.

Note sur la référence : la route historique `/paiement` envoie `client_reference`
(numéro de facture) ; le checkout envoie `client_reference_id` (uuid interne de la
facture). Les deux parcours restent rapprochables via `provider_invoice_ref =`l'`id` de
session chez le prestataire, qui est ce sur quoi la notification matche en repli. Le
champ exact attendu par l'API Wave réelle doit être confirmé sur un compte de test
(§ 10) — d'où l'écriture systématique de `provider_invoice_ref` avant de rendre
la main au client.

---

## 5. Vérification des notifications (webhook)

`POST /api/v1/billing/notification` — corps brut (max 64 Ko), lecture **avant** tout
parsing, signature dans l'en-tête (ou, à défaut, dans le corps/formulaire).

### 5.1 Wave — `Wave-Signature`

Format de l'en-tête : `Wave-Signature: t=<horodatage-unix-en-secondes>,v1=<hmac-hex>`.
La signature est le **HMAC-SHA256 hexadécimal** du concaténé `<horodatage><corps brut>`,
avec `WAVE_WEBHOOK_SECRET` comme clé. Vérifications appliquées (`verifyingWaveWebhookSignature`) :

- en-tête présent, bien formé, `t` numérique ;
- **fenêtre de rejeu ± 5 minutes** : une notification plus vieille est rejetée ;
- au moins un `v1=` fourni ; en cas de rotation de clé, plusieurs `v1=` peuvent coexister —
  un seul suffit ;
- comparaison à temps constant ; le corps est vérifié **brut** (ne jamais re-sérialiser).

Échec → **401**, rien n'est lu, rien n'est écrit, un `warn` est journalisé
(`[mgs-billing] Notification rejetee`).

### 5.2 Orange Money — `ORANGE_MONEY_ENTETE_SIGNATURE` (défaut `x-orange-signature`)

Schéma **non public**. Implémentation actuelle (`verifyingOrangeMoneySignature`) :
HMAC-SHA256 hexadécimal du corps brut avec `ORANGE_MONEY_NOTIFICATION_SECRET`, comparé à
l'en-tête (ou, en variante acceptée par certains portails, au corps encodé en base64).
**Fail-closed** : tant que `ORANGE_MONEY_SCHEMA_SIGNATURE` ≠ `hmac_sha256`, la
configuration est considérée absente et toute notification est refusée. Aucune formule
n'est inventée pour « faire marcher » le webhook sans contrat.

### 5.3 Rapprochement d'une notification authentique

Une notification signée porte un événement. `analyserNotification()` le traduit en
`{ idPrestataire, referenceClient, montantCents, devise, reussi, date }`. Le traitement :

1. `idPrestataire` et/ou `referenceClient` doivent respecter `[A-Za-z0-9_-]{1,80}` ;
2. si `reussi` et (pas de montant vérifiable **ou** devise inconnue/invalide ISO-4217)
   → **422** ;
3. lookup de la facture : `number = referenceClient` sinon `provider_invoice_ref = idPrestataire`
   (jamais de OR entre les deux — une collision inter-domaine rapprocherait la mauvaise
   facture). 0 ligne → **404** (authentique mais inconnue : rien n'est créé) ; > 1 ligne
   → **409** ambiguë ;
4. `reussi = false` → **200** `applique: false` : la facture reste ouverte (issue
   normale d'un abandon ou d'un échec) ;
5. déjà `paid` → **200** `deja: true` (idempotent) ;
6. statut ∉ {`open`, `uncollectible`} → **409** (facture annulée/brouillon : l'argent,
   s'il est arrivé, est traité à la main) ;
7. **montant ≠ facture ou devise ≠ facture → 422** : on refuse plutôt que de solder la
   mauvaise facture ;
8. sinon `UPDATE … SET status='paid', paid_at=<date prestataire ou maintenant>,
provider_invoice_ref=<session> WHERE id=? AND status=<statut lu>` — si deux
   notifications arrivent ensemble, une seule solde, l'autre est un doublon informatif.

### 5.4 Relecture serveur (« rehydratation ») — complément, jamais substitut

`lib/billing/payments.ts → confirmerEncaissementViaProvider(invoiceId, tenantId)` :

1. relit la facture (filtrée tenant) → `provider_invoice_ref` ;
2. appelle `recupererSessionWave(sessionId)` / `recupererSessionOrangeMoney(sessionId)` :
   `GET {base}{chemin}/{id}` en `Bearer`, avec contrôle de forme de l'identifiant
   (`^[A-Za-z0-9_-]{1,80}$` + `encodeURIComponent`), timeout `*_DELAI_MS` ;
3. `confirme: true` **uniquement si** le prestataire dit paiement terminé **ET** le
   montant annoncé = montant facture (si renvoyé) **ET** la devise concorde (si renvoyée)
   **ET** `client_reference_id` = `invoiceId` (si renvoyée). Tout écart, ou un payload
   illisible → `confirme: false` ;
4. **LECTURE SEULE** : aucune écriture sur `billing_invoices`. Une relecture ne solde
   jamais une facture — seul le webhook signé le fait. Ce helper sert aux scripts de
   rapprochement / diagnostic, pas à l'automatique.

---

## 6. Ce qui se passe quand le client paie — et quand il ne paie pas

### Payé

1. Client paie sur la page prestataire ; le navigateur revient sur `success_url`. La
   facture **ne change pas encore**.
2. Le prestataire envoie la notification signée sur `/api/v1/billing/notification`.
3. Signature valide + rapprochement + montant/devise OK → `status: paid`, `paid_at`
   (date annoncée si plausible, sinon instant présent), `provider_invoice_ref` renseigné.
4. Toute re-notification (prestataire qui réessaie, ou doublon) → **200 `deja: true`**,
   aucun double encaissement comptable.

### Non payé / abandon / échec

- Le prestataire envoie éventuellement une notification **non réussie** → **200
  `applique: false`** ; la facture reste `open`/`uncollectible`.
- Le client ferme la page / annule → `cancel_url` côté navigateur ; aucune écriture ;
  la facture reste ouverte. Comptablement, c'est l'état correct.
- La notification n'arrive jamais (panne prestataire) : la facture reste ouverte ;
  l'incantation de rapprochement est la relecture du § 5.4 (diagnostic, pas d'écriture).
  La résolution manuelle passe par la console (régularisation propriétaire), jamais par
  ce module.

### Erreurs de configuration et de transport (aucune n'est un « succès »)

| Situation                                       | Comportement                                                                                                                                         |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MGS_BILLING_PROVIDER` absent/`aucun`           | 200 `pay_url: null` (checkout), refus manuel ; webhook **503**.                                                                                      |
| Provider choisi, secrets incomplets             | 200 `pay_url: null` + message listant les variables manquantes (jamais les valeurs) ; webhook **503**.                                               |
| Clé d'API rejetée (401/403 chez le prestataire) | `ok: false` → 200 `pay_url: null` + message « clé refusée, vérifiez WAVE_API_KEY / ORANGE_MONEY_API_KEY » ; webhook : la signature échoue → **401**. |
| Prestataire injoignable / timeout               | `ok: false` → 200 `pay_url: null` ; webhook : signature incertaine → 401 ; relecture : `confirme: false`.                                            |
| Notification mal signée                         | **401**, rien n'est lu ni écrit.                                                                                                                     |
| Notification illisible                          | **400**.                                                                                                                                             |
| Montant ou devise ≠ facture                     | **422**.                                                                                                                                             |
| Facture d'un autre espace / inconnue            | **404** (aucune information révélée).                                                                                                                |
| Notification en double                          | **200 `deja: true`**.                                                                                                                                |
| Facture annulée déjà payée côté prestataire     | **409** ; le propriétaire constate l'argent et traite à la main.                                                                                     |

Dans **aucun** cas un paiement n'est déclaré réussi sans preuve signée. À l'ouverture,
`pay_url` n'est pas un encaissement — c'est une **invitation à payer**.

---

## 7. Variables d'environnement — récapitulatif complet

```
MGS_BILLING_PROVIDER=aucun          # aucun | wave | orange_money
MGS_BILLING_SUCCESS_URL=            # optionnel : sinon l'URL de la boutique enregistrée est reprise
MGS_BILLING_CANCEL_URL=             # optionnel : sinon dérivée de ?paiement=annule
WAVE_API_KEY=                       # Wave uniquement
WAVE_WEBHOOK_SECRET=                # Wave uniquement
# WAVE_API_BASE_URL=https://api.wave.com
# WAVE_CHECKOUT_PATH=/v1/checkout/sessions
# WAVE_DIVISEUR_MONTANT=100
# WAVE_DELAI_MS=15000
ORANGE_MONEY_API_KEY=               # checkout wave-like uniquement (non testé, § 9)
# ORANGE_MONEY_CHECKOUT_BASE_URL=https://api.orangemoney.com
# ORANGE_MONEY_CHECKOUT_PATH=/v1/checkout/sessions
# ORANGE_MONEY_DELAI_MS=15000
ORANGE_MONEY_MERCHANT_KEY=          # parcours historique de redirection uniquement
ORANGE_MONEY_CLIENT_SECRET=         #   «
ORANGE_MONEY_URL_NOTIFICATION=      #   «
ORANGE_MONEY_NOTIFICATION_SECRET=   # signature des notifications (webhook Orange)
ORANGE_MONEY_SCHEMA_SIGNATURE=      # aucun (défaut) | hmac_sha256 — sinon webhook refusé (§ 5.2)
```

Toutes sont des secrets **serveur** : jamais dans un composant client, jamais en
`NEXT_PUBLIC_*`. Le `.env.example` documente chaque variable.

---

## 8. Journalisation et rapprochement comptable

- Toutes les erreurs prestataire loggent via `console.error/warn` avec le préfixe
  `[mgs-billing]` et des champs structurés (facture, prestataire, code HTTP) — jamais
  la clé d'API.
- Rapprochement : `billing_invoices.provider_invoice_ref` = session prestataire ;
  `paid_at` = date annoncée par le prestataire (si plausible) sinon instant d'écriture ;
  contrainte SQL `billing_invoice_coherence` (`paid` ⇒ `paid_at NOT NULL`,
  `paid_at >= issued_at`) en dernier filet.
- Diagnostic ops : `confirmerEncaissementViaProvider()` (lecture seule) répond à
  « Wave/Orange Money affichent-ils ce paiement comme finalisé ? » sans rien modifier.

---

## 9. Limites assumées — Orange Money

**Cet endpoint n'a PAS été éprouvé contre un compte réel.**

- L'existence et l'adresse exacte de `https://api.orangemoney.com/v1/checkout/sessions`
  pour les marchands burkinabè ne sont pas publiquement documentées ; Orange passe par
  un contrat d'intégration avec Orange Burkina (ou un agrégateur agréé). L'URL par
  défaut est celle demandée pour ce chantier et reste correctible par
  `ORANGE_MONEY_CHECKOUT_BASE_URL` / `ORANGE_MONEY_CHECKOUT_PATH` sans toucher au code.
- L'authentification (`Bearer ORANGE_MONEY_API_KEY`) est l'hypothèse « wave-like » ; le
  contrat peut prévoir un autre mécanisme (jeton client, OAuth…). Rien dans le système
  ne s'oppose à une correction : tout est variable d'environnement et lecture, écriture
  et relecture passent par les mêmes chemins.
- Le schéma de la **notification** n'est pas public non plus : l'implémentation HMAC est
  fail-closed et n'accepte rien tant que `ORANGE_MONEY_SCHEMA_SIGNATURE=hmac_sha256`
  n'est pas explicitement posée — et même avec, la formule exacte peut différer du
  contrat réel. À confronter au contrat avant activation.
- Aucune demande n'a été envoyée à Orange pendant ce chantier : pas de clé, et aucun
  appel live n'a été fait (règle du chantier).
- Conséquence : `MGS_BILLING_PROVIDER=orange_money` ne doit **pas** être activé en
  production avant la validation du § 11 ; jusque-là, Orange Money encaisse à la main
  (refus explicite, comportement sûr).

---

## 10. Limites assumées — Wave

- **Unité de `amount`** : code actuel en centimes avec `WAVE_DIVISEUR_MONTANT=100`
  (francs entiers). À confirmer sur le compte réel (certains portefeuilles attendent la
  plus petite unité → mettre `1`).
- **Nom du champ référence** : le checkout envoie `client_reference_id` (comme demandé
  par le chantier) ; la route historique envoie `client_reference`. La documentation
  publique de Wave n'a pas pu être confrontée à un compte réel ici. Le rapprochement ne
  repose pas que là-dessus : `provider_invoice_ref =` session `id` est écrit côté MGS
  avant de rendre la main au client, et la notification matche en repli sur ce champ.
  Vérifier néanmoins quel champ Wave renvoie dans les notifications — ajuster
  `analyserNotificationWave()` si besoin (point unique à corriger).
- **`GET {chemin}/{id}`** : chemin de relecture supposé symétrique de la création ;
  corrigeable par `WAVE_CHECKOUT_PATH` si le portail documente autre chose.
- La tolérance de lecture (`wave_launch_url` | `pay_url` | `launch_url` |
  `redirect_url`) absorbe les variations de payload sans casser le parcours.
- Aucune clé de test Wave n'était disponible : aucun appel live n'a été effectué.

## 11. Limites assumées — transverses

- Aucun test de bout en bout contre les prestataires réels (pas de credentials). Les
  comportements réseau sont testés via **bouchons** (`fetch` remplacé), ce qui prouve
  la logique locale, pas la conformité des API distantes.
- La `success_url` ne prouve rien (forgeable) ; seul le webhook signé solde.
- Une facture `draft` ou `void` n'est jamais soldée par webhook (**409**) — il faut la
  régulariser côté propriétaire.
- Le taux de change / la devise : aucune conversion n'est faite ; la devise de la
  facture est renvoyée telle quelle (`XOF` par défaut).
- L'écriture `provider_invoice_ref` en échec (peu probable) est seulement journalisée :
  la session existe alors chez le prestataire sans être rattachée — la notification
  suivante se rapproche par `number` si `client_reference` a été transmis ; sinon elle
  est rejetée **404** et reste pour le rapprochement manuel.

---

## 12. Mise en service — checklist

1. Secrets renseignés dans Vercel (`WAVE_API_KEY`, `WAVE_WEBHOOK_SECRET`, ou les
   `ORANGE_MONEY_*` + `ORANGE_MONEY_SCHEMA_SIGNATURE=hmac_sha256`), jamais dans le code.
2. `MGS_BILLING_PROVIDER=wave` (ou `orange_money`).
3. Webhook enregistré : `https://<domaine>/api/v1/billing/notification`.
4. Vérifications : `npm run lint` · `npx tsc --noEmit` ·
   `node --experimental-strip-types --test tests/wave-paiement.test.mjs` ·
   `npm run build` · `npm run migrations:verifier`.
5. **Sur un compte réel** : créer une facture de test de petit montant, l'ouvrir via
   `POST /api/v1/billing/paiement/checkout`, payer, puis vérifier que
   `billing_invoices.status = 'paid'`, `paid_at` renseigné, `provider_invoice_ref` =
   session prestataire.
6. Rejouer le webhook signé (si le portail le permet) et vérifier **200 `deja: true`**.
7. Vérifier qu'un paiement abandonné laisse la facture `open`.
8. Vérifier qu'une notification avec mauvais montant → **422** et facture inchangée.
9. Garder `MGS_BILLING_PROVIDER=aucun` tant que l'étape 5 n'a pas réussi.

---

## 13. Fichiers de ce chantier

Créés : `lib/billing/payments.ts`, `app/api/v1/billing/paiement/checkout/route.ts`,
`tests/wave-paiement.test.mjs`, `docs/BILLING-WAVE-OM.md`.
Modifiés : `lib/billing/wave.ts` et `lib/billing/orange-money.ts` (ajouts + délégation
des vérifications existantes vers les fonctions `verifying*`), `.env.example`
(annotations). Aucun import existant touché, aucun commit, aucun push, aucun appel
réseau.
