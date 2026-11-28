# Où en est la migration de la console vers l'API `mgs-vps`

Date : 28 novembre 2026. Décision de fond : `docs/vps-only-roadmap.md` (26/11) —
« ne plus utiliser Supabase, même auto-hébergé ». Le VPS et l'API maison
`mgs-vps` sont la seule source de vérité.

Ce document ne remplace pas la feuille de route : il mesure l'écart, pour que
personne ne croie la migration plus avancée qu'elle ne l'est.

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
