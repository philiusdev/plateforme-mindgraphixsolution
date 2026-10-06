do $$
declare
  target_schema text;
  found_table boolean := false;
  has_transport_companies boolean;
begin
  foreach target_schema in array array['public', 'faso_mode']
  loop
    if to_regclass(format('%I.rfqs', target_schema)) is null then
      continue;
    end if;

    select exists (
      select 1
      from information_schema.columns
      where table_schema = target_schema
        and table_name = 'site_settings'
        and column_name = 'transport_companies'
    )
    into has_transport_companies;

    if to_regclass(format('%I.site_settings', target_schema)) is null
      or not has_transport_companies
    then
      raise exception 'La table %.site_settings ou sa colonne transport_companies est absente.', target_schema;
    end if;

    found_table := true;

    execute format($ddl$
      create or replace function %1$I.validate_special_order_transport()
      returns trigger
      language plpgsql
      security definer
      set search_path = pg_catalog, %1$I
      as $function$
      declare
        v_kind text := new.request_data->>'kind';
        v_city_id text := lower(btrim(coalesce(new.request_data->>'destinationCityId', '')));
        v_city_name text := btrim(coalesce(new.request_data->>'destinationCityName', ''));
        v_company_id text := btrim(coalesce(new.request_data->>'transportCompanyId', ''));
        v_company_label text := btrim(coalesce(new.request_data->>'transportCompanyLabel', ''));
        v_configured_companies jsonb;
        v_company_exists boolean := false;
      begin
        if coalesce(v_kind, '') not in ('special-order', 'confection') then
          return new;
        end if;

        if v_city_id = '' or v_city_name = '' then
          raise exception 'Une ville de livraison est requise pour une commande spéciale.';
        end if;

        if v_company_id = '' and v_company_label = '' then
          if v_city_id <> 'bobo-dioulasso' then
            raise exception 'Une compagnie de transport est requise hors Bobo-Dioulasso.';
          end if;
          return new;
        end if;

        if v_company_id = '' or v_company_label = '' then
          raise exception 'La compagnie de transport sélectionnée est invalide.';
        end if;

        select transport_companies
        into v_configured_companies
        from %1$I.site_settings
        where id = 'main';

        v_company_exists := v_company_id in (
          'rahimo', 'saramaya', 'rakieta', 'staf', 'tsr', 'rimbo', 'stm'
        );
        if jsonb_typeof(v_configured_companies) = 'array' then
          if jsonb_array_length(v_configured_companies) > 0 then
            select exists (
              select 1
              from jsonb_array_elements(v_configured_companies) as company
              where company->>'id' = v_company_id
                and btrim(coalesce(company->>'label', '')) = v_company_label
            )
            into v_company_exists;
          end if;
        end if;

        if not v_company_exists then
          raise exception 'La compagnie de transport sélectionnée n’est pas disponible.';
        end if;

        return new;
      end;
      $function$;
    $ddl$, target_schema);

    execute format(
      'revoke all on function %I.validate_special_order_transport() from public, anon, authenticated',
      target_schema
    );
    execute format(
      'drop trigger if exists rfqs_validate_special_order_transport on %I.rfqs',
      target_schema
    );
    execute format(
      'create trigger rfqs_validate_special_order_transport
       before insert or update of request_data on %I.rfqs
       for each row
       execute function %I.validate_special_order_transport()',
      target_schema,
      target_schema
    );
  end loop;

  if not found_table then
    raise exception 'La table rfqs est absente des schémas public et faso_mode.';
  end if;
end
$$;
