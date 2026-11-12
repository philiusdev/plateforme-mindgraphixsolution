-- Rattrapage : le ALTER « product_id nullable » de rfqs n'a jamais été exécuté
-- sur la base distante.
--
-- Context : deux fichiers de migration partageaient la version 20260923120000
-- (rfqs_product_id_nullable + store_open_hours). Le push a enregistré cette
-- version comme appliquée (consommée par store_open_hours), donc l'ALTER du
-- fichier rfqs n'a JAMAIS tourné sur le remote. Résultat : rfqs.product_id est
-- resté NOT NULL en base distante, alors que le client envoie volontairement
-- product_id: null pour les demandes de confection (uniforme) / commandes
-- spéciales sans produit du catalogue → échec d'insertion (violation NOT NULL).
--
-- Correctif : ce fichier porte une version flambant neuve pour forcer
-- l'application réelle de l'ALTER ci-dessous sur le remote.
-- Cette table historique n'est pas créée par les migrations d'une
-- installation neuve. Conserver le rattrapage distant si elle existe, sans
-- inventer son schéma pour la base locale.
do $$
begin
  if to_regclass('public.rfqs') is not null then
    alter table public.rfqs
      alter column product_id drop not null;

    comment on column public.rfqs.product_id is
      'Produit du catalogue concerné (optionnel p. ex. confection d''uniforme sans référence produit).';
  end if;
end
$$;
