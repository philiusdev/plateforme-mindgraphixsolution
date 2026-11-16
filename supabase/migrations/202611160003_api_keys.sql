-- Cles API des sites : la cle `mgs_api_...` que le site presente dans ses
-- integrations, distincte des identifiants techniques (site_credentials).
--
-- 202611160003_api_keys.sql
--
-- Chaque site client possede deja une paire cle/secret dans site_credentials
-- (202609280001), que `authenticateSite()` verifie a chaque requete : cette
-- table-la n'est pas touchee. `api_keys` couvre l'autre besoin : une cle API
-- « produit » par site, transmissible a une integration, renouvelable sans
-- toucher a la paire technique, avec la liste des cles (actives comme
-- revoquees, en audit) dans la console.
--
-- Invariants tenus par la base, pas par l'application :
--   - une seule cle active par site (index partiel unique) ;
--   - la rotation est atomique : revocation de l'ancienne et insertion de la
--     nouvelle ont lieu dans la meme transaction (rotater_cle_api_site) ;
--   - le secret ne quitte jamais le serveur : la base n'en garde que le
--     SHA-256 hexadecimal (key_hash), compare en temps constant par
--     `lib/api-keys.ts` ; AES n'est volontairement pas applique au secret.
--
-- `key_id_encrypted` porte le prefixe public de la cle (les 16 premiers
-- caracteres, `mgs_api_` suivi de 8 caracteres aleatoires) : il sert a
-- reconnaitre la cle dans la console et a parler d'elle au support sans
-- divulguer quoi que ce soit. Il ne contient pas le secret et ne permet pas
-- de le reconstruire. Le nom de colonne suit le schema cible ; aucun
-- chiffrement AES n'y est applique, decision assumee de la plateforme.
--
-- RLS : activee, aucun acces a `anon` ni `authenticated` ; seule la cle
-- `service_role` lit et ecrit. Aucune politique n'est posee : personne
-- d'autre ne voit les lignes, et la console passe par service_role.

begin;

create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  label text check (label is null or char_length(label) between 1 and 120),
  key_id_encrypted text,
  key_hash text not null unique check (key_hash ~ '^[a-f0-9]{64}$'),
  active boolean not null default true,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index if not exists api_keys_site_created_idx
  on public.api_keys (site_id, created_at desc);
create index if not exists api_keys_tenant_created_idx
  on public.api_keys (tenant_id, created_at desc);

-- Une seule cle active par site. Les lignes revoquees (active = false) ne
-- sont pas soumises a l'index : l'historique est conserve pour l'audit.
create unique index if not exists api_keys_une_active_par_site
  on public.api_keys (site_id)
  where active;

alter table public.api_keys enable row level security;
revoke all on public.api_keys from anon, authenticated;
grant select, insert, update, delete on public.api_keys to service_role;

comment on table public.api_keys is
  'Cles API des sites (mgs_api_...). Une cle active par site ; la rotation revoque l''ancienne dans la meme transaction. Le secret n''est jamais stocke, seul son empreinte SHA-256 l''est.';
comment on column public.api_keys.key_hash is
  'SHA-256 hexadecimal du jeton complet. La comparaison se fait en temps constant (lib/api-keys.ts).';
comment on column public.api_keys.key_id_encrypted is
  'Prefixe public identifiant la cle dans la console (affichage). Ne contient pas le secret ; AES volontairement non applique.';
comment on column public.api_keys.active is
  'true pour la seule cle en vigueur du site. Une ligne revoquee garde active = false et revoked_at renseigne (audit).';
comment on column public.api_keys.last_used_at is
  'Horodatage du dernier appel authentifie avec cette cle. NULL tant qu''elle n''a jamais servi.';

-- Rotation atomique d'un site : revocation de l'ancienne cle active,
-- insertion de la nouvelle, dans une seule transaction sous verrou de la
-- ligne du site. `service_role` seul peut l'appeler.
create or replace function public.rotater_cle_api_site(
  p_site_id uuid,
  p_tenant_id uuid,
  p_label text,
  p_key_id_encrypted text,
  p_key_hash text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cree_id uuid;
  v_cree_at timestamptz;
begin
  if p_site_id is null
     or p_tenant_id is null
     or (p_label is not null and char_length(p_label) > 120)
     or p_key_id_encrypted is null
     or char_length(p_key_id_encrypted) > 64
     or p_key_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Parametres de rotation invalides.' using errcode = '22023';
  end if;

  -- Le site doit exister et appartenir au tenant annonce : empeche
  -- d'inscrire une cle sous un tenant arbitraire.
  perform 1
    from public.sites
   where id = p_site_id
     and tenant_id = p_tenant_id
     for update;
  if not found then
    return jsonb_build_object('resultat', 'site_introuvable');
  end if;

  update public.api_keys
     set active = false,
         revoked_at = now()
   where site_id = p_site_id
     and active;

  insert into public.api_keys (site_id, tenant_id, label, key_id_encrypted, key_hash)
  values (p_site_id, p_tenant_id, nullif(btrim(p_label), ''), p_key_id_encrypted, p_key_hash)
  returning id, created_at into v_cree_id, v_cree_at;

  return jsonb_build_object(
    'resultat', 'cle_api_rotationnee',
    'id', v_cree_id,
    'created_at', v_cree_at
  );
end;
$$;

revoke all on function public.rotater_cle_api_site(uuid, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.rotater_cle_api_site(uuid, uuid, text, text, text)
  to service_role;

commit;
