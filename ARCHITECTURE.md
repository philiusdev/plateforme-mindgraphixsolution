# Architecture

Vue synthétique et honnête de la plateforme MindGraphixSolution. Les détails
vivent dans `docs/` (voir l'index [`docs/README.md`](docs/README.md)).

## Les plateformes, une base

```
┌─────────────────────────┐         ┌──────────────────────────┐
│  Clients (Navigateur)    │  HTTPS  │  Sites clients            │
│  Vitrine / boutiques     │◄───────►│  faso-mode / royal-shop   │
└───────────┬─────────────┘         └───────────┬──────────────┘
            │                                   │ X-Site-Key
            │                                   │ Authorization: Bearer …
            ▼                                   ▼
   ┌───────────────────────────────────────────────────┐
   │  Plateforme MGS (ce dépôt)                         │
   │  Next.js App Router déployé sur Vercel             │
   │  app/api/admin/*  → console (registre requis)      │
   │  app/api/v1/*      → contrat des sites (clé par    │
   │                     site + secret serveur)          │
   │  lib/services      → logique métier, Supabase       │
   └───────────────────────┬───────────────────────────┘
                           │ service_role (serveur uniquement)
                           ▼
        ┌──────────────────────────────────────────────┐
        │  Supabase — backend commun « MindGraphix »    │
        │  public  (registre, tickets, leads, mesures)  │
        │  royal_shop / faso_mode (schémas isolés)      │
        │  RLS partout, grants minimaux,                 │
        │  sondes : /api/health (migrations, présence)  │
        └──────────────────────────────────────────────┘
```

- **Sites clients** : `faso-mode` et `royal-shop` (et tout site client futur)
  n'ont aucun accès direct à la base ; ils passent par `app/api/v1/*`,
  authentifiés par clé de site + secret.
- **Console** : `app/api/admin/*` réservée aux emails du registre
  (`public.platform_admins`). Dernière protection : 2FA + code personnel
  (étape de voix avant les actions sensibles), minuteur d'inactivité HMAC
  côté serveur (voir [`lib/admin-session-idle.ts`](lib/admin-session-idle.ts)).
- **Sonde de santé** : `/api/health` exige la migration
  `DERNIERE_MIGRATION_ATTENDUE` ; `npm run migrations:verifier` échoue le CI
  sinon. Les mesures de présence ne s'infèrent pas, elles se comptent.
- **Sauvegardes** : export quotidien via `scripts/supabase-migration-backup.mjs`,
  restauration testée (508 tables / 12 schémas). Détails :
  [`docs/SAUVEGARDE-ET-INCIDENT.md`](docs/SAUVEGARDE-ET-INCIDENT.md).

## Frontières strictes

| Frontière | Règles |
|---|---|
| Serveur ↔ Base | `service_role` uniquement ; aucun appel base depuis un composant client ; RLS pour tout accès direct |
| Sites ↔ Plateforme | `X-Site-Key` + `Bearer` ; jamais de secret en clair côté client ; les connecteurs échouent fermés |
| Console navigateur ↔ API | cookie `httpOnly` + HMAC inactivité ; les composants n'ont pas de jeton |
| Développeur ↔ Prod | branche + PR + CI vert `valider` ; jamais `master` direct |

## Où regarder en premier

| Question | Fichier |
|---|---|
| Qui peut faire quoi ? | `lib/permissions-administration.ts`, `lib/niveaux-administration.ts` |
| Comment les migrations sont-elles appliquées ? | `.github/workflows/base-de-donnees.yml`, `supabase/migrations/` |
| Où sont les audits/journal ? | `lib/admin-journal.ts`, `docs/REGISTRE-TRAITEMENTS-MGS.md` |
| État réel du projet ? | [`docs/ETAT-DU-PROJET.md`](docs/ETAT-DU-PROJET.md), [`docs/SEMAINE-LANCEMENT-2026-11.md`](docs/SEMAINE-LANCEMENT-2026-11.md) |
| Décisions actées ? | [`docs/adr/`](docs/adr/) |
