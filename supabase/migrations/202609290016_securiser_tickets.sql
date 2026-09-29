-- Durcissement des privileges sur les tables de confidentialite.
--
-- Pourquoi ce fichier existe
-- -------------------------
-- La migration 202609290010 a pose :
--   alter default privileges in schema public revoke all on tables from anon, authenticated;
-- Ce n'est correct que pour les tables creees ENSUITE. Les `default privileges`
-- ne retro-agissent pas sur les tables deja existantes, et `tickets`,
-- `announcements` et `leads` datent de 202609280001 : elles sont restees
-- avec le jeu de privileges heredite de la creation, c'est-a-dire
-- `arwdDxtm` pour `anon` ET pour `authenticated`.
--
-- Concretement, la cle publique `anon` -- celle publiee dans le JavaScript de
-- chaque boutique, donc lisible par n'importe quel visiteur -- portait :
--   * TRUNCATE : vider la table. Exploitable tel quel. La RLS ne filtre QUE
--     select/insert/update/delete ; truncate, references et trigger passent
--     au travers. C'etait le seul point de la liste que l'absence de
--     politique ne bloquait pas, parce que ces trois privileges ne sont pas
--     soumis a la RLS du tout.
--   * INSERT : deposer de fausses demandes de maintenance en son nom. Bloque
--     aujourd'hui par l'absence de politique, mais le droit etait la : une
--     seule politique ajoutee par erreur suffisait a ouvrir la table.
-- Les memes droits etaient detenus par `authenticated`, avec le meme risque
-- pour un client simplement connecte.
--
-- `anon` et `authenticated` n'ont aucun acces legitime a ces tables : toutes
-- les routes qui les lisent ou les ecrivent passent par `getAdminClient()`
-- (cle `service_role`). On retire donc tout, et on reautorise explicitement
-- `service_role` -- qui contourne la RLS -- sur le strict necessaire.
--
-- Ordre d'application : RLS d'abord, privileges ensuite. Une RLS sans privilege
-- ne filtre rien (PostgREST renvoie simplement « permission denied »), un
-- privilege sans RLS laisse passer. Il faut les deux.

-- ----------------------------------------------------------------------------
-- 1. public.tickets : demandes de maintenance des clients
-- ----------------------------------------------------------------------------
-- Contenu relu par le code avant de choisir les privileges :
--   * app/api/v1/tickets/route.ts : insert ... select("id") -> SELECT + INSERT
--   * app/api/admin/route.ts:186  : select (tableau de bord) -> SELECT
--   * app/api/admin/route.ts:405  : patch "ticket" (statut ouvert / en cours /
--     resolu) -> UPDATE
-- Aucun chemin de code ne supprime un ticket : le gestionnaire DELETE de
-- l'admin ne couvre que `announcements` et `agency_offers`. DELETE n'est donc
-- pas reoctroye ; la suppression en cascade d'un site (ON DELETE CASCADE) est
-- executee avec les droits du proprietaire de `tickets` et n'en a pas besoin.
alter table public.tickets enable row level security;

revoke all on public.tickets from anon, authenticated;

grant select, insert, update on public.tickets to service_role;

-- ----------------------------------------------------------------------------
-- 2. Le meme defaut sur les autres tables creees avant 202609290010
-- ----------------------------------------------------------------------------
-- `announcements` et `leads` etaient dans le meme cas que `tickets`, avec le
-- meme jeu `arwdDxtm` pour `anon` et `authenticated`. Meme audit du code :
--   * announcements : SELECT (app/api/v1/announcements/route.ts et
--     app/api/admin/route.ts:187), INSERT (route.ts:610),
--     DELETE (route.ts:660). Pas d'UPDATE.
--   * leads : SELECT (route.ts:185), INSERT (app/api/v1/leads/route.ts:61),
--     UPDATE (route.ts:405). Pas de DELETE.
alter table public.announcements enable row level security;
alter table public.leads enable row level security;

revoke all on public.announcements from anon, authenticated;
revoke all on public.leads from anon, authenticated;

grant select, insert, delete on public.announcements to service_role;
grant select, insert, update on public.leads to service_role;

-- `platform_admins` (registre des administrateurs plateforme) : la migration
-- 202609290007 avait deja retire insert/update/delete/truncate, mais la
-- migration 202609280001 avait laisse passer `references` et `trigger` -- deux
-- privileges sans usage, qui ne servent qu'a creer une cle etrangere ou un
-- declencheur en son nom propre. Elles sont retirees.
-- Le `select` de `authenticated` est CONSERVE : la politique existante
-- `platform_admins_lire_soi_meme` (lecture de sa seule ligne d'administrateur)
-- en a besoin, et `lib/platform-admin-auth.ts` s'en sert avec la session de
-- l'administrateur. Cette politique n'est pas touchee.
-- Le `select` de `anon` est retire : aucune politique ne s'adresse a `anon`
-- sur cette table, il ne pouvait donc rien lire, et le droit ne sert qu'a
-- laisser la table a un cheveu d'une politique de trop.
revoke all on public.platform_admins from anon;
revoke references, trigger on public.platform_admins from authenticated;
grant select on public.platform_admins to authenticated;

-- Sequence de `api_request_log`, la seule table du schema dont la cle est une
-- sequence. Le droit USAGE restait alors que la table elle-meme est fermee
-- depuis 202609290012 : droit sans usage, retire pour ne pas laisser un
-- compteur que l'on puisse consulter a travers.
revoke all on sequence public.api_request_log_id_seq from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Le piege `default privileges`, referme pour les deux proprietaires
-- ----------------------------------------------------------------------------
-- 202609290010 n'a pose la regle que pour le role qui executait la migration,
-- `postgres`. Or il existe un deuxieme proprietaire de droits par defaut dans
-- le schema public : `supabase_admin`, dont les droits par defaut sont
-- `anon=arwdDxtm, authenticated=arwdDxtm`. Toute table creee par ce role
-- recuperait donc exactement la faille qu'on vient de corriger table par
-- table, sans que la RLS ne la rattrape (truncate, notamment, ne passe pas
-- par la RLS).
--
-- Le bloc `do` ci-dessous est encapsule parce que `alter default privileges
-- for role <r>` exige d'etre membre de ce role : execute avec les droits
-- habituels de migration (`postgres`, qui n'est pas membre de
-- `supabase_admin`), il echouerait et bloquerait toute la migration. En cas
-- de refus, il se contente d'avertir et la migration continue ; il suffit
-- ensuite de relancer ces trois instructions avec un role superuser.
do $$
begin
  execute 'alter default privileges for role supabase_admin in schema public revoke all on tables from anon, authenticated';
  execute 'alter default privileges for role supabase_admin in schema public revoke all on sequences from anon, authenticated';
  execute 'alter default privileges for role supabase_admin in schema public revoke all on functions from anon, authenticated';
exception
  when insufficient_privilege then
    raise warning 'Supabase_admin : droits par defaut non revoques, role non membre. A relancer avec un role superuser.';
end;
$$;

alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Tables laissees accessibles, et pourquoi
-- ----------------------------------------------------------------------------
-- Ces tables gardent un droit pour `anon` ou `authenticated` : ce n'est pas un
-- oubli, c'est une politique metier existante, protegee par la RLS. Aucune de
-- leurs politiques n'est modifiee ici.
--
--   * public.tenants (select pour anon et authenticated)
--     Politique `public reads active tenants` (202609280002), volontairement
--     publique : c'est l'annuaire des boutiques actives, lu sans session. Ne
--     contient que id, slug, nom, statut et date de creation -- aucune donnee
--     client. La RLS ne laisse passer que les lignes `status = 'active'`.
--
--   * public.mgs_profiles (select pour authenticated)
--     Politique `clients read their own MGS profile` : `id = auth.uid()`.
--     Un client ne voit que son propre profil.
--
--   * public.mgs_account_stores (select pour authenticated)
--     Politique `clients read their own store history` : `profile_id =
--     auth.uid()`. Un client ne voit que son propre historique.
--
--   * public.tenant_memberships (select pour authenticated)
--     Politique `members read their tenant memberships` : `user_id =
--     auth.uid()`. Un client ne voit que ses propres adhesions.
--
-- Dans ces quatre cas, `authenticated` n'a que `select` : aucune ecriture, et
-- aucune fuite possible hors de la ligne de l'utilisateur authentifie.
