# Double authentification (2FA) des administrateurs — TOTP

> **État : enrôlement livré, exigence à la connexion livrée, codes de récupération livrés (migration `202611160010`), réinitialisation owner livrée.** Tout compte avec une 2FA vérifiée doit saisir son code à la connexion ; les comptes sans 2FA passent comme avant. Par défaut, la politique affichée est `optional` (voir §4).

Modèle Google Authenticator / Authy : secret TOTP (RFC 6238, SHA-1, 6 chiffres, période de 30 secondes) propre à **chaque** administrateur de la plateforme (propriétaire et autres administrateurs MGS). La sortie de secours : **dix codes de récupération à usage unique**, générés à l'enrôlement.

---

## 1. En un coup d’œil

| Élément                      | Détail                                                                                                                                                                |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Qui s’enrôle ?               | Chaque administrateur, pour son propre compte (self-service)                                                                                                          |
| Où ?                         | Console d’administration → _Accès API_ → panneau **Double authentification (2FA)**                                                                                    |
| Application                  | Google Authenticator, Authy, ou toute application compatible TOTP                                                                                                     |
| Clé de chiffrement           | `MGS_COMPTES_FOURNISSEURS_CLE` (partagée avec les comptes fournisseurs)                                                                                               |
| Stockage                     | Table `admin_authenticators` (migration `202611090001`), secret en AES-256-GCM, colonnes hexadécimales                                                                |
| Codes de récupération        | Table `admin_recovery_codes` (migration `202611160010`), SHA-256 du code uniquement, dix codes à usage unique                                                         |
| Obligatoire à la connexion ? | Oui, **uniquement si la 2FA du compte est vérifiée** (`admin_authenticators.verified`). Sans enrôlement, pass-through — même à `TOTP_ADMIN_POLICY=required` (voir §4) |
| Désactivation                | Propriétaire (n’importe qui, y compris lui-même) ou un **autre** administrateur (jamais soi-même, jamais celle du propriétaire)                                       |
| Réinitialisation owner       | `POST /api/admin/securite/totp/reinitialiser` (rôle `owner` uniquement, code personnel du propriétaire, raison ≥ 20 caractères, journalisée)                          |

## 2. Prérequis

1. **Migration appliquée** : `supabase/migrations/202611090001_configurer_authentificateurs_admin.sql` crée `admin_authenticators`. Si elle n’est pas appliquée, l’API répond `503 SCHEMA_TOTP_INCOMPLET` et l’écran le dit.
2. **Migration des codes de récupération** : `supabase/migrations/202611160010_recovery_codes_admin.sql` crée `admin_recovery_codes` et la fonction `regenerer_codes_recuperation_admin`. Sans elle, **l’activation est refusée** (`503 SCHEMA_RECUPERATION_INCOMPLET`) — jamais une 2FA sans sortie de secours. L’écran affiche « Les codes de récupération ne sont pas disponibles sur ce déploiement ».
3. **Clé de chiffrement serveur** : `MGS_COMPTES_FOURNISSEURS_CLE` (32 octets en hexadécimal sur 64 caractères, ou 32 octets en base64). Sans elle, le bouton « Activer la double authentification » reste **désactivé** et un message explicite l’indique — jamais un faux succès.
4. **Application TOTP** installée sur le téléphone ou l’ordinateur de l’administrateur.

## 3. Phase 1 — Enrôlement (ce que cette livraison fait réellement)

1. Console `Accès API` → panneau **Double authentification (2FA)** → interrupteur **« Activer la 2FA »**.
2. Le serveur génère un secret aléatoire (20 octets, Base32). Il est renvoyé **une seule fois** pour l’affichage :
   - **lien `otpauth://`** (copier / coller, ou l’ouvrir sur mobile dans l’application d’authentification) ;
   - **clé d’installation** en groupes de 4 (saisie manuelle : Google Authenticator → « Ajouter un compte » → « Saisir la clé de configuration » ; Authy → « + » → « Ajouter un compte manuellement »).
   - Aucun QR code ne transite par un service tiers : le lien ne quitte pas votre écran.
3. Cochez la confirmation explicite (« J’ai testé un code… »), saisissez le code à 6 chiffres affiché par l’application, puis **Vérifier et activer**.
4. Le serveur vérifie le code (fenêtre ± 1 période, ± 30 s de dérive d’horloge). Si le code est correct :
   - les **dix codes de récupération** sont générés (8 octets aléatoires chacun, affichés en `XXXX-XXXX-XXXX-XXXX`), leur SHA-256 est enregistré dans `admin_recovery_codes` en une transaction (toute tentative d’enregistrement échoue atomiquement si la migration `202611160010` n’est pas appliquée — **l’activation est refusée**, rien n’est persisté) ;
   - le secret est chiffré côté serveur (AES-256-GCM) et enregistré dans `admin_authenticators` avec `verified = true` ;
   - l’action `totp_active` est journalisée dans `admin_audit_log` (acteur = email de session) ;
   - la réponse renvoie le secret **et les dix codes de récupération**, **une seule fois** — l’enrôlement est clos.
5. Le secret n’est plus jamais affiché par la console. L’écran affiche « 2FA activée » et les dix codes de récupération dans un bloc unique (bouton **Copier les 10 codes**, bouton **Télécharger .txt**).

> **Affichage unique des codes.** Les codes de récupération ne sont lisibles ni depuis l’API, ni depuis l’écran ensuite. L’écran de sécurité affiche uniquement : « 10 codes de récupération générés le <date> — N restants sur 10 » et un bouton **Générer de nouveaux codes** (les anciens sont révoqués dans la même transaction ; l’action exige votre code personnel).
>
> **Échec de vérification** : le code est rejeté (`totp_verification_echouee` journalisé), rien n’est enregistré. Vérifiez l’heure de l’appareil (le TOTP dépend d’une horloge correcte), puis réessayez ou annulez et relancez l’enrôlement.

> **Enrôlement unique** : tant qu’une 2FA est active, tout nouvel enrôlement est refusé (`409 TOTP_DEJA_ACTIVE`). Il faut d’abord la désactiver (voir §6).

## 4. Phase 2 — Exigence à la connexion (livrée)

Le login **exige le second facteur** pour tout compte dont la ligne `admin_authenticators.verified = true`, quelle que soit `TOTP_ADMIN_POLICY` :

1. `/api/admin/session` (échange du lien magique) accepte en option `totp_code`. Si un code est soumis, il est vérifié contre le secret stocké ; faux code → `403 TOTP_CODE_INCORRECT` et le lien est consommé. Sans code, la réponse annonce `{ requires_totp: true, pending_totp: <email> }` en plus de `security_phrase_required` — informatif, cette route ne pose pas le cookie d’activité de toute façon.
2. `/api/admin/security-phrase/verify-login` reste la porte d’activation : une fois le code personnel validé, un compte avec 2FA reçoit `{ requires_totp: true, pending_totp: <email> }` (200) **sans** que le cookie d’activité soit posé — la session est « en attente de 2FA ». L’appel suivant doit renvoyer le code personnel **et** `totp_code` : code correct → cookie posé et connexion ouverte (`totp_verification_login_succes` journalisé) ; faux code → `403 TOTP_CODE_INCORRECT` (`totp_verification_login_echec` journalisé).
   - **Code de récupération en secours** : le même appel peut porter `recovery_code` au lieu de `totp_code`. Le code de récupération franchit **uniquement le second facteur** — le code personnel reste exigé comme avant. Il est vérifié et **consommé** en une seule écriture atomique (`update … where admin_email = … and code_hash = … and utilise_le is null`) : deux utilisations simultanées du même code ne passent jamais toutes les deux. Succès → `totp_recovery_utilise` journalisé, connexion ouverte ; échec → `403 RECUPERATION_CODE_INCORRECT` (`totp_recovery_echec` journalisé).
   - **Règle de préséance** : si `recovery_code` est présent dans la requête, il remplace `totp_code` pour cet appel (le code TOTP est ignoré). N’envoyez jamais les deux.
   - `/api/admin/session` accepte aussi `recovery_code`, mais en **contrôle seulement** (lecture, jamais de consommation) : la porte d’activation reste `verify-login`, seule à épuiser le code.
   - Le formulaire de connexion affiche, sous la saisie TOTP, un bouton « **Appareil perdu ? Utiliser un code de récupération** » basculant vers un champ `XXXX-XXXX-XXXX-XXXX`.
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

| Donnée                                   | Valeur                                                                                      |
| ---------------------------------------- | ------------------------------------------------------------------------------------------- |
| `admin_authenticators.secret_ciphertext` | Secret chiffré AES-256-GCM, hex (`CHECK ^[0-9a-f]+$`)                                       |
| `admin_authenticators.secret_iv`         | IV de 12 octets, hex (`^[0-9a-f]{24}$`)                                                     |
| `admin_authenticators.secret_tag`        | Tag d’authentification de 16 octets, hex (`^[0-9a-f]{32}$`)                                 |
| `admin_authenticators.verified`          | `true` uniquement après un code correct                                                     |
| `admin_recovery_codes.code_hash`         | SHA-256 hex du code de récupération normalisé (64 caractères) ; jamais le code              |
| `admin_recovery_codes.utilise_le`        | `NULL` tant que le code n’est pas consommé ; l’écriture atomique est unique                 |
| Codes de récupération en clair           | **Jamais** en base ni journalisés ; affichés **une seule fois** (activation, régénération)  |
| Secret en clair                          | **Jamais** en base, **jamais** dans les journaux, affiché **une seule fois** à l’enrôlement |
| Codes à 6 chiffres                       | **Jamais** en base ni journalisés ; comparés en temps constant                              |
| Clé de chiffrement                       | `MGS_COMPTES_FOURNISSEURS_CLE` (hex 64 caractères ou base64 32 octets)                      |

Journal d’audit (`admin_audit_log`, acteur = email de session) :

- `totp_enrolement_genere` — un secret d’enrôlement a été généré (aucune donnée sensible dans `detail`) ;
- `totp_active` — la 2FA du compte est passée à `verified` (`codes_recuperation_generes` dans `detail`) ;
- `totp_verification_echouee` — code incorrect lors de l’activation ;
- `totp_verification_login_succes` — code TOTP correct à la connexion (second facteur validé, session ouverte ; `via: "recuperation"` dans `detail` quand le second facteur a été un code de récupération côté session) ;
- `totp_verification_login_echec` — code TOTP incorrect ou illisible à la connexion ;
- `totp_desactive` — la 2FA d’un compte a été désactivée (`desactive_par_soi` / `desactive_par_proprietaire`, `recuperation_purge`) ;
- `totp_recuperation_regenere` — un nouveau lot de dix codes de récupération a été généré ; l’ancien lot est révoqué dans la même transaction ;
- `totp_recovery_utilise` — un code de récupération a franchi le second facteur à la connexion (le code est **consommé**, jamais journalisé) ;
- `totp_recovery_echec` — un code de récupération a été présenté sans être accepté (faux, mal formé ou déjà utilisé) ;
- `totp_reinitialise_par` — la 2FA d’un administrateur a été réinitialisée par le propriétaire (`raison`, `resultat`, `recuperation_purge` dans `detail` ; jamais de secret).

## 6. Compte verrouillé (perte de clé ou de l’appareil)

**Symptôme typique** : « La double authentification est temporairement indisponible. » à la connexion, ou l’appareil d’authentification a disparu. Deux causes distinctes existent, et deux seuls dénouements légitimes : un **code de récupération**, ou une **réinitialisation par le propriétaire**. L’intervention SQL directe reste possible en dernier recours et **doit être journalisée ensuite** — c’est un acte d’exploitation, pas une procédure.

Le serveur distingue depuis la livraison des codes de récupération les causes de `TOTP_INDISPONIBLE` **dans ses journaux uniquement** (jamais côté client) : `detail: "cle"` (clé `MGS_COMPTES_FOURNISSEURS_CLE` absente, différente de celle de l’enrôlement, ou ligne altérée), `detail: "lecture"` (erreur I/O / base), `detail: "autre"` (retour illisible). Voir §7.

### 6.1 Protocole A — codes de récupération (le titulaire, en moins de 2 minutes)

Prérequis : l’administrateur a ses dix codes de récupération (générés à l’enrôlement ou par régénération).

1. Connexion normale : lien e-mail → **code personnel** → à l’étape 2FA, bouton **« Appareil perdu ? Utiliser un code de récupération »**.
2. Saisir un code `XXXX-XXXX-XXXX-XXXX` (la casse et les tirets sont tolérés).
3. Le code est vérifié et **consommé** (usage unique). Connexion ouverte. L’action `totp_recovery_utilise` est journalisée.
4. Une fois dans la console : **Sécurité → 2FA → « Générer de nouveaux codes »** (révoque l’ancien lot, en transaction ; exige le code personnel). Enregistrer les nouveaux codes.
5. Se ré-enrôler ensuite si l’appareil est définitivement perdu : l’administrateur concerné se désactive lui-même impossible — la 2FA se désactive par **un autre administrateur ou le propriétaire** (voir 6.3), puis ré-enrôlement + nouveaux codes.

Si les codes sont épuisés ou perdus : protocole B (6.2) ou protocole C (6.3).

### 6.2 Protocole B — réinitialisation par le propriétaire (en moins de 10 minutes, journalisée)

Réserve : le **propriétaire** uniquement, pour **un autre** administrateur — jamais pour son propre compte (le verrou est dans la route, pas seulement dans l’écran). Le propriétaire qui s’est enfermé lui-même passe par 6.3.

1. Le propriétaire ouvre la console → **Sécurité → 2FA → « Réinitialiser la 2FA d’un administrateur »**. La liste des administrateurs du registre est affichée ; votre propre compte y est désactivé en cible.
2. Pour chaque administrateur : bouton **« Réinitialiser la 2FA »** → formulaire avec **raison obligatoire (≥ 20 caractères)**, cases de confirmation, puis validation avec **son code personnel**.
3. La route `POST /api/admin/securite/totp/reinitialiser` (`platform_admins.manage`, donc owner-only) supprime la ligne `admin_authenticators` de la cible et purge ses codes de récupération, puis journalise `totp_reinitialise_par` (`cible_id`, `raison`, `resultat`, `recuperation_purge`). La raison est conservée dans le journal ; aucun secret ni code n’y figure.
4. L’administrateur réinitialisé se reconnecte normalement (plus de 2FA à franchir), puis se ré-enrôle depuis **Sécurité → 2FA** : nouveaux secret + dix nouveaux codes.
5. **Vérification post-incident** : le journal d’audit doit contenir `totp_reinitialise_par` avec la raison. Si la suppression a échoué en cours de route, `resultat: "echec"` y figure — retentez ou passez au protocole C.

Exemple API :

```http
POST /api/admin/securite/totp/reinitialiser
Content-Type: application/json

{ "email": "membre@exemple.com", "raison": "Second facteur perdu avec l’appareil — demande confirmée par le titulaire le 2026-11-16." }
```

Réponses : `200 { reinitialise: true }` · `403 TOTP_REINITIALISATION_SOI_MEME` (votre propre compte) · `400` (raison < 20 caractères) · `404 TOTP_CIBLE_INCONNUE` (compte hors registre) · `404 TOTP_INEXISTANT` (aucune 2FA enregistrée pour la cible) · `403` (non-propriétaire).

### 6.3 Protocole C — intervention SQL directe (dernier recours, toujours journalisée ensuite)

À réserver aux situations où A et B sont impossibles (le **propriétaire** s’est enfermé dehors, ou aucun propriétaire n’est joignable). **La suppression d’une 2FA existante par un tiers ne doit jamais rester silencieuse : protocole A/B d’abord ; SQL seulement sinon, et le journal est complété à la main.**

Via la console SQL Supabase (rôle `service_role`) :

```sql
-- 1. Constater AVANT toute ecriture : la ligne existe-t-elle, est-elle verifiee ?
select admin_email, verified, updated_at
from public.admin_authenticators
where admin_email = 'membre@exemple.com';

-- 2. Supprimer la 2FA (et seulement elle)
delete from public.admin_authenticators
where admin_email = 'membre@exemple.com';

-- 3. Purger les codes de recuperation associes
delete from public.admin_recovery_codes
where admin_email = 'membre@exemple.com';

-- 4. Journaliser a la main (obligatoire) — sans aucun secret dans la trace
select journaliser_action(
  'philippefaizsanon@gmail.com',          -- acteur : qui a execute le SQL
  'totp_reinitialise_par',                -- action conventionnelle
  'admin_authenticators',                 -- cible
  'membre@exemple.com',                   -- cible_id
  '{"verified": true}'::jsonb,            -- avant
  null,                                   -- apres
  '{"raison": "… au moins 20 caractères …", "resultat": "succes", "via": "sql"}'::jsonb
);
```

La signature exacte de `journaliser_action` est visible dans `supabase/migrations/` (chercher `journaliser_action`). **Aucune de ces écritures ne contourne le code personnel** : le protocole C réinitialise uniquement le second facteur ; la première connexion suivante suit le flux normal.

Règles de désactivation (décision d’architecture, voir aussi le code) :

| Acteur                          | Peut désactiver                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------ |
| Propriétaire                    | N’importe quel administrateur, **y compris lui-même**                                            |
| Administrateur non propriétaire | N’importe quel administrateur non propriétaire, **sauf lui-même** et **sauf le propriétaire**    |
| N’importe qui                   | La 2FA d’un compte via `POST /api/admin/securite/totp` avec `mode: "disable", target: "<email>"` |

Donc, en cas de perte de l’appareil : **un autre administrateur ou le propriétaire** désactive la 2FA via le panneau (rubrique « Désactiver la 2FA d’un autre administrateur ») ou l’API, puis l’administrateur se ré-enrôle. Le propriétaire peut, lui, se désengager seul (déconseillé sans raison).

Exemple API (session administrateur requise) :

```http
POST /api/admin/securite/totp
Content-Type: application/json

{ "mode": "disable", "target": "membre@exemple.com", "confirmation": true }
```

Pour son propre compte (propriétaire uniquement) : `{ "mode": "disable", "confirmation": true }`.

## 7. Dépannage

| Symptôme                                                                                | Cause probable                                                                     | Remède                                                                                                                                                                                                                                                              |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bouton « Activer la double authentification » grisé + message clé absente               | `MGS_COMPTES_FOURNISSEURS_CLE` non définie (ou format invalide) sur le déploiement | Définir la variable (32 octets), redéployer, recharger l’onglet                                                                                                                                                                                                     |
| `503 SCHEMA_TOTP_INCOMPLET`                                                             | Migration `202611090001` non appliquée                                             | Appliquer la migration, vérifier `admin_authenticators`                                                                                                                                                                                                             |
| `503 SCHEMA_RECUPERATION_INCOMPLET`                                                     | Migration `202611160010` non appliquée                                             | Appliquer la migration, vérifier `admin_recovery_codes`, puis régénérer les codes                                                                                                                                                                                   |
| « La double authentification est temporairement indisponible. » à la connexion          | Clé serveur différente de celle de l’enrôlement, ou ligne altérée — ou erreur I/O  | Regarder les journaux serveur : `[mgs-admin-totp-connexion]` porte `detail: "cle"`, `detail: "lecture"` ou `detail: "autre"`. Pour `cle` : protocole A ou B (§6), jamais de contorsion SQL. Pour `lecture` : vérifier la base. Pour `autre` : contacter l’astreinte |
| `403 RECUPERATION_CODE_INCORRECT`                                                       | Code de récupération faux, mal formé ou déjà consommé                              | Saisir un autre code du lot ; à épuisement : protocole B (§6.2)                                                                                                                                                                                                     |
| Code récupération refusé après régénération                                             | L’ancien lot a été révoqué par la régénération                                     | Utiliser le **dernier** lot affiché                                                                                                                                                                                                                                 |
| `403 TOTP_CODE_INCORRECT`                                                               | Horloge décalée ou mauvais compte dans l’app                                       | Synchroniser l’heure automatique de l’appareil ; vérifier que le compte affiché est bien _MindGraphixSolution_                                                                                                                                                      |
| `409 TOTP_DEJA_ACTIVE`                                                                  | 2FA déjà active sur le compte                                                      | Un autre administrateur ou le propriétaire la désactive d’abord                                                                                                                                                                                                     |
| Perte définitive de l’appareil + plus aucun autre administrateur + propriétaire enfermé | Situation de blocage total                                                         | Protocole C (§6.3) : `delete from public.admin_authenticators where admin_email = …`, puis `delete from public.admin_recovery_codes where admin_email = …`, **journalisé à la main** ; ré-enrôlement ensuite                                                        |

## 8. API de la fonctionnalité

`GET /api/admin/securite/totp` — statut sans secret :

```json
{
  "disponible": true,
  "politique": "optional",
  "moi": {
    "enrole": true,
    "verifie": true,
    "depuis": "2026-11-16T10:00:00.000Z"
  },
  "recuperation": {
    "generes_le": "2026-11-16T10:00:00.000Z",
    "restants": 10,
    "total": 10
  },
  "est_proprietaire": false,
  "peut_gerer_autres": true
}
```

`recuperation: null` quand la migration `202611160010` n’est pas appliquée sur ce déploiement. Jamais les codes eux-mêmes.

`POST /api/admin/securite/totp` — `mode: "enroll" | "verify" | "recovery_regenerate" | "disable"` :

- `enroll` → `{ "enrolement": { "secret", "url", "issuer", "algorithme", "chiffres", "periode" } }` (une seule fois) ;
- `verify` → `{ "active": true, "verifie_a": "…", "codes_recuperation": ["XXXX-XXXX-XXXX-XXXX", …], "generes_le": "…" }`, exige `secret`, `code` (6 chiffres) et `confirmation: true`. **Les dix codes ne sont renvoyés que dans cette réponse** ; l’enregistrement des codes est un préalable (`503 SCHEMA_RECUPERATION_INCOMPLET` sinon) ;
- `recovery_regenerate` → `{ "codes_recuperation": ["…"], "generes_le": "…", "restants": 10 }`, exige `confirmation: true` et **le code personnel** de l’appelant (en-tête `x-admin-security-phrase`). Révoque le lot précédent en une transaction. 409 `RECUPERATION_REQUIERT_2FA` si la 2FA n’est pas activée ;
- `disable` → `{ "desactive": true, "cible": "email" }`, exige `confirmation: true`, `target` optionnel (défaut : l’appelant). Purge aussi les codes de récupération de la cible.

`POST /api/admin/securite/totp/reinitialiser` — réinitialisation par le propriétaire (owner-only, voir §6.2) :

- corps : `{ "email": "<cible>", "raison": "<au moins 20 caractères>" }` ;
- garde : `platform_admins.manage` (owner) + code personnel du propriétaire (`x-admin-security-phrase`) ; refus si `email` = celui du propriétaire (`403 TOTP_REINITIALISATION_SOI_MEME`) ;
- effet : suppression de la ligne `admin_authenticators` de la cible + purge de ses codes de récupération ; journalisé `totp_reinitialise_par`.

Connexion (`POST /api/admin/security-phrase/verify-login`) — corps : `{ "phrase": "…", "confirmation": "…", "totp_code": "123456" }` **ou** `{ "phrase": "…", "recovery_code": "XXXX-XXXX-XXXX-XXXX" }`. Le code de récupération remplace `totp_code` pour cet appel (préséance documentée en §4), jamais le code personnel.

## 9. Limites assumées

- **La 2FA n’est exigée à la connexion que pour les comptes enrôlés.** Tant qu’un compte n’a pas de `admin_authenticators.verified = true`, la connexion passe comme avant — même à `TOTP_ADMIN_POLICY=required` (échappatoire documentée, voir §4).
- **Les codes de récupération ne franchissent jamais le facteur principal.** Ils substituent le second facteur uniquement ; le code personnel reste exigé pour chaque connexion. Un code volé ne suffit pas à ouvrir la console.
- **Les codes de récupération sont à usage unique et ne remplacent pas la 2FA.** Ils dépannent une perte de clé ou d’appareil ; l’état normal reste « 2FA active + codes en lieu sûr ». Après usage ou perte du lot : régénérer (§3) et se ré-enrôler si l’appareil est définitivement perdu.
- **L’activation est impossible sans codes de récupération persistés.** Si l’enregistrement du lot échoue (migration `202611160010` absente), `503 SCHEMA_RECUPERATION_INCOMPLET` — jamais une 2FA activée sans sortie de secours.
- SHA-1 est l’algorithme mandaté par RFC 6238 pour l’interopérabilité ; les mots de passe ne sont jamais impliqués et le HMAC secret compense largement.
- Fenêtre de vérification ± 1 période (30 s) pour tolérer la dérive d’horloge ; au-delà, le code est rejeté.
- Aucun enrôlement n’est possible sans la clé de chiffrement serveur : la 2FA ne s’active jamais « à moitié ».
- Le QR code n’est pas affiché par un service tiers (aucun secret ne transite) ; utilisez le lien otpauth ou la saisie manuelle.
- La 2FA des administrateurs est **indépendante** des sessions Supabase des autres sites de la plateforme.

---

> **Note de synchronisation (2026-11-16).** L’exigence à la connexion (phase 2)
> et les codes de récupération + la réinitialisation owner (cette livraison)
> sont commités sur la branche `agents/2fa-remediation` et relus dans la PR.
> La migration `202611160010` est **livrée mais jamais appliquée par le dépôt** :
> elle doit être appliquée au déploiement (voir `supabase/migrations/202611160010_recovery_codes_admin.sql`),
> sinon l’activation de la 2FA est refusée (`503 SCHEMA_RECUPERATION_INCOMPLET`)
> et l’écran l’affiche. En cas de verrouillage d’un compte AVANT l’arrivée des
> codes de récupération : protocoles §6.2 (owner, journalisé) et §6.3 (SQL,
> journalisé à la main). Aucun de ces chemins ne contourne le code personnel.
> Ne pas déployer la migration avant la PR.
