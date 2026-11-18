# Architecture multi-schéma

Un projet Supabase, un schéma SQL par boutique. Ce document explique ce
partage, ce qui vit dans chaque couche, et ce que coûte l'ajout d'un client.

Il répond à une question que les quatre dépôts laissaient sans réponse écrite :
pourquoi `royal_shop` et `faso_mode` existent, quelles tables y vivent, ce qui
reste dans `public`, et où sont les points de couture.

## Source de vérité, et limites

Ce document est reconstitué depuis `supabase/migrations/*.sql` et le code de la
plateforme. **Quand le code et le `README.md` divergent, le code gagne.** Le
`README.md` décrit par exemple la taille du snapshot importé, ce qui est une
donnée d'exploitation et pas une donnée de schéma.

Trois choses ne sont pas vérifiables ici, et sont signalées comme telles au fil
du texte :

- l'état réel de la base `cfzkeffycmwcigznmjgj` — ce document décrit ce que les
  migrations **installent**, pas ce qui est **appliqué** ;
- la configuration du Data API (quels schémas sont exposés à PostgREST), qui
  passe par l'API de gestion du projet et n'est écrite nulle part dans le dépôt ;
- le coût mesuré d'une migration réelle. Aucune n'a été faite depuis un schéma
  unique, donc le coût ci-dessous est un inventaire de ce qu'il faudrait
  reprendre, pas une mesure.

## Le principe

Toutes les boutiques partagent **un seul projet Supabase**. Elles n'y partagent
**que** trois choses : l'authentification, le Storage, et les données de la
plateforme dans `public`. Tout le reste — produits, commandes, profils, stock,
comptabilité — est cloisonné par schéma.

```
projet Supabase  cfzkeffycmwcigznmjgj
│
├── auth            partagé      un seul jeu d'identités pour tous
├── storage         partagé      buckets globaux, nommage par préfixe
├── public          partagé      la plateforme : tenancy, sites, agence, MGS Account, facturation
├── royal_shop      un client    le métier Royal Shop
└── faso_mode       un client    le métier FaseMode
```

La ligne de partage est explicite dans l'en-tête de la migration
`202609280003_royal_shop_schema.sql:4-5` : la génération remplace les références
`public.*` possédées par l'application par `royal_shop.*`, et **conserve**
`auth.*`, `storage.*`, `pg_catalog` et les objets système. Ce qui est partagé
l'a été par choix, pas par oubli.

### Pourquoi un schéma, et non une colonne `tenant_id`

La raison est dans `202609280003:16`, une ligne : _« Tenant association is
metadata/function lookup only »_. Et `202609280003:8` : _« no application
cutover or row-level tenant behavior is introduced »_.

Les deux boutiques n'ont pas le même modèle de données. Royal Shop vend avec des
villes, des quartiers et des transporteurs ; FaseMode a un chat, des paniers, un
journal comptable et un stock. Les rapprocher dans un jeu de tables unique
n'aurait pas été un choix de commodité, ce serait un montage : chaque table
aurait porté des colonnes vides pour l'autre boutique, et chaque politique RLS
aurait dû dire « si le tenant est X, alors… ».

Le schéma est donc la frontière. La ligne `tenant_id` existe, mais seulement
comme **métadonnée de rattachement** : `public.sites.tenant_id`
(`202609280002:62-63`), et un slug de tenant, jamais comme clé de filtrage des
données métier.

Ce que le dépôt appelle « ténancy partagée » (`202609280002`,
`shared_tenant_foundation`) porte sur `public.tenants` et
`public.tenant_memberships` : qui a le droit d'administrer quel espace. Il ne
porte pas sur les commandes.

### La preuve que le schéma est bien la frontière

`auth.users` est unique dans le projet. Avant `202609290001`, deux déclencheurs
`AFTER INSERT` sur `auth.users` coexistaient, l'un vers `faso_mode.profiles`,
l'autre vers `royal_shop.profiles`. Chaque inscription créait donc un profil
**dans les deux schémas** : les 10 marchands FasoMode étaient visibles dans la
liste des clients de Royal Shop (`202609290001:4-10`).

La correction a consisté à remplacer les deux déclencheurs par un aiguilleur
unique, `public.handle_new_user()`, qui lit le tenant déclaré à l'inscription.
C'est le genre de défaut qu'un cloisonnement par schéma rend visible tout de
suite, et qu'un cloisonnement par ligne aurait rendu beaucoup plus difficile à
voir.

## Trois noms, trois choses

La source de confusion la plus probable du dépôt. Un même client apparaît sous
trois graphies, et elles ne sont pas interchangeables.

| Niveau                | Valeur                    | Où c'est écrit                                 |
| --------------------- | ------------------------- | ---------------------------------------------- |
| Projet Supabase       | `cfzkeffycmwcigznmjgj`    | `README.md:7`, variable `SUPABASE_PROJECT_REF` |
| Schéma SQL            | `faso_mode`, `royal_shop` | `202609280005:7`, `202609280003:18`            |
| `public.tenants.slug` | `faso-mode`, `royal-shop` | `202609280002:65-68`                           |

Le schéma utilise un **tiret bas**, le slug un **tiret**. La contrainte de
`slug` l'impose : `check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')`
(`202609280002:4`), donc un `faso_mode` y serait refusé.

`202609290001:43` fait la conversion d'un côté,
`replace(v_tenant, '_', '-')`. De l'autre, les fonctions d'administration
demandent le slug avec le tiret : `public.is_tenant_admin('faso-mode')`
(`202609300001:124`). Les deux graphies sont donc **réellement** en circulation
dans le code, et il faut les connaître toutes les deux.

## Ce qui vit dans `public`

Vingt et une tables, créées par les migrations. C'est le périmètre de la
plateforme : tenancy, sites, agence, MGS Account, facturation, support.

### Tenancy et sites

| Table                | Migration         | Rôle                                                                 |
| -------------------- | ----------------- | -------------------------------------------------------------------- |
| `tenants`            | `202609280002:1`  | un espace client ; deux lignes insérées, `faso-mode` et `royal-shop` |
| `tenant_memberships` | `202609280002:11` | rôles `owner` / `admin` / `customer` par espace                      |
| `sites`              | `202609280001:2`  | déploiements ; porte `tenant_id` et `last_seen_at`                   |
| `site_credentials`   | `202609280001:3`  | `key_id` public, `secret_hash` SHA-256, `rotated_at`, `revoked_at`   |
| `platform_admins`    | `202609290007:15` | registre des administrateurs de la plateforme                        |

### MGS Account

| Table                | Migration         | Rôle                                                                  |
| -------------------- | ----------------- | --------------------------------------------------------------------- |
| `mgs_profiles`       | `202609290002:25` | le compte client commun, référencé par les commandes des deux schémas |
| `mgs_account_stores` | `202609290002:48` | agrégat « vos boutiques »                                             |

### Agence, facturation, support, exploitation

| Table                   | Migration          |
| ----------------------- | ------------------ |
| `agency_settings`       | `202609280006:12`  |
| `agency_services`       | `202609290015:28`  |
| `agency_requests`       | `202609290015:83`  |
| `agency_request_events` | `202609290015:164` |
| `agency_offers`         | `202609280006:21`  |
| `billing_plans`         | `202609290010:29`  |
| `billing_subscriptions` | `202609290010:50`  |
| `billing_invoices`      | `202609290010:76`  |
| `billing_invoice_lines` | `202609290010:104` |
| `billing_settings`      | `202609290010:120` |
| `tickets`               | `202609280001:5`   |
| `announcements`         | `202609280001:4`   |
| `leads`                 | `202609280001:6`   |
| `api_request_log`       | `202609280001:7`   |

`public.profiles` **n'existe pas** dans ce projet. Le `public.profiles` que le
connecteur agence exige est une table de la base **du site client**, pas de la
plateforme. Les deux homonymes n'ont rien à voir ; c'est une source de
confusion quand on lit les quatre dépôts côte à côte.

Les fonctions de `public` sont le troisième étage : 30 fonctions, dont la série
`mgs_*` et `my_mgs_*` qui font le lien avec les schémas clients.

| Fonction                                                                              | Migration                                                  | Rôle                                                          |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------- |
| `mgs_account_for`, `mgs_ensure_profile`, `mgs_sync_identity`                          | `202609290002`                                             | résolution et synchronisation d'un compte                     |
| `mgs_ensure_profile_for`, `mgs_site_for_tenant`, `mgs_note_order`, `mgs_record_order` | `202609290004`                                             | automatisation à la commande                                  |
| `my_mgs_profile`, `my_mgs_orders`, `my_mgs_stores`                                    | `202609290002:163`, `202609290003:216`, `202609290003:241` | lecture de l'espace client                                    |
| `is_platform_admin`, `is_tenant_admin`, `has_tenant_role`                             | `202609290007`, `202609290008:15`, `202609280002:45`       | les trois origines d'administration                           |
| `handle_new_user`                                                                     | `202609290001:18`                                          | aiguilleur d'inscription vers le bon schéma                   |
| `table_manquante`, `derniere_migration`, `purger_journaux`                            | `202609290011:11`, `:30`, et purge                         | sonde et exploitation                                         |
| `api_requete_admise`                                                                  | `202609300002:195`                                         | limitation de débit atomique, sur chaque requête authentifiée |

`is_tenant_admin` est `SECURITY DEFINER` précisément parce que les schémas clients
n'ont pas les droits de lecture sur `public` (`202609290008:12-14`). C'est le
mécanisme qui rend la frontière tenable : les fonctions de `public` traversent,
les requêtes directes des boutiques, non.

## Ce qui vit dans un schéma client

### `royal_shop` — 12 tables

Créées par `202609280003_royal_shop_schema.sql`.

| Table                               | Rôle                                                   |
| ----------------------------------- | ------------------------------------------------------ |
| `profiles`                          | profils clients et marchands, `slug` de boutique       |
| `products`                          | catalogue, avec `is_active` piloté par la RLS publique |
| `categories`                        | 5 catégories                                           |
| `cities`, `neighborhoods`           | 26 villes, 155 quartiers — voir la réserve ci-dessous  |
| `orders`, `order_items`             | commandes ; `orders` porte `mgs_account_id`            |
| `payment_methods`, `payment_proofs` | moyens de paiement et preuves                          |
| `transport_companies`               | transporteurs, rattachés à une ville                   |
| `settings`                          | réglages de la boutique, 3 lignes                      |
| `auth_rate_limit_events`            | limitation anti-force brute de l'inscription           |

Trois types énumérés : `order_status`, `delivery_type`, `proof_status`
(`202609280003:34-39`).

Quatorze fonctions dans `202609280003`, dont les points d'entrée applicatifs
`place_order`, `submit_payment_proof`, `review_payment_proof`,
`admin_dashboard_stats`, et les gardes `is_admin` et `tenant_id`. Deux viendront
de l'après : `my_mgs_orders()` (`202609290003:64`) et `set_order_mgs_account()`
(`202609290004:100`). Seize au total.

RLS : les 12 tables ont `enable row level security` (`202609280003:217-227` et
`:559`), tenues par 22 politiques. Le cloisonnement est ici **par privilège** :
`anon` et `authenticated` n'ont que des `SELECT` ou des `INSERT` /
`UPDATE` / `DELETE` nommés, et `202609280004`, onze lignes, n'accorde le droit complet qu'à
`service_role`.

### `faso_mode` — 16 tables

Créées par `202609280005_faso_mode_schema.sql`, extraites du projet source
`gprjiaoawnhihtxgdepy`.

| Table                                 | Rôle                                                |
| ------------------------------------- | --------------------------------------------------- |
| `profiles`                            | clients identifiés par **téléphone**, pas par email |
| `products`                            | catalogue                                           |
| `orders`, `order_items`               | commandes ; `orders` porte `mgs_account_id`         |
| `cart_items`                          | paniers                                             |
| `addresses`                           | adresses de livraison                               |
| `messages`                            | conversations WhatsApp                              |
| `notifications`, `notification_state` | notifications et état lu/non lu                     |
| `stock_items`, `stock_movements`      | stock et mouvements                                 |
| `ledger_entries`                      | journal comptable                                   |
| `rfqs`                                | demandes de devis entrantes                         |
| `site_settings`                       | coordonnées, conditions de retrait, charte          |
| `admin_gate_attempts`                 | verrouillage anti-force brute de l'administration   |
| `whatsapp_otp_challenges`             | défis OTP, `code_hash`, `attempts`, `expires_at`    |

Dix fonctions : sept dans `202609280005`, plus `mgs_profile_for_phone()` et
`my_mgs_orders()` (`202609290003:114` et `:179`), plus
`set_order_mgs_account()` (`202609290004:127`). `is_fasomode()` et
`current_profile_phone()` sont les deux plus utilisées — cette dernière est
appelée par la quasi-totalité des politiques du schéma
(`202609300001:133-136`).

RLS : les 16 tables ont `enable row level security` (`202609280005:487-502`),
tenues par 33 politiques (`202609300001:830`, qui compte seize tables et
trente-trois politiques).

> **Réserve.** Le « 16 tables, 33 politiques » du `README.md:11` est exact. Le
> détail des lignes — 10 comptes, 6 produits, 4 commandes, 32 paniers,
> 52 messages, 1 réglage de boutique — décrit un import de données qui n'est
> dans aucune migration, et n'est donc pas reconstituable ici.

> **Réserve sur `royal_shop`.** Le « 26 villes, 155 quartiers, 5 catégories,
> 3 réglages » du `README.md:9` relève du même cas : les graines de données sont
> explicitement **exclues** de la migration
> (`202609280003:10-13`, _« Deliberately omitted source data DML »_). Les tables
> et les politiques, elles, sont bien dans le fichier.

### Le même contrat, deux applications très différentes

Le contraste est instructif, parce que les deux clients n'ont pas le même niveau
de confiance envers le navigateur.

|                                | `royal_shop`                                             | `faso_mode`                                                           |
| ------------------------------ | -------------------------------------------------------- | --------------------------------------------------------------------- |
| Clé utilisée par le navigateur | `anon` / `authenticated`                                 | `anon` / `authenticated`                                              |
| `anon` lit                     | 7 tables en `SELECT`                                     | 3 tables en `SELECT` : `products`, `site_settings`, `stock_movements` |
| `authenticated`                | `INSERT` / `UPDATE` / `DELETE` sur 7 tables de catalogue | uniquement les tables listées en `202609300001` §1.2                  |
| Tables sans aucun droit direct | —                                                        | `admin_gate_attempts`, `whatsapp_otp_challenges`                      |
| `service_role`                 | tout, via `202609280004`                                 | tout, via `202609300001:594-595`                                      |

La boutique mobile FaseMode lit et écrit `faso_mode` **en direct** depuis son
JavaScript, sans passer par la plateforme : `EXPO_PUBLIC_SUPABASE_SCHEMA=faso_mode`
et la clé `anon` (`202609300001:427-430`). C'est pourquoi le durcissement de ce
schéma est aussi soigné que celui de `public`.

## Le modèle de sécurité d'un schéma client

Il tient en deux barrières indépendantes, et l'ordre compte.

1. **les droits SQL** — ce que le rôle a le droit de faire ;
2. **la RLS** — quelles lignes il peut voir parmi celles qu'il a le droit de
   toucher.

`202609300001:75-79` est explicite : _« Ordre d'application : RLS d'abord,
privilèges ensuite. Une RLS sans privilège ne filtre rien (PostgREST renvoie
simplement "permission denied"), un privilège sans RLS laisse passer. »_

### Le piège que la RLS ne ferme pas

`202609280005:556-561` accordait `GRANT ALL` sur **toutes** les tables de
`faso_mode` à `anon`, `authenticated` et `service_role`, et sur les
`alter default privileges` correspondants.

`GRANT ALL` sur une table, c'est `SELECT, INSERT, UPDATE, DELETE, TRUNCATE,
REFERENCES, TRIGGER`. Or la RLS ne filtre que les quatre premiers
(`202609300001:13-15`). **`TRUNCATE`, `REFERENCES` et `TRIGGER` passent donc
sous la RLS, et aucune politique ne peut les arrêter.**

Conséquence, mesurée sur une base de recette (`202609300001:22-24`) : une seule
requête `TRUNCATE faso_mode.products CASCADE` en rôle `anon` vidait le
catalogue, les demandes de devis, le stock et les mouvements de stock. Un
`TRUNCATE faso_mode.ledger_entries` effaçait le journal comptable. Un
`TRUNCATE faso_mode.messages` effaçait toutes les conversations.

`202609300001:26-33` ajoute le second problème, plus discret : les
`alter default privileges` faisant le même, **toute table ajoutée demain**
hériterait de `ALL` pour `anon` sans qu'aucune migration ne soit écrite. Le
trou se referme tout seul en mal.

`202609300001` corrige les deux : un `revoke all on all tables in schema
faso_mode from anon, authenticated` sans héritage (`:424`), puis exactement ce
que le code lit et écrit, table par table, et un bloc de droits par défaut qui
referme la porte aux objets futurs (§4, `:683-723`).

C'est le précédent à connaître pour tout nouveau schéma client : **un `GRANT
ALL` par héritage, c'est un `TRUNCATE` accordé à tout le monde.** Le
`202609290016` applique le même raisonnement à `public.tickets`.

### Les trois origines d'administration

Un schéma client ne reconnaît pas une seule source d'administration. Il en
reconnaît trois, et les trois doivent rester alignées.

| Origine                          | Fonction                                           | Introduite par                 |
| -------------------------------- | -------------------------------------------------- | ------------------------------ |
| registre plateforme              | `public.is_platform_admin()`                       | `202609290007`                 |
| rôle historique du schéma        | `royal_shop.is_admin()`, `faso_mode.is_fasomode()` | `202609280003`, `202609280005` |
| administrateur nommé de l'espace | `public.is_tenant_admin('<slug>')`                 | `202609290008:15`              |

`202609300001:108-115` raconte pourquoi la troisième existe : en recopiant le
corps de `faso_mode.is_fasomode()` d'après `202609280005`, on aurait supprimé
les deux origines ajoutées entre-temps par `202609290007` et `202609290008`, et
verrouillé l'administrateur de la plateforme hors de la boutique. **Recopier un
corps de fonction d'une version antérieure est un effacement silencieux.**

### `search_path`

Toutes les fonctions des schémas clients portent `set search_path = ''`, et
toutes leurs références sont qualifiées (`202609280003:169`, et pour `faso_mode`
`202609300001:97-103`). Six fonctions de `202609280005` avaient
`SET search_path TO 'faso_mode'` ; `202609300001:53-58` explique que ce n'était
pas encore exploitable — `anon` ne pouvait pas créer d'objet dans le premier
schéma du chemin parce que `202609280005:8` fait `revoke all on schema
faso_mode from public` — mais qu'un simple `grant create` suffirait.

## Ce qui déborde du schéma

Trois choses ne sont pas dans le schéma du client, et sont donc à traiter à part
lors d'une migration ou d'un ajout.

**`storage.objects`.** Les buckets sont globaux au projet. L'isolation passe par
le **nom** du bucket, pas par le schéma. Préfixes utilisés :

| Client     | Buckets                                                                                                                 |
| ---------- | ----------------------------------------------------------------------------------------------------------------------- |
| Royal Shop | `royal-product-images` (public), `royal-payment-proofs` (privé) — `202609280003:503-506`                                |
| FasoMode   | `faso-product-images` (public), `faso-payment-proofs` (privé), `faso-chat-attachments` (privé) — `202609280005:563-567` |

Leurs politiques vivent sur `storage.objects`, donc hors du schéma client : 6
pour Royal Shop, 8 pour FasoMode, et chacune est contrainte par
`bucket_id = '...'`. Les politiques de bucket privé qui appellent
`royal_shop.is_admin()` ou `faso_mode.current_profile_phone()` sont le seul point
où une politique `storage` traverse la frontière de schéma.

**`auth.users`.** Partagé, comme vu plus haut. Le seul déclencheur qui s'y
rattache est `public.handle_new_user()` (`202609290001:18`) ;
`royal_shop.handle_new_user()` et `faso_mode.handle_new_user()` existent mais
sont **orphelines** depuis que l'aiguilleur les a remplacées
(`202609300001:170-179`).

**`supabase_realtime`.** La publication est unique au projet. L'appartenance se
fait table par table, avec le schéma qualifié : 9 tables `royal_shop` et 10
tables `faso_mode` (`202609280003:596-629`, `202609280005:580-586`). Les deux
blocs sortent sans erreur si la publication n'existe pas.

## Les points de couture

C'est la partie à lire avant d'ajouter un client. Ces endroits nomment
`royal_shop` et `faso_mode` **en dur** dans du code `public`. Les corriger
ajoute un client ; les oublier, et le client muet.

### 1. `public.my_mgs_orders()` — le plus structurant

`202609290003:216-232` :

```sql
select * from royal_shop.my_mgs_orders() where mgs_account_id = (select auth.uid())
union all
select * from faso_mode.my_mgs_orders() where mgs_account_id = (select auth.uid())
```

`public.my_mgs_stores()` (`202609290003:241-273`) répète le même `union all`,
puis joint le résultat à `public.tenants` sur `slug`.

Les deux portent `SECURITY DEFINER` et filtrent **deux fois** : une fois dans la
fonction de schéma, une fois sur l'identifiant renvoyé (`202609290003:211-215`,
_« Deux filtres indépendants, donc »_). Cette redondance est délibérée et
doit survivre à l'ajout d'une troisième branche.

### 2. `public.handle_new_user()` — l'aiguilleur d'inscription

`202609290001:21-25` : la liste des tenants acceptés est littérale, et le
repli est `faso_mode` :

```sql
v_tenant text := coalesce(new.raw_user_meta_data->>'tenant', 'faso_mode');
if v_tenant not in ('faso_mode', 'royal_shop') then
  v_tenant := 'faso_mode';
end if;
```

Un client ajouté ici est un client dont chaque inscription crée un profil dans
le mauvais schéma.

### 3. `royal_shop.tenant_id()` et `public.mgs_note_order()`

`royal_shop.tenant_id()` résout le slug `'royal-shop'` en dur
(`202609280003:802-813`), et `public.mgs_note_order()` est appelé avec son
résultat (`202609290004:116`). Un nouveau client a besoin de son équivalent,
sinon le rattachement de la commande à l'espace se fait sur le mauvais tenant.

### 4. `faso_mode.is_fasomode()` et `public.is_tenant_admin()`

`faso_mode.is_fasomode()` nomme `'faso-mode'` en dur
(`202609300001:124`). Chaque schéma client a sa propre fonction d'administration,
et c'est elle qui est appelée par ses politiques.

### 5. La sonde `/api/health`

Deux listes, deux mécanismes. `TABLE_SANTE` passe par
`public.table_manquante`, qui teste `to_regclass('public.' || nom)`
(`202609290011:22`) et ne voit donc que `public`. `TABLES_FASO_MODE` est une
liste séparée de seize tables, avec un mécanisme distinct
(`app/api/health/route.ts:104-114`, `:126`).

**`royal_shop` n'est dans aucune des deux listes.** C'est vérifiable dans le
code : `app/api/health/route.ts` ne contient aucune occurrence de `royal_shop`.
Un déploiement arrêté avant `202609280003` ne serait pas signalé par ce côté de
la sonde. À corriger dans le même lot que l'ajout d'un troisième client.

## Le coût d'une migration

### Ce que le dépôt fait, et ce qu'il ne fait pas

**Il n'existe aucun `ALTER ... SET SCHEMA` dans les vingt-cinq migrations.**
Vérifiable par recherche. Les deux schémas clients n'ont donc pas été produits
en déplaçant des tables depuis `public` : ils ont été **générés** en SQL
qualifié, depuis le schéma de chaque projet source. `202609280003:1-8` le dit :
le fichier est _« Generated from the six ordered Royal Shop migrations »_, avec
les empreintes SHA-256 des entrées, et _« No data is copied »_.
`202609280005:1-3` est le même procédé pour FasoMode, avec l'empreinte du
snapshot cataloguée.

C'est la réponse honnête à la question « que coûte un `ALTER ... SET SCHEMA` » :
**elle ne se pose pas dans l'historique de ce dépôt.** Le coût d'un vrai
déplacement de tables n'a jamais été payé ici, et n'a donc pas été mesuré.

Ce qui reste vrai, et qui est vérifiable : voici la liste de ce que les
migrations traitent explicitement pour un schéma client. Un déplacement réel
devrait la reprendre entière, et chacune de ces lignes a déjà coûté un correctif
quand elle a été oubliée.

### La liste, dans l'ordre d'application observé

| #   | Ce qu'il faut faire                                                                    | Où c'est fait pour Royal Shop | Où c'est fait pour FasoMode                       |
| --- | -------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------------- |
| 1   | Créer le schéma, fermer `public`, accorder `USAGE`                                     | `:18`, `:540`                 | `:7-9`                                            |
| 2   | Créer les tables, les index, les types énumérés                                        | `:41-156`, `:549`             | `:11-285`                                         |
| 3   | Poser `enable row level security` sur chaque table                                     | `:217-227`, `:559`            | `:487-502`                                        |
| 4   | Écrire les politiques, table par table                                                 | 22 politiques, `:229-289`     | 33 politiques                                     |
| 5   | Créer les buckets et les politiques `storage.objects`                                  | `:503-538`, 6 politiques      | `:563-578`, 8 politiques                          |
| 6   | Donner le droit minimal à `anon` et `authenticated`, en nommant les tables             | `:540-547`                    | `:464-466` après le `revoke` de `:424`            |
| 7   | Donner le droit complet à `service_role` seulement                                     | `202609280004`, 5 lignes      | `202609300001:594-595`                            |
| 8   | Refermer les `alter default privileges`                                                | `202609280004:6-11`           | `202609300001:683-723`                            |
| 9   | Ajouter la colonne `mgs_account_id` sur `orders`, `references public.mgs_profiles(id)` | `202609290003:23-25`          | `202609290003:96-98`                              |
| 10  | Écrire la fonction de rattachement de la commande et son déclencheur                   | `202609290004:100-123`        | `202609290004:127-162`                            |
| 11  | Écrire la fonction de lecture des commandes du compte                                  | `202609290003:64-89`          | `202609290003:179-205`                            |
| 12  | Écrire la garde d'administration du schéma                                             | `royal_shop.is_admin()`       | `faso_mode.is_fasomode()`, `202609300001:116-130` |
| 13  | Résoudre le slug du tenant, en `SECURITY DEFINER`                                      | `royal_shop.tenant_id()`      | via `public.is_tenant_admin('faso-mode')`         |
| 14  | Joindre les tables à `supabase_realtime`                                               | `:596-629`, 9 tables          | `:580-586`, 10 tables                             |
| 15  | Écrire la ligne de `public.tenants` et de `public.sites`                               | `202609280002:65-79`          | idem                                              |
| 16  | Brancher l'inscription : aiguilleur + ligne `tenant_memberships`                       | `202609290001:18-50`          | idem                                              |
| 17  | Ajouter les branches dans `public.my_mgs_orders()` et `public.my_mgs_stores()`         | `202609290003:216-273`        | idem                                              |
| 18  | Ajouter le schéma à la sonde `/api/health`                                             | **absent**                    | `app/api/health/route.ts:126`                     |
| 19  | Durcir `search_path` : `set search_path = ''` et références qualifiées                 | `:169` et suivantes           | `202609300001:97-103`                             |

### Le coût, en une phrase

Une **`ALTER ... SET SCHEMA`** ne déplace qu'un nom. Les dix-neuf lignes
ci-dessus, si. Et il y en a deux qui coûtent à elles seules plus que tout le
reste : **`public.my_mgs_orders()` et `public.my_mgs_stores()`** (ligne 17). Ce sont
les seules fonctions qui franchissent volontairement la frontière pour
« toutes les boutiques confondues » ; un nouveau client y est invisible tant
qu'elles ne sont pas réécrites, et l'espace client du nouveau client affichera un
tableau vide sans la moindre erreur.

### Ce qui n'a pas été vérifié

- **Le coût en temps et en risque n'est pas mesuré.** Aucune migration de ce
  type n'a eu lieu dans ce dépôt. Les dix-neuf lignes sont un inventaire de
  surface, pas une estimation.
- **Aucune donnée n'a été déplacée.** `202609280003:8` est formel : _« No data is
  copied »_. Les lignes métier — villes, quartiers, produits — sont importées
  par un canal qui n'est pas dans ce dépôt.
- **La bascule applicative n'est pas documentée.** Le `README.md:19` et
  `README.md:51` disent qu'elle ne doit pas être faite avant validation de
  l'accès inter-tenant, d'Auth, de Storage, de Realtime et du connecteur MGS.
  Aucune procédure n'est écrite. C'est le sujet de
  `DEPLOIEMENT-ET-SECRETS.md` pour le déploiement ; la procédure de bascule d'un
  site, elle, n'existe nulle part.
- **Le Data API n'est pas documenté.** Le `README.md:7` affirme que les
  schémas isolés sont « appliqués et exposés au Data API ». Aucun fichier du
  dépôt ne configure cela : c'est un réglage de l'API de gestion du projet.
  Vérifiable uniquement sur le projet.

## Voir aussi

- [`ETAT-DU-PROJET.md`](ETAT-DU-PROJET.md) — ce qui est déployé, ce qui bloque
- [`APPLIQUER-MGS-ACCOUNT.md`](APPLIQUER-MGS-ACCOUNT.md) — appliquer le MGS
  Account, et pourquoi `public.mgs_profiles` se remplit paresseusement
- `supabase/migrations/` — la source de vérité
- `supabase/migrations/202609300001_durcir_faso_mode.sql` — le durcissement d'un
  schéma client, expliqué ligne à ligne. C'est le fichier à lire avant d'écrire
  le moindre objet dans un schéma client.
