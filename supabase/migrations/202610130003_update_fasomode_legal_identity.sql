-- Met à jour les valeurs par défaut historiques uniquement si elles n'ont
-- pas été personnalisées depuis l'administration.
do $$
declare
  target_schema text;
begin
  foreach target_schema in array array['public', 'faso_mode']
  loop
    if to_regclass(format('%I.site_settings', target_schema)) is not null then
      execute format(
        'update %I.site_settings
         set legal_company = case
               when legal_company is null or btrim(legal_company) = '''' or legal_company = %L
                 then %L
               else legal_company
             end,
             address_line = case
               when address_line is null or btrim(address_line) = ''''
                 or lower(address_line) like %L
                 then %L
               else address_line
             end
         where id = %L',
        target_schema,
        'Faso Mode SARL',
        'ChidaraTex',
        '%rood woko%',
        'Bobo-Dioulasso, Sarfalao, secteur 17, en face de l’entrée principale de la Maison de la Culture',
        'main'
      );
    end if;
  end loop;
end
$$;
