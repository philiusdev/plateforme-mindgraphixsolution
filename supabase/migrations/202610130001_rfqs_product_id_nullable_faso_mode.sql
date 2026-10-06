-- Permet aux demandes de confection ou de commande spéciale sans produit de
-- catalogue d'être enregistrées dans chaque schéma Faso Mode existant.
do $$
declare
  target_schema text;
  found_table boolean := false;
begin
  foreach target_schema in array array['public', 'faso_mode']
  loop
    if to_regclass(format('%I.rfqs', target_schema)) is not null then
      found_table := true;
      execute format(
        'alter table %I.rfqs alter column product_id drop not null',
        target_schema
      );
      execute format(
        'comment on column %I.rfqs.product_id is %L',
        target_schema,
        'Produit du catalogue concerné (optionnel p. ex. confection d''uniforme sans référence produit).'
      );
    end if;
  end loop;

  if not found_table then
    raise exception 'La table rfqs est absente des schémas public et faso_mode.';
  end if;
end
$$;
