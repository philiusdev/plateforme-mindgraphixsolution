# Double authentification (2FA) des administrateurs — TOTP

> **État : enrôlement livré, exigence à la connexion livrée.** Tout compte avec une 2FA vérifiée doit saisir son code à la connexion ; les comptes sans 2FA passent comme avant. Par défaut, la politique affichée est `optional` (voir §4).

Modèle Google Authenticator / Authy : secret TOTP (RFC 6238, SHA-1, 6 chiffres, période de 30 secondes) propre à **chaque** administrateur de la plateforme (propriétaire et autres administrateurs MGS).

---

## 1. En un coup d’œil

| Élément | Détail |
| --- | --- |
| Qui s’enrôle ? | Chaque administrateur, pour son propre compte (self-service) |
| Où ? | Console d’administration → *Accès API* → panneau **Double authentification (2FA)** |
| Application | Google Authenticator, Authy, ou toute application compatible TOTP |
| Clé de chiffrement | `MGS_COMPTES_FOURNISSEURS_CLE` (partagée avec les comptes fournisseurs) |
| Stockage | Table `admin_authenticators` (migration `202611090001`), secret en AES-256-GCM, colonnes hexadécimales |
| Obligatoire à la connexion ? | Oui, **uniquement si la 2FA du compte est vérifiée** (`admin_authenticators.verified`). Sans enrôlement, pass-through — même à `TOTP_ADMIN_POLICY=required` (voir §4) |
| Désactivation | Propriétaire (n’importe qui, y compris lui-même) ou un **autre** administrateur (jamais soi-même, jamais celle du propriétaire) |

## 2. Prérequis

1. **Migration appliquée** : `supabase/migrations/202611090001_configurer_authentificateurs_admin.sql` crée `admin_authenticators`. Si elle n’est pas appliquée, l’API répond `503 SCHEMA_TOTP_INCOMPLET` et l’écran le dit.
2. **Clé de chiffrement serveur** : `MGS_COMPTES_FOURNISSEURS_CLE` (32 octets en hexadécimal sur 64 caractères, ou 32 octets en base64). Sans elle, le bouton « Activer la double authentification » reste **désactivé** et un message explicite l’indique — jamais un faux succès.
3. **Application TOTP** installée sur le téléphone ou l’ordinateur de l’administrateur.

## 3. Phase 1 — Enrôlement (ce que cette livraison fait réellement)

1. Console `Accès API` → panneau **Double authentification (2FA)** → interrupteur **« Activer la 2FA »**.
2. Le serveur génère un secret aléatoire (20 octets, Base32). Il est renvoyé **une seule fois** pour l’affichage :
   - **lien `otpauth://`** (copier / coller, ou l’ouvrir sur mobile dans l’application d’authentification) ;
   - **clé d’installation** en groupes de 4 (saisie manuelle : Google Authenticator → « Ajouter un compte » → « Saisir la clé de configuration » ; Authy → « + » → « Ajouter un compte manuellement »).
   - Aucun QR code ne transite par un service tiers : le lien ne quitte pas votre écran.
3. Cochez la confirmation explicite (« J’ai testé un code… »), saisissez le code à 6 chiffres affiché par l’application, puis **Vérifier et activer**.
4. Le serveur vérifie le code (fenêtre ± 1 période, ± 30 s de dérive d’horloge). Si le code est correct :
   - le secret est chiffré côté serveur (AES-256-GCM) et enregistré dans `admin_authenticators` avec `verified = true` ;
   - l’action `totp_active` est journalisée dans `admin_audit_log` (acteur = email de session) ;
   - la réponse **ne renvoie pas** le secret ; l’enrôlement est clos.
5. Le secret n’est plus jamais affiché par la console. L’écran affiche « 2FA activée ».

> **Échec de vérification** : le code est rejeté (`totp_verification_echouee` journalisé), rien n’est enregistré. Vérifiez l’heure de l’appareil (le TOTP dépend d’une horloge correcte), puis réessayez ou annulez et relancez l’enrôlement.

> **Enrôlement unique** : tant qu’une 2FA est active, tout nouvel enrôlement est refusé (`409 TOTP_DEJA_ACTIVE`). Il faut d’abord la désactiver (voir §6).

## 4. Phase 2 — Exigence à la connexion (livrée)

Le login **exige le second facteur** pour tout compte dont la ligne `admin_authenticators.verified = true`, quelle que soit `TOTP_ADMIN_POLICY` :

1. `/api/admin/session` (échange du lien magique) accepte en option `totp_code`. Si un code est soumis, il est vérifié contre le secret stocké ; faux code → `403 TOTP_CODE_INCORRECT` et le lien est consommé. Sans code, la réponse annonce `{ requires_totp: true, pending_totp: <email> }` en plus de `security_phrase_required` — informatif, cette route ne pose pas le cookie d’activité de toute façon.
2. `/api/admin/security-phrase/verify-login` reste la porte d’activation : une fois le code personnel validé, un compte avec 2FA reçoit `{ requires_totp: true, pending_totp: <email> }` (200) **sans** que le cookie d’activité soit posé — la session est « en attente de 2FA ». L’appel suivant doit renvoyer le code personnel **et** `totp_code` : code correct → cookie posé et connexion ouverte (`totp_verification_login_succes` journalisé) ; faux code → `403 TOTP_CODE_INCORRECT` (`totp_verification_login_echec` journalisé).
3. Un compte **sans 2FA vérifiée** traverse exactement le flux d’avant (pass-through), y compris si `TOTP_ADMIN_POLICY=required` :
   > **Échappatoire documentée** — `required` n’oblige personne à s’armer : poser la variable ne force jamais un facteur que le compte ne possède pas. Enrôlement d’abord, exigence ensuite, jamais l’inverse. Un déploiement dont la migration `202611090001` n’est pas appliquée (`admin_authenticators` absente, `42P01`/`PGRST205`) laisse également passer tout le monde : la table ne peut pas contenir de 2FA si elle n’existe pas. Toute autre erreur de lecture ferme la connexion (`503 TOTP_INDISPONIBLE`).
4. Les échecs TOTP ne comptent pas dans le verrouillage « trois codes personnels » (compteur `admin_security_attempts` intact) ; ils consomment en revanche la limite de connexion `verification`, comme chaque tentative de code personnel.
5. Le formulaire de connexion affiche la saisie des 6 chiffres après le code personnel, dès le premier `requires_totp` reçu.

### TOTP_ADMIN_POLICY — portée réelle

`TOTP_ADMIN_POLICY` n’ajoute aucune exigence supplémentaire à la connexion : la seule source de vérité est `admin_authenticators.verified`. La variable reste lue pour l’affichage du statut (`GET /api/admin/securite/totp` → `politique`) et pour la politique d’enrôlement.

### Passer à `TOTP_ADMIN_POLICY=required` — condition préalable non négociable

**Le propriétaire doit avoir activé et testé sa propre 2FA et l’avoir confirmé explicitement** avant toute mise en service, sinon la plateforme risque de fermer la porte sur son propre compte. Vérification : le panneau affiche « 2FA activée » pour la session du propriétaire (ou `GET /api/admin/securite/totp` → `moi.verifie: true`).

Liste de contrôle avant d’exiger la 2FA en production :

1. Le propriétaire a vérifié un code (badge « 2FA activée »).
2. Au moins un autre administrateur dispose aussi d’une 2FA fonctionnelle (accès de secours humain).
3. Le raccordement login (§4) est livré et relu.
4. Vous avez un plan de récupération (voir §6) et un créneau de redéploiement.
5. Posez alors `TOTP_ADMIN_POLICY=required` et redéployez.

En cas de doute : laissez la variable absente ou redéployez sans elle. Le comportement « facultatif » revient immédiatement.

## 5. Ce qui est stocké, ce qui ne l’est jamais

| Donnée | Valeur |
| --- | --- |
| `admin_authenticators.secret_ciphertext` | Secret chiffré AES-256-GCM, hex (`CHECK ^[0-9a-f]+$`) |
| `admin_authenticators.secret_iv` | IV de 12 octets, hex (`^[0-9a-f]{24}$`) |
| `admin_authenticators.secret_tag` | Tag d’authentification de 16 octets, hex (`^[0-9a-f]{32}$`) |
| `admin_authenticators.verified` | `true` uniquement après un code correct |
| Secret en clair | **Jamais** en base, **jamais** dans les journaux, affiché **une seule fois** à l’enrôlement |
| Codes à 6 chiffres | **Jamais** en base ni journalisés ; comparés en temps constant |
| Clé de chiffrement | `MGS_COMPTES_FOURNISSEURS_CLE` (hex 64 caractères ou base64 32 octets) |

Journal d’audit (`admin_audit_log`, acteur = email de session) :

- `totp_enrolement_genere` — un secret d’enrôlement a été généré (aucune donnée sensible dans `detail`) ;
- `totp_active` — la 2FA du compte est passée à `verified` ;
- `totp_verification_echouee` — code incorrect lors de l’activation ;
- `totp_verification_login_succes` — code TOTP correct à la connexion (second facteur validé, session ouverte) ;
- `totp_verification_login_echec` — code TOTP incorrect ou illisible à la connexion ;
- `totp_desactive` — la 2FA d’un compte a été désactivée (`desactive_par_soi` / `desactive_par_proprietaire`).

## 6. Perdre son téléphone / désactiver la 2FA

Règles de désactivation (décision d’architecture, voir aussi le code) :

| Acteur | Peut désactiver |
| --- | --- |
| Propriétaire | N’importe quel administrateur, **y compris lui-même** |
| Administrateur non propriétaire | N’importe quel administrateur non propriétaire, **sauf lui-même** et **sauf le propriétaire** |
| N’importe qui | La 2FA d’un compte via `POST /api/admin/securite/totp` avec `mode: "disable", target: "<email>"` |

Donc, en cas de perte de l’appareil : **un autre administrateur ou le propriétaire** désactive la 2FA via le panneau (rubrique « Désactiver la 2FA d’un autre administrateur ») ou l’API, puis l’administrateur se ré-enrôle. Le propriétaire peut, lui, se désengager seul (déconseillé sans raison).

Exemple API (session administrateur requise) :

```http
POST /api/admin/securite/totp
Content-Type: application/json

{ "mode": "disable", "target": "membre@exemple.com", "confirmation": true }
```

Pour son propre compte (propriétaire uniquement) : `{ "mode": "disable", "confirmation": true }`.

## 7. Dépannage

| Symptôme | Cause probable | Remède |
| --- | --- | --- |
| Bouton « Activer la double authentification » grisé + message clé absente | `MGS_COMPTES_FOURNISSEURS_CLE` non définie (ou format invalide) sur le déploiement | Définir la variable (32 octets), redéployer, recharger l’onglet |
| `503 SCHEMA_TOTP_INCOMPLET` | Migration `202611090001` non appliquée | Appliquer la migration, vérifier `admin_authenticators` |
| `403 TOTP_CODE_INCORRECT` | Horloge décalée ou mauvais compte dans l’app | Synchroniser l’heure automatique de l’appareil ; vérifier que le compte affiché est bien *MindGraphixSolution* |
| `409 TOTP_DEJA_ACTIVE` | 2FA déjà active sur le compte | Un autre administrateur ou le propriétaire la désactive d’abord |
| Perte définitive de l’appareil + plus aucun autre administrateur | Situation de blocage total | Intervention manuelle en base par un mainteneur (supprimer la ligne `admin_authenticators` du compte) ; journaliser ensuite dans `admin_audit_log` à la main |

## 8. API de la fonctionnalité

`GET /api/admin/securite/totp` — statut sans secret :

```json
{
  "disponible": true,
  "politique": "optional",
  "moi": { "enrole": true, "verifie": true, "depuis": "2026-11-16T10:00:00.000Z" },
  "est_proprietaire": false,
  "peut_gerer_autres": true
}
```

`POST /api/admin/securite/totp` — `mode: "enroll" | "verify" | "disable"` :

- `enroll` → `{ "enrolement": { "secret", "url", "issuer", "algorithme", "chiffres", "periode" } }` (une seule fois) ;
- `verify` → `{ "active": true, "verifie_a": "…" }`, exige `secret`, `code` (6 chiffres) et `confirmation: true` ;
- `disable` → `{ "desactive": true, "cible": "email" }`, exige `confirmation: true`, `target` optionnel (défaut : l’appelant).

## 9. Limites assumées

- **La 2FA n’est exigée à la connexion que pour les comptes enrôlés.** Tant qu’un compte n’a pas de `admin_authenticators.verified = true`, la connexion passe comme avant — même à `TOTP_ADMIN_POLICY=required` (échappatoire documentée, voir §4).
- SHA-1 est l’algorithme mandaté par RFC 6238 pour l’interopérabilité ; les mots de passe ne sont jamais impliqués et le HMAC secret compense largement.
- Fenêtre de vérification ± 1 période (30 s) pour tolérer la dérive d’horloge ; au-delà, le code est rejeté.
- Aucun enrôlement n’est possible sans la clé de chiffrement serveur : la 2FA ne s’active jamais « à moitié ».
- Le QR code n’est pas affiché par un service tiers (aucun secret ne transite) ; utilisez le lien otpauth ou la saisie manuelle.
- La 2FA des administrateurs est **indépendante** des sessions Supabase des autres sites de la plateforme.

---

> **Note de synchronisation (ajoutée le 2026-11-16).** La seconde phase
> (exiger la 2FA au login) reste **non branchée dans le dépôt commité** au
> 2026-11-16 (`76664ae`) : `/api/admin/session` et
> `/api/admin/security-phrase/verify-login` n’y lisent pas le second facteur,
> et `TOTP_ADMIN_POLICY` absente vaut `optional`. Le corps de ce document
> décrit en plus une phase 2 « livrée » reflétant des **modifications non
> commitées** de l’arbre de travail (routes de connexion et
> `lib/admin-totp-connexion.ts`). Ces changements ne sont ni fusionnés, ni
> validés par la CI à la date de cette note. Vérifiés localement le
> 2026-11-16 (`node --experimental-strip-types --test
> tests/admin-totp-login.test.mjs` : 11/11 ; `tests/*.test.mjs` : 593/593
> pass, 1 skip pré-existant ; `npm run lint`, `npx tsc --noEmit`,
> `npm run build` : propres), mais **ne pas déployer ni se fier à cette
> phase tant qu’elle n’est pas commitée, relue et au vert en CI**.
