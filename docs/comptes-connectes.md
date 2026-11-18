# Comptes connectés (GitHub et Vercel) — fiche de conception

> Phase 3.15. Ce document couvre le parcours « Menu avatar → Profil et comptes
> connectés », la vérification réelle des jetons, le chiffrement serveur, le
> réglage « compte unique » et les journaux. Aucun paiement, aucun
> envoyer/fusionner automatique : les jetons servent aux lectures et aux
> écritures du Centre sur les dépôts et les projets.

## Parcours utilisateur

1. L’avatar (menu compte) ouvre « Profil et comptes connectés ».
2. Chaque fournisseur (GitHub, Vercel) est présenté dans une carte avec :
   - le compte enregistré (`@login`, équipe Vercel éventuelle) ;
   - **Enregistré le** (date d’enregistrement) et **Vérifié le** (date de
     dernière vérification réelle — `verified_at`) ;
   - le bouton **« Remplacer le jeton »**, ou **« Connecter GitHub / Vercel »**
     si rien n’est enregistré, avec le message « Aucun jeton enregistré » ;
   - le bouton **« Vérifier maintenant »** : contrôle le jeton **en direct**
     chez le fournisseur et met à jour `verified_at` (succès uniquement) ;
   - aucun bouton « Afficher » : la valeur n’est jamais renvoyée, réaffichée
     ni copiée par l’interface. Seul un aperçu de **4 caractères**
     (`…abcd`) est montré, à titre de confirmation d’écriture.
3. Le jeton est collé dans un champ `type="password"`, jamais pré-rempli après
   enregistrement. L’enregistrement déclenche une vérification **réelle**
   avant toute écriture en base (voir ci-dessous).
4. En cas d’échec : message lisible + bouton de reprise ; la carte ne se
   casse jamais (état « Chargement… », bandeau d’erreur avec « Réessayer », ou
   contenu). Aucune page blanche.

## Vérification réelle (avant enregistrement)

Deux étapes, **toutes deux en lecture seule**, côté serveur, dans
`lib/comptes-fournisseurs.ts` (`verifierJetonFournisseur`) :

1. **Identité** — GitHub : `GET https://api.github.com/user` ; Vercel :
   `GET https://api.vercel.com/v2/user` (avec la lecture de l’équipe
   `/v2/teams/{team_id}` quand un `team_…` est fourni).
2. **Droits (sonde)** — GitHub : `GET /user/repos?per_page=1` ; Vercel :
   `GET /v9/projects?limit=1` (avec `teamId` si une équipe est renseignée).
   Un 401/403 de la sonde signifie « le jeton n’a pas les droits » : la
   connexion est **refusée** (HTTP 422, aucune écriture en base) avec un
   message qui dit quoi créer. Une erreur 5xx ou réseau de la sonde produit
   une **alerte** (le compte est enregistré, l’alerte dit que les droits
   restent à constater à la première publication) — jamais un faux succès
   silencieux.

GitHub classique : l’en-tête `x-oauth-scopes` est lu. S’il est présent et
**ne contient ni `repo` ni `public_repo`**, le jeton est refusé avec un
message listant les droits attendus. Un en-tête absent (jetons fins) est
couvert par la sonde. **Aucune écriture d’essai n’est tentée** : la
permission d’écriture ne peut pas être prouvée sans effet de bord, elle sera
constatée à la première publication.

### Cas limites

| Cas                                                          | Comportement                                                                                                                                                                                             |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Jeton invalide / expiré (401)                                | Refus net (422), aucune écriture en base, journal `compte_fournisseur_refuse`.                                                                                                                           |
| Droits insuffisants (sonde 403, ou scopes GitHub incomplets) | Refus net (422) avec le message des droits manquants, aucune écriture en base.                                                                                                                           |
| Limite de débit du fournisseur (429 + `retry-after`)         | Une seule reprise si le délai annoncé ≤ 2 s ; sinon propagation : HTTP 429 + en-tête `Retry-After` et message qui annonce le délai. Journal `compte_fournisseur_refuse` avec `limite_debit_fournisseur`. |
| Fournisseur injoignable / 5xx                                | HTTP 503, message « réessayez dans un instant ». Aucune écriture en base.                                                                                                                                |
| Sonde en erreur après identité OK                            | Compte enregistré + alerte « droits non vérifiés » (HTTP 201 avec `avertissement`).                                                                                                                      |
| Équipe Vercel sans accès                                     | Refus (422) « ce jeton n’a pas accès à l’équipe indiquée ».                                                                                                                                              |
| `MGS_COMPTES_FOURNISSEURS_CLE` absente ou mal formée         | HTTP 503 franc : « …n’est pas configurée côté serveur : aucun jeton ne peut être enregistré. » Aucune écriture en base.                                                                                  |
| Jeton devenu indécryptable (clé changée)                     | Vérification : HTTP 409 explicite (« reconnectez-le »). Rien n’écrase le jeton illisible.                                                                                                                |

## Chiffrement

- AES-256-GCM, clé `MGS_COMPTES_FOURNISSEURS_CLE` (hex ou base64, 32 octets).
- Format `v1:iv:tag:donnees` (base64url) ; IV aléatoire par enregistrement.
- Une fuite de la table seule ne donne rien : la base ne connaît pas la clé.
- Le serveur seul déchiffre ; aucune réponse JSON ne contient la valeur
  (`COLONNES_COMPTE_PUBLIC` = id, emails, login, nom, équipe, `token_apercu`
  sur 4 caractères, partage, dates). Aucun log ne contient le jeton.
- **Rotation de la clé** : déployer la nouvelle clé côté serveur, puis faire
  reconnecter tous les jetons (l’ancienne valeur ne se déchiffre plus ; les
  erreurs 409 le signalent). Procédure sans temps mort : 1. préparer les
  nouvelles saisies ; 2. basculer la variable ; 3. chaque administrateur
  recolle son jeton ; 4. surveiller `admin_audit_log` (les 409/échec cessent).
  La rotation n’invalide pas les sessions, seulement les jetons enregistrés.

## Rôles et permissions

`lib/platform-admin-auth.ts` est la garde ; `lib/permissions-administration.ts`
tient les permissions par rôle. Il n’existe **pas** de permission
`platform.view` dans ce dépôt : l’équivalent exact pour la lecture de cette
section est `development.view`.

| Action                              | Route                                 | Permission                       | Code personnel                              |
| ----------------------------------- | ------------------------------------- | -------------------------------- | ------------------------------------------- |
| Lire ses comptes + comptes partagés | `GET /api/admin/development/comptes`  | `development.view`               | non                                         |
| Connecter / remplacer un jeton      | `POST /api/admin/development/comptes` | `development.edit`               | oui (`exigerCodePersonnel`)                 |
| Partager / retirer le partage       | `PATCH …/comptes`                     | `development.edit`               | oui                                         |
| Déconnecter                         | `DELETE …/comptes`                    | `development.edit`               | oui                                         |
| Vérifier un jeton **en direct**     | `POST …/comptes/verifier`             | `development.view`               | non (lecture)                               |
| Mode « compte unique »              | `PUT …/comptes/mode`                  | `platform_admins.manage` (owner) | oui (`exigerReauthentification`, identique) |

- `read_only` possède `development.view` mais **pas** `development.edit` ni
  `platform_admins.manage` : il lit, il n’écrit ni ne change le mode.
- `support` et `accounting` n’ont pas `development.view` : la lecture des
  profils GitHub/Vercel leur est refusée (403).
- `administrator` n’a pas `platform_admins.manage` : le mode compte unique est
  réservé à `owner`. Désactivation d’un compte unique déjà désigné : bloquée
  (409) tant qu’un autre n’est pas désigné.
- En mode compte unique, `POST` est refusé aux non-`platform_admins.manage`
  (403) ; les autres administrateurs gardent leurs comptes personnels pour
  leurs propres projets.

## Réglage « compte unique de la plateforme »

Route dédiée : `PUT /api/admin/development/comptes/mode`. Permission
`platform_admins.manage` (owner uniquement) **et** code personnel exigés
côté serveur ; chaque changement est journalisé (`mode_compte_unique_active` /
`mode_comptes_individuels_active`) avec l’état avant/après. Le mode est lu par
`lireModeComptes()` avant toute opération de publication ; un projet non
rattaché au compte unique affiche une erreur et ne bascule pas vers un compte
individuel.

## Journalisation

Table `admin_audit_log` via `journaliser_action()` (masquage à l’écriture).
Actions : `compte_fournisseur_connecte` (succès, avec `account_login`,
`team_id`, `shared`, `resultat: verifie`), `compte_fournisseur_refuse`
(échec fournisseur : `limite_debit_fournisseur` ou `refus_fournisseur`),
`compte_fournisseur_reverifie` (vérification à la demande : `verifie` /
`invalide` / `indisponible`), `mode_compte_unique_active` /
`mode_comptes_individuels_active`, `compte_fournisseur_partage` / `_prive`,
`compte_fournisseur_deconnecte`. **Jamais** la valeur du jeton ni son aperçu
complet (seul `token_apercu` à 4 caractères, déjà en base).

## Ce qui n’est pas prouvé ici

- La vérification prouve la **lecture** (identité + sonde). La permission
  d’écriture réelle n’est pas testée par une écriture d’essai : elle sera
  constatée à la première publication/déploiement.
- Aucune migration n’est appliquée par ce travail : `verified_at` existait
  déjà (migration `202611070001`).
- Les états « valide/invalide » affichés côté carte valent
  « à l’instant du dernier clic sur Vérifier maintenant » ; sinon la date
  affichée est celle de `verified_at`, pas un contrôle permanent.
