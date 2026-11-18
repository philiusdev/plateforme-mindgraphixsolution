# Durcissement sécurité — centre de contrôle MGS

Chantier « sécurité-durcissement » (branche `agents/securite-durcissement`).
Ce document inventorie ce qui a été vérifié, ce qui a été corrigé, et ce qui
reste non prouvé. Les statuts sont littéraux : PROUVE / NON PROUVE / BLOQUE.

Date : 2026-11-16. Base : `origin/master` 0bc310d (merge dans `agents/securite-durcissement`, après fusion de `f2f9027` avec les chantiers invitations 005, activite 006, acces API 007, vitrine 008, perf 009 et resilience 010).

## 1. Limitation de débit (phase A)

### 1.1 Ce qui existait (PROUVE, code relu)

| Surface                                           | Mécanisme                                                           | Emplacement                                                                                       |
| ------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Envoi du lien de connexion                        | limite en base, empreintes HMAC, 5/e-mail 15 min, 20/IP             | `lib/admin-rate-limit.ts`, RPC `consume_admin_auth_rate_limit`                                    |
| Échange de session / code personnel au login      | idem (`session`, `verification`)                                    | `app/api/admin/session/route.ts`, `app/api/admin/security-phrase/verify-login/route.ts`           |
| Step-up (code personnel, toutes routes)           | 3 échecs → verrouillage serveur, limite BD pour le propriétaire     | `lib/admin-step-up-http.ts`, RPC `noter_echec_code_securite_admin` / `deverrouiller_compte_admin` |
| Opérations fournisseurs (Vercel, GitHub, comptes) | limite en base par compte + IP                                      | `lib/admin-provider-rate-limit.ts`, RPC `consume_admin_provider_rate_limit`                       |
| API v1 (boutiques)                                | limite en base, compte ET inscription atomique, 60 req/min/endpoint | `lib/site-auth.ts` (`api_requete_admise`)                                                         |

### 1.2 Ce qui manquait, et ce qui a été fait

Aucun compteur en mémoire ne couvrait la console elle-même : une session
valide pouvait appeler les 78 routes admin en boucle sans jamais buter sur
une limite (hors opérations fournisseurs). Une session compromise
(XSS résiduel, poste laissé ouvert) pouvait extraire l'annuaire client.

**Créé** : `lib/rate-limit-admin.ts` — compteur en mémoire, double clé
(compte + IP, hachées SHA-256), fenêtre glissante, blocage progressif
(×2 plafonné), purge bornée à 5 000 entrées. Honnêteté assumée : compteur
par instance serverless, pas de quota comptable — la précision reste
réservée aux limites en base. Deux profils : `PROFIL_STRICT` (10/15 min,
blocage dès la première faute) et `PROFIL_MODEREE` (180/min par compte,
720/min par IP, deux dépassements gracieux puis blocage ×2 plafonné à 30 min).
Pont HTTP : `lib/rate-limit-admin-http.ts` (429 + `Retry-After`, `no-store`).

**Branché** :

- `requirePlatformAdmin` (`lib/platform-admin-auth.ts`) consomme le profil
  modéré en fin de garde, après toutes les vérifications d'accès. Toutes les
  routes admin qui passent par la garde l'héritent sans modification.
- `exigerEspaceAdmin` (`lib/agency-requests.ts`) fait de même pour les routes
  d'agence (plateforme et administrateurs d'espace).
- Vérification TOTP admin (`app/api/admin/securite/totp/route.ts`, mode
  `verify`) : profil strict, par compte et par IP, avant toute comparaison de
  code.
- Vérification 2FA v1 (`app/api/v1/auth/2fa/verify/route.ts`) : profil strict,
  par boutique et par IP. **Écart assumé** vs le périmètre « v1 = SSRF
  seulement » : la règle 2FA stricte du cahier l'exige ; correction additive,
  aucun changement métier.

Non bloquant considéré comme acceptable, et pourquoi : `deconnexion` (efface
des cookies, aucune opération sensible) — laissé tel quel, documenté.

### 1.3 Routes sans limite, et pourquoi (NON PROUVE / hors périmètre)

- `app/api/v1/billing/*` : **hors périmètre** (flux de paiement). `notification`
  est l'entrée des webhooks Wave/Orange Money, authentifiée par signature,
  jamais par session.
- `app/api/v1/jobs/traiter`, `app/api/v1/maintenance` : cron à secret partagé.
- `app/api/v1/site-content`, `app/api/v1/billing/catalogue-public` : lectures
  publiques par conception (contenu vitrine / catalogue prix).
- `app/api/v1/leads` : formulaire public, rattachement non authentifié, corps
  validé par zod ; aucune tentative de brute-force possible (pas de secret).
  Limite recommandée mais non ajoutée pour respecter le périmètre v1.
- `app/api/v1/ws` : annonce d'endpoint, aucune donnée.
- `app/api/v1/auth/2fa/enable` / `disable` : aucun code secret vérifié dans
  ces deux handlers ; pas de surface de brute-force ajoutée.
- `app/api/v1/auth/2fa/verify` : maintenant stricte (voir 1.2).
- Les lectures v1 `sites/keys*` et `monitoring/*` passent par la garde admin,
  donc par la limite modérée nouvelle.

Tests : `tests/rate-limit-admin.test.mjs` (comptage, blocage progressif,
clés compte/IP, expiration des fautes), `tests/rate-limit-routes.test.mjs`
(route sensible refusée après N tentatives, câblage strict et modéré).

## 2. SSRF et liste blanche d'hôtes (phase B)

### 2.1 Audit des requêtes sortantes construites depuis une entrée utilisateur

| Source d'URL                                                               | Protection                                                                                                                                                          | Statut                                               |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `sites.url` (sondes de joignabilité, veille, santé)                        | `lib/public-network.ts` + `lib/site-availability.ts` : résolution DNS unique, socket épinglé sur l'IP vérifiée, IPv4/IPv6 privée/réservée refusées, aucun 3xx suivi | PROUVE (existant)                                    |
| `sites.url` (probes `/api/health`)                                         | `lib/site-readiness-probe.ts` : idem                                                                                                                                | PROUVE (existant)                                    |
| `sites.url` (vérification suspension)                                      | `lib/site-public-verification.ts` : DNS épinglé IPv4 publique uniquement                                                                                            | PROUVE (existant, non modifié — chantier suspension) |
| Webhooks sortants (enregistrement + test + file de jobs)                   | `lib/webhooks/url.ts` : **HTTPS uniquement désormais**, identifiants interdits, port 443 uniquement, socket épinglé, **aucune redirection suivie**                  | PROUVE (renforcé)                                    |
| URLs d'API (GitHub, Vercel, Anthropic, Google, Resend, Wave, Orange Money) | hôtes en dur dans le code, jamais l'entrée utilisateur                                                                                                              | PROUVE                                               |
| `MGS_AGENCY_SHOWCASE_URL` (contenu par défaut vitrine)                     | env serveur, HTTPS obligatoire hors localhost                                                                                                                       | PROUVE (existant)                                    |
| Saisie `sites.url` dans la console (PATCH /api/admin)                      | passage au validateur commun, **HTTPS public uniquement** (avant : http accepté)                                                                                    | PROUVE (resserré)                                    |
| Téléchargement de preuves (payment-proofs)                                 | bucket privé Supabase Storage, aucune URL utilisateur                                                                                                               | PROUVE                                               |
| Logos / médias vitrine                                                     | fichiers uploadés avec contrôle de signature (magic bytes), aucun téléchargement serveur d'URL                                                                      | PROUVE                                               |

### 2.2 Créé : `lib/url-securite.ts` (validateur commun)

`validerUrlSortante(brute)` — synchrone, sans réseau : longueur ≤ 2048,
protocole `https:` strict, aucun identifiant, port absent ou 443, aucun
caractère de contrôle/espace, hôte ≠ local (`localhost`, `*.localhost`,
`*.local`, `*.internal`, `*.localdomain`), IPv4/IPv6 privée·réservée·
documentation·CGNAT·multicast refusées (y compris IPv4 mappées `::ffff:x`),
2000::/3 seule plage IPv6 acceptée. `validerRedirectionSecurisee(location,
base)` — une cible 3xx est re-validée par les mêmes règles, jamais suivie
aveuglement. La vérification DNS reste la seconde couche (`resoudreHotePublic`
dans `public-network.ts`) partagée par toutes les sondes.

Tests : `tests/url-securite.test.mjs` (22 hôtes refusés, 6 acceptés,
longueur, redirections, litteraux vs noms). `tests/webhooks-url.test.mjs` et
`tests/public-network.test.mjs` toujours verts.

**Arbitrage assumé** : le validateur est HTTPS-only. C'est plus strict que
l'existant (qui acceptait `http://`). Les webhooks `http://` existants en base
refuseront désormais à l'envoi et à la création — c'est exactement l'objectif
du cahier. Les boutiques en `http` devront passer en HTTPS (la console les
affichait déjà comme non joignables dans la plupart des cas).

## 3. Injection CSV et XSS (phase C)

### 3.1 CSV — extraction complétée

Avant : `lib/admin-csv.ts` neutralisait `= + - @` en tête (avec blancs de
tête), mais trois sérialiseurs parallèles n'en savaient rien.

| Fichier                                                                                                                                                                                                                                      | Avant                                                                           | Après                                                 | Statut                                    |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------- |
| `lib/admin-csv.ts`                                                                                                                                                                                                                           | neutralisation correcte, locale                                                 | exportée (`celluleCsv`), même règle pour blancs `\s*` | PROUVE (tests existants verts)            |
| `app/api/v1/analytics/export/route.ts`                                                                                                                                                                                                       | interpolation brute `${row.id},${row.type}…` sans échappement ni neutralisation | `serialiserLigneCsv` + BOM                            | PROUVE                                    |
| `lib/analytics/reports.ts` (`exporterRapportCSV`)                                                                                                                                                                                            | valeurs brutes non quotées ni neutralisées                                      | `serialiserLigneCsv` + BOM                            | PROUVE                                    |
| `lib/search/query.ts` (`exporter`)                                                                                                                                                                                                           | quotation maison sans neutralisation                                            | `celluleCsv` par cellule                              | PROUVE                                    |
| `components/admin/sante-plateforme.tsx`                                                                                                                                                                                                      | copie locale de la règle                                                        | helper unique `serialiserCsv`                         | PROUVE                                    |
| `components/admin-preuves-paiement.tsx`, `admin-activite-clients.tsx`, `admin-journal.tsx`, `panneau-commerce.tsx`, `panneau-demandes.tsx`, `admin-registre.tsx`, `tableau-sites.tsx`, `admin-billing.tsx`, `components/admin/export-csv.ts` | déjà via `serialiserCsv`/`exporterListeCsv`                                     | inchangés                                             | PROUVE (vérification fichier par fichier) |

Test dédié : `tests/csv-injection.test.mjs` (rapport avec clé `=1+1`,
recherche avec `=HYPERLINK(...)`, routes sans interpolation brute,
couverture `= + - @` et blancs de tête).

Format de `exporterRapportCSV` changé : cellules quotées, séparateur `;`,
BOM — cohérent avec le reste de la console et Excel francophone.

### 3.2 XSS — sorties HTML brutes

`grep dangerouslySetInnerHTML | innerHTML | outerHTML | insertAdjacentHTML |
document.write` : **une seule occurrence** dans le dépôt —
`app/layout.tsx:66`, script inline de thème (chaîne statique, nonce CSP
`proxy.ts`, aucune donnée utilisateur). Justifiée, conservée. Les autres
rendus passent par React (échappement par défaut).

`href={…}` avec URL dynamique : les affichages de liens externes passent par
`urlHttpExterne` (`lib/http-url.ts`, `http`/`https` uniquement, pas
d'identifiants) dans `fiche-site.tsx`, `tableau-sites.tsx`,
`sante-plateforme.tsx`, `admin-vitrine.tsx`. Les autres sont soit internes
(`fil-ariane`), soit des URLs d'API émises par GitHub/Vercel/Supabase avec
hôte vérifié côté serveur. `components/admin-preuves-paiement.tsx:220`
(`lienFichier`) — fichier non modifié (hors périmètre, flux de paiement) ;
l'URL y vient de `createSignedUrl` Supabase Storage (hôte Supabase), non de
l'utilisateur.

## 4. Autorisation et IDOR (phase D)

### 4.1 Matrice (vérification route par route, toutes)

78 routes admin `route.ts` : 74 passent par `requirePlatformPermission` /
`requirePlatformAdmin` / `exigerEspaceAdmin` (gardes avec permission
**explicite** du catalogue `PERMISSIONS_ADMINISTRATION` — 35 permissions
inventoriées) et 4 routes publiques documentées
(`connexion`, `session`, `deconnexion`, `security-phrase/verify-login`).
`scripts/verifier-gardes-admin.sh` étendu : échoue aussi si le câblage de
limitation disparaît des gardes. Aucun « permission any » ni niveau
`owner` implicite : `requirePlatformPermission` refuse toute permission hors
catalogue avec 403 (`lib/platform-admin-auth.ts:464`).

Niveaux `requirePlatformAdmin` : `administrator` exigé pour les clés API de
fournisseurs (`securite/cles-api*`), `read_only` pour l'écran de sécurité
(`securite/route.ts`) — lecture, justifié ; mutations sous
`securite/cles-api` exigent `administrator`.

Permissions par méthode, points sensibles déjà en place et confirmés :
PATCH/POST/DELETE `/api/admin` → permission par `kind` via
`permissionMutation` (sites.manage / clients.manage / support.manage /
agency.manage / billing.manage / announcements.manage) + code personnel ou
ré-authentification ; AI (`sites/[siteId]/ai`, `assistant`) →
`development.edit` (le droit d'édition de code vaut pour son agent) ;
lecture seule de santé → `sites.view` ; `domaines/verification` POST →
`vercel.view` (action idempotente de re-vérification Vercel, sans écriture
métier) — **NON PROUVE** qu'un `sites.manage` serait mieux ; arbitrage
assumé faute de preuve du besoin, consigné ici.

### 4.2 IDOR

- v1 avec `[id]` (`jobs`, `api-keys`, `webhooks`, `workflows`, `messages`,
  `devis`, `suivi`, `reponse`, `alerts`) : chaque requête porte
  `.eq("site_id", siteId)` / `.eq("tenant_id", ...)` — la clé du site
  délimite l'espace. Vérifié fichier par fichier.
- Agency (`agency/requests/[id]`, `devis/[id]`, `factures/[id]`, …) :
  `chargerDemandeAgent` filtre par la portée de l'agent
  (`filtrerDemandesSelonPortee`, nouveau module pur `lib/agency-portee.ts`) —
  un espace étranger rend le même 404 qu'un identifiant fabriqué.
- Admin : rôle plateforme = visibilité plateforme (modèle voulu) ; les
  administrateurs d'espace passent par `exigerEspaceAdmin` avec portée
  fermée ; écriture interdite hors portée.

### 4.3 Tests additionnels

`tests/admin-permissions-matrix.test.mjs` :

- chaque route admin porte une garde approuvée et toute permission écrite est
  dans le catalogue (aucune invention) ;
- les rôles faibles (`read_only`, `support`, `accounting`, `developer`) ne
  détiennent aucune permission de déploiement / secrets / registre /
  facturation selon le rôle attendu ;
- deux espaces distincts ne voient pas les demandes l'un de l'autre
  (`filtrerDemandesSelonPortee`, deux tenants, un tiers, un admin plateforme) ;
- la garde plateforme répond 403 (jamais 500 ni 200) quand le rôle ne suffit
  pas, avec `Droits insuffisants` ; même contrat côté agence.

`tests/rbac-permissions.test.mjs` (existant) toujours vert.

403 est un refus clair, pas un 500 : `permission inconnue` → 403,
`rôle insuffisant` → 403, `pas administrateur` → 403. 401 seulement quand la
session manque — le client sait quoi faire. Un 200 n'est jamais atteignable
sans permission : la garde rend avant toute lecture de données.

## 5. Journal des accès aux données personnelles (phase E)

Avant : `admin_audit_log` ne journalisait que les écritures (`journaliserAction`),
jamais les lectures — une extraction massive de l'annuaire membres, des
conversations ou des preuves de paiement passait en silence.

**Ajouté** : `journaliserAccesDonnees(supabase, acteur, { categorie, cible,
cibleId, perimetre })` (`lib/admin-journal.ts`) — même RPC masquée
(`journaliser_action`), action `acces_donnees_personnelles`. Contenu :
qui (acteur), quoi (catégorie + périmètre), quand (horodatage de la ligne),
quelle cible (table + id). **Aucun** contenu, adresse, message ou montant.
Exigence de moindre trace volontaire.

Routées en lecture :

- membres : `GET /api/admin/membres` (liste/recherche) et `GET
/api/admin/membres/export` (export CSV) — `tenant_memberships`,
  périmètres `liste` / `recherche` / `export` ;
- messages : `GET /api/admin/agency/demandes/[id]/messages` —
  `agency_request_messages`, périmètre `detail` ;
- factures : `GET /api/admin/agency/facturation/preuves` (liste) et `GET
/api/admin/agency/facturation/preuves/[id]` (octets du fichier) —
  `payment_proofs`, périmètres `liste` / `detail`.

Appel **avant** la lecture, pour tracer la tentative autant que la réussite ;
aucun échec de journalisation ne fait échouer la requête (même contrat que
`journaliserAction`).

NON PROUVE, assumé : les autres lectures de données personnelles
(v1 agency requests côté boutique — couvert par la session site ; fiches
demandes `/api/admin/agency/requests/[id]`, leads, tickets, demandes
d'espaces) ne sont pas journalisées. Volume et pertinence à arbitrer avec le
décideur ; la convention `journaliserAccesDonnees` est prête pour ces cas.

## 6. Fusion avec origin/master

Après le chantier, la branche a fusionné `origin/master` 0bc310d (PR #104).
Un seul conflit : `lib/admin-csv.ts`. Résolution « take-max » : conservation
de l'implémentation de master (documentation enrichie, `FORMULE_CSV`
`[\u0000-\u0020]*` couvrant espaces ET tabulations ET retours ET **l'octet de
contrôle**, plus `CONTROLE_EN_TETE` pour les cellules ouvrant sur un caractère
de contrôle), à laquelle a été ré-appliquée l'exportation de `celluleCsv`
nécessaire à `lib/search/query.ts` et aux tests. Aucune autre implémentation
doublonne : `estIpv4Privee`/`estIpv6Privee` (morts après le branchement du
validateur commun) ont été supprimés ; le contrat d'isolation inter-espaces
vit dans `lib/agency-portee.ts`, testé directement.

Vérifications après merge : `tsc` propre, `eslint` propre, 812/812 tests
(skip `contrat-partage` préexistant), `verifier-gardes-admin.sh` OK (78
routes), `migrations:verifier` OK (127 migrations, 202611160009), les 6
fichiers à reprendre en take-max (`app/api/health/route.ts`,
`tests/admin-rate-limit.test.mjs`, `tests/admin-securite-keys.test.mjs`,
`tests/admin-invitation-scope.test.mjs`, `tests/admin-activite-agregat-route.test.mjs`,
`tests/admin-vitrine-routes.test.mjs`) sont identiques à `origin/master`
(`git diff origin/master` vide sur ces fichiers).

## 7. Vérifications (sorties de commandes, 2026-11-16)

- `npx tsc --noEmit` → **propre** (aucune sortie).
- `npm run lint` → **propre** (aucune sortie, eslint 9).
- `node --experimental-strip-types --test tests/*.test.mjs "services/*.test.mjs" "services/site-runner/*.test.mjs"` → **812 pass, 0 fail** (813 tests au total, 1 skip préexistant `contrat-partage`), après merge avec `origin/master`. Avant merge : 615 pass / 0 fail.
- `sh scripts/verifier-gardes-admin.sh` → **OK : aucune route admin sans garde approuvée detectée** (78 routes + câblage limitation).
- `npm run migrations:verifier` → **OK** (127 migrations, jusqu'à 202611160009).
- `npm run build` → **BLOQUE** — Turbopack ne résout pas `node_modules/next/package.json` depuis le worktree (node_modules est un lien symbolique vers le dépôt principal, hors racine du worktree ; « files outside of the workspace root are not compiled »). Cause environnementale, indépendante du code de la PR : le pipeline atteint « Creating an optimized production build » puis échoue sur la résolution des dépendances. La correction est hors du périmètre (node_modules ne doit pas être modifié). `tsc` + `eslint` + 812 tests restent la preuve de compilation/qualité ici.

## 8. Limites de ce chantier

- **BLOQUE** : `npm run build` (voir §6).
- **NON PROUVE** : exactitude du comptage de débit en déploiement multi-instances
  (mémoire locale assumée, voir §1.2) — à observer sur Vercel ; seules les
  limites en base sont exactes.
- **NON PROUVE** : journalisation des lectures agency côté décideur
  (arbitrage volume) — voir §5.
- **NON PROUVE** : comportement d'envoi des webhooks `http://` préexistants
  en base après le passage HTTPS-only (rupture assumée, visible immédiatement
  dans les journaux d'envoi).
- **NON PROUVE** : `domaines/[domaine]/verification` (POST) sous
  `vercel.view` — action idempotente, jugée lecture-action, à ré-auditer si
  elle gagne une écriture métier.
- Aucun flux de paiement, aucune suspension, aucune connexion/2FA/code
  personnel n'a été refondu : `sites/archive`, `lib/vercel-suspension.ts`,
  toute la facturation (Wave/Orange Money, preuves) n'ont reçu que des
  ajouts de journalisation en lecture (preuves) sans changement de logique.
- Aucune migration, aucun `.env`, aucune fusion, aucun push sur `master`.

## 9. Fichiers clés

- `lib/rate-limit-admin.ts` (nouveau) — compteur mémoire, profils, blocage progressif.
- `lib/rate-limit-admin-http.ts` (nouveau) — pont 429/Retry-After.
- `lib/platform-admin-auth.ts:455` — limite modérée branchée sur la porte unique.
- `lib/agency-requests.ts` — limite modérée (agence) + filtre de portée extrait.
- `lib/agency-portee.ts` (nouveau) — isolation inter-espaces, testée.
- `lib/url-securite.ts` (nouveau) — validateur d'hôtes, HTTPS-only, redirections.
- `lib/webhooks/url.ts` — validateur branché, HTTPS-only.
- `lib/admin-csv.ts` — neutraliseur exporté, blancs de tête généraux.
- `lib/admin-journal.ts` — `journaliserAccesDonnees` (qui/quoi/quand/cible).
- `tests/rate-limit-admin.test.mjs`, `tests/rate-limit-routes.test.mjs`,
  `tests/url-securite.test.mjs`, `tests/csv-injection.test.mjs`,
  `tests/admin-permissions-matrix.test.mjs` (nouveaux).
