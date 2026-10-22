-- Verifie que seuls owner et administrator gardent les droits boutiques globaux.
-- Toutes les lignes de test sont annulees avec la transaction.
begin;

insert into public.platform_admins (email, role)
values
  ('owner-scope-test@mgs.local', 'owner'),
  ('administrator-scope-test@mgs.local', 'administrator'),
  ('support-scope-test@mgs.local', 'support'),
  ('developer-scope-test@mgs.local', 'developer'),
  ('accounting-scope-test@mgs.local', 'accounting'),
  ('read-only-scope-test@mgs.local', 'read_only');

set local role authenticated;

do $$
declare
  v_test record;
  v_claims text;
  v_subject uuid := pg_catalog.gen_random_uuid();
begin
  for v_test in
    select *
    from (values
      ('owner-scope-test@mgs.local', true),
      ('administrator-scope-test@mgs.local', true),
      ('support-scope-test@mgs.local', false),
      ('developer-scope-test@mgs.local', false),
      ('accounting-scope-test@mgs.local', false),
      ('read-only-scope-test@mgs.local', false)
    ) as roles(email, acces_global_attendu)
  loop
    v_claims := pg_catalog.jsonb_build_object(
      'sub', v_subject,
      'role', 'authenticated',
      'email', v_test.email
    )::text;
    perform pg_catalog.set_config('request.jwt.claims', v_claims, true);

    if public.is_platform_admin() is distinct from v_test.acces_global_attendu then
      raise exception 'Le role % a obtenu un acces global boutiques inattendu.', v_test.email;
    end if;
    if faso_mode.is_fasomode() is distinct from v_test.acces_global_attendu then
      raise exception 'Le role % a un acces Faso Mode inattendu.', v_test.email;
    end if;
    if royal_shop.is_admin() is distinct from v_test.acces_global_attendu then
      raise exception 'Le role % a un acces Royal Shop inattendu.', v_test.email;
    end if;
  end loop;
end;
$$;

rollback;
