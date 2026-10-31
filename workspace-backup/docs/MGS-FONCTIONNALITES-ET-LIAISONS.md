# MGS — Fonctionnalités et liaisons plateforme ↔ sites

## 1. Vue d'ensemble

MGS Agency est un centre de contrôle (plateforme) qui gère plusieurs sites web
générés à partir de gabarits partagés. La plateforme expose une API REST ; chaque
site y est relié par un **connecteur** (`mgs-agency-connector`) qui synchronise
contenu, leads, heartbeat, activité et demandes d'agence.

### Dépôts concernés

| Dépôt | Rôle |
|---|---|
| `plateforme-mindgraphixsolution` | Centre de contrôle (Next.js + Supabase) |
| `mgs-agency-connector` | Librairie partagée + template Next.js générique |
| `template-boutique-mgs` | Template boutique (React/Vite) |
| `site-vitrine-mindgraphixsolution` | Site vitrine historique |
| `friperie-app` | App mobile (Expo) |
| `scripts/` (racine) | Vérificateurs de contrat et de santé |

## 2. Architecture de connexion

```
Site (template) ──connecteur──► Plateforme /api/v1/*  ──► Supabase
        │                              │
        └── heartbeat 15 min ──────────┘
        └── sync contenu ──────────────┘
        └── envoi leads ───────────────┘
        └── activité (pageviews) ──────┘
```

### Authentification site ↔ plateforme

Deux mécanismes cohabitent :

1. **Clé API site** (`x-mgs-site-key` ou `Authorization: Bearer <clé>`) — identifie
   un site enregistré. Vérifiée par `lib/site-auth.ts` (`requireSiteAuth`).
2. **Secret partagé** (`MGS_AGENCY_SECRET`) — utilisé par le connecteur pour les
   routes `/api/v1/sites/sync`, `/api/v1/heartbeat`, `/api/v1/leads`. Comparaison
   en temps constant (`timingSafeEqual`).

Toute route publique site-side doit refuser l'accès si l'un des deux est absent.

### Rate limiting

- `/api/v1/leads` : 60 requêtes / minute / IP (fenêtre glissante, en mémoire).
- `/api/health` : pas de limite (sonde).

## 3. Contrat partagé (single source of truth)

Le fichier canonique est :

```
plateforme-mindgraphixsolution/lib/agency-shared-contract.ts
```

Il contient les libellés, prix, dates, statuts et le drapeau du bouton flottant.
Chaque site embarque une **copie** dans `lib/agency/contrat-partage.ts`, précédée
d'un bandeau de 21 lignes propre au connecteur. La parité est vérifiée par :

```
node scripts/verifier-contrat-partage.mjs
```

Toute dérive casse le build CI (exit 1). Resynchroniser avec `--corriger`.

## 4. Vérificateurs disponibles

| Script | Rôle |
|---|---|
| `scripts/verifier-connexion.mjs` | Ping `/api/health`, `/api/v1/agency`, heartbeat site, sync contenu, leads |
| `scripts/verifier-contrat-partage.mjs` | Parité byte-à-byte du contrat partagé |
| `scripts/verifier-env.mjs` | Présence des variables d'environnement requises |

## 5. Variables d'environnement clés

### Plateforme

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `MGS_AGENCY_SHOWCASE_URL`
- `CRON_SECRET`
- `MGS_BILLING_PROVIDER` (+ secrets Wave/Orange Money)

### Connecteur / sites

- `MGS_AGENCY_PLATFORM_URL` — origine de la plateforme (sans slash final)
- `MGS_AGENCY_SECRET` — secret partagé
- `MGS_SITE_KEY` — clé API du site (côté serveur uniquement)
- `NEXT_PUBLIC_MGS_AGENCY_PLATFORM_URL` — même origine, exposée au client

### Friperie (Expo)

- `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`
- `EXPO_PUBLIC_MGS_AGENCY_PLATFORM_URL`

## 6. Flux de données

### 6.1 Heartbeat (site → plateforme)

`POST /api/v1/heartbeat` toutes les 15 minutes. Met à jour `sites.last_seen`,
`template_version`, `status`. Aucune comparaison de version : la plateforme
stocke la valeur telle quelle.

### 6.2 Sync contenu (site → plateforme)

`GET /api/v1/sites/sync` retourne le contenu éditable du site (textes, images).
Le connecteur applique les overrides locaux.

### 6.3 Leads (site → plateforme)

`POST /api/v1/leads` avec `{ name, email, phone, message, source }`. Rate-limited.

### 6.4 Activité (site → plateforme)

`POST /api/v1/activity` enregistre les pageviews anonymisées.

### 6.5 Demandes d'agence (bidirectionnel)

- Site : `POST /api/v1/agency/requests`
- Plateforme admin : `GET/PATCH /api/admin/agency/requests`
- Messages : `GET/POST /api/v1/agency/requests/[id]/messages`

## 7. Sécurité

- Cookies de session admin : `httpOnly`, `secure` en production, `sameSite=lax`.
- Clés API site : jamais exposées au navigateur (préfixe `MGS_`, pas `NEXT_PUBLIC_`).
- Comparaison de secrets en temps constant.
- Validation d'origine (`Origin`/`Referer`) sur les routes mutantes admin.
- RLS Supabase côté client ; service role côté serveur uniquement.

## 8. Améliorations recommandées (backlog)

1. **Circuit breaker** dans le connecteur : ✅ implémenté (`client.ts`).
2. **Retry avec backoff exponentiel** sur les lectures : ✅ implémenté (3 tentatives).
3. **Cache local** du contenu synchronisé pour mode hors-ligne : à faire.
4. **Métriques** : exposer `/api/v1/metrics` côté site : à faire.
5. **Tests d'intégration** automatisés du connecteur : ✅ `tests/client.test.mjs`.
6. **Documentation OpenAPI** générée depuis les routes : à faire.


## 9. Liens utiles

- Santé plateforme : `GET /api/health`
- Catalogue agence (public) : `GET /api/v1/agency`
- Catalogue public (facturation) : `GET /api/v1/billing/catalogue-public`

Voir aussi `docs/MGS-LIAISONS-API.md` pour l'inventaire complet des 79 routes.

- `lib/agency/health.ts` : correction de `tauxReussite` non défini et import `./client.ts` ;
  ajout de `connecteurAgenceConfigure()` dans `client.ts`.
- `mgs-agency-connector/tests/health.test.mjs` : tests du diagnostic de santé.
- `lib/graphql/resolvers.ts` : adaptation aux lectures typées `Lecture<T>` (`.ok`/`.valeur`).

## 10. Hardening appliqué (cette itération)

- `lib/agency/client.ts` : suppression d'une duplication accidentelle de
  `callAgenceAvecDetail` / `ReponsePlateforme` ; correction de la fenêtre d'échec
  qui était **armée** au lieu d'être **purée** après un succès ; `clearTimeout`
  systématique sur le timeout de 4 s ; court-circuit d'échec ajouté à
  `callAgenceAvecDetail`.
- `lib/site-auth.ts` : validation de forme des identifiants (`keyId` ≤ 128,
  `secret` entre 16 et 512) ; filtrage strict des hashs alternatifs (64 hex).
- `scripts/verifier-contrat-partage.mjs` : vérification byte-à-byte du contrat
  partagé (exit 1 en cas de dérive).
- `scripts/verifier-env.mjs` : contrôle de présence des variables requises par
  dépôt (sans jamais afficher de valeur).
- `docs/MGS-LIAISONS-API.md` : inventaire des 79 routes de la plateforme.
