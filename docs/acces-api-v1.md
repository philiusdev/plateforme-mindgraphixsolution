# Accès à l'API v1

Mode d'emploi des routes `/api/v1/*` : en-têtes requis, authentification des
sites, et gestion des clés API `mgs_api_…` introduites par la migration
`202611160003_api_keys.sql`.

## 1. En-têtes requis par l'API v1 (état actuel)

Toutes les routes `/api/v1/*` (hors exceptions documentées dans les routes)
s'authentifient avec les **identifiants techniques du site** — pas avec la
clé `mgs_api_…` :

| En-tête | Valeur |
|---|---|
| `x-site-key` | l'identifiant public du site (`site_credentials.key_id`, format `mgs_…`) |
| `Authorization` | `Bearer <secret technique>` (empreinte SHA-256 vérifiée en base) |

Exemple :

```bash
curl -X POST https://<plateforme>/api/v1/sites/keys/rotate \
  -H "x-site-key: mgs_exemple_cle_publique" \
  -H "Authorization: Bearer <secret technique du site>" \
  -H "Content-Type: application/json" \
  -d '{"label": "Intégration ERP"}'
```

HTTPS est obligatoire hors `localhost` ; chaque route exige en plus une
limite de débit (60 requêtes par minute par site), vérifiée en base par
`api_requete_admise`. La paire `x-site-key` / `Bearer` est celle de la
**création du site** : la renouveler se fait depuis la console MGS, pas ici.

## 2. Les clés API `mgs_api_…`

Les clés API sont le second étage d'identification, pensé pour les
intégrations tierces : transmissibles à un ERP, renouvelables sans toucher
aux identifiants techniques, listables et révocables depuis la console.

- **Format** : `mgs_api_` suivi de 43 caractères base64url (32 octets
  aléatoires).
- **Une seule clé active par site.** L'unicité est garantie en base par un
  index unique partiel (`api_keys_une_active_par_site`), pas par le code.
- **La base ne stocke jamais le secret** : uniquement son empreinte
  SHA-256 hexadécimale (`key_hash`). La comparaison se fait en temps constant
  (`lib/api-keys.ts`). Aucun chiffrement AES n'est appliqué au secret — il n'y
  a rien à déchiffrer.
- `key_id_encrypted` porte le **préfixe public** (les 16 premiers
  caractères, p. ex. `mgs_api_a1B2c3D4`) : il sert à reconnaître la clé dans la
  console et au support, sans y loger quoi que ce soit de sensible.
- **La clé en clair n'est affichée qu'une seule fois**, dans la réponse de
  `POST /api/v1/sites/keys/rotate`. Elle n'est ni journalisée, ni stockée, ni
  récupérable après coup : seule l'empreinte persiste.
- **Dernier usage** : la colonne `last_used_at` est renseignée lors des
  appels authentifiés avec la clé. Voir « État honnête » ci-dessous pour ce
  qui alimente cette colonne aujourd'hui.
- **Révocation** : la ligne est conservée pour l'audit (`active = false`,
  `revoked_at` renseigné). La clé révoquée cesse immédiatement d'être
  utilisable.

### État honnête au 2026-11-16

Aucune route `/api/v1/*` n'accepte encore `Authorization: Bearer mgs_api_…` :
l'authentification des sites reste celle des identifiants techniques
(section 1). Les clés `mgs_api_…` sont créées, tournées, listées et révoquées
par les routes ci-dessous, et vérifiables par `lib/api-keys.ts`
(`verifierCleApi()`), mais rien ne les branche encore dans `authenticateSite()`.
`last_used_at` est renseigné par `marquerCleApiUtilisee()`, fonction
implémentée et testée mais **pas encore appelée par les routes** : elle le
sera avec le branchement. Ce document sera mis à jour à ce moment-là.

## 3. Gérer les clés

### POST `/api/v1/sites/keys/rotate` — tourner la clé (le site lui-même)

Authentification : `authenticateSite()` — donc `x-site-key` + `Bearer
<secret technique>` (section 1), pas la clé `mgs_api_…`. Une clé API est la
propriété du site : seul le site peut tourner la sienne.

Corps JSON optionnel : `{ "label": "…" }` (1 à 120 caractères).

Réponse `200` :

```json
{
  "ok": true,
  "key": "mgs_api_<43 caractères — affichés une seule fois>",
  "keyId": "clef-… (uuid)",
  "prefixe": "mgs_api_a1B2c3D4",
  "label": "Intégration ERP",
  "createdAt": "2026-11-16T…"
}
```

La rotation est **atomique** : l'ancienne clé active est révoquée et la
nouvelle insérée **dans la même transaction** (fonction SQL
`rotater_cle_api_site`, migration `202611160003`). Il n'existe jamais d'état
intermédiaire avec deux clés actives ou zéro clé. Conservez la nouvelle clé
immédiatement — si vous la perdez, refaites une rotation.

Erreurs : `400` corps invalide · `401` identifiants du site invalides ·
`402` facture échue (accès suspendu) · `403` site désactivé / espace
suspendu · `404` site introuvable · `429` limite de requêtes · `503`
rotation impossible (réessayez).

### GET `/api/v1/sites/keys` — lister les clés (console)

Authentification : session administrateur MGS (cookie, ou `Authorization:
Bearer <jeton admin>`). Permission exigée : **`billing.view` ou
`sites.view`**.

Réponse `200` : `{ "cles": [ … ] }`, liste plate, tous espaces confondus,
clés actives **et** révoquées, de la plus récente à la plus ancienne.
Par clé : `id`, `siteId`, `tenantId`, `siteName`, `label`, `prefixe`,
`active`, `createdAt`, `revokedAt`, `lastUsedAt`. **Le hash n'est jamais
renvoyé.** La console n'affiche ni pagination ni filtre serveur : la liste
reste petite (une active par site + l'historique révoqué).

Erreurs : `401` non connecté / session inactive · `403` permission
insuffisante · `503` lecture impossible.

### DELETE `/api/v1/sites/keys/[id]` — révoquer une clé (console)

Authentification : session administrateur MGS. Permission exigée :
**`billing.view` ou `sites.manage`**. Comme toute mutation de la console,
la requête exige un en-tête `Origin` de même hôte (protection CSRF).

La ligne est conservée (audit) : `active = false`, `revoked_at` renseigné.
La révocation est **idempotente** : une clé déjà révoquée répond `200` avec
`dejaRevoquee: true`, sans réécrire `revoked_at`. Identifiant invalide :
`400` ; clé inconnue : `404`. La révocation est journalisée dans le journal
d'audit (`admin_audit_log`, action `cle_api_revoquee` /
`cle_api_deja_revoquee`) ; un échec de journalisation n'annule pas la
révocation.

Erreurs : `401` · `403` · `400` · `404` · `503`.

## 4. Cycle de vie d'une clé

```
rotation (POST …/keys/rotate) ──► active ──► rotation ──► révoquée (audit)
                                   │
                                   └──► DELETE /api/v1/sites/keys/[id] ──► révoquée (audit)
```

- À chaque rotation, l'ancienne clé passe `active = false` avec `revoked_at`.
- Une clé révoquée n'est jamais « supprimée » de la base : l'historique
  reste lisible dans `GET /api/v1/sites/keys`.
- `last_used_at` reflète le dernier appel authentifié avec la clé ; `NULL`
  tant qu'elle n'a jamais servi.

## 5. Sécurité — ce que le système garantit

- Aucune clé en clair en base (SHA-256 uniquement, comparaison temps
  constant).
- Une seule clé active par site, forcée par la base.
- Rotation indivisible : pas d'état « ni ancienne ni nouvelle clé ».
- RLS activée sur `api_keys`, aucun droit pour `anon` / `authenticated` ;
  seule la clé `service_role` lit et écrit.
- Les réponses de gestion de clés portent `Cache-Control: no-store, private`.
- Les listes n'exposent jamais `key_hash`.

## 6. Limites assumées

- Une clé par site. Plusieurs clés actives par site (par intégration)
  viendraient avec un changement d'invariants (suppression de l'index unique
  partiel) : hors périmètre actuel.
- Le branchement de `mgs_api_…` sur `authenticateSite()` (section 2) est un
  chantier distinct ; ce document sera mis à jour au moment du branchement.
- L'ancien module `lib/api-keys/manager.ts` (fail-closed, jamais branché sur
  une table) est laissé tel quel ; `lib/api-keys.ts` est l'implémentation de
  référence pour les routes livrées ici.
