-- Verification de la chaine devis -> contrat -> facture d'une agence.
--
-- A executer juste apres les migrations, sur la base de production.
--
-- Tout est encadre par BEGIN ... ROLLBACK : la verification cree une demande,
-- un devis, un contrat et une facture, puis les annule. Sans cela, un test
-- repete chaque jour polluerait les compteurs de numerotation et les
-- tableaux de bord avec des demandes de test.
--
-- Un garde-fou qui ne leve pas fait echouer le script : `raise exception` est
-- suivi de ROLLBACK, donc psql s'arrete avec un code de sortie non nul et le
-- job de migration echoue.

begin;

do $$
declare
  v_tenant uuid;
  v_demande uuid;
  v_devis uuid;
  v_contrat uuid;
  v_facture uuid;
  v_refus_demande uuid;
  v_refus_devis uuid;
  v_refus int := 0;
begin
  -- On cree un espace jetable. Le tenant est un vrai espace : le rollback
  -- l'annule avec le reste, et rien n'est visible entre-temps.
  --
  -- Le slug est fourni et non repris au hasard : `public.tenants.slug` est NOT
  -- NULL et unique, et la verification echouerait sur une contrainte de
  -- colonne avant meme d'atteindre la chaine qu'elle est censee verifier.
  insert into public.tenants (slug, name)
  values ('verification-agence', 'Verification')
  returning id into v_tenant;

  insert into public.agency_requests (tenant_id, status, requester_name, requester_email, subject)
  values (v_tenant, 'nouvelle', 'Verification', 'verification@mgs.local', 'Verification de la chaine')
  returning id into v_demande;

  -- 1. Un devis se chiffre en lignes, et la base calcule le total. La
  --    quantite fractionnaire est volontaire : 2,5 x 400000 vaut 1000000, et
  --    un total faux se verrait ici.
  perform public.agency_devis_creer(v_demande, '[
      {"label":"Audit de marque","quantity":1,  "unit_price_cents":2500000, "sort_order":0},
      {"label":"Refonte logo",  "quantity":2.5,"unit_price_cents":400000,  "sort_order":1}
    ]'::jsonb, 14, 'Verification');

  select id into v_devis from public.agency_quotes where request_id = v_demande;
  if (select total_cents from public.agency_quotes where id = v_devis) <> 3500000 then
    raise exception 'Total du devis incorrect : la base ne fait pas quantite x prix.';
  end if;

  -- 2. L'envoi met la demande en attente du client, SANS lui porter de
  --    montant : un montant n'est acquis qu'apres acceptation.
  perform public.agency_devis_envoyer(v_devis);
  if (select status from public.agency_requests where id = v_demande) <> 'en_attente_client' then
    raise exception 'La demande ne passe pas en attente client apres envoi du devis.';
  end if;
  if (select quoted_price_cents from public.agency_requests where id = v_demande) is not null then
    raise exception 'La demande porte un montant avant acceptation du client.';
  end if;

  -- 3. L'acceptation produit un contrat ET reporte le montant accepte. Un
  --    devis accepte sans contrat est l'absence a surveiller : c'est elle qui
  --    rend une demande non encaissable.
  perform public.agency_devis_decider(v_devis, true, 'Verification');
  select id into v_contrat from public.agency_contracts where quote_id = v_devis;
  if v_contrat is null then
    raise exception 'Devis accepte sans contrat.';
  end if;
  if (select quoted_price_cents from public.agency_requests where id = v_demande) <> 3500000 then
    raise exception 'Le montant accepte n''a pas ete reporte sur la demande.';
  end if;

  -- 4. La facture reprend le montant du devis sans le ressaisir.
  perform public.agency_facture_emettre(v_contrat, 15);
  select id into v_facture from public.agency_invoices where contract_id = v_contrat;
  if (select total_cents from public.agency_invoices where id = v_facture) <> 3500000 then
    raise exception 'La facture ne reprend pas le montant du devis.';
  end if;

  -- 5. L'encaissement bouge la facture ET la demande ensemble, sans quoi un
  --    arret de comptes ne sait plus ce qui est encaisse.
  perform public.agency_facture_encaisser(v_facture);
  if (select status from public.agency_invoices where id = v_facture) <> 'payee' then
    raise exception 'La facture n''est pas passee en payee.';
  end if;
  if (select is_paid from public.agency_requests where id = v_demande) is not true then
    raise exception 'La facture est payee mais la demande reste impayee.';
  end if;

  -- 6. Un devis refuse ferme la demande comme « refusee ». Le remettre en
  --    « nouvelle » la ferait reapparaitre dans la file des demandes recentes.
  insert into public.agency_requests (tenant_id, status, requester_name, requester_email, subject)
  values (v_tenant, 'nouvelle', 'Verification', 'verification@mgs.local', 'Verification refus devis')
  returning id into v_refus_demande;
  perform public.agency_devis_creer(v_refus_demande,
    '[{"label":"Flyers","quantity":1,"unit_price_cents":250000,"sort_order":0}]'::jsonb, 14);
  select id into v_refus_devis from public.agency_quotes where request_id = v_refus_demande;
  perform public.agency_devis_envoyer(v_refus_devis);
  perform public.agency_devis_decider(v_refus_devis, false, null, 'Budget non disponible');
  if (select status from public.agency_requests where id = v_refus_demande) <> 'refusee' then
    raise exception 'Une demande avec devis refuse doit etre close comme refusee.';
  end if;

  -- 7. Les garde-fous. Chacun doit lever : un garde-fou qui ne leve pas est
  --    un garde-fou absent, et le laisser passer serait pire que de ne pas
  --    l'avoir ecrit.

  -- 6a. Un montant ne doit pas pouvoir changer apres que le client l'a lu.
  insert into public.agency_requests (tenant_id, status, requester_name, requester_email, subject)
  values (v_tenant, 'nouvelle', 'Verification', 'verification@mgs.local', 'Verification garde-fou')
  returning id into v_demande;
  perform public.agency_devis_creer(v_demande,
    '[{"label":"Landing","quantity":1,"unit_price_cents":500000,"sort_order":0}]'::jsonb, 14);
  select id into v_devis from public.agency_quotes where request_id = v_demande;
  perform public.agency_devis_envoyer(v_devis);

  begin
    update public.agency_quote_items set unit_price_cents = 1 where quote_id = v_devis;
    raise exception 'Garde-fou absent : le montant d''un devis envoye reste modifiable.';
  exception when others then
    if sqlerrm like 'Garde-fou absent%' then raise; end if;
    v_refus := v_refus + 1;
  end;

  -- 6b. Un client ne signe pas sans qu'on sache qui.
  begin
    perform public.agency_devis_decider(v_devis, true, null);
    raise exception 'Garde-fou absent : un devis s''accepte sans signataire.';
  exception when others then
    if sqlerrm like 'Garde-fou absent%' then raise; end if;
    v_refus := v_refus + 1;
  end;

  -- 6c. Une decision ne se rejoue pas.
  perform public.agency_devis_decider(v_devis, true, 'Verification');
  begin
    perform public.agency_devis_decider(v_devis, true, 'Verification');
    raise exception 'Garde-fou absent : un devis deja accepte se redecide.';
  exception when others then
    if sqlerrm like 'Garde-fou absent%' then raise; end if;
    v_refus := v_refus + 1;
  end;

  -- 6d. Un contrat ne se facture pas deux fois.
  select id into v_contrat from public.agency_contracts where quote_id = v_devis;
  perform public.agency_facture_emettre(v_contrat, 15);
  begin
    perform public.agency_facture_emettre(v_contrat, 15);
    raise exception 'Garde-fou absent : un contrat accepte deux factures.';
  exception when others then
    if sqlerrm like 'Garde-fou absent%' then raise; end if;
    v_refus := v_refus + 1;
  end;

  -- 6e. Un devis sans ligne n'est pas un devis.
  begin
    perform public.agency_devis_creer(v_demande, '[]'::jsonb, 14);
    raise exception 'Garde-fou absent : un devis sans ligne est accepte.';
  exception when others then
    if sqlerrm like 'Garde-fou absent%' then raise; end if;
    v_refus := v_refus + 1;
  end;

  if v_refus <> 5 then
    raise exception 'Garde-fous verifies : % sur 5. Un garde-fou ne leve pas.', v_refus;
  end if;

  raise notice 'Chaine devis -> contrat -> facture verifiee, 5 garde-fous sur 5.';
end $$;

rollback;
