# Où en est le projet

Référence pour savoir ce qui est en place, ce qui ne l'est pas, et où aller
ensuite. Les secrets ne sont pas ici : ils sont dans les secrets GitHub et dans
`.env.local`, jamais dans ce dépôt.

## Ce qui est déployé

| Système | Où | État |
|---|---|---|
| Squelette plateforme | Supabase `cfzkeffycmwcigznmjgj` | 10 migrations appliquées et enregistrées |
| MGS Account (Système B) | même projet | tables, RLS, déclencheurs appliqués et testés |
| Espace client | site vitrine, `/espace-client` | **fonctionnel en développement et en production** (SMTP Gmail en place) |
| Connecteur agence (Système A) | dépôt à part | installé dans le template et Royal Shop |
| Design streetwear | site vitrine + cerveau | poussé |

### Migrations, dans l'ordre d'application

| Version | Nom | Rôle |
|---|---|---|
| `202609280001` | `platform_schema` | socle de la plateforme |
| `202609280002` | `shared_tenant_foundation` | ténancy partagée entre boutiques |
| `202609280003` | `royal_shop_schema` | métier Royal Shop |
| `202609280004` | `royal_shop_service_role_privileges` | droits backend Royal Shop |
| `202609280005` | `faso_mode_schema` | métier Faso Mode |
| `202609280006` | `agency_catalog` | catalogue de l'offre agence |
| `202609290001` | `tenant_scoped_signup` | aiguillage des inscriptions par boutique |
| `202609290002` | `mgs_account_core` | `mgs_profiles`, `mgs_account_stores`, RLS |
| `202609290003` | `mgs_account_stores` | rattachement des commandes |
| `202609290004` | `mgs_account_automatic` | création du compte au moment de la commande |

Les 10 sont à la fois sur le disque et enregistrées en base. C'est vérifiable :

```bash
# depuis le dossier du projet
for f in supabase/migrations/2*.sql; do
  v=$(basename "$f" | cut -d_ -f1)
  printf '%s ' "$v"
  psql "$SUPABASE_DB_URL" -tAc \
    "select count(*) from supabase_migrations.schema_migrations where version='$v'"
done
```

## Ce qui bloque encore

### 1. Aucun domaine n'existe

`mindgraphix.bf` et `mindgraphixsolution.com` renvoient NXDOMAIN. Ce n'est plus
bloquant pour l'espace client, qui tourne désormais sur le SMTP Gmail du
projet, mais cela bloque la sortie propre :

- Resend ne peut pas vérifier le domaine, donc le fournisseur de production
  reste inactif ;
- le site vitrine n'est par ailleurs joignable sur aucun domaine ;
- l'échelle d'envoi reste celle d'un compte Gmail, pas celle d'un service
  d'authentification (voir « Les limites de Gmail » plus bas).

Vérifier après enregistrement du domaine :

```bash
bash scripts/verifier-dns-resend.sh mindgraphix.bf
node scripts/configurer-resend.mjs
```

#### L'envoi d'emails fonctionne, et la cause de l'échec est corrigée

Le SMTP du projet `cfzkeffycmwcigznmjgj` est configuré et il distribue :

| Réglage | Valeur |
|---|---|
| `smtp_host` | `smtp.gmail.com` |
| `smtp_port` | `587` |
| `smtp_user` | `philippefaizsanon@gmail.com` |
| `smtp_admin_email` | `philippefaizsanon@gmail.com` |
| `smtp_sender_name` | `MindGraphix Solution` |
| mot de passe | mot de passe d'application Google, dans les secrets |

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

| Vérification | Résultat |
|---|---|
| `POST /auth/v1/signup` vers une adresse livrable | `200`, compte créé, aucune erreur |
| `POST /auth/v1/otp` (lien magique) | `200`, aucune erreur |
| `POST /auth/v1/recover` (réinitialisation) | `200`, aucune erreur |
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

### 2. Royal Shop n'a jamais été exercé

Zéro commande, zéro client en base. Le rattachement automatique y est installé
mais n'a pas tourné une seule fois. Les commandes de la base sont toutes à
Faso Mode.

### 3. Double entrée téléphone ou email à coder

Faso Mode ne propose que le téléphone aujourd'hui. Le compte MGS est prêt à
accueillir l'email, l'interface n'a pas été faite.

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

| Service | Rôle | Clé |
|---|---|---|
| Supabase | base commune, auth | `SUPABASE_ACCESS_TOKEN` |
| Gmail | envoi d'email **en cours**, via le SMTP du projet | mot de passe d'application, dans les secrets |
| Resend | envoi d'email **cible**, en attente d'un domaine vérifié | `RESEND_API_KEY` |
| Vercel | hébergement | lié par projet, pas de secret ici |
