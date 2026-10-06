do $$
declare
  target_schema text;
  found_table boolean := false;
begin
  foreach target_schema in array array['public', 'faso_mode']
  loop
    if to_regclass(format('%I.orders', target_schema)) is not null then
      found_table := true;
      execute format(
        'alter table %I.orders add column if not exists payment_proof_storage_path text',
        target_schema
      );
      execute format(
        'comment on column %I.orders.payment_proof_storage_path is %L',
        target_schema,
        'Chemin stable dans le bucket privé pour renouveler les URL signées de preuves.'
      );
    end if;
  end loop;

  if not found_table then
    raise exception 'La table orders est absente des schémas public et faso_mode.';
  end if;
end
$$;
