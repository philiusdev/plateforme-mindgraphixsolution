-- Verifie les cinq tarifs publics de creation et d'entretien de l'agence.
-- Les prix de la base sont en centimes XOF; les commentaires indiquent les FCFA.
do $$
declare
  v_attendus integer;
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public'
       and table_name = 'billing_plans'
       and column_name = 'setup_price_cents'
  ) then
    raise exception 'La colonne des frais ponctuels de creation est absente.';
  end if;

  select count(*) into v_attendus
    from (values
      ('lancement-2500', 5000000, 250000, 'vitrine'),
      ('croissance-5000', 10000000, 500000, 'vitrine'),
      ('boutique-essentielle-5000', 15000000, 500000, 'boutique'),
      ('boutique-croissance-15000', 30000000, 1500000, 'boutique'),
      ('boutique-excellence-25000', 60000000, 2500000, 'boutique')
    ) as attendu(code, creation, entretien, type_site)
    join public.billing_plans p
      on p.code = attendu.code
     and p.setup_price_cents = attendu.creation
     and p.price_cents = attendu.entretien
     and p.currency = 'XOF'
     and p.billing_interval = 'month'
     and p.is_active
     and p.compatible_site_types = array[attendu.type_site]::text[];

  if v_attendus <> 5 then
    raise exception 'Cinq formules attendues avec les prix et types exacts; % correspondent.', v_attendus;
  end if;
end;
$$;
