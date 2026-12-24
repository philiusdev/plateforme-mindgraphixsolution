# Où en est la migration de la console vers l'API `mgs-vps`

Date : 28 novembre 2026. Décision de fond : `docs/vps-only-roadmap.md` (26/11) —
« ne plus utiliser Supabase, même auto-hébergé ». Le VPS et l'API maison
`mgs-vps` sont la seule source de vérité.

Ce document ne remplace pas la feuille de route : il mesure l'écart, pour que
personne ne croie la migration plus avancée qu'elle ne l'est.

> Mise à jour du 24 décembre 2026 : la migration est terminée côté console
> (routes `/api/admin/*` et `/api/auth/*` relayées vers `mgs-vps`). Les sections
> datées ci-dessous conservent l'historique de la bascule ; voir
> [`DEPLOIEMENT-ET-SECRETS.md`](DEPLOIEMENT-ET-SECRETS.md) pour l'état courant.

## Mesure du couplage (28/11)

| Emplacement | `.from()` | `.rpc()` | `.channel()` |
| --- | ---: | ---: | ---: |
| `app/api/admin` (la console) | 304 | 36 | 0 |
| `lib` | 198 | 24 | 0 |
| `components/admin` | 9 | 0 | 0 |
| `app/api/v1` (contrat public) | 73 | 6 | 0 |

**Total console + lib + composants : 511 appels `.from()`, 60 RPC**, dont
41 RPC distinctes.

Les tables les plus touchées par la console :

| Table | Appels | Table | Appels |
| --- | ---: | --- | ---: |
| `sites` | 74 | `admin_provider_accounts` | 16 |
| `tenants` | 23 | `billing_invoices` | 14 |
| `jobs` | 21 | `agency_services` | 13 |
| `agency_requests` | 16 | `webhooks_config` | 12 |

Les RPC les plus appelées sont listées dans `docs/vps-only-roadmap.md`
(« Matrice de couplage »). Le point dur reste `journaliser_action()`, la porte
unique d'écriture du journal d'audit : elle doit devenir un endpoint, sinon
toute écriture tracée passe encore par la base hébergée.

## Ce que `mgs-vps` expose aujourd'hui

```text
/health, /, /api/auth/*, /v1/auth, /v1/me, /v1/achats, /v1/orders,
/v1/payment-proofs, /v1/stock, /v1/storage, /v1/tenants, /v1/users,
/v1/boutique
```

Onze modules. La console en appelle des dizaines.

## Conséquence : l'ordre de la migration

La roadmap prévoit « une application à la fois, dans l'ordre valide : vitrine
(déjà pilote), puis plateforme, puis FasoMode, puis Royal Shop, puis
connecteur ». La plateforme arrive en deuxième, et c'est elle qui porte 584
appels. Elle ne peut pas être migrant d'un bloc : elle a besoin des endpoints
`/v1` du socle d'abord.

Les **P0** listés par la roadmap (`docs/vps-only-roadmap.md`, section
« Endpoints a ajouter a mgs-vps ») sont le travail de fond de la plateforme :
`users/by-email`, `tenants/:id/members`, `products`, `orders`, `stock`,
`payment-proofs`, `storage/sign`.

## Ce qui est deja fait, et verifiable

- La **vitrine** ne contient plus aucun appel Supabase : `grep -r '@supabase'`
  ne renvoie rien dans son code source. C'est le pilote.
- Le **contrat partagé** est synchronisé et gardé : `scripts/verifier-contrat-partage.mjs`
  compare la copie au caractère près à la source, dans les trois dépôts clients,
  et l'étape de CI échoue dès qu'un mot change.
- Les **28 tests** du contrat P0 de `mgs-vps` passent sur une base Postgres 17
  neuve (19 tables, migrations appliquées par le runner Drizzle).

## Ce qui n'est pas fait

- La console (`plateforme-mindgraphixsolution`) parle encore à la base
  hébergée : 511 appels `.from()`, 60 RPC.
- `mgs-vps` n'est déployé sur aucun VPS : aucun `.vercel`, aucun workflow, et
  `api.mindgraphixsolution.com` ne résout pas.
- La bascule suppose un import de données (Phase 1) qui n'a pas eu lieu : la
  roadmap exige des comptages avant/après par table critique, et un dump réel.

## Mise à jour du 6 décembre 2026 — authentification basculée

Le parcours d'authentification de la console ne dépend plus de Supabase. Les
changements sont sur la branche `migration/console-better-auth`, commit
`8a98a74` ; `master` n'est pas modifié et la console publique n'est pas
redéployée.

| Élément | Avant | Après |
| --- | --- | --- |
| Demande de connexion | Edge Function Supabase `auth-email-start` | `POST /v1/admin/connexion` sur `mgs-vps` |
| Lien reçu | redirection Supabase | `https://…/connexion/termine?token=…` |
| Échange du jeton | `supabase.auth.verifyOtp` | `GET /api/auth/magic-link/verify`, côté serveur |
| Second facteur | phrase de sécurité + TOTP maison | Better Auth TOTP + codes de secours |
| Session | cookies Supabase | cookies Better Auth recopiés same-origin |
| Garde des routes | Supabase + tables `admin_*` | `POST /v1/admin/session` (signature, marque TOTP, rôle) |
| Déconnexion | `supabase.auth.signOut` | `POST /v1/admin/deconnexion` |
| Journal | RPC `journaliser_action` | écrit par `mgs-vps` (`administrateur_connecte` / `administrateur_deconnecte`) |

La console relaie `/api/auth/*` vers l'API : le navigateur ne parle jamais au
sous-domaine de l'API, donc pas de cookie tiers. `MGS_API_URL` et
`MGS_ACTIVITE_SECRET` sont documentés dans `.env.example` ; l'ancien repli sur
`SUPABASE_SERVICE_ROLE_KEY` a été retiré.

### Vérifications locales

```text
npx tsc --noEmit                                  OK
npm run lint                                      OK
npm run build                                     OK (route /api/auth/[...chemin])
npm run test:admin                                761 / 761
node --test tests/*.test.mjs                      1009 / 1009 (1 ignoré)
```

Test de la route de session contre une API simulée, via `next start` :

```text
POST /api/admin/session  (jeton valide)           200 + cookies de session
POST /api/admin/session  (jeton invalide)         401
POST /api/admin/session  (origine étrangère)      403
POST /api/admin/deconnexion                       200 + Clear-Site-Data
```

### Vérifications en production

L'API `mgs-vps` déployée (commit `7be01b8`) a exécuté le parcours complet avec
un administrateur temporaire : enrôlement TOTP `200`, vérification `200`,
`/v1/admin/session` `200` avec identité, journal `administrateur_connecte`,
déconnexion `200`, journal `administrateur_deconnecte`, zéro session restante,
zéro ligne temporaire après nettoyage. Détail dans
`mgs-vps/docs/deploiement-connexion-console-2026-12-06.md`.

### Ce qui reste avant de déployer la console

1. Un fournisseur e-mail actif dans `/srv/mgs/infra/.env` (Brevo, côté `mgs-vps`).
2. `MGS_API_URL` et `MGS_ACTIVITE_SECRET` dans l'environnement Vercel.
3. Un accompagnement TOTP pour chaque administrateur réel : sans enrôlement,
   les routes admin répondent `403 DOUBLE_AUTHENTIFICATION_REQUISE`.
4. Le portage des ~40 routes `app/api/admin/*` encore adossées à Supabase
   (commencer par `sites`, `tenants`, `jobs`).
5. Le domaine définitif si l'on renonce au proxy same-origin.
