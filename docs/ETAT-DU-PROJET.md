# Où en est le projet

## Ajout du 2026-11-18 — état réel au 2026-11-18T10:30 UTC (vérifié le jour même, ~11:07 UTC)

Section factuelle établie sur la branche `docs/etat-20261118` (worktree `/tmp/mgs-agent-etat`,
`git log -1 origin/master` → **`ec9474825d1ae45c31721bdd4a4d354dc9368630`**, « Merge pull
request #163… », 2026-11-18 10:05:14 +0000 — **commit de référence de ce document**). Aucun
chiffre inventé : chaque ligne est mesurée (curl, git, gh api) le 2026-11-18 ~11:00–11:10 UTC,
ou explicitement marquée « À CONFIRMER ». Les tests notés « TMPDIR inscriptible » ont été rejoués
avec un répertoire temporaire sous `$HOME` : le tmpfs `/tmp` rejetait les écritures en EDQUOT
pendant la vérification (écart d'environnement, pas de code).

### Production — 2026-11-18, vérifié

- `GET https://plateforme-mindgraphixsolution.vercel.app/api/health` → **HTTP 200**, `status: "ok"`,
  `verifications[]` contient **`{"nom":"migrations","ok":true,"severite":"a_surveiller"}`**,
  `duree_ms` ≈ 1 512 ; 3 sites mesurés, 0 injoignable,
  0 sans adresse, 0 non vérifié, 0 test périmé (vérifié ~11:07 UTC). **Migrations alignées.**
- **4 surfaces HTTP 200** (curl, 2026-11-18 ~11:05–11:07 UTC) :
  `plateforme-mindgraphixsolution.vercel.app` (console ; `/api/health` = JSON `ok` ci-dessus) ·
  `mindgraphix.vercel.app` (vitrine) · `friperie-app.vercel.app` (Royal Shop) ·
  `fasomodeofficielle.vercel.app` (FasoMode).
  - *Note du 2026-11-18T14:20Z (sweep « legacy-ref-sweep »)* : `fasomode.vercel.app` répond
    aussi **HTTP 200** et sert le **même déploiement** (etag et `last-modified` identiques,
    vérifié par curl le 2026-11-18T14:14Z). L'hôte historique ci-dessus reste servi (alias
    conservé pendant la transition Vercel) ; la bascule Auth/runtime (edge functions, liste
    des redirections Supabase) relève de tâches distinctes et n'est pas tranchée ici. La
    mesure datée ci-dessus reste factuelle pour sa date.
  - À noter : `friperie-app.vercel.app/api/health` → HTTP 200 mais `status: "degraded"`
    (`intercityShipping: "missing"`, `activeTransporters: 0`) — **known/documented** (pas une
    panne ; voir `docs/SEMAINE-LANCEMENT-2026-11.md` §5).
  - Deux hôtes legacy répondent aussi 200 (transition Vercel, voir § « Déploiements antérieurs ») :
    `mindgraphixsolution.vercel.app` et `site-vitrine-mindgraphixsolution.vercel.app`.
- **Migrations** : **133 fichiers** `supabase/migrations/*.sql` (de `202609251000` à
  `202611180003`) ; `npm run migrations:verifier` (2026-11-18, dans ce worktree) → « La sonde
  attend bien `202611180003`, qui est la dernière migration livrée » (écart de numérotation
  connu `202609290009` confirmé : préparée puis abandonnée, aucun fichier ; sonde `DERNIERE_MIGRATION_ATTENDUE = "202611180003"` dans `app/api/health/route.ts`).
  La production est alignée sur `202611180003` — **déduction de la sonde** (aucun accès direct à
  la base depuis ce poste), pas une lecture de la base.

### Tests — écart constaté, consigné sans lissage

- **Mesuré local** sur `ec94748` (worktree, glob CI
  `tests/*.test.mjs` `services/*.test.mjs` `services/site-runner/*.test.mjs`, TMPDIR inscriptible)
  → **992 exécutés, 991 passants, 0 échoué, 1 ignoré** (`tests/contrat-partage.test.mjs`, saut
  conditionnel volontaire : ce dépôt n'est pas un site client). `npm run test:supabase-backup` →
  **5/5**. `tests/*.test.mjs` seul → 953 (952 passants, 1 sauté).
- Le chiffre annoncé le matin — « **978 exécutés, 977 pass, 0 fail, 1 skip** » — est donc
  **périmé au HEAD courant** : écart de +15 exécutés. L'attribution par suite n'a pas été démontrée
  (approximation cohérent avec les tests fusionnés dans la journée : `tests/admin-notifications.test.mjs`
  +11 lignes via #160 ; `tests/depot-analyse.test.mjs` +210 lignes via #162 ; #159 réaligne
  `tests/admin-login-security.test.mjs`) — l'écart exact est **À CONFIRMER**.
  `docs/SEMAINE-LANCEMENT-2026-11.md` consigne par ailleurs « 977 exécutés / 976 pass » (relevé du
  matin, après #151–#157) ; les trois chiffres coexistent — **à re-mesurer après chaque merge**.
- **À CONFIRMER** : la mention « 515 pass inthey keyritz » portée par la consigne du jour n'a
  **aucune correspondance décodable** dans le dépôt (ni suite, ni fichier, ni nombre :
  `tests/*.test.mjs` = 952 passants ; `services/site-runner` = 31 ; `services` racine = 8 ;
  FasoMode = 269 ; total 992/991). Si elle visait une autre suite, elle reste à localiser — **elle
  n'est reprise nulle part dans ce document tant qu'elle n'est pas vérifiée**.
- Avec un `/tmp` natif (tmpfs plein, EDQUOT), 4 suites échouaient à l'écriture de fichiers
  temporaires (`admin-comptes-et-dossiers-locaux.test.mjs` ×3, `supabase-migration-backup.test.mjs`
  ×1) ; re-jouées avec TMPDIR inscriptible : **toutes passent**. Écart d'environnement, pas de code.

### PRs fusionnées — couverture #125→#163

Toutes les PR numérotées **#125 à #163 sont fusionnées** (vérifié par l'API GitHub le 2026-11-18).
#125 « Revert: retour au design d'avant le PR #124 » (2026-11-17T15:24:54Z) est le point d'origine ;
fusions le **2026-11-18** (dans l'ordre) :

| # | Titre (abrégé) | Fusée |
| - | -------------- | ----- |
| #146 | alertes nouveau client / nouvelle commande dans la cloche | 11-18T07:33Z |
| #147 | chore(hooks) : supprimer les hooks morts (55 fichiers) | 11-18T07:33Z |
| #148 | style(prettier) : reformatting non-sources (35 fichiers) | 11-18T07:41Z |
| #149 | fix(securite) : réinitialisation distante du code refusée si compte non bloqué | 11-18T07:58Z |
| #150 | docs(enterprise) : CONTRIBUTING, SECURITY, ARCHITECTURE, ADR, index | 11-18T08:31Z |
| #151 | feat(console) : Assistant personnel côté API (propriétaire seulement) | 11-18T08:35Z |
| #152 | feat(console) : Assistant personnel dans l'onglet Synthèse (owner-only) | 11-18T08:36Z |
| #153 | fix(securite) : parcours code personnel en 3 phases (actuel → nouveau → confirmation) | 11-18T08:36Z |
| #154 | fix(console) : panneau notifications — portail, ancrage, hiérarchie lisible | 11-18T08:36Z |
| #155 | style(thème) : Pharaonique nuit du Nil — repeinte complète de la console | 11-18T08:43Z |
| #156 | feat(session) : inactivité 30→60 min + bandeau « Rester connecté » avec décompte | 11-18T08:43Z |
| #157 | chore(herald) : correctifs mécaniques du rapport d'audit | 11-18T08:43Z |
| #158 | docs(lancement) : précision 2026-11-18 — sécurité GitHub, tests 977, livraisons | 11-18T08:51Z |
| #159 | style(theme) : une seule source pour les jetons — nuit du Nil synchronisée | 11-18T09:04Z |
| #160 | fix(console) : la cloche signale les demandes de prestation de l'agence | 11-18T09:11Z |
| #161 | feat(console) : Conversation avec l'agence — fenêtre centrée | 11-18T09:35Z |
| #162 | feat(admin) : analyseur de dépôt GitHub (seed admin, projet Vercel, contrôles) | 11-18T10:01Z |
| #163 | feat(console) : Facturation — espaces et abonnements sans recherche | 11-18T10:05Z |

**#164** « feat(console) : wizard client dépôt — Client → Dépôt → Analyse → Accès → Forfait » est
**OUVERTE, non fusionnée** (auteur `philiusdev`) — le wizard complète l'analyseur de #162 mais ne
doit pas être comptabilisé comme livré.

### Livraisons du jour (chaque ligne cite sa vérification dans le dépôt à `ec94748`)

- **Notifications cloche — demandes de prestation de l'agence** (PR **#160**, 09:11) :
  `app/api/admin/notifications/route.ts` (+34) alerte désormais sur les nouvelles demandes de
  prestation de l'agence (onglet « Mon agence ») ; `tests/admin-notifications.test.mjs` (+11 lignes).
- **Conversation avec l'agence — fenêtre centrée** (PR **#161**, 09:35) :
  `components/admin-agency-messages.tsx` + `components/ui/drawer.tsx` (`presentation="centre"`,
  largeur **860 px**, mobile plein écran) + jetons (`components/ui/tokens.css`).
- **Analyseur de dépôt GitHub** (PR **#162**, 10:01, mergée) :
  `app/api/admin/development/providers/github/analyser/route.ts` (+445), `lib/depot-analyse.ts`
  (+310 — branche, seed emails admin, lien Vercel, contrôles au peigne fin), tests
  `tests/depot-analyse.test.mjs` (+210). **Wizard** (#164) : **non livré** (ouverte).
- **Facturation — espaces/forfaits en liste toujours visible** (PR **#163**, 10:05, HEAD de
  `master`) : `components/admin/panneau-facturation.tsx` — site, forfait, statut, prix, échéance,
  sans recherche préalable (c0082b0).
- **Thème pharaonique « nuit du Nil / papyrus »** (PRs **#155** 08:43 + **#159** 09:04) : repeinte
  complète de la console ; source unique des jetons (`app/globals.css`, `app/cockpit-design.css`,
  `app/design-system/jetons.ts` — la surcouche des jetons supprimée, −282 lignes sur #159),
  tests réalignés (`tests/admin-login-security.test.mjs`).
- **Session — inactivité 30→60 min + bandeau** (PR **#156**, 08:43) : `lib/duree-inactivite.ts`,
  `lib/admin-session-idle.ts` (60 min), `components/admin/bandeau-expiration.tsx` (+ module CSS) —
  bandeau « Rester connecté » avec décompte (le « 15 s » visible en haut à droite est ce compte à
  rebours, pas un bug).
- **Assistant personnel owner** (PRs **#151** + **#152**, 08:35–08:36) : 
  `app/api/admin/assistant-personnel/route.ts` — présence du jour, leads, tickets
  ouverts/critiques, comptes en échec (emails masqués), dernières actions du journal, mémo privé
  local ; **owner-only** via `dashboard.view` et comparaison à `ADMIN_PROPRIETAIRE_EMAIL` ; **tout
  non-propriétaire reçoit un 404 indiscernable** d'une route inexistante ; onglet « Synthèse »
  (owner-only). Corrige l'affirmation « non retrouvé dans le dépôt » de
  `docs/SEMAINE-LANCEMENT-2026-11.md` §6 (corrigée également là-bas, 2026-11-18).
- **GitHub Security — partiellement activé** (vérifié par l'API le 2026-11-18 ~11:07) :
  `security_and_analysis` → `dependabot_security_updates: enabled`, `secret_scanning: enabled`,
  `secret_scanning_push_protection: enabled`, `secret_scanning_non_provider_patterns: disabled`,
  `secret_scanning_validity_checks: disabled`. Alertes ouvertes :
  **0 Dependabot** (`/dependabot/alerts?state=open` → 0), **0 secret scanning** (`idem`), **code
  scanning : « no analysis found » (HTTP 404 — aucun workflow CodeQL)**. Dependabot alerts +
  correctifs automatisés actifs ; le `npm audit --omit=dev` (gate CI, #129) remonte 0 vulnérabilité.
  **Non-provider patterns / validity checks / CodeQL non activables via l'API sur ce compte**
  (tentative de l'opérateur, 2026-11-18 — constat conservé tel quel ; **À CONFIRMER** si l'offre
  GitHub évolue). Le dépôt est **public** — voir la correction correspondante dans
  « Phase État réel fin novembre 2026 » (§ CE QUI DÉPEND DU PLAN) : la 403 décrite (« dépôt
  privé ») n'est plus constatée ; `master` répond **404 « Branch not protected »** et rulesets = `[]`.

### Production clients — 2026-11-18

- **Royal Shop / friperie-app** (dépôt `philiusdev/friperie-app`, master `2a23a32`) : PR **#12**
  « feat(admin): badge « demandes non lues » + conversation en overlay centré » mergée
  **2026-11-18T10:07:04Z** — bandeau « N demandes non lues → Mon agence » + conversation en overlay
  centré plein écran (portail, Échap, backdrop, focus). **Déployé** : `friperie-app.vercel.app` →
  HTTP **200** (~11:06 UTC) ; `/api/health` → 200, `status: "degraded"` (`intercityShipping`
  manquant — attendu, cf. Risques §5). Arbre local propre.
- **Vitrine MindGraphixSolution** (dépôt `philiusdev/site-vitrine-mindgraphixsolution`, master
  `90af2eebaf00a6dda034fb78296cfb48d26abda7`) : PR **#4** « feat(agency+espace) : conversation en
  overlay centré + « Contacter l'agence » dans l'espace-client » mergée
  **2026-11-18T10:09:57Z** — entrée « Contacter l'agence » dans le chrome de l'espace-client +
  section « Besoin d'aide ? Écrivez-nous » toujours visible, conversation plein écran centré, et
  **next 16.4.3 → 16.4.6** (commit `b3643076`, « corrige SecurityFatalError » ; cf. le corps de la
  PR qui recommandait précisément cette mise à jour). **Déployé** : `mindgraphix.vercel.app` →
  HTTP **200** (~11:05 UTC ; alias legacy `mindgraphixsolution.vercel.app` et
  `site-vitrine-mindgraphixsolution.vercel.app` également 200).
  - **À CONFIRMER** : la consigne cite un « vitelli-app » — **aucune correspondance** trouvée
    (ni les dépôts de `philiusdev` sur GitHub, ni les clones locaux de ce poste, ni un hôte
    `*vitelli*` curlable). La description fournie correspond intégralement à la vitrine ci-dessus
    (PR #4) : nom à confirmer par l'opérateur avant publication publique de ce document.
- **FasoMode** (dépôt `philiusdev/FasoMode`, master `80a6062`) : **aucun changement fonctionnel
  envoyé**. Arbre local propre. `npx tsc --noEmit` **propre** ; `npx vitest run` → **269 tests
  passés** (44 fichiers, ~13 s), 2026-11-18 ~11:05 UTC.

### Affirmations périmées corrigées dans ce document (2026-11-18)

- « Sauvegarde de production toujours en échec … procédure de restauration jamais rejouée » →
  annotée **DÉPASSÉE** en tête (la même journée consigne la réparation #115/#116, le snapshot
  `43959616615` et la restauration testée ; voir « État du 2026-11-16 soir » ci-dessus).
- « CE QUI DÉPEND DU PLAN (GitHub, dépôt privé) » (§ Phase État réel fin novembre 2026) →
  annoté **PÉRIMÉ** : dépôt **public** ; API `branches/master/protection` = **404 « Branch not
  protected »** (plus de 403) ; rulesets = `[]` ; secret scanning **activé** (plus de 404) ;
  0 alerte ouverte ; CodeQL absent. Voir la section GitHub Security ci-dessus.
- « Assistant personnel owner … Non retrouvé dans le dépôt — À CONFIRMER »
  (`docs/SEMAINE-LANCEMENT-2026-11.md` §6) → **Livré (#151/#152)**, owner-only, 404 non-owner
  (voir Livraisons ci-dessus ; corrigé aussi dans ce fichier).
- Chiffres de tests 977/976 (document mémoire) → **992/991 mesurés au HEAD** `ec94748` (voir Tests).
- **Non touchées volontairement** : les lignes explicitement datées au 2026-11-16 (121 migrations au
  commit `76664ae`, « 930 pass / 0 fail / 1 skip », sonde du 22 octobre) — elles restent exactes
  pour la date qu'elles portent ; le relevé courant est ci-dessus.

> **État du 2026-11-16, profondeur production — ajout flux direct.**
> **Ajout sauvegarde — 2026-11-16 soir (workflow réparé + restauration testée).**
>
> - La sauvegarde de production échouait depuis toujours depuis le runner : l'hôte direct
>   `db.<ref>.supabase.co` ne répond qu'en IPv6 (« Network is unreachable »). Le fork a été
>   corrigé par deux PRs (#115 : pooler IPv4 comme les migrations, #116 : `SUPABASE_ACCESS_TOKEN`
>   passé au `supabase link`). Le workflow `Sauvegarde production (snapshot)` passe de nouveau.
> - **Premier snapshot de production vérifié** (run 43959616615, artifact conservé 30 jours).
> - **Restauration complète testée dans un container jetable** (Postgres 17 Supabase) :
>   dump régénéré en 1 542 278 octets, 2194 entrées TOC, 508 tables, 12 schémas restitués.
>   Comptages identiques à la production via lecture REST limitée : sites 3/3, tenants
>   4/4, admin_authenticators 1/1, admin_audit_log 173/173, customer_activity 66/66,
>   site_credentials 6/6, admin_recovery_codes 0/0. Les 157 erreurs de restauration
>   sont strictement ACL (privilèges par défaut), aucune perte de données.
> - Pour déclencher à nouveau : `gh workflow run sauvegarde-production.yml --ref master -f confirmer=true`.
> - Résultat vérifié : la prod a une copie restaurable fonctionnelle, la première
>   d'un dépôt qui n'en avait jamais prouvée.

> **État confirmé en production ce jour (après les merges #90 à #110).**
>
> - **L'incident 2FA owner est clos et PR 109 livré.** Ligne `admin_authenticators`
>   créée le 2026-11-10 par l'ancienne 2FA (supprimée le jour même), chiffrée
>   avec la clé historique. `verified = false` pose l'air rere. Journal d'`audit
` entrée id 159 (`totp_desactive_manuellement_sql`). Reconnexion puis ré-enrôlement
>   immédiat recommandé avec les **codes de récupération** (uniques, affichés une
>   fois — migration `202611160010_recovery_codes_admin.sql` — 2026-11-16T17:26).
> - **Les 6 migrations en attente sont appliquées** (respawn prod 2026-11-16
>   17:00–17:30) : invitations (005), activité par espace (006), clés API + rotation
>   (007), vitrine brouillon+versions (008), index console (009) et codes recovery
>   2FA (010). Vérifié via sonde /api/health (`migrations: ok`, `status: ok`).
> - **`TOTP_ADMIN_POLICY=required` posé en prod (17h44 UTC)** — le second facteur
>   restera exigé dès qu'un compte admin en plus de propriétaire enrolle un
>   authentificateur ; inatteignable tant qu'aucun compte n'est enrôlé.
> - **Production prod est READY sur `b4eb0ce` (merge #110)** après que @ #110 a
>   corrigé le cache 60 s de `/api/health` introduit par #90 (Response consomme
>   en serverless ; le cache retient maintenant la charge, jamais l'objet).
>   JSON complet rétabli et vérifié.
> - **Comptage tests master : 930 pass / 0 fail / 1 skip** préexistant.
> - **Bug Playwright Node 22 corrigé durablement** (timer AbortSignal unref, garde
>   boucle dans les tests de panne).
> - **Bug E2E securite-headers** : assertion `private` expirée sur la page
>   dynamique ; alignée.
> - **`node_modules` rebattu OUT du dépôt** deux fois après des commits de
>   renumérotation hatés (`git add -A`) ; les worktrees partagent maintenant une
>   référence unique sûre.
> - **Durcissement sécurité livré** (PR #108) : limitation de débit modérée sur
>   `requirePlatformAdmin`, stricte TOTP/2FA, helper `lib/url-securite.ts` (HTTPS-only,
>   hôtes privés refusés), CSV neutralisé partout, matrice d'autorisation renforcée
>   (`docs/securite-durcissement.md`).
> - **Journal complète (PR #94)**, **Annonces (#106)**, **Devis/Tickets (#107)**,
>   **Comptes fournisseurs (#95)**, **Activité/Boutiques agrégé (#96)**,
>   **Vitrine brouillon/publier/historique (#101)**, **Vue d'ensemble+Navigation
>   (#104)**, **Accès API v1 par site (#99)**, **Performance code-splitting
>   (#103)**, **E2E/charge (#98)**.
>
> **Rest restent :** sauvegarde de production toujours en échec (runner : port 5432
> injoignable) et procédure de restauration jamais rejouée → **DÉPASSÉ le 2026-11-16 soir**
> (PRs #115/#116 : pooler IPv4 comme les migrations + `SUPABASE_ACCESS_TOKEN` au `supabase link`) ;
> voir l'encart « 2026-11-16 soir » en tête de ce document : premier snapshot `43959616615`,
> restauration complète testée (508 tables / 12 schémas, compteurs identiques). Le reste de la
> liste était encore d'actualité au 2026-11-18 ;
> Wave/Orange Money (flux non choisis, aucun canal actif) ;
> PLAYWRIGHT_LOGIN_* absents (E2E authentifiés skip) ;
> instrumentation Wave/OM dépendances TS7 (PR #89) écartée jusqu'au support
> officiel typescript-eslint ; restauration du snapshot (EXTERNAL doctor)
> reste hors de la console.

Référence pour savoir ce qui est en place, ce qui ne l'est pas, et où aller
ensuite. Les secrets ne sont pas ici : ils sont dans les secrets GitHub et dans
`.env.local`, jamais dans ce dépôt.

> **État du 16 novembre 2026 : synchronisation de ce document avec le dépôt.**
> **Dernier état vérifié : 2026-11-16.** Changements depuis la dernière mise
> à jour (2026-11-15) :
>
> - la 2FA TOTP (RFC 6238) est livrée pour les administrateurs de la
>   plateforme (enrôlement, activation, désactivation ; migration
>   `202611090001_configurer_authentificateurs_admin.sql` ; routes
>   `/api/admin/securite/totp`) : **livrée et déployée, mais non exigée à la
>   connexion** ;
> - les clés API v1 (`mgs_api_…`, migration
>   `202611160003_api_keys.sql`, routes `/api/v1/sites/keys/*`, rotation
>   atomique, révocation idempotente) sont livrées ; elles ne sont pas
>   branchées sur `authenticateSite()` dans le dépôt commité ;
> - les preuves de paiement (photo/PDF) sont livrées (migration
>   `202611160002_preuves_de_paiement.sql` ; magic bytes, SHA-256, taille
>   bornée ; validation/rejet par un administrateur contre son relevé) ;
> - la migration `202611150001_rattraper_commandes_faso_mode_historiques.sql`,
>   appliquée en production le 15 novembre, a été reportée dans le dépôt le
>   16 novembre (commit `60ae34c`) ;
> - en mode « compte unique », les sites déjà rattachés à un compte personnel
>   **restent sur ce compte** ; seuls les nouveaux projets et les sites non
>   rattachés passent par le compte unique (commit `ff8dcef`) ;
> - la CI est verte sur `master` (PR #86, `08a40ef`, qui fusionne la branche
>   `refonte-centre-controle`) — constaté par l'équipe, non re-vérifiable
>   depuis ce poste ; la sonde `/api/health` répond `ok`.
>
> Chiffres au 2026-11-16 : **121 migrations** commitées au commit `76664ae`
> (`git ls-files supabase/migrations | wc -l` ; `DERNIERE_MIGRATION_ATTENDUE
= 202611160003` dans `app/api/health/route.ts` au même commit) ;
> `npm run migrations:verifier` exécuté le 2026-11-16 sur l’arbre de
> travail : accord constaté — mais l’arbre inclut du travail non mergé
> (122 fichiers / `202611160004`) : à re-vérifier au merge ; la
> suite de tests du dépôt (`tests/*.test.mjs`, `services/*.test.mjs`,
> `services/site-runner/*.test.mjs`) compte **557 tests** au commit
> `76664ae` (556 passants, 1 ignoré lors de la vérification —
> `tests/contrat-partage.test.mjs`, saut conditionnel volontaire : ce dépôt
> n'est pas un site client ; `npm run test:supabase-backup` en ajoute 5) ;
> le dépôt à l'état courant (arbre de travail + ajouts en cours) en compte
> davantage (594 mesurés le 2026-11-16) : à re-compter au merge. L'arbre de
> travail contient des modifications **non commitées** au 2026-11-16
> (branchement de la 2FA à la connexion, usage des clés API côté serveur et
> écran d'administration, parcours de paiement) : elles ne sont pas décrites
> ici et ne font pas foi.
>
> **État du 15 novembre 2026 : la console pilote désormais tout ce que Vercel et GitHub permettent, sans quitter le centre de contrôle.**
> La fiche de chaque site porte les opérations d'hébergement : redéploiement de production
> (reconstruction exacte du dernier déploiement READY via `POST /v13/deployments?forceNew=1`),
> rétablissement d'une version précédente (alias de production vers un déploiement READY
> existant — aucun rebuild), annulation d'un déploiement en cours, variables d'environnement
> (valeurs chiffrées chez Vercel, jamais affichées, écriture en `encrypted` uniquement),
> domaines personnalisés (ajout avec challenge TXT affiché, vérification, retrait sans toucher
> au DNS). La vue Développement porte la carte « Base de données de production » : elle lance
> uniquement les workflows protégés `Base de donnees MGS` (migrations) et le nouveau
> `Sauvegarde production (snapshot)` — pg_dump complet publié en artifact privé du dépôt,
> 30 jours ; aucun SQL n'est relayé depuis le serveur de la console. Les branches GitHub non
> fusionnées peuvent être supprimées (branche par défaut refusée par le serveur) et les PR
> fermées sans fusion depuis la vue détail GitHub. Garde-fous identiques aux actions critiques
> existantes : permission de rôle + code personnel, saisie requise pour les opérations
> destructives, journalisation systématique. Vérification réelle conduite sur un projet jetable
> du compte personnel (création/remplacement/suppression d'une variable, redéploiement READY ;
> état restauré). Correctif de fond découvert et corrigé pendant la vérification : la réponse
> de création d'une variable Vercel range l'identifiant sous `created.id`, pas à la racine.
> Puis, la carte « Base de données de production » annonce la portée réelle du jeton GitHub serveur (en-tête `x-oauth-scopes`) — un jeton sans portée `workflow` est signalé avant le premier clic, avec la marche à suivre. Après un lancement, la carte suit l'exécution du workflow en direct (6 lectures espacées de 5 s). Rétablir/Annuler vérifiés en conditions réelles sur un projet jetable du compte personnel. Production déployée (READY, CI verte) ; `/api/health` répond `ok`.

> **Contrôle de production du 22 octobre 2026 à 10:42 UTC : sonde opérationnelle,
> parcours de lancement confirmés.** Après autorisation,
> le workflow protégé `Base de données MGS` a appliqué les migrations et réussi
> ses vérifications SQL transactionnelles. `/api/health` répond HTTP 200
> (`status: ok`) : base et migrations alignées, trois sites mesurés, aucun site
> injoignable, sans adresse, non vérifié ou avec un test périmé. Le SMTP n’a pas
> été modifié et aucun domaine personnalisé n’est enregistré. L’utilisateur a
> confirmé avoir reçu puis ouvert le lien/OTP administrateur MGS jusqu’au centre
> de contrôle. Après déploiement du correctif de sonde (PR #3), l’utilisateur
> confirme avoir réussi la connexion Faso Mode par e-mail, l’accès à l’espace
> client avec les offres/services visibles et un échange complet de messagerie
> agence-client avec ses comptes de test. Les pages publiques MGS, Faso Mode
> et Royal Shop répondent ; sans session, les espaces client et agence
> redirigent vers la connexion par e-mail. Une sonde à 10:13 avait brièvement
> signalé Royal Shop : l’inspection en lecture seule a identifié
> `friperie-app.vercel.app`. La page répondait en GET, mais la requête Node HEAD
> dépassait parfois 2,5 s. Le GET borné de repli a été fusionné et déployé ;
> le contrôle frais à 10:42 est resté `ok`, sans site injoignable ni mesure
> périmée. Le domaine personnalisé et Resend restent différés : l’utilisateur
> a choisi les URL Vercel temporaires pour le lancement.

> **Vérifications locales du 22 octobre 2026 :** Faso Mode : 269 tests passants,
> TypeScript sans erreur et lint sans erreur (38 avertissements).
> Vitrine MGS et Royal Shop : lint et builds de production réussis. Plateforme
> MGS : lint, build et vérification d’inventaire des 79 migrations réussis ;
> tests de validation réseau passants. Le code de ces vérifications ne remplace
> pas les parcours authentifiés ci-dessus. (Inventaire au 22 octobre 2026 ;
> au 2026-11-16, le dépôt en compte **121**.)

> **Contrôles locaux du 19 octobre 2026 :** lint, TypeScript, build de
> production, inventaire des migrations et 87 tests Node réussis (au
> 19 octobre 2026 ; au 2026-11-16, la suite en compte **557**). Les deux
> régressions SQL des rôles et des tickets réussissent dans une copie locale
> jetable après rejeu des migrations nécessaires. Ce résultat ne valide ni la
> base distante ni un déploiement en production.

## État courant validé

- La console d’administration compile en production (`npm run build`) sans erreur TypeScript.
- Le modèle de rôles MGS est défini autour de `owner`, `administrator`, `support`, `developer`, `accounting` et `read_only`, avec permissions explicites et tests `tests/rbac-permissions.test.mjs` passants. Les vérifications SQL de production des rôles ont réussi ; l’interface complète reste à contrôler dans une session autorisée.
- La navigation principale a été structurée côté interface avec un système de navigation latérale sur desktop et barre mobile, sans casser les onglets existants.
- La recherche globale n’interroge et ne retourne que les familles autorisées par le rôle ; son champ et ses raccourcis sont masqués aux rôles sans `global_search.view`. Le raccourci Ctrl/Cmd+K ouvre la recherche globale, et `/` vise la recherche locale ou globale.
- Une fiche site centralisée est ajoutée dans le tableau des sites : aperçu, santé mesurée, domaine (expiration non suivie), factures de l’espace, tickets du site, cycle des identifiants sans secret et état des intégrations. Chaque section est filtrée par permission serveur ; les détails GitHub/Vercel ne sont pas renvoyés aux rôles sans `development.view`.
- Le journal d’administration masque les champs sensibles des états avant réponse API ; les erreurs de lecture affichent une action de réessai plutôt qu’un journal vide. Les migrations de notifications ont été appliquées ; leur rendu et leurs actions restent à contrôler dans une session administrateur.
- L’éditeur de code est de nouveau en place : `components/admin/editeur-code.tsx`, chargé à la demande via `next/dynamic` (`ssr: false`) depuis la fiche d’un site et le panneau Développement. Son assistant de code agentique est livré (`app/api/admin/sites/[siteId]/assistant/route.ts` : outils de lecture seule exécutés côté serveur, propositions que l’éditeur applique en brouillon, jamais de publication), ainsi que les routes d’édition GitHub (`app/api/admin/sites/[siteId]/code/route.ts` : écriture sur branche de développement puis ouverture de pull request, écriture soumise au code personnel). Aucun terminal intégré ni exécution de code n’existe dans l’éditeur, par conception. Le tableau et la fiche d’un site conservent le suivi GitHub/Vercel et des déploiements ; leur disponibilité réelle n’a pas été vérifiée dans une session administrateur et dépend des variables serveur indiquées ci-dessous.
- La facturation peut exporter en CSV la page d’impayés actuellement affichée (et non la totalité du registre). Les preuves liées aux commandes des boutiques ne sont pas des preuves des factures de la plateforme ; l’encaissement manuel reste une déclaration d’administrateur. Le code de paiement automatisé ne prend en charge que Wave et Orange Money, si configurés ; Moov Money n’est pas intégré. Les preuves de paiement (photo/PDF) sont livrées depuis le 2026-11-16 (migration `202611160002_preuves_de_paiement.sql`) : capture par le client depuis son espace ou enregistrement à l’agence (« comptoir »), vérification serveur (magic bytes, hash SHA-256, taille bornée, anti-doublon), validation ou rejet par un administrateur contre son relevé ; en cas de validation, la facture concernée est marquée payée (règles métier existantes), chaque acte journalisé.
- Les intégrations GitHub/Vercel non configurées restent indiquées comme telles. L’éditeur, son assistant et les routes d’édition sont proposés sous permission serveur et code personnel ; aucun terminal ni exécution de code n’est proposé.
- Les tâches restantes concernent surtout les parcours authentifiés et le contrôle fonctionnel en production ; l’état de la sonde et les migrations sont désormais validés.

## Variables d’environnement nécessaires

Les variables ci-dessous sont des noms uniquement. Les jetons et clés doivent rester côté serveur ; ne jamais les recopier dans ce document ni dans le dépôt.

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `NEXT_PUBLIC_SITE_URL`
- `NEXT_PUBLIC_APP_ENV`
- `MGS_GITHUB_TOKEN`
- `MGS_GITHUB_OWNER`
- `MGS_VERCEL_TOKEN`
- `MGS_VERCEL_TEAM_ID`
- `SMTP_HOST`
- `SMTP_PORT`
- `SMTP_USER`
- `SMTP_PASSWORD`
- `SMTP_ADMIN_EMAIL`
- `SMTP_SENDER_NAME`
- `MGS_EMAIL_PROVIDER`
- `MGS_EMAIL_LINKS_DIRECTS`
- `RESEND_API_KEY`
- `MGS_BILLING_PROVIDER`
- `WAVE_API_KEY`
- `WAVE_WEBHOOK_SECRET`
- `ORANGE_MONEY_MERCHANT_KEY`
- `ORANGE_MONEY_CLIENT_SECRET`
- `ORANGE_MONEY_URL_NOTIFICATION`
- `ORANGE_MONEY_NOTIFICATION_SECRET`
- `ORANGE_MONEY_SCHEMA_SIGNATURE`

## Déploiements antérieurs (état actuel à confirmer)

Le tableau suivant est figé sur l'état d'octobre 2026. Il conserve les
dernières informations consignées avant les vérifications d'octobre. Leur
état en production n'a pas été contrôlé ; les lignes ne certifient donc pas
une disponibilité actuelle. Pour l'état courant, voir la section
« Phase État réel fin novembre 2026 » en fin de document.

| Système                       | Où                                        | État                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plateforme MGS                | Supabase `cfzkeffycmwcigznmjgj` et Vercel | Migration `202610070010` appliquée et testée ; le déploiement attend cette version et `/api/health` répond `ok`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Site public MGS               | `mindgraphixsolution.vercel.app`          | Adresse publique reprise par la console et par le crédit des sites clients ; l'ancien hôte `site-vitrine-mindgraphixsolution.vercel.app` reste autorisé dans les redirections pendant la transition Vercel.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Royal Shop                    | `friperie-app.vercel.app`                 | Déployé après ajout de la messagerie agence ↔ client ; `/api/health` répond `ok`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| MGS Account (Système B)       | même projet                               | tables, RLS, déclencheurs appliqués et testés                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Espace client                 | site vitrine, `/espace-client`            | **fonctionnel en développement et en production** (SMTP Gmail en place)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Connecteur agence (Système A) | dépôt à part                              | installé dans le template et Royal Shop, contrat à recopier (voir plus bas)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Agence commune                | même projet, onglet « Mon agence »        | identité, bouton flottant, prestations et offres administrables depuis le tableau de bord                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Design streetwear             | site vitrine + cerveau                    | poussé                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Console d'administration      | onglets « Centre de contrôle »            | **refaite pour l'échelle** : tri et pagination sur les listes, recherche globale, recherche et filtre par rôle dans le registre MGS, raccourcis clavier et aide intégrée, onglet actif conservé dans l'adresse et lien de section copiable, alertes non lues dans le titre du navigateur, indicateur hors ligne, mesures de sites détaillées et filtrables, indication hors ligne, actualisation automatique activable et mémorisée, vues locales enregistrables, notifications suivies avec préférences personnelles par catégorie et filtre local par catégorie ou non-lues, suivi des échéances de domaines avec alertes à 30 jours, alertes de sites injoignables avec date du dernier test, exports CSV des pages de boutiques, commerce, demandes, tickets, activité client, membres et historique d'administration, écritures transactionnelles. Le découpage est dans `components/admin/` et `components/ui/` |

### Jalons de migration consignés précédemment (liste non exhaustive)

Ce tableau historique ne liste pas toutes les migrations du dépôt et ne doit pas
servir à calculer la version actuellement attendue. L’inventaire des fichiers
présents se vérifie avec `npm run migrations:verifier` ; seule une lecture de la
base permet de confirmer les migrations réellement appliquées.

| Version        | Nom                                       | Rôle                                                                                                                                |
| -------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `202609280001` | `platform_schema`                         | socle de la plateforme                                                                                                              |
| `202609280002` | `shared_tenant_foundation`                | ténancy partagée entre boutiques                                                                                                    |
| `202609280003` | `royal_shop_schema`                       | métier Royal Shop                                                                                                                   |
| `202609280004` | `royal_shop_service_role_privileges`      | droits backend Royal Shop                                                                                                           |
| `202609280005` | `faso_mode_schema`                        | métier Faso Mode                                                                                                                    |
| `202609280006` | `agency_catalog`                          | catalogue de l'offre agence : `agency_settings`, `agency_offers`                                                                    |
| `202609290001` | `tenant_scoped_signup`                    | aiguillage des inscriptions par boutique                                                                                            |
| `202609290002` | `mgs_account_core`                        | `mgs_profiles`, `mgs_account_stores`, RLS                                                                                           |
| `202609290003` | `mgs_account_stores`                      | rattachement des commandes                                                                                                          |
| `202609290004` | `mgs_account_automatic`                   | création du compte au moment de la commande                                                                                         |
| `202609290005` | `leads_phone`                             | téléphone des prospects                                                                                                             |
| `202609290006` | `performance_indexes`                     | index de performance                                                                                                                |
| `202609290007` | `platform_admins`                         | registre des administrateurs de la plateforme                                                                                       |
| `202609290008` | `site_admins`                             | administrateurs par boutique                                                                                                        |
| `202609290010` | `billing`                                 | abonnements et factures                                                                                                             |
| `202609290011` | `sonde_et_journaux`                       | sonde de santé et purge des journaux                                                                                                |
| `202609290012` | `presence_des_sites`                      | présence dérivée de `last_seen_at`                                                                                                  |
| `202609290013` | `disponibilite_des_sites`                 | fenêtre d'activité partagée                                                                                                         |
| `202609290014` | `offre_active`                            | offres actives                                                                                                                      |
| `202609290015` | `demandes_prestations_agence`             | demandes de prestations                                                                                                             |
| `202609290016` | `securiser_tickets`                       | durcissement des tickets                                                                                                            |
| `202609290017` | `agence_commune_et_bouton_flottant`       | catalogue commun par tenant, bouton flottant                                                                                        |
| `202610020001` | `admin_entreprise_et_passage_a_l_echelle` | journaux, pagination et mesures de console                                                                                          |
| `202610020002` | `ecritures_atomiques_de_la_console`       | création transactionnelle des factures et offres                                                                                    |
| `202610030001` | `renouvellement_des_abonnements`          | moteur périodique et route cron                                                                                                     |
| `202610030002` | `portail_des_abonnements`                 | démarrage idempotent d'un forfait et activation après règlement                                                                     |
| `202610070005` | `clore_demande_apres_refus_devis`         | une demande refusée reste clôturée                                                                                                  |
| `202610070006` | `offres_abonnement_fcfa_accessibles`      | forfaits accessibles à 2 500 et 5 000 F CFA                                                                                         |
| `202610070007` | `tarifer_offres_agence`                   | tarif et mode de facturation des services mis en avant                                                                              |
| `202610070008` | `messagerie_agence_atomique`              | message et événement enregistrés dans une même transaction                                                                          |
| `202610070009` | `agence_messages_historique`              | autorise les événements de messagerie dans l'historique                                                                             |
| `202610070010` | `formation_initiale_apres_creation_payee` | règle historique de formation initiale après achat de création, remplacée par `202610210001`                                        |
| `202610190001` | `briefs_sans_email`                       | rend facultatifs l’e-mail des prospects et celui des demandes agence transférées                                                    |
| `202610210001` | `formation_incluse_abonnement_actif`      | inclut une formation par site sous abonnement actif ; les demandes suivantes restent payantes                                       |
| `202610220001` | `catalogue_prestations_sur_devis`         | publie les services communs sur devis, conserve la formation incluse sous abonnement puis sur devis, et aligne les offres marketing |

**`202609290009` n'existe pas dans l'historique du dépôt.** Le vérificateur
consigne ce numéro comme migration préparée puis abandonnée avant livraison ;
aucun fichier correspondant n’est inventé pour combler le trou.

Ce qui est sur le disque se vérifie sans base :

```bash
npm run migrations:verifier
```

### État des migrations et du déploiement

- `202610180006_roles_fins_administration.sql` convertit les rôles historiques
  en six rôles MGS, met à jour la contrainte du registre et les RPC de gestion
  des membres ainsi que les règles d’affectation des tickets.
- `202610180007_notifications_administration.sql` crée les états de lecture et
  les préférences de catégories par administrateur. Les deux tables ont la RLS
  activée, aucun accès direct pour `anon`/`authenticated`, et ne sont accessibles
  qu’au serveur via `service_role`.
- `202610180008_reserver_admin_boutiques_aux_roles_majeurs.sql` limite l’accès
  global RLS à Faso Mode et Royal Shop aux rôles `owner` et `administrator`.
  Les rôles spécialisés conservent leurs permissions dans la console MGS, mais
  ne gagnent pas de droits globaux dans les boutiques. Un test SQL transactionnel
  vérifie les six rôles et annule toutes ses lignes de test.

Le workflow protégé `Base de données MGS` a appliqué les migrations de
production après autorisation explicite et ses contrôles SQL transactionnels
(schéma, facturation, isolation multi-tenant, rôles et historique) ont réussi.
La sonde du 22 octobre 2026 à 10:44 UTC confirme `status: ok`, sans migration
attendue en retard. Les contrôles antérieurs sur les migrations
`202610180006` à `202610180008` ne décrivent donc plus l’état de production.
L’interface de notifications reste à vérifier dans une session administrateur ;
ne pas déduire son fonctionnement de la seule santé du schéma. À la date de
cet audit, les alertes couvraient les tickets urgents ou élevés, les factures
échues et les déploiements en échec. Le travail local ajoute désormais le suivi
des échéances de domaines et les alertes sur les sites injoignables.

**État au 2026-11-16.** L’inventaire commité compte **121 migrations** (de
`202609251000` à `202611160003`) ; au commit `76664ae`, `DERNIERE_MIGRATION_ATTENDUE
= 202611160003` (`app/api/health/route.ts`) est cohérent avec cet inventaire.
`npm run migrations:verifier`, exécuté le 2026-11-16 sur l’arbre de travail
(qui inclut du travail non mergé : 122 fichiers / `202611160004`), confirme
l’accord — à re-vérifier après chaque merge. La migration
`202611150001_rattraper_commandes_faso_mode_historiques.sql` a été appliquée en
production le 15 novembre 2026 depuis la copie de réconciliation puis reportée
dans le dépôt le 16 novembre (commit `60ae34c`) : la production n’est plus en
avance sur le dépôt. Dérivé de la sonde (`/api/health`, `ok`, qui compare la
dernière migration en base à `202611160003`), les migrations `202610230001` et
antérieures sont appliquées en production ; l’échéance des domaines est donc
activable. Ceci est une déduction de la sonde, pas une lecture directe :
l’écran « Suivi des échéances » reste à contrôler en session administrateur.
(La version antérieure de cette section exigeait l’application de
`202610230001` avant activation ; elle est dépassée.)

La base locale `fasomode-supabase-test` présentait un décalage : son registre
annonçait `202610180008`, mais la contrainte des rôles acceptait encore les
anciens rôles et la table des tickets ne contenait pas les colonnes de priorité.
Les migrations nécessaires ont été rejouées uniquement dans une copie jetable ;
les régressions SQL y ont réussi, puis cette copie a été supprimée. La base
locale d’origine n’a pas été réparée ni modifiée.

Le workflow protégé `Base de données MGS` (run
`39767651005`) a appliqué `202610220001_catalogue_prestations_sur_devis.sql`.
Les contrôles SQL de catalogue et de formation incluse ont réussi. Après
l’intégration des PR #6 (plateforme), #1 (vitrine) et #1 (Royal Shop), la sonde
de production répond de nouveau `status: ok` : migrations à jour, trois sites
joignables, aucun test périmé ni site injoignable. Les trois boutiques sans
activité récente sont signalées inactives, pas en panne. La sonde est un
contrôle de disponibilité, pas un test de chaque fonction d’administration :
les notifications, les intégrations GitHub/Vercel et les parcours avec rôle
doivent toujours être vérifiés dans une session autorisée.

## Suivi hors du lancement provisoire

### Domaine personnalisé différé

`mindgraphix.bf` et `mindgraphixsolution.com` renvoient NXDOMAIN. L’utilisateur
a accepté les URL Vercel pour le lancement provisoire ; l’absence de domaine
personnalisé n’est donc pas un blocage de mise en service aujourd’hui. Elle
laisse néanmoins ces améliorations pour plus tard :

- Resend ne peut pas vérifier le domaine et reste inactif ;
- les sites sont servis sur les hôtes Vercel, sans adresse personnalisée ;
- le volume d’envoi reste soumis aux limites du compte Gmail, pas à celles
  d’un fournisseur dédié.

Après choix et enregistrement d’un domaine, vérifier :

```bash
bash scripts/verifier-dns-resend.sh mindgraphix.bf
node scripts/configurer-resend.mjs
```

#### L'envoi d'emails fonctionne, et la cause de l'échec est corrigée

Le SMTP du projet `cfzkeffycmwcigznmjgj` est configuré et il distribue :

| Réglage            | Valeur                                              |
| ------------------ | --------------------------------------------------- |
| `smtp_host`        | `smtp.gmail.com`                                    |
| `smtp_port`        | `587`                                               |
| `smtp_user`        | `philippefaizsanon@gmail.com`                       |
| `smtp_admin_email` | `philippefaizsanon@gmail.com`                       |
| `smtp_sender_name` | `MindGraphix Solution`                              |
| mot de passe       | mot de passe d'application Google, dans les secrets |

**La panne venait de la configuration, pas du code.** Le projet conservait les
paramètres SMTP d'un ancien compte, `fasomodeofficiel@gmail.com`, avec des
identifiants invalides : l'envoi échouait à la source. Le compte courant
utilise un **mot de passe d'application** Google, qui fonctionne.

Deux conséquences à retenir pour que le problème ne revienne pas :

- la valeur du mot de passe d'application n'est **pas reconsultable** depuis
  l'API de gestion du projet. La perdre oblige à en regénérer un chez Google,
  puis à le reprendre dans les secrets ;
- elle ne doit surtout pas être écrite dans un dépôt, ni dans une variable
  versionnée, ni dans un document.

Si l'envoi se remet à échouer un jour, c'est là qu'il faut regarder en premier :
un mot de passe d'application révoqué chez Google casse l'authentification du
projet entier, sans qu'une seule ligne de code ait changé.

Vérifications faites depuis cette configuration :

| Vérification                                                                                         | Résultat                                              |
| ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `POST /auth/v1/signup` vers une adresse livrable                                                     | `200`, compte créé, aucune erreur                     |
| `POST /auth/v1/otp` (lien magique)                                                                   | `200`, aucune erreur                                  |
| `POST /auth/v1/recover` (réinitialisation)                                                           | `200`, aucune erreur                                  |
| `POST /api/inscription` du site, **sans** mode développement et **sans** `SUPABASE_SERVICE_ROLE_KEY` | `distribue = true`, aucun lien affiché, aucune erreur |

L'espace client MGS Account **fonctionne donc en développement comme en
production**, sans mode de développement et sans clé `service_role`.

#### La remise directe des liens n'est plus une nécessité

Le mode « remise directe des liens » reste armé dans le code, mais il n'est plus
nécessaire au quotidien. Il est devenu un **filet de sécurité** : le jour où
l'envoi échoue pour une raison quelconque — quota atteint, SMTP interrompu,
adresse non livrable — le lien est affiché dans l'interface plutôt que de
laisser le visiteur devant un écran d'erreur.

Le mécanisme, lui, n'a pas changé. Quand l'envoi par email échoue, le serveur
appelle l'API d'administration Supabase `POST /auth/v1/admin/generate_link`,
récupère exactement le lien que Supabase aurait mis dans l'email, et l'affiche
sous forme de bouton cliquable.

Supabase Auth reste seul à fabriquer, hasher et invalider les jetons. Le lien
reste à usage unique, haché côté base, il expire, il transite par
`/auth/v1/verify` et subit les mêmes règles. La validation d'adresse email reste
obligatoire avant la première connexion : `mailer_autoconfirm = false`,
`mailer_allow_unverified_email_sign_ins = false`, `disable_signup = false`, et
aucun SQL n'a été exécuté pour changer cela.

Trois verrous protègent ce chemin, tous indispensables parce qu'il octroie une
session :

1. jamais si `NODE_ENV=production` ;
2. seulement si `MGS_EMAIL_LINKS_DIRECTS=1` ;
3. seulement si la requête vient de `localhost`, `127.0.0.1`, `::1` ou
   `*.localhost`. Sans hôte connu, la fonction refuse.

Il demande `SUPABASE_SERVICE_ROLE_KEY` côté serveur uniquement, jamais dans une
variable `NEXT_PUBLIC_*`. C'est désormais la seule chose à laquelle cette clé
sert : ni l'inscription, ni la connexion, ni la réinitialisation n'en ont plus
besoin. Le détail du parcours est dans le `README.md` du site vitrine, et les
variables dans son `.env.example`.

#### Un bug corrigé au passage : le double envoi à l'inscription

`signUp` envoie déjà l'email de validation. Le fournisseur d'emails relançait
aussitôt un `resend`, que Supabase refuse : le projet impose soixante secondes
entre deux messages pour la même adresse. Le visiteur lisait donc une erreur
alors que son email venait de partir.

Le fournisseur porte maintenant un drapeau `dejaEnvoye` : quand `signUp` n'a pas
renvoyé d'erreur, aucun second envoi n'est tenté. Le drapeau est déclaré dans
`lib/email/types.ts`, respecté dans `lib/email/supabase-email-provider.ts`, et
alimenté dans `app/api/inscription/route.ts` (fichiers côté site vitrine).

#### Les limites de Gmail, à ne pas perdre de vue

Ce réglage est un **pis-aller, pas une cible de production** :

- **environ 500 envois par jour.** Un projet qui fait inscription, lien magique
  et réinitialisation atteint ce plafond très vite ;
- **risque de blocage du compte par Google** pour activité inhabituelle. Le
  compte est une boîte mail personnelle : s'il est bloqué, les mots de passe
  d'application cessent de fonctionner et **toutes les authentifications du
  projet tombent d'un coup** ;
- les réponses des clients arrivent dans une boîte mail personnelle, sans
  domaine d'envoi propre, sans DMARC, sans réputation gérée ;
- le mot de passe d'application reste stocké durablement dans la configuration du
  projet, ce qui est une surface d'attaque de plus.

La sortie propre reste **un domaine enregistré et vérifié, plus Resend**. C'est
déjà prévu dans le code : `lib/email/resend-email-provider.ts` est prêt et
inactif, la bascule se fait par `MGS_EMAIL_PROVIDER`. Ce qu'il reste à faire
est entièrement côté nom de domaine : enregistrer `mindgraphix.bf` ou
`mindgraphixsolution.com`, faire vérifier le domaine par Resend, puis faire
pointer le SMTP du projet sur `smtp.resend.com`. Aucun domaine n'est enregistré
à ce jour.

### 2. Parcours d'achat Royal Shop à exercer lors de la première commande

Au dernier contrôle, la base Royal Shop ne contenait aucune commande ni aucun
client. Le rattachement automatique est installé, mais n'a pas encore été
exercé par une vraie commande. Aucun achat fictif n'a été créé en production :
le premier parcours réel devra confirmer la commande, son rattachement et le
suivi client.

### 3. Connexion par e-mail

Le modèle de connexion MGS est livré dans
`supabase/templates/magic_link.html`, avec son sujet dans `supabase/config.toml`.
Il est publié sur le projet commun `cfzkeffycmwcigznmjgj` et contient le lien à
usage unique ainsi que le code OTP. L'utilisateur a confirmé la réception et
l'ouverture du courriel MGS, ainsi que la connexion Faso Mode par e-mail. Les
identités de Faso Mode, Royal Shop et MGS sont rendues par le hook
`auth-send-email` selon l'URL de retour, à partir de modèles fixes définis dans
le code, plutôt que par le modèle global unique de Supabase Auth.

Faso Mode utilise maintenant l'e-mail uniquement : le client reçoit le code OTP
et le lien de connexion dans le même message, sans parcours de connexion par
téléphone ou WhatsApp. `shouldCreateUser: false` interdit la création d'un
compte au moment de la connexion.

La console MGS accepte uniquement le lien par e-mail, et l'adresse doit d'abord
être inscrite dans `public.platform_admins`. Toute adresse absente du registre
est refusée ; une panne du registre échoue fermée, sans compte de secours par
variable d'environnement.

### 4. Le contrat partagé est synchronisé, mais toujours recopié à la main

**Toutes les copies sont synchronisées après la mise à jour « Sur devis ».**

`lib/agency-shared-contract.ts` est bien la source unique du vocabulaire entre
la plateforme, les sites et le connecteur MGS. Elle est recopiée **verbatim**
dans quatre dépôts clients, à `lib/agency/contrat-partage.ts` : un bandeau de
21 lignes, puis l'original au caractère près. Les quatre changements de prix
ont été fusionnés dans le connecteur, le template, la vitrine et Royal Shop ;
les comparaisons sont maintenant vides.

Vérifié après intégration :

| Fichier                                                                 | Lignes | Écart avec l'original |
| ----------------------------------------------------------------------- | ------ | --------------------- |
| `mgs-agency-connector/lib/agency/contrat-partage.ts`                    | 2139   | **0**                 |
| `template-boutique-mgs/lib/agency/contrat-partage.ts`                   | 2139   | **0**                 |
| `site-vitrine-mindgraphixsolution/lib/agency/contrat-partage.ts`        | 2139   | **0**                 |
| `friperie-app/lib/agency/contrat-partage.ts`                            | 2139   | **0**                 |
| `plateforme-mindgraphixsolution/lib/agency-shared-contract.ts` (source) | 2118   | —                     |

```bash
# depuis la racine d'un dépôt client
diff <(tail -n +22 lib/agency/contrat-partage.ts) \
  ../plateforme-mindgraphixsolution/lib/agency-shared-contract.ts
```

Les quatre points de la consolidation sont bien présents dans l'original, donc
aussi dans les trois copies : statuts de demande (`STATUTS_DEMANDE`,
l.141) ; colonnes lues et statut inconnu signalé (`DemandeAffiche`,
l.655-665) ; libellés de prix (`LIBELLE_PRIX_INCLUS`, l.88) ; règle de
couverture d'abonnement, formule contre formule et jamais « un abonnement
actif couvre tout » (`LIBELLE_PRESTATION_COUVERTE`, l.109, et l'en-tête
l.27-31).

Ce qui reste vrai, et qui ne s'arrangera pas tout seul : la recopie est
manuelle. Rien ne la déclenche, et le `README.md:47` le dit. Toute
modification de l'original doit donc être suivie de la recopie dans les quatre
dépôts clients, sinon la plateforme et les sites répondront sur deux contrats
différents. Le `diff` ci-dessus est le seul contrôle ; il n'est pas dans la CI.

### 5. Le centre de contrôle a été vérifié ; la séparation des fichiers reste un suivi technique

Les parcours de navigation du tableau de bord sont répartis entre
`admin-dashboard.tsx` et `components/admin/` : onglets filtrés par rôle,
chargement différé, squelettes, rafraîchissement, annulation des lectures et
erreurs visibles. La configuration agence distingue les erreurs de chargement,
les erreurs de champ et les échecs d'enregistrement/relecture ; en cas de
relecture impossible, elle efface les anciennes valeurs et propose d'actualiser.
Les offres ont une écriture séparée et explicite, et le catalogue des prestations
est administrable depuis « Mon agence ». Les builds, le typage, les lint et les
régressions ciblées ont réussi ; l'utilisateur a confirmé ses parcours de
connexion, d'espace client et de messagerie en production.

`admin-agency-config.tsx` reste un grand module (1 426 lignes). Le découper
sans tests d'interface ciblés ne corrigerait pas un défaut constaté et ajouterait
du risque ; cette amélioration de maintenabilité n'est pas un blocage de
lancement.

## L'agence commune, où elle en est

L'agence est désormais une entité unique partagée par tous les sites, et non
une configuration par boutique. Ce qui est en place :

| Élément                                  | État                                                                              |
| ---------------------------------------- | --------------------------------------------------------------------------------- |
| `agency_settings`, une ligne `id = true` | administration unique via `/api/admin/agency/config`                              |
| Bouton flottant                          | texte, position, mise en avant et activation gérés au même endroit que l'identité |
| `agency_services`                        | création, modification, activation, ordre, suppression depuis le même écran       |
| `agency_offers`                          | gérée par `/api/admin`, seul lecteur et seul écrivain de cette table              |
| `/api/v1/agency`                         | lecture seule pour les sites, filtre par `tenant_id` fait dans la requête         |
| `/api/v1/agency/requests`                | enregistrement et suivi des demandes, couverture d'abonnement vérifiée            |

Deux corrections valent d'être notées parce qu'elles portaient sur de l'argent
ou sur ce que le client voyait :

- **le bouton flottant était masqué à tort.** La route publique lui passait un
  contexte vide, donc le contrat concluait « aucun numéro, aucune prestation »
  sur une boutique qui en avait. Le contexte est maintenant transmis.
- **une demande pouvait être enregistrée comme couverte à tort.** La règle
  testait « cette prestation a une formule _et_ l'espace est abonné » au lieu
  de « la formule souscrite est bien celle qui porte la prestation ». Un abonné
  d'une formule d'entrée pouvait demander une prestation premium, voir
  « Inclus dans votre abonnement » et faire encaisser 0. La règle est celle du
  contrat, appliquée à l'enregistrement **et** à la relecture.

Restent en suspens, sans être des pannes :

- `agency_offers` vit encore dans `/api/admin` alors que le reste de la
  configuration vit dans `/api/admin/agency/config`. Une table, un lecteur, un
  écrivain : c'est respecté aujourd'hui, mais l'onglet administer deux
  panneaux d'écriture. Les fusionner est un choix, pas une urgence.
- La forme des réponses publiques `/api/v1/agency/**` n'a pas changé. Les
  valeurs, si : visibilité du bouton, mention « Inclus dans votre
  abonnement », libellé d'un devis en attente côté administration. C'est
  volontaire, et c'est ce que les sites doivent voir.

## Règles tenues

- Aucun secret dans un dépôt. Vérifiable : les six dépôts sont propres, les
  secrets sont dans les secrets GitHub et `.env.local`.
- Une migration qui n'a pas été testée sur le schéma réel ne compte pas. La
  résolution par téléphone n'a été découverte cassée qu'en branchant sur la
  vraie base, les tests sur base jetuelle passaient.
- Réappliquer une migration dans le désordre peut annuler une correction :
  c'est arrivé, 003 réappliqué après 004 a remis l'ancienne fonction en base.
  Toujours dans l'ordre.
- Tout test d'écriture se fait dans une transaction annulée, sur la vraie base.

## Fournisseurs

| Service             | Rôle                                                                     | Clé                                                                                                 |
| ------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Supabase            | base commune, auth                                                       | `SUPABASE_ACCESS_TOKEN`                                                                             |
| Gmail               | envoi d'email **en cours**, via le SMTP du projet                        | mot de passe d'application, dans les secrets                                                        |
| Resend              | envoi d'email **cible**, en attente d'un domaine vérifié                 | `RESEND_API_KEY`                                                                                    |
| Vercel              | hébergement                                                              | lié par projet, pas de secret ici                                                                   |
| Wave / Orange Money | facturation automatisée (code livré, **credentials absentes à ce jour**) | `WAVE_API_KEY`, `WAVE_WEBHOOK_SECRET`, `ORANGE_MONEY_MERCHANT_KEY`, `ORANGE_MONEY_CLIENT_SECRET`, … |

## TODO — demandes du 2 octobre 2026

Les cases cochées correspondent aux changements implémentés et aux validations
confirmées. Les points non cochés sont des améliorations ou contrôles
complémentaires hors des critères d’acceptation du lancement provisoire. La
messagerie est déployée sur la plateforme MGS, la vitrine et Royal Shop, et
l’utilisateur a confirmé un échange complet avec des comptes de test.

### Authentification

- [x] Faso Mode : connexion et récupération par e-mail, OTP ou lien, sans
      méthode de connexion par téléphone/WhatsApp ; refuser les comptes inconnus.
- [x] MGS : connexion administrateur uniquement par lien e-mail et refus des
      adresses absentes du registre, sans création implicite.
- [x] Traiter le retour PKCE du lien MGS côté serveur et afficher les erreurs
      de retour au lieu de laisser une page de connexion sans explication.
- [x] Valider un vrai lien MGS avec une adresse autorisée en production ;
      l’utilisateur confirme avoir reçu puis ouvert le lien/OTP jusqu’au centre.
- [x] Déployer `auth-email-start` et les réponses HTTP 410 des anciennes routes
      de connexion Faso Mode. Le refus d’une adresse non inscrite et les réponses
      410 ont été vérifiés sur Supabase.
- [x] Confirmer avec l’utilisateur la connexion Faso Mode par e-mail avec une
      adresse déjà inscrite ; aucun code OTP ni identifiant n’a été collecté.
- [x] Activer les identités de connexion dédiées à Faso Mode, Royal Shop et MGS
      via le hook `auth-send-email`, à partir de modèles fixes définis dans le code.
      Les réglages SMTP n’ont pas été modifiés par cette vérification.
- [x] Diagnostiquer les URLs de redirection Supabase Auth de Faso Mode sur web
      et mobile : le workflow en lecture seule
      `39771466148` confirme l'allowlist du callback web Vercel et de
      `fasomode://auth/callback`, avec son motif de paramètres. Les tests du callback
      et le typecheck passent ; le parcours e-mail a été confirmé par l'utilisateur.
- [x] Corriger le retour de lien Faso Mode : l'Edge Function utilise un client
      serveur sans stockage PKCE partagé ; le callback accepte maintenant les jetons
      de session du fragment comme les retours PKCE.
- [x] L’utilisateur confirme que le parcours Faso Mode par e-mail fonctionne
      après déploiement. La vérification séparée de chaque plateforme web/mobile
      n’est pas revendiquée ici.

### Espace client et offres

- [x] Corriger l'état d'authentification de l'espace client : une personne déjà
      connectée ne doit pas être renvoyée vers « créer un compte » ou « se connecter ».
- [x] Ajouter au catalogue les forfaits mensuels Lancement (2 500 F CFA) et
      Croissance (5 000 F CFA). Le centre de contrôle permet de les modifier, et
      l'espace client lit les forfaits actifs depuis le même catalogue.
- [x] L’utilisateur confirme que l’espace reste accessible une fois connecté
      et que les offres/services s’affichent dans son espace client de production.
- Repères de marché consultés le 22 octobre 2026 : Zisima Web Service publie
  des tarifs de création ponctuelle au Burkina Faso à partir de 50 000 F CFA
  (vitrine simple), 150 000 F CFA (vitrine personnalisée), 250 000 F CFA
  (e-commerce) et 500 000 F CFA (e-commerce avec paiements locaux) ;
  Wakatt Médias publie des estimations de 150 000–300 000 F CFA pour une
  vitrine et 300 000–800 000 F CFA pour un e-commerce. Ces prix de création
  ne sont pas directement comparables aux abonnements mensuels MGS ; ils ne
  justifient donc pas de modifier automatiquement les tarifs administrables.
  Sources :
  [Zisima Web Service — tarifs au Burkina Faso (2026)](https://service.zisima.com/combien-coute-un-site-web-professionnel-au-burkina-faso-en-2026/)
  et
  [Wakatt Médias — prix d’un site web (2025)](https://wakatt.com/prix-site-web-quel-est-le-cout-moyen-pour-creer-un-site-web-en-20/).
- [x] Appliquer les migrations `202610070006` et `202610070007` sur la base distante ;
      `/api/health` confirme leur alignement et l'état opérationnel de la plateforme.
- [x] Ajouter des règles de tarif administrables aux services mis en avant :
      sur devis, prix fixe, ou une formation incluse par site sous abonnement actif
      avec demandes suivantes payantes.
      Les tarifs s'affichent dynamiquement dans « Mon agence » sur les boutiques.
- [x] Rattacher la formation initiale au paiement d'une prestation configurée
      comme création de site ; une seule demande incluse est accordée par site,
      les renouvellements gardent le tarif payant configuré.
- [x] Appliquer et tester la migration `202610070010`.
- [x] Publier dans `agency_services` la formation, les flyers et l'application
      mobile. La migration `202610220001` a été appliquée et son test SQL vérifie
      que la première formation reste incluse sous abonnement actif et que le
      renouvellement reste un devis payant.
- [x] Aligner les offres marketing et les demandes formelles : mêmes titres et
      descriptions ; formation incluse puis renouvellement sur devis ; flyers et
      application mobile sur devis. Aucun tarif arbitraire n'a été ajouté.

### Agence, console et cohérence

- [x] Relier le bouton flottant à l’agence MGS : le panneau commun présente
      les options de contact, les prestations et « Nos autres services » ; son
      libellé, sa position et son activation sont administrables. Le contenu réel
      dépend toutefois des services publiés dans le catalogue.
- [x] Déployer le libellé « Mon agence » dans les espaces administrateur de
      la vitrine MGS et de Royal Shop. Le template porte aussi le changement, mais
      n'a pas de projet Vercel à déployer.
- [x] Ajouter la migration `202610070005` : le refus d'un devis clôt désormais
      la demande en `refusee`, au lieu de la remettre dans la file `nouvelle`.
- [x] Appliquer la migration `202610070005` sur la base distante ; le refus
      d'un devis clôt la demande en `refusee`.
- [x] Aligner la version attendue par `/api/health` sur la dernière migration
      (`202610070010`) et vérifier la sonde après déploiement.
- [x] Vérifier et compléter le centre de contrôle : validation prix fixe/sur
      devis/gratuit, cohérence de l'éligibilité à la formation, retours de chargement
      et d'erreur, édition des offres et services, puis vérification de la migration
      et de la santé en production.
- [x] Ajouter et déployer la conversation agence ↔ client dans la file des
      demandes du centre de contrôle et dans les sites connectés. Les routes
      vérifient la portée, les messages sont validés et leur écriture est atomique
      avec l'événement de suivi.
- [x] Appliquer les migrations de messagerie atomique et d'historique ; le test
      transactionnel distant vérifie la portée et la cohérence avec le suivi.
- [x] L’utilisateur confirme un échange complet de messagerie avec ses comptes
      de test client et agent en production.
- [x] Vérifier avant lancement la sonde fraîche, les routes publiques et les
      parcours authentifiés convenus : santé `ok`, trois sites joignables, et tests
      Faso Mode, espace client/offres et messagerie confirmés par l’utilisateur.
- [x] Redéployer la plateforme et les sites connectés pour activer en production
      le droit de formation.

## Phase État réel fin novembre 2026

Synchronisation honnête avec le dépôt et la production au **2026-11-16**.
Chaque ligne porte un statut et ce que l’utilisateur doit faire. « PROUVÉ »
signifie : constaté par une vérification consignée ici (locale) ou rapportée
par l’équipe (production) ; « NON PROUVÉ » signifie : aucune preuve consignée
à ce jour ; « dépend du plan » signifie : la limitation vient de l’offre
GitHub du dépôt privé, pas du code. Ce qui n’est pas listé ici n’est pas pour
autant vérifié.

> **Correction du 2026-11-18** — la limitation « offre GitHub du dépôt privé » n’est **plus
> constatée** : le dépôt est **public** (vérifié par l’API `repos/philiusdev/plateforme-mindgraphixsolution`
> le 2026-11-18 ~11:07, `visibility: "public"`). Les deux lignes ci-dessous sont donc **périmées** ;
> voir l’« Ajout du 2026-11-18 » en tête de ce document (GitHub Security : Dependabot + secret
> scanning + push protection activés, 0 alerte ouverte, CodeQL absent) et la correction portant
> sur la protection de `master` sous le tableau.

### PROUVÉ

| Élément                                                                                                                                                       | Statut                                                                                                                                                                                                                                                | Ce que l’utilisateur doit faire                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Déploiement production prêt/à jour ; `/api/health` répond `ok` (migrations alignées, trois sites mesurés, aucun injoignable)                                  | PROUVÉ — rapporté pour le 2026-11-16 ; non re-vérifiable depuis ce poste                                                                                                                                                                              | Aucune action si la sonde reste `ok` ; garder le workflow de sonde comme surveillance            |
| CI `master` verte (PR #86, `08a40ef`, fusion de `refonte-centre-controle`)                                                                                    | PROUVÉ — constaté par l’équipe ; non re-vérifiable depuis ce poste                                                                                                                                                                                    | Maintenir la CI bloquante avant toute fusion ; revérifier sur `master` après chaque merge        |
| 121 migrations commitées (`202609251000` … `202611160003`) au commit `76664ae`                                                                                | PROUVÉ — `git ls-files … \| wc -l` = 121 ; `npm run migrations:verifier` exécuté le 2026-11-16 (sur l’arbre de travail, incluant du travail non mergé : 122 / `202611160004` — accord constaté)                                                       | Rejouer `npm run migrations:verifier` après chaque migration et au merge                         |
| Suite de tests du dépôt : **557 tests** au commit `76664ae` (556 passants, 1 ignoré)                                                                          | PROUVÉ — vérifié localement le 2026-11-16 ; le test ignoré est `tests/contrat-partage.test.mjs` (saut conditionnel volontaire : ce dépôt n’est pas un site client). L’arbre de travail en cours en compte 594 (593 passants, 1 ignoré) à la même date | Re-compter la suite après chaque merge ; lancer la parité du contrat dans un dépôt client        |
| Migration `202611150001_rattraper_commandes_faso_mode_historiques.sql` : appliquée en production le 15/11, reportée dans le dépôt le 16/11 (commit `60ae34c`) | PROUVÉ — commit et message de l’équipe                                                                                                                                                                                                                | Aucune                                                                                           |
| 2FA TOTP livrée et déployée (enrôlement/activation/désactivation) ; clés API v1 livrées ; preuves de paiement livrées                                         | PROUVÉ — commits `76664ae`, `84267b3` ; déployées avec `master`                                                                                                                                                                                       | S’enrôler si souhaité (Console → Accès API → Double authentification) ; voir `docs/2FA-ADMIN.md` |

### NON PROUVÉ

| Élément                                                         | Statut                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Ce que l’utilisateur doit faire                                                                                                                                                                                                                                           |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E2E authentifié (Playwright, `tests/e2e/`, `docs/e2e-smoke.md`) | NON PROUVÉ — les specs de connexion exigent `PLAYWRIGHT_LOGIN_EMAIL` et `PLAYWRIGHT_LOGIN_PASSWORD` (absents) ; en CI elles se dégradent en « compte de test absent » au vert                                                                                                                                                                                                                                                                                                                    | Créer un compte de test dédié (rôle minimal), poser les deux secrets dans GitHub (et en local), relancer `npm run test:e2e` puis la CI ; ne considérer la preuve acquise qu’après un passage vert réel                                                                    |
| 2FA obligatoire à la connexion (phase 2)                        | NON PROUVÉ / NON BRANCHÉE dans le dépôt commité — `TOTP_ADMIN_POLICY` absente ⇒ `optional` ; les routes de connexion (`/api/admin/session`, `/api/admin/security-phrase/verify-login`) ne lisent pas le TOTP ; poser la variable ne ferme aucune porte. Une phase 2 est en cours dans l’arbre de travail (non commitée, non relue, non verte en CI à la date de cette section ; tests verts en local lors d’une mesure du 2026-11-16) — voir la note de synchronisation dans `docs/2FA-ADMIN.md` | Décider de livrer le chantier « exiger le second facteur à la connexion » ; faire relire ; redéployer. **Jamais avant** que le propriétaire ait activé et testé sa propre 2FA et qu’au moins un autre admin dispose d’une 2FA fonctionnelle (voir `docs/2FA-ADMIN.md` §4) |
| Rotation automatique des clés API (`mgs_api_…`)                 | NON PROUVÉ — rotation manuelle uniquement (`POST /api/v1/sites/keys/rotate`) ; les clés ne sont pas branchées sur `authenticateSite()` ; `last_used_at` n’est pas alimenté par les routes ; aucune rotation planifiée (état dans le dépôt commité ; une évolution est en cours dans l’arbre de travail)                                                                                                                                                                                          | Décider du branchement et d’une éventuelle rotation planifiée ; jusque-là, rotation manuelle par le site ou la console ; suivre `docs/acces-api-v1.md`                                                                                                                    |
| Wave / Orange Money — credentials absentes                      | NON PROUVÉ — `.env.example` : `WAVE_API_KEY`, `WAVE_WEBHOOK_SECRET`, `ORANGE_MONEY_*` vides ; aucun contrat marchand confirmé dans ce dépôt ; le code refuse explicitement sans configuration (`PrestataireIncomplet`)                                                                                                                                                                                                                                                                           | Ouvrir les comptes marchands (Wave Business, Orange Money), récupérer les clés, les poser dans Vercel, redéployer, exercer un paiement réel de petit montant avant d’activer le canal dans la console                                                                     |
| 2FA enroll/test réel sur compte fort (propriétaire)             | NON PROUVÉ — tests unitaires verts (`tests/admin-totp.test.mjs`), mais aucun enrôlement réel avec application TOTP attesté pour le compte du propriétaire                                                                                                                                                                                                                                                                                                                                        | S’enrôler depuis la console, vérifier un code à 6 chiffres, constater le badge « 2FA activée », consigner la date ici ; tester ensuite la désactivation/récupération avec un second administrateur                                                                        |

### CE QUI DÉPEND DU PLAN (GitHub, dépôt privé)

> **Périmé au 2026-11-18** — le dépôt est public. L’API `branches/master/protection` répond
> **404 « Branch not protected »** (plus de 403 ; rulesets = `[]`) ; le secret scanning est
> **activé** (plus de 404) avec push protection, **0 alerte ouverte** Dependabot comme secret
> scanning (`?state=open`) ; le code scanning n’a aucune analyse (« no analysis found », aucun
> workflow CodeQL) ; `secret_scanning_non_provider_patterns` et `secret_scanning_validity_checks`
> restent `disabled`. Aucune ligne de ce tableau n’est reprise comme valide aujourd’hui ; le
> renvoi conservé est historique. Voir aussi l’« Ajout du 2026-11-18 » en tête de document.

| Élément                                                                                                                                                                                                                          | Statut                              | Ce que l’utilisateur doit faire                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Branch protection / rulesets — l’API répond **HTTP 403** (constaté par l’équipe ; non revérifié depuis ce poste ; limitation de l’offre du dépôt privé) ; l’environnement `Production` n’a pas de règle d’approbation configurée | Bloqué par le plan, pas par le code | Passer le dépôt sur une offre qui ouvre les rulesets (revue obligatoire, CI requise, blocage du forçage) ; sinon compenser par revue humaine obligatoire en PR + CI bloquante ; revérifier l’API après changement |
| Secret scanning — l’API répond **HTTP 404** (constaté par l’équipe ; non revérifié depuis ce poste ; fonction non disponible sur cette offre)                                                                                    | Bloqué par le plan, pas par le code | Surclasser l’offre pour l’activer, ou ajouter un scanner de secrets externe en CI (p. ex. gitleaks) — décision non prise à ce jour                                                                                |

## Ajout du 2026-11-17 — ce qui est constaté aujourd'hui

Section factuelle, vérifiée en direct sur la production le 2026-11-17.
Aucune ligne de cette section n'est une promesse : soit c'est mesuré, soit
c'est explicitement non prouvé.

### Nouveaux clients des boutiques, dans la console — LIVRÉ

- Migration `202611170001_inscriptions_clients_admin.sql` : RPC
  `inscriptions_clients_admin(tenant_id, page, taille, recherche, depuis)`,
  `security definer`, réservée à `service_role` — fusion `faso_mode.profiles`
  (`name`) et `royal_shop.profiles` (`full_name`), bornée par boutique via
  `public.tenants` (slug → id), recherche insensible à la casse, tri date
  décroissante, rétention/borne temporelle par `p_depuis`.
- Migration `202611170002_inscriptions_clients_admin_fix.sql` : correction
  `full_name` (royal_shop) — sans elle la RPC échoue `42703`.
- Route admin `type=inscriptions` sur `/api/admin/activite-clients` et
  onglet **« Nouveaux clients »** dans « Activité clients » (Date · Boutique ·
  Nom · Email). 950 tests passants, `tsc` et `eslint` propres au moment du
  merge (PR #120, #122).
- Constaté en production (2026-11-17T13:41Z) : `POST /rest/v1/rpc/inscriptions_clients_admin`
  → **HTTP 200, `total: 60`**, inscriptions listées, ex. Royal Shop
  `viscous-uncut-yoyo@duck.com` (14/11), Faso Mode `philippefaizsanon@duck.com`
  (09/11). `/api/health` : `status: ok`, `migrations: true`, sonde alignée sur
  `202611170002`.

### Site vitrine — la « finalisation bloquée » N'EST PLUS REPRODUCTIBLE

Constaté le 2026-11-17 (heure locale, navigateur headless contre la
production `mindgraphix.vercel.app`) :

- `GET /auth/connexion` : 200, `x-matched-path: /auth/[etape]`, jetons de
  chunks `immutable/` **tous servis** (`21_djtk20hdbn.js`, `turbopack-….js`,
  CSS — HTTP 200, 9 octets pour les 404 du passé sur ce chemin n'existe plus).
- `POST /api/session` avec des jetons invalides → **401 `Lien invalide ou
expiré.`** (jamais 500) et la page affiche « Ce lien n'a pas pu être utilisé. ».
- **Parcours réel mesuré de bout en bout** : lien magique d'un compte de test
  (`verif-magiclink-1792421554@exemple.test`, généré par `auth/v1/admin/generate_link`,
  aucun e-mail envoyé) suivi en headless → fragment lu → `POST /api/session`
  → cookie `sb-cfzkeffycmwcigznmjgj-auth-token` posé → redirection
  `/espace-client`, zéro erreur console, zéro page error.
- Conclusion : la panne « Finalisation… » venait d'un déploiement aux fichiers
  statiques incomplets/mismatch de chemins ; la prod servie aujourd'hui est
  saine sur le parcours d'authentification. Le lien d'authentification reste
  à usage unique et expire — c'est le comportement documenté.

### 2FA des propriétaires — TOUJOURS NON ENRÔLÉE

Constaté sur `admin_authenticators` (2026-11-17) :

- `philippefaizsanon@gmail.com` : ligne présente, `verified = false` (désactivée
  d'urgence le 16/11 ; secret illisible avec l'ancienne clé, migration
  `202611160001` remplace l'ancienne).
- `ouattarabadior5@gmail.com` : **aucune** ligne.
- `TOTP_ADMIN_POLICY=required` est posée mais n'a **aucun effet tant qu'aucune
  ligne `verified = true`** n'existe (constaté dans le code, §4 de 2FA-ADMIN.md).

À faire **par les opérateurs** (sur leur téléphone, application TOTP) :
Console → _Accès API_ → _Double authentification (2FA)_ → « Activer la 2FA »,
copier l'URL otpauth ou saisir la clé, vérifier un code à 6 chiffres,
**sauvegarder les dix codes de récupération affichés une seule fois**.
Faire d'abord le propriétaire principal, puis l'autre ; consigner les dates ici.

### Paiements Wave / Orange Money — NON LANCÉS (intentionnel)

Credentials absentes (`WAVE_API_KEY`, `WAVE_WEBHOOK_SECRET`, `ORANGE_MONEY_*`
daans `.env.example`, vides). Le code refuse explicitement sans configuration.
Aucune modification n'a été faite de ce côté, volontairement.
Voir `docs/PAIEMENTS-GO-LIVE.md`.

### Sauvegarder avant livrer

- Migration appliquée par le workflow protégé `base-de-donnees.yml`
  (run `44094880195`, 2026-11-17, `202611170002` appliquée, rollback documenté
  dans la migration). Restauration complète validée sur container jetable
  (508 tables / 12 schémas, compteurs identiques à la prod — consignée le
  16/11).

## Ajout du 2026-11-17 (soir) — revert design + panneau de notifications

- PR #124 (« la console parle la langue de la vitrine ») **annulée** à la demande
  de l'opérateur : PR #125, retour intégral à la direction d'origine
  (Geist/ancienne palette), CI verte, vérifié en production.
- Le panneau de **notifications** a été refondu en lisibilité
  (PR #127) : largeur 430 px, titre sur une ligne, détail tronqué à 2 lignes,
  actions « Ouvrir l'élément · Voir la PR » sous le contenu, coche « vu » en
  colonne à droite, repère terroir dans l'en-tête, pastille de compteur sur les
  groupes « À traiter / Déjà lues ». Comportement, ARIA et tests inchangés.
- Le « 15 s » visible en haut à droite de la console est le compte à
  rebours de l'actualisation automatique du tableau de bord, pas un bug.

## Ajout du 2026-11-17 (soir) — Moyens de paiement par-tenant dans la console

Une nouvelle section **« Paiements »** est disponible dans la fiche de
chaque site (Sites → choisir un site → onglet **Paiements**).

### Comment ça fonctionne

Les moyens de paiement d'une boutique cliente sont édités **dans sa propre
base**, jamais dans une table partagée, et l'opérateur les modifie depuis le
centre de contrôle sans accéder à la boutique :

| Magasin        | Format                  | Où sont les moyens                                                                                                                    |
| -------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **Royal Shop** | Table `payment_methods` | `royal_shop.payment_methods` : nom, numéro marchand, instructions USSD, actif/désactivé                                               |
| **Faso Mode**  | JSONB `site_settings`   | `faso_mode.site_settings` : colonnes `payment_methods` (liste de valeurs actives) et `payment_wallets` (numéro marchand par provider) |

Le mapping `tenant → magasin` vit dans `public.site_paiements_config`
(migration `202611180001`, appliquée le 17/11). Pour ajouter une nouvelle
boutique (les futurs tenants), il suffit d'insérer une ligne — pas de
déploiement de code.

### Sécurité

Identique au reste de la console : csrf check sur mutation, permission
`sites.view` (lire) / `sites.manage` (écriture), service_role uniquement
côté serveur, aucune clé en bundle, aucun secret magasin affiché en clair,
et un événement `site_paiements_mis_a_jour` est journalisé à chaque
changement.

### Pour l'opérateur

1. Sites → choisir la boutique → onglet « Paiements ».
2. Royal Shop : éditer la liste de moyens — nom, numéro et instruction
   USSD —, basculer « actif »/« désactivé » et enregistrer.
3. Faso Mode : basculer Orange Money/Moov/Wave et renseigner le numéro
   marchand de chaque wallet actif.
4. Vérifier en production depuis la fiche du site que la sonde Royal Shop
   répond « payments : ok ».

## Ajout du 2026-11-17 (nuit) — Synthèse exécutive livrée

Nouveau onglet **« Synthèse »** dans le groupe Accueil de la console (owner-only via `dashboard.view`).
Statistiques agrégées des deux magasins : commandes, CA, panier moyen, clients distincts, ventes livrées — tableau par boutique, mise à jour à chaque chargement depuis `public.kpi_plateforme()` (service_role).

Même panneau disponible en mode filtré dans la fiche du site (onglet « Synthèse ») — `?boutique=<slug>` cale la vue sur un seul magasin, utile pour aider le client à se situer par rapport à l’ensemble.

Sécurité : aucune donnée personnelle retournée ; toutes les valeurs sont des agrégats service_role ; route en no-store ; journalisation désactivée pour la lecture (KPIs magasin, pas de PII).

Migration `202611180002` appliquée en production via le workflow Base de données MGS (run `44181563920`). Test 950 pass / 0 fail. CI verte.

Alertes automatiques : reportées à un design dédié (déclencheurs + déduplication + seuils par tenant) — non déployées à ce stade.

## Ajout du 2026-11-17 (nuit) — Corrections mécaniques

Après application de la présence client (PR #141), suivi des correctifs amportés par l'audit Herald :

- **amp-ref-tmp.mjs** supprimé (script d'inspection des docs d'un concurrent porté par erreur), test de garde ajouté (PR #142).
- **Imports inutilisés** supprimés dans 25 fichiers (PR #144, vérifié par CI).
- **picomatch CVE** — accepter l'état actuel : aucun correctif publié côté amont ; devDependency en arrière-plan, non exploitable en prod (`npm audit --omit=dev` = 0).
- **Faux positifs Herald** documentés (`docs/security/hercules-audit.md`, PR #143).
- Tous les points « privés » étaient des regex de masquage ou de test, jamais des clés.

## Ajout du 2026-11-18 — Audit Auth Supabase du projet commun (cfzkeffycmwcigznmjgj)

Signalement ami : « le lien envoyé par email mène au centre de contrôle ». Vérification **en direct** via `auth/v1/admin/generate_link` (service_role, aucun email envoyé, aucun jeton affiché) — la réponse réécite le `redirect_to` effectivement retenu par Supabase :

| `redirect_to` demandé | renvoyé par Supabase |
|---|---|
| `https://mindgraphix.vercel.app/auth/connexion` | identique ✅ |
| `https://site-vitrine-mindgraphixsolution.vercel.app/auth/connexion` | identique ✅ |
| `https://site-vitrine-mindgraphixsolution.vercel.app/auth/callback` | identique ✅ |
| `https://friperie-app.vercel.app/auth/connexion` | identique ✅ |
| `https://fasomodeofficielle.vercel.app/auth/callback` | identique ✅ |
| `https://mindgraphixsolution.vercel.app/**` | **repli vers `https://plateforme-mindgraphixsolution.vercel.app` ❌** |
| `https://fasomode.vercel.app/**` | **repli idem ❌** |
| `mindgraphix.vercel.app/auth/connexion?next=…` | repli idem (query string rejetée, cf. `lib/auth/retours.ts`) ❌ |

Conclusion : le dépôt déclare `https://mindgraphixsolution.vercel.app/**` et `https://fasomode.vercel.app/**` dans `supabase/config.toml`, mais le **dashboard Auth n'est pas synchronisé**. Tout `redirect_to` non autorisé bascule silencieusement sur le Site URL (la console). FasoMode web (« Ouvrir Faso Mode ») cassait donc aussi là ; les connexions par code à 6 chiffres fonctionnent normalement.

PR associées : #199 (texte du lien magique « espace Mind Graphix Solution »), #200 (diagnostic Auth exige aussi les domaines vitrine). **L'application en prod se fait dans le dashboard** :

1. Authentication → URL Configuration → **Redirect URLs** : ajouter `https://mindgraphixsolution.vercel.app/**` et `https://fasomode.vercel.app/**`. (mindgraphix.vercel.app/**, site-vitrine-mindgraphixsolution.vercel.app/**, friperie-app.vercel.app/**, fasomodeofficielle.vercel.app/** sont déjà actives.)
2. Authentication → Templates → Magic Link : reporter le texte de `supabase/templates/magic_link.html` (PR #199) — le template actuel dit « votre espace administrateur » à tous les destinataires.
3. Un nouveau `SUPABASE_ACCESS_TOKEN` serait nécessaire pour que le workflow `Diagnostic des redirections Auth` redevienne vérifiable — le secret actuel est refusé par le Management API (HTTP ≠ 200, constat 2026-11-18).

### Résolution du 2026-11-18 (même jour, CLI Supabase locale authentifiée)

`supabase config diff` confirmait un delta unique : `auth.additional_redirect_urls` (ajout de `mindgraphixsolution.vercel.app/**` et `fasomode.vercel.app/**` ; rien de retiré). **`supabase config push --yes` appliqué** : `auth` passé à `updated`, les 11 propriétés remote-only (SMTP Gmail `mgsweb.services@gmail.com`, hook `send_email` vers la fonction `auth-send-email`, `email_sent=30`, pooler) préservées. Allow-list mesurée en direct après coup : **tous** les hôtes vitrine/FasoMode/alias/friperie/console acceptés tels quels (y compris `?returnTo=…`) ; seul l'« intrus » retombe sur le Site URL — comportement attendu.

Les emails de production sont fabriqués par la fonction Edge `auth-send-email` (version 43, ACTIVE) : texte **neutre** (« Connectez-vous à MindGraphix Solution »), sans aucune mention d'un espace administrateur. Le template statique du dashboard (qui disait « espace administrateur ») est inerte tant que ce hook est actif ; son texte a de toute façon été aligné en PR #199.

Parcours client vitrine sur `mindgraphix.vercel.app` : OK avant et après. Sur `mindgraphixsolution.vercel.app` et `fasomode.vercel.app` : **corrigés**. La query string `next=/admin` fonctionne désormais aussi via le wildcard (capture cadrée par `cheminInterne()` côté finalizer).
