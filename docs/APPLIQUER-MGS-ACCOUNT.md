# Appliquer le MGS Account sur le projet commun

> **Déjà fait.** Les trois migrations sont appliquées sur `cfzkeffycmwcigznmjgj`
> et enregistrées dans `supabase_migrations.schema_migrations`. Pour l'état
> complet, voir [`ETAT-DU-PROJET.md`](ETAT-DU-PROJET.md). Ce fichier reste
> utile pour **réappliquer** après une correction, ou pour repartir d'une base
> neuve.

## Méthode recommandée : le workflow GitHub

`.github/workflows/base-de-donnees.yml` applique les migrations et vérifie le
résultat. C'est la méthode à privilégier : les migrations sont versionnées, donc
l'état de la base doit pouvoir être rattrapé depuis Git, pas recollé à la main.

Une seule fois à configurer, dans **Settings → Secrets and variables → Actions**
du dépôt `plateforme-mindgraphixsolution` :

| Secret                  | Où le trouver                                               |
| ----------------------- | ----------------------------------------------------------- |
| `SUPABASE_ACCESS_TOKEN` | supabase.com/dashboard → Account → Access Tokens → Generate |
| `SUPABASE_DB_PASSWORD`  | Project Settings → Database → mot de passe                  |

Et une variable, dans l'onglet **Variables** :

| Variable               | Valeur                 |
| ---------------------- | ---------------------- |
| `SUPABASE_PROJECT_REF` | `cfzkeffycmwcigznmjgj` |

Le workflow refuse de tourner si la cible n'est pas le projet commun attendu,
pour éviter d'appliquer par erreur sur Royal Shop.

Ensuite : onglet **Actions** → **Base de données MGS** → **Run workflow**. Il
s'applique aussi automatiquement à chaque `push` sur `master` qui touche
`supabase/migrations/`.

Le compte de rendu de laigration se lit directement dans la page du run.

### Configurer l'envoi d'emails, en plus

Sans SMTP, le projet ne peut pas envoyer le lien de connexion **et** refuse
toute inscription : personne ne peut créer de compte depuis le site public. C'est
un réglage du projet, pas du code. Le workflow sait l'appliquer si tu lui donnes
cinq secrets supplémentaires : `SUPABASE_SMTP_HOST`, `SUPABASE_SMTP_PORT`,
`SUPABASE_SMTP_USER`, `SUPABASE_SMTP_PASS`, `SUPABASE_SMTP_ADMIN_EMAIL`.
S'ils manquent, l'étape est sautée et les migrations s'appliquent quand même.

#### Sur une base neuve : l'envoi d'emails est déjà réglé

Sur `cfzkeffycmwcigznmjgj`, le SMTP est configuré et il distribue. Une base neuve
doit recevoir le même réglage pour que l'espace client fonctionne.

| Réglage            | Valeur                                |
| ------------------ | ------------------------------------- |
| `smtp_host`        | `smtp.gmail.com`                      |
| `smtp_port`        | `587`                                 |
| `smtp_user`        | `philippefaizsanon@gmail.com`         |
| `smtp_admin_email` | `philippefaizsanon@gmail.com`         |
| `smtp_sender_name` | `MindGraphix Solution`                |
| mot de passe       | **mot de passe d'application** Google |

Le mot de passe d'application va dans `SUPABASE_SMTP_PASS`, donc dans les
secrets GitHub. Il ne se réconsulte pas depuis l'API de gestion du projet : le
régénérer chez Google oblige ensuite à le ressaisir là. Il ne doit jamais être
écrit dans un dépôt.

#### Pourquoi l'envoi échouait avant, et ce qui a été corrigé

La panne ne venait pas de GoTrue ni du code : le projet conservait les paramètres
SMTP d'un **ancien compte**, `fasomodeofficiel@gmail.com`, avec des identifiants
invalides. D'où les `500 "Error sending confirmation email"` sur
`POST /auth/v1/signup` et `POST /auth/v1/otp`, et le `200` trompeur de
`POST /auth/v1/resend`, qui répond ok alors que rien n'est distribué.

Les identifiants ont été remplacés, et le mot de passe d'application du compte
courant fonctionne. Si l'envoi se remet à échouer, c'est là qu'il faut regarder
en premier — un mot de passe d'application révoqué casse l'authentification du
projet entier, sans qu'une ligne de code ait changé.

Vérifications refaites depuis cette correction :

| Vérification                                                                            | Résultat                                              |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `POST /auth/v1/signup` vers une adresse livrable                                        | `200`, compte créé, aucune erreur                     |
| `POST /auth/v1/otp` (lien magique)                                                      | `200`, aucune erreur                                  |
| `POST /auth/v1/recover` (réinitialisation)                                              | `200`, aucune erreur                                  |
| `POST /api/inscription` du site, sans mode développement ni `SUPABASE_SERVICE_ROLE_KEY` | `distribue = true`, aucun lien affiché, aucune erreur |

Espace client **testable en développement et utilisable en production**.

#### Un bug corrigé au passage : le double envoi à l'inscription

`signUp` envoie déjà l'email de validation, et le fournisseur d'emails relançait
aussitôt un `resend`, que Supabase refuse : le projet impose soixante secondes
entre deux messages pour la même adresse. Le visiteur lisait une erreur alors que
son email venait de partir.

Le fournisseur porte maintenant un drapeau `dejaEnvoye` : quand `signUp` n'a pas
renvoyé d'erreur, aucun second envoi n'est tenté. Déclaré dans
`lib/email/types.ts`, respecté dans `lib/email/supabase-email-provider.ts`,
alimenté dans `app/api/inscription/route.ts` — trois fichiers du site vitrine.

#### La remise directe des liens : filet de sécurité, plus nécessité

Le mode de développement n'est plus nécessaire au fonctionnement, mais le code
qui le met en œuvre reste armé, volontairement. Quand l'envoi par email échoue
pour une raison quelconque, le site demande à l'API d'administration Supabase
`POST /auth/v1/admin/generate_link` le même lien que celui qui aurait été mis
dans l'email, et l'affiche dans l'interface.

Ce n'est pas une désactivation de la validation d'adresse, c'est un déplacement
du transport : le lien reste à usage unique, haché, expirant, et passe par
`/auth/v1/verify`. Le chemin est verrouillé hors production, hors localhost, et
hors si `MGS_EMAIL_LINKS_DIRECTS` n'est pas à `1`. Seul lui réclame
`SUPABASE_SERVICE_ROLE_KEY`, côté serveur : aucune autre partie du parcours n'en
a besoin.

La validation d'adresse reste obligatoire partout : `mailer_autoconfirm = false`,
`mailer_allow_unverified_email_sign_ins = false`, `disable_signup = false`. Aucun
SQL n'a été exécuté sur le projet commun pour changer ces réglages.

#### Un pis-aller, à ne pas figer

Gmail n'est pas un service d'envoi d'emails d'authentification, seulement une
boîte mail qui accepte de jouer le rôle. Ses limites : environ **500 envois par
jour**, un **blocage possible du compte par Google** pour activité inhabituelle
— qui couperait d'un coup toutes les authentifications du projet — des réponses
de clients dans une boîte personnelle, et un mot de passe d'application stocké
durablement dans la configuration du projet.

La sortie propre reste **un domaine enregistré et vérifié, plus Resend**, déjà
prévu dans le code (`lib/email/resend-email-provider.ts`, bascule par
`MGS_EMAIL_PROVIDER`). Domaine enregistré à ce jour : **aucun**. Tant qu'il n'y
en a pas, le SMTP Gmail reste en service, en connaissance de ses limites.

#### Aucune migration ne crée de ligne `mgs_profiles`

C'est normal, et ce n'est pas un signe que les migrations ont raté. Les tables
sont créées, les politiques RLS sont posées, mais `public.mgs_profiles` se
remplit **paresseusement**, à la première commande en boutique
(`mgs_ensure_profile`, `mgs_sync_identity`). Tant que le client n'a rien
commandé, `my_mgs_profile()` ne renvoie rien et la page affiche « Bonjour »
sans prénom et « — » dans les champs. Ne pas « corriger » ça en insérant des
lignes à la main.

## Méthode manuelle : le SQL Editor

Si tu préfères ne pas donner de secret à GitHub, ouvre le projet
`cfzkeffycmwcigznmjgj` → **SQL Editor** → **New query**, colle le contenu de
`supabase/sql/appliquer-mgs-account.sql` et lance. Ce fichier n'est pas dans
`migrations/` volontairement : la CLI n'applique que des fichiers nommés
`<horodatage>_<nom>.sql`, et le signalait à chaque run. Il n'est là que pour le
SQL Editor.

Le fichier contient trois `begin` / `commit`. Si l'éditeur s'arrête sur une
erreur, **arrête-toi** : ne colle pas le bloc suivant à la main, signale l'erreur.

Le fichier est rejouable : le relancer sur une base déjà migrée ne casse rien.

## Ce que ça ne change pas

- Aucun compte existant n'est modifié. Les colonnes `mgs_account_id` sont
  nullable et les déclencheurs n'agissent qu'à **l'insertion**.
- Aucune commande existante n'est rattachée. Le remplissage rétroactif est un
  script à valider ligne par ligne, séparément.
- Aucun mot de passe n'est déplacé : tout reste dans `auth.users`.
- Le connecteur agence (Système A) n'est pas touché : ni `sites`, ni
  `site_credentials`, ni `agency_*`.

## Vérifier après coup

Dans le SQL Editor, en lecture seule :

```sql
-- 1. Les deux tables existent
select count(*) from public.mgs_profiles;
select count(*) from public.mgs_account_stores;

-- 2. Les colonnes sont en place
select column_name, is_nullable
from information_schema.columns
where table_schema in ('public', 'royal_shop', 'faso_mode')
  and column_name = 'mgs_account_id';

-- 3. Les politiques RLS sont posées
select tablename, policyname from pg_policies
where schemaname = 'public' and tablename like 'mgs_%'
order by tablename, policyname;

-- 4. Les fonctions d'automatisation sont bien réservées au backend
select p.proname, array_to_string(p.proacl, ',')
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('mgs_ensure_profile_for', 'mgs_site_for_tenant', 'mgs_note_order', 'mgs_record_order', 'mgs_sync_identity');
-- attendu : service_role seul sur les cinq

-- 5. L'anonyme ne peut rien appeler
--    attendez : permission denied for function my_mgs_orders
select count(*) from public.my_mgs_orders();
```

## Si une commande échoue à s'enregistrer après ça

Les déclencheurs sont isolés en `exception` : une erreur de résolution de compte
ne devrait pas bloquer une vente. Si une commande échoue quand même, vérifier que
le déclencheur existe :

```sql
select tgname, tgenabled
from pg_trigger
where tgrelid in ('royal_shop.orders'::regclass, 'faso_mode.orders'::regclass)
  and not tgisinternal;
```

## Vérifier l'isolation, plus tard

Avec un vrai client connecté (portail API de la boutique, ou depuis le SQL Editor
en forçant `request.jwt.claim.sub`) : un client ne doit voir que ses commandes,
et l another's doivent rester inaccessibles en lecture comme en modification. Le
test d'isolation complet figure dans le compte rendu de mise en œuvre.
