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

| Secret | Où le trouver |
|---|---|
| `SUPABASE_ACCESS_TOKEN` | supabase.com/dashboard → Account → Access Tokens → Generate |
| `SUPABASE_DB_PASSWORD` | Project Settings → Database → mot de passe |

Et une variable, dans l'onglet **Variables** :

| Variable | Valeur |
|---|---|
| `SUPABASE_PROJECT_REF` | `cfzkeffycmwcigznmjgj` |

Le workflow refuse de tourner si la cible n'est pas le projet commun attendu,
pour éviter d'appliquer par erreur sur Royal Shop.

Ensuite : onglet **Actions** → **Base de données MGS** → **Run workflow**. Il
s'applique aussi automatiquement à chaque `push` sur `master` qui touche
`supabase/migrations/`.

Le compte de rendu de laigration se lit directement dans la page du run.

### Configurer l'envoi d'emails, en plus

Sans SMTP, le projet refuse d'envoyer le lien de connexion **et** refuse toute
inscription : personne ne peut créer de compte. C'est un réglage du projet, pas
du code. Le workflow sait l'appliquer si tu lui donnes cinq secrets
supplémentaires : `SUPABASE_SMTP_HOST`, `SUPABASE_SMTP_PORT`,
`SUPABASE_SMTP_USER`, `SUPABASE_SMTP_PASS`, `SUPABASE_SMTP_ADMIN_EMAIL`.
S'ils manquent, l'étape est sautée et les migrations s'appliquent quand même.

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
