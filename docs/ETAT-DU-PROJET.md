# Où en est le projet

Référence pour savoir ce qui est en place, ce qui ne l'est pas, et où aller
ensuite. Les secrets ne sont pas ici : ils sont dans les secrets GitHub et dans
`.env.local`, jamais dans ce dépôt.

## Ce qui est déployé

| Système | Où | État |
|---|---|---|
| Squelette plateforme | Supabase `cfzkeffycmwcigznmjgj` | 10 migrations appliquées et enregistrées |
| MGS Account (Système B) | même projet | tables, RLS, déclencheurs appliqués et testés |
| Espace client | site vitrine, `/espace-client` | code poussé, **inaccessible tant que l'email ne part pas** |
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

`mindgraphix.bf` et `mindgraphixsolution.com` renvoient NXDOMAIN. Conséquences
en chaîne :

- Resend ne peut pas vérifier le domaine, donc pas d'envoi d'email possible
- sans email, l'inscription échoue et le lien de connexion ne part pas
- donc l'espace client est inaccessible, et aucun client ne peut créer de compte
- le site vitrine n'est par ailleurs joignable sur aucun domaine

Vérifier après enregistrement du domaine :

```bash
bash scripts/verifier-dns-resend.sh mindgraphix.bf
node scripts/configurer-resend.mjs
```

Tant que le domaine n'existe pas, la seule chose qui fonctionne est un test
limité à l'adresse du compte Resend.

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
| Resend | envoi d'email | `RESEND_API_KEY` |
| Vercel | hébergement | lié par projet, pas de secret ici |
