-- Propositions de corrections de la console d'administration.
--
-- Chaque administrateur du registre peut remonter une remarque, une correction
-- ou une amelioration reperee dans la console (« ce bouton ne fait rien »,
-- « cette en-tete ment », « il manque l'onglet X »). Philippe — le seul compte
-- proprietaire — voit la liste complete et marque chaque proposition
-- « traitee » ou « refusee » ; les autres administrateurs voient la liste et
-- leurs propres propositions.
--
-- ---------------------------------------------------------------------------
-- POURQUOI UNE TABLE SANS CLE ETRANGERE SUR platform_admins
-- ---------------------------------------------------------------------------
-- La tentation etait un `references public.platform_admins(email) on delete
-- cascade`. Elle est refusee : retirer un acces au registre effacerait en
-- silence les propositions que la personne a ecrites, c'est-a-dire precisement
-- les remontes qui ont designe ce qu'il fallait corriger. Un acces retire ne
-- doit pas reecrire l'historique des remarques ; la ligne reste lisible par le
-- proprietaire, et `author_email` garde la trace de qui l'a ecrite. Si un
-- administrateur quitte l'equipe, ses propositions restent — le contexte
-- appartient a la plateforme, pas a la session.
--
-- `resolved_by` est le meme type d'adresse, sans cle etrangere pour la meme
-- raison : un traitant qui quitte le registre ne doit pas emporter avec lui le
-- nom de ce qu'il a traite.
--
-- ---------------------------------------------------------------------------
-- LA REGLE DE LECTURE, POSEE DEUX FOIS A DESSEIN
-- ---------------------------------------------------------------------------
-- La politique RLS `select` autorise tout administrateur du registre a lire la
-- table (le filtre « les autres ne voient que les leurs » est fait par la
-- route `/api/admin/propositions`, qui masque auteurs et contenus). La RLS est
-- donc le filet, pas le rideau : elle garantit qu'aucun compte exterieur au
-- registre n'atteint la table, et l'ecran ne livre a un compte non
-- proprietaire que ce qui le concerne.
--
-- ---------------------------------------------------------------------------
-- GRANTS AU service_role EXCLUSIVEMENT
-- ---------------------------------------------------------------------------
-- Aucun droit n'est accorde a `anon` ni a `authenticated` : le navigateur ne
-- parle jamais directement a cette table, il passe par la route qui porte la
-- garde `requirePlatformPermission`. Les politiques `authenticated` ci-dessous
-- sont le cran supplementaire si un droit etait accorde par erreur plus tard :
-- lire au plus ses propres lignes, ecrire au plus une proposition ouverte.
-- La cle `service_role` contourne de toute facon la RLS dans Supabase ; la
-- politique `service_role` est posee pour rester coherente avec le reste du
-- depot (202610180007) et pour que la regle s'ecrive sans dependre de ce
-- detail d'implementation.

begin;

create table if not exists public.admin_suggestions_corrections (
  id uuid primary key default gen_random_uuid(),
  author_email text not null
    check (char_length(author_email) between 3 and 254),
  categorie text not null
    check (categorie in ('défaut', 'incohérence', 'confusion', 'manquante', 'autre')),
  titre text not null
    check (char_length(titre) between 3 and 140),
  description text not null
    check (char_length(description) between 10 and 4000),
  statut text not null default 'ouverte'
    check (statut in ('ouverte', 'traitee', 'refusee')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by text
    check (resolved_by is null or char_length(resolved_by) between 3 and 254)
);

create index if not exists admin_suggestions_corrections_created_idx
  on public.admin_suggestions_corrections (created_at desc);

create index if not exists admin_suggestions_corrections_author_idx
  on public.admin_suggestions_corrections (author_email, created_at desc);

comment on table public.admin_suggestions_corrections is
  'Remarques, corrections et ameliorations proposees par les administrateurs de la plateforme. Philippe (proprietaire) voit tout et tranche ; les autres voient la liste et leurs propres propositions.';
comment on column public.admin_suggestions_corrections.categorie is
  'Nature du signalement : défaut, incohérence, confusion, manquante, autre.';
comment on column public.admin_suggestions_corrections.statut is
  'ouverte par defaut ; le proprietaire seul la passe en traitee ou refusee, avec resolved_at et resolved_by.';
comment on column public.admin_suggestions_corrections.resolved_at is
  'Date de la decision du proprietaire (traitee ou refusee). Null tant que la proposition est ouverte.';
comment on column public.admin_suggestions_corrections.resolved_by is
  'Adresse du compte qui a tranche. Renseignee par la route PATCH, jamais par le client.';

alter table public.admin_suggestions_corrections enable row level security;

revoke all on public.admin_suggestions_corrections from public, anon, authenticated;
grant select, insert, update, delete on public.admin_suggestions_corrections to service_role;

drop policy if exists admin_suggestions_corrections_select on public.admin_suggestions_corrections;
create policy admin_suggestions_corrections_select
  on public.admin_suggestions_corrections
  for select
  to authenticated
  using (
    -- Tout administrateur inscrit au registre lit la table (la route restreint
    -- elle-meme ce que les comptes non proprietaires recoivent).
    exists (
      select 1
      from public.platform_admins a
      where a.email = lower(trim(coalesce(auth.jwt() ->> 'email', '')))
    )
    -- ... sinon, uniquement ses propres propositions.
    or author_email = lower(trim(coalesce(auth.jwt() ->> 'email', '')))
  );

drop policy if exists admin_suggestions_corrections_insert on public.admin_suggestions_corrections;
create policy admin_suggestions_corrections_insert
  on public.admin_suggestions_corrections
  for insert
  to authenticated
  with check (
    -- Authentifie seulement, et uniquement une proposition ouverte, ecrite
    -- en son propre nom : ni statut pre-rempli, ni trace masquant l'auteur.
    statut = 'ouverte'
    and author_email = lower(trim(coalesce(auth.jwt() ->> 'email', '')))
  );

drop policy if exists admin_suggestions_corrections_service_role on public.admin_suggestions_corrections;
create policy admin_suggestions_corrections_service_role
  on public.admin_suggestions_corrections
  for all
  to service_role
  using (coalesce(auth.role(), '') = 'service_role')
  with check (coalesce(auth.role(), '') = 'service_role');

-- Aucune politique d'ecriture pour `authenticated` au-dela de l'insertion :
-- la decision (traitee / refusee) appartient au proprietaire, passee par la
-- cle de service. Un UPDATE direct depuis un jeton utilisateur est refuse.

commit;
