# Accès à l'API v1

Mode d'emploi des routes `/api/v1/*` : en-têtes requis, authentification des
sites, et gestion des clés API `mgs_api_…` (migrations `202611160003`,
`202611160004` et `202611160007`).

## 1. Les deux portes d'entrée des routes v1

Depuis le 2026-11-16, **toutes** les routes `/api/v1/*` s'authentifient **au
choix** de deux façons :

| Voie                                 | En-têtes                                                         | Vérification                                                                    |
| ------------------------------------ | ---------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| (a) Legacy — identifiants techniques | `x-site-key: mgs_…` + `Authorization: Bearer <secret technique>` | SHA-256 en base (`site_credentials.secret_hash`), comparaison en temps constant |
| (b) Clé API produit                  | `x-api-key: mgs_api_…`                                           | SHA-256 en base (`api_keys.key_hash`), comparaison en temps constant            |

Les deux chemins mènent **exactement aux mêmes contrôles**, dans le même
ordre, avec le même code (`resoudreSiteAdmis` dans `lib/site-auth.ts`) :

1. `select` sur `sites` (clé primaire) — résolution de l'espace ;
2. site archivé → `403 Site désactivé` ; espace suspendu → `403` ; accès
   facturation bloqué → `402` (sauf `v1/billing/*`, `autoriserFacturation`) ;
3. limite de débit **par site** en base (`api_requete_admise`, 60 requêtes par
   minute) — `429` au-delà ;
4. note de présence (`noter_presence_site`) ;
5. le couple `siteId` / `tenantId` rendu aux routes — **le scoping des routes
   est identique pour les deux chemins**.

Différences propres à la voie (b), en plus :

- lecture de `api_keys` par `key_hash` (la forme de la clé est vérifiée
  avant la requête) ;
- l'ancienne clé **remplacée** reste acceptée pendant la grâce (voir §3) ;
- `marquerCleApiUtilisee()` note `last_used_at` et incrémente le compteur
  d'appels — aucun identifiant de requête (ni user-agent, ni IP, ni URL) n'est
  persisté ;
- chaque refus de clé est journalisé dans `admin_audit_log`
  (`cle_api_refusee`, cible `api_keys`, acteur `api_key`) avec uniquement le
  **motif** (`format_invalide` | `cle_introuvable` | `cle_revoquee` |
  `grace_expiree` | `cle_inactive`) et l'endpoint. **Jamais** la clé, son
  préfixe ou son empreinte.

Si les deux méthodes sont présentées, la voie (b) prime — documenté ici,
choix assumé : la clé produit est la plus récente et la plus restrictive.

Tous les refus de la voie (b) répondent `401 { "error": "Non autorisé" }`,
**indistinguable** d'une clé inconnue (aucun détail ne fuit).

HTTPS est obligatoire hors `localhost`, comme avant.

### Voie (a) inchangée

Le chemin `x-site-key` + `Bearer` est **intégralement préservé** : mêmes
messages, même ordre, même comparaison, mêmes alternatives
`MGS_SITE_SECRET_ALTERNATES`, même code de réponse pour les échecs. Aucune
route facturation n'a été touchée.

## 2. Les clés API `mgs_api_…`

- **Format** : `mgs_api_` suivi de 43 caractères base64url (32 octets
  aléatoires).
- **Une seule clé active par site**, garantie en base par l'index unique
  partiel `api_keys_une_active_par_site` — pas par le code.
- **La base ne stocke jamais le secret** : uniquement son empreinte SHA-256
  hexadécimale (`key_hash`), comparée en temps constant. AES n'est
  volontairement pas appliqué — il n'y a rien à déchiffrer.
- **Le site et l'espace viennent de la ligne `api_keys`, jamais de la
  requête.** Une clé du site A ne peut authentifier que le site A ; un
  paramètre `?site_id=B`, un en-tête ou un chemin détournés n'y changent
  rien. Toutes les routes `/api/v1/api-keys/*` filtrent par le `site_id`
  porté par l'authentification — une clé d'un autre espace y est
  indistinguable d'une clé inconnue (`404`).
- `key_id_encrypted` porte le **préfixe public** (16 premiers caractères,
  p. ex. `mgs_api_a1B2c3D4`) : reconnaissance dans la console et au support,
  sans rien de sensible.
- **La clé en clair n'est affichée qu'une seule fois** (réponse de création /
  rotation). Plus aucune route ne la re-renvoie ensuite.
- **Dernier usage** : `marquerCleApiUtilisee()` pose `last_used_at` et
  incrémente `last_usage_request_count` en un seul UPDATE atomique
  (`noter_usage_cle_api`, migration `202611160007`). Note sur les noms : le
  compteur s'appelle **`last_usage_request_count`** en base (migration
  `202611160004`) — c'est le compteur désigné « last_request_count » dans
  certains libellés ; il n'en existe pas deux.

## 3. Rotation avec grâce — états d'une clé

```
        POST …/keys/rotate
active ────────────────────► active (nouvelle clé)
   │                            │
   │                       active ──► rotation ──► remplacée (grâce) ──► refusée
   ▼                                                     ▲
 remplacée (grâce) ──► grâce écoulée ──► refusée    (grace_until dépassé)
   │
   └─► DELETE …/keys/[id] ou bouton Révoquer (console) ──► révoquée (audit)
```

- À la rotation (`rotater_cle_api_site`), l'ancienne clé active passe
  `active = false`, `replaced_at = now()`, `grace_until = now() + p_grace` —
  **dans la même transaction** que l'insertion de la nouvelle. Il n'existe
  jamais d'état « ni ancienne ni nouvelle clé » ni deux clés actives.
- **Grâce courte, configurable** : `MGS_API_KEY_ROTATION_GRACE_HEURES`
  (défaut **24 h**, bornée à 720 h = 30 jours ; une valeur illisible retombe
  sur 24 h, jamais sur une grâce infinie). La même borne est appliquée en
  base (`p_grace ∈ [0, 30 jours]`).
- En grâce, l'ancienne clé **est acceptée** (elle se compte dans le compteur
  d'usage) ; après `grace_until`, elle est **refusée comme une clé
  révoquée** — `grace_expiree` dans le journal.
- **Révoquer une clé pendant sa grâce la refuse immédiatement** : `revoked_at`
  prime sur la grâce.
- États réels, tels que calculés par `lib/api-keys.ts`
  (`statutCleApi`, `evaluerCleApiUtilisable`) :
  **active** (`active = true`) · **remplacée** (`replaced_at` renseigné) ·
  **révoquée** (`revoked_at` renseigné, prioritaire) · **jamais utilisée**
  (`last_used_at` nul — un badge, pas un quatrième état en base).
- **Révocation idempotente** : l'appeler deux fois renvoie `200` avec
  `dejaRevoquee: true`, sans réécrire `revoked_at`, sans 500.
- Une clé révoquée n'est jamais « supprimée » : l'historique reste lisible
  dans les listes (console et v1).

## 4. Gérer les clés

### POST `/api/v1/api-keys` — créer / renouveler la clé du site

Authentification : `authenticateSite()` (voies a ou b). Le corps est
optionnel : `{ "label": "ERP" }` (1–120 caractères).

Un site a **une seule clé active** : « créer » revient à **tourner**. La
réponse `200` porte le jeton **une seule fois** (`key`, plus `keyId`,
`prefixe`, `graceAncienneCleJusquA` — l'ancienne clé reste utilisable jusque
là). La réponse `POST /api/v1/sites/keys/rotate` (voie a initialement
prévue pour le site lui-même) est inchangée dans son contrat, avec la grâce
désormais appliquée.

### GET `/api/v1/api-keys` — lister les clés **du site authentifié**

`{ "cles": [ … ] }` — `id`, `label`, `prefixe`, `active`, `statut`
(`active|remplacee|revoquee`), `createdAt`, `revokedAt`, `replacedAt`,
`graceUntil`, `lastUsedAt`, `compteurUtilisation`. Jamais le hash, jamais le
jeton, jamais les clés des autres espaces.

### GET / PATCH / DELETE `/api/v1/api-keys/[id]` — détail, renommage, révocation

- `GET` : détail d'une clé **du site** (scoping `site_id = auth.siteId`,
  sinon `404`). Sans aucun secret.
- `PATCH` : `{ "label": … }` uniquement — seule colonne modifiable,
  aucune valeur de clé acceptée.
- `DELETE` : `{ confirmer: true }` exigé ; scoping `site_id` avant tout
  effet ; idempotente (`dejaRevoquee`).

### POST `/api/v1/sites/keys/rotate` — tourner la clé (le site lui-même)

Réservée au site lui-même (contenu du corps : `{ "label" }` facultatif) ;
inchangée dans son contrat, sauf l'application de la grâce et la présence de
`graceAncienneCleJusquA` dans la réponse. Accepte les deux portes (a) et (b)
comme toutes les routes v1.

### GET `/api/v1/sites/keys` — toutes les clés (console administrateur)

Inchangé — permission `billing.view` ou `sites.view` ; la liste expose
désormais aussi `statut`, `replacedAt`, `graceUntil`.

### DELETE `/api/v1/sites/keys/[id]` — révoquer (console)

Inchangé — permission `billing.view` ou `sites.manage` ; idempotente ;
journalisée (`cle_api_revoquee` / `cle_api_deja_revoquee`).

### Administrateur console (centre de sécurité)

- `GET /api/admin/securite/cles-api` — liste complète, réservée owner /
  administrateur (`requirePlatformAdmin`) : états réels, compteur d'usage,
  anciennete, indicateur **`alerteInactivite`** (clé active sans usage depuis
  **30 jours** — `clesSansUsage30Jours` au niveau de la réponse), et les
  mêmes garanties de non-exposition (pas de hash, GET non journalisé).
- `DELETE /api/admin/securite/cles-api/[id]` — **Révoquer** depuis l'écran,
  réservé owner / administrateur, corps `{ confirmer: true }` ; idempotente ;
  journalisée.
- `POST /api/admin/securite/cles-api/rotating-wanted` — rotation avec double
  confirmation (case + nom du site) ; l'ancienne clé est remplacée (grâce),
  pas révoquée immédiatement.
- Écran **Sécurité → Clés API** (`components/admin-securite-keys.tsx`) :
  états réels (Active / Remplacée / Révoquée + badge « Jamais utilisée » et
  compteur d'appels), actions **Rotationner** et **Révoquer** (une action à la
  fois, confirmées), bandeau si des clés actives n'ont pas servi depuis 30
  jours — **indicateur seulement, jamais de suppression automatique** ;
  message explicite quand aucune clé n'est configurée.

### POST `/api/v1/admin/keys/rotate` — réaffectée

Historiquement fail-closed (503 systématique) et dangereuse (keyId arbitraire
deputoisée). Désormais : tourne la clé **du site authentifié**, quel que
soit le `keyId` éventuellement fourni (ignoré). Plus aucune route v1
n'accepte de keyId arbitraire.

Erreurs courantes (voie b) : `401` clé absente/inconnue/révoquée/hors grâce
· `402` facture échue · `403` site désactivé / espace suspendu · `429`
limite de requêtes · `503` service indisponible.

## 5. Sécurité — ce que le système garantit

- Aucune clé en clair en base (SHA-256, comparaison temps constant).
- Une seule clé active par site, forcée par la base.
- Rotation indivisible, grâce bornée (0–30 jours), nouvelle clé rendue une
  seule fois.
- Révocation idempotente, révocation pendant la grâce immédiate.
- RLS activée sur `api_keys`, aucun droit pour `anon` / `authenticated` ;
  seule `service_role` lit et écrit.
- Les refus de la voie (b) sont journalisés sans secret ; les lectures GET ne
  le sont pas ; un échec de journalisation n'annule jamais une écriture
  métier.
- Les réponses portent `Cache-Control: no-store, private`.

## 6. Limites assumées

- Une clé active par site : plusieurs clés par site viendraient avec un
  changement d'invariants (index unique partiel) — hors périmètre.
- La grâce ne rattrape pas un appel déjà parti en erreur : elle élargit la
  fenêtre d'acceptation, elle ne rend pas le client déterministe.
- `lib/api-keys/manager.ts` et `lib/key-rotation/*` sont laissés tels quels
  (non importés par les routes livrées ici ; le premier est fail-closed, le
  second désormais mort) : une itération dédiée les supprimera.
  `middleware/api-key-auth.ts` reste dans le même état : fail-closed, jamais
  branché nulle part (aucun appelant dans le dépôt) ; l'authentification
  `mgs_api_…` passe exclusivement par `authenticateSite()` et l'en-tête
  `x-api-key`.
- `AGENTS.md` décrit la voie legacy : c'est volontaire, le contrat partagé
  reste ici ; la documentation globale n'a pas été modifiée.
- La migration `202611160007_api_keys_rotation_grace.sql` est **écrite mais
  non appliquée** (aucune migration n'est appliquée sur cette branche) ; le
  code fonctionne aussi sans elle, mais la grâce et `noter_usage_cle_api`
  n'existeront qu'une fois la migration passée en base — sinon les notes
  d'usage échouent silencieusement (`{ ok: false }`) et la rotation échoue
  (`503`).
- Le compteur en base s'appelle `last_usage_request_count` (pas
  `last_request_count`).
- `.env.example` n'a pas été annoté pour `MGS_API_KEY_ROTATION_GRACE_HEURES`
  (hors périmètre) : variable lue côté serveur uniquement, defaut 24 h.

## 7. État de preuve — 2026-11-16

Légende : **PROUVÉ** = vérifié par exécution (tests, commandes listées) ·
**NON PROUVÉ** = écrit et cohérent, pas démontré ici · **BLOQUÉ** = ne peut
pas l'être dans ce cadre.

| Exigence                                                          | État                                                 | Preuve / détail                                                                                                                                                                                                                       |
| ----------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Voies (a) et (b) acceptées, mêmes contrôles                       | **PROUVÉ**                                           | `lib/site-auth.ts` (`resoudreSiteAdmis` partagé) ; tests `authentifierRequete` — mêmes 429 (limite), mêmes 403 (espace suspendu), mêmes 200/401 sur les deux voies                                                                    |
| Espace résolu depuis la clé en base uniquement                    | **PROUVÉ**                                           | `x-api-key` → `api_keys` (`key_hash`) → `site_id`/`tenant_id` ; jamais lu depuis la requête ; test « identité vient de la clé » (en-têtes/paramètres mensongers ignorés)                                                              |
| Scoping site A / site B                                           | **PROUVÉ** (tests factices)                          | Clé A acceptée pour A, jamais B ; `listerClesSite` ne renvoie rien de B ; routes v1 filtrent `.eq("site_id", …)` — vérification par clients factices, **pas** par une base réelle (NON PROUVÉ en intégration)                         |
| Refus 401 sans fuite + journalisation                             | **PROUVÉ** (tests factices)                          | 401 identique pour inconnue/révoquée ; `cle_api_refusee` journalisée avec motif seul ; assertions : ni clé, ni préfixe, ni empreinte dans le journal                                                                                  |
| Compteur d'usage réel, sans user-agent                            | **PROUVÉ** (tests factices)                          | `marquerCleApiUtilisee` → `noter_usage_cle_api` (un UPDATE atomique) ; aucune donnée de requête persistée ; lecture via `listerClesApi`                                                                                               |
| Grace de rotation (défaut 24 h, configurable, bornée)             | **PROUVÉ** (tests factices + SQL écrit)              | `rotaterCleApi(graceHeures)` ; `evaluerCleApiUtilisable` — grâce en cours acceptée, délai écoulé refusée (`grace_expiree`) ; `MGS_API_KEY_ROTATION_GRACE_HEURES` bornée [0, 720] ; migration `202611160007` **écrite, non appliquée** |
| Nouvelle clé rendue une seule fois                                | **PROUVÉ**                                           | Seules les réponses de création la portent (`POST /api/v1/api-keys`, `/api/v1/sites/keys/rotate`, `/api/v1/admin/keys/rotate`) ; la console ne l'affiche nulle part ; test fuzz « apparaître une fois »                               |
| Fuzz : aucun secret dans les réponses JSON                        | **PROUVÉ** (tests factices)                          | 5 clés générées ; listes admin/site, révocation : ni jeton ni empreinte ; la rotation ne contient la clé qu'une fois                                                                                                                  |
| Révocation idempotente                                            | **PROUVÉ**                                           | Deux révocations → `200 dejaRevoquee` (lib + route admin) ; pas de 500                                                                                                                                                                |
| Écran admin : états réels, Révoquer, Rotation, compteur, 30 jours | **PROUVÉ** (statique) / **NON PROUVÉ** (E2E)         | Composant livré + route `DELETE /api/admin/securite/cles-api/[id]` livrée ; tests source (états, badge « Jamais utilisée », bandeau 30 j, aucune valeur de secret rendue) ; **aucune vérification en navigateur**                     |
| Alerte 30 jours, pas de suppression auto                          | **PROUVÉ** (tests factices)                          | `evaluerInactiviteCleApi` (seuil 30 j, sans fausse alerte) ; la console n'affiche que des badges/bandeaux                                                                                                                             |
| Connexion, code confidentiel, `site_credentials`, 2FA, suspension | **PROUVÉ** (non régression)                          | Chemin legacy strictement préservé (mêmes messages, même ordre) ; suite de tests du dépôt ; aucune route facturation touchée                                                                                                          |
| Migration `202611160007`                                          | **PROUVÉ** (écriture) / **NON PROUVÉ** (application) | Fichier idempotent écrit et relu ; `npm run migrations:verifier` à jour (constante `202611160007`) ; **jamais exécuté**                                                                                                               |
| Déploiement / production                                          | **BLOQUÉ**                                           | Aucune migration appliquée sur la branche ; activation réelle exige l'application de la migration par l'équipe d'exploitation                                                                                                         |

Ce qui n'est **pas** fait volontairement : refonte du dépôt legacy
`lib/key-rotation/*` (mort, hors périmètre), suppression de
`lib/api-keys/manager.ts`, modification d'`AGENTS.md` / `.env.example` /
documentation globale.
