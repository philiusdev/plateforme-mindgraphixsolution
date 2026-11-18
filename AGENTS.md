# plateforme-mindgraphixsolution — conventions de code

Plateforme MGS : c'est ici que vivent la logique métier, les migrations, la
console d'administration (`app/api/admin/`) et le contrat que consomment les
sites clients (`app/api/v1/`). Tout le projet est en français.

## Langue — accentuation

Ce dépôt n'écrit pas les accents dans le code, contrairement aux trois dépôts
clients. C'est vérifiable et volontaire : sur `supabase/migrations/` comme sur
`app/`, `lib/`, `scripts/`, les commentaires sont en français sans accents.

```sql
-- Durcissement des privileges sur les tables de confidentialite.
-- 202609290016_securiser_tickets.sql
```

```ts
/** Verifie que la sonde de sante et le dossier `supabase/migrations/` disent la
 *  meme chose. — scripts/verifier-migrations.mjs */
```

- Commentaires SQL et TS : français **sans** accents. Un identifiant s'écrit de
  la même façon : `reponse`, `donnees`, `reponseIndisponible()`,
  `estAdministrateurPlateforme()`, `noterPresenceSite()`. Les noms de fichiers et
  de constantes aussi : `securiser_tickets.sql`,
  `durcir_agence_et_fiabilite.sql`, `DEVISE_PAR_DEFAUT`,
  `DERNIERE_MIGRATION_ATTENDUE`.
- Le couple à recopier quand on hésite, `lib/agency-validation.ts` : la clé
  `reponse: z.enum(["accepte", "refuse"], { error: "Réponse inconnue." })` —
  identifiant et commentaire sans accents, message destiné au visiteur avec.
- Ce markdown reste accentué (README, docs/, ce fichier) : la règle porte sur le
  code, pas sur la documentation.
- Exception à ne pas propager : les messages destinés à l'utilisateur sont
  accentués. « Indiquez la facture à payer. » (`app/api/v1/billing/paiement/route.ts`),
  « Service momentanément indisponible ». Ne pas les « corriger » en retirant
  leurs accents.

## Nommage

- Fichiers : kebab-case ASCII côté application
  (`components/admin-agency-config.tsx`, `lib/site-auth.ts`) ;
  snake_case ASCII, horodaté, côté migrations
  (`202610010001_demandes_rattachees_et_purge_par_lots.sql`).
- Fonctions : camelCase anglais ou français selon la couche existante du
  fichier — ne pas bilingualiser un module : `authenticateSite()`,
  `noterPresenceSite()`, `getAdminClient()`.
- Constantes : `SCREAMING_SNAKE_CASE` (`ROLES_ADMINISTRATION`,
  `DERNIERE_MIGRATION_ATTENDUE`, `COLONNES_DEMANDE`, `DUREE_VALIDITE_PROBE_MS`).
- Un module porte un docblock qui explique le problème résolu et son périmètre.
  `scripts/verifier-migrations.mjs` et `supabase/migrations/202609290016_*.sql`
  sont les références.

## Les règles qui protègent le système

- **Une migration, une constante, un contrôle.** Toute nouvelle migration doit
  être idempotente (`add column if not exists`, `create index if not exists`),
  s'appliquer sur la base commune, et son numéro être mis à jour dans
  `DERNIERE_MIGRATION_ATTENDUE` (`app/api/health/route.ts`). Sinon
  `npm run migrations:verifier` échoue et `/api/health` ment.
- **Le contrat partagé est ici.** `lib/agency-shared-contract.ts` est le point de
  vérité des libellés, prix, statuts et de la disponibilité du bouton flottant.
  Les sites clients en reçoivent une copie (`lib/agency/contrat-partage.ts`) :
  on corrige ici, on recopie, on ne corrige jamais la copie.
- **`app/api/v1/` est un contrat public.** Toute route y passe par
  `authenticateSite()` (`lib/site-auth.ts`), qui lit l'en-tête `x-site-key` et le
  secret `Bearer`, compare le SHA-256 et note la présence du site. Deux exceptions
  existent et sont explicites : `v1/maintenance` est un cron Vercel protégé par
  `CRON_SECRET` en comparaison constante, `v1/billing/notification` est le
  webhook d'un prestataire et valide sa signature via `analyserNotification()`.
  `v1/site-content` est une lecture publique, limitée au contenu destiné à la
  vitrine. Les routes de facturation authentifient toujours le site mais
  conservent l'accès au paiement après suspension.
  Une troisième exception serait la route qui l'omit : elle serait alors publique.
- **Les secrets ne sont pas des variables publiques.** `SUPABASE_SERVICE_ROLE_KEY`,
  `WAVE_*`, `ORANGE_MONEY_*`, `CRON_SECRET`, `RESEND_API_KEY` se lisent côté
  serveur, jamais dans un composant client ni dans un `NEXT_PUBLIC_`. Le
  `.env.example` est annoté et sert de référence : toute nouvelle variable y
  entre avec la ligne qui explique ce qu'elle fait.
- **Une seule porte pour chaque décision.** rôle d'administration
  (`estAdministrateurPlateforme()` dans `lib/platform-admin-auth.ts`), présence
  d'un site (`noterPresenceSite()` dans `lib/site-presence.ts`), prestataire de
  facturation actif (`prestataireActif()` dans `lib/billing/provider.ts`) : une
  seconde définition de la même règle est un bug qui finit par diverger.

## Facturation : le motif des prestataires

`lib/billing/` implémente deux prestataires interchangeables (Wave, Orange Money)
derrière `provider.ts`. Les paramètres se lisent par `process.env[nom]`, donc
par nom construit : c'est ce qui permet de servir les deux depuis les mêmes
variables que `.env.example`. Ne pas figer un nom de variable dans une branche
prestataire : ajouter un prestataire, c'est ajouter un module, pas un `if`. Un
prestataire non configuré ne lève pas, il se déclare incomplet
(`PrestataireIncomplet`) et la route répond par un refus explicite.

## Avant de dire « terminé »

```bash
npm run lint                 # eslint-config-next
npx tsc --noEmit             # strict: true
npm run migrations:verifier  # migrations et DERNIERE_MIGRATION_ATTENDUE d'accord
```

## Commits

Message en français, une ligne, sans point final. Deux formes coexistent dans
l'historique : `type: description` (`feat:`, `fix:`, `docs:`, `ci:`, `refactor:`,
`perf:`, `chore:`, `style:`) et `Domaine: phrase` (« Espace agence: demandes
payantes ou gratuites avec suivi »). S'aligner sur les 5 derniers commits.

---

Le bloc ci-dessous est généré et réécrit par `next dev` (voir
`node_modules/next/dist/server/lib/generate-agent-files.js`) : ne pas l'éditer,
ne pas le supprimer, et le committer avec le travail.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
