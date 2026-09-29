# Appliquer le MGS Account sur le projet commun

## Ou coller le SQL

Projet Supabase **cfzkeffycmwcigznmjgj** (« MindGraphix - Backend commun ») →
**SQL Editor** → **New query** → tout coller → **Run**.

## Fichier à coller

`supabase/migrations/appliquer-mgs-account.sql`

C'est la concaténation, dans l'ordre, de :

| Fichier | Contenu |
|---|---|
| `202609290002_mgs_account_core.sql` | `public.mgs_profiles`, `public.mgs_account_stores`, RLS, fonctions d'écriture |
| `202609290003_mgs_account_stores.sql` | colonne `orders.mgs_account_id` dans les deux schémas, déclencheurs, agrégation |

Le fichier contient deux `begin` / `commit`. Si le SQL Editor s'arrête sur une
erreur, **arrête-toi** : ne colle pas le second bloc à la main, signale l'erreur.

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

-- 4. L'anonyme ne peut rien appeler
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
