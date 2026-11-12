-- Étend la liste des types « riches » acceptés sans texte par la RLS
-- d'insertion : le catalogue partagé sans légende et les événements de devis
-- (accepté / refusé). Côté app, `CONTENTLESS_MESSAGE_TYPES` et
-- `isValidMessageContent` les admettent déjà, et `rich-message-bubble` sait
-- les rendre — sans cette migration, Supabase rejetterait silencieusement un
-- envoi sans légende de ces types, comme ce fut le cas pour les cartes produit.
-- La table historique public.messages n'est pas créée par les migrations
-- d'une installation neuve.
do $$
begin
  if to_regclass('public.messages') is not null then
    drop policy if exists "messages_insert_participant" on public.messages;
    create policy "messages_insert_participant"
      on public.messages for insert to authenticated
      with check (
        public.is_fasomode()
        or (
          sender_phone = public.current_profile_phone()
          and conversation_id = public.current_profile_phone()
          and (
            char_length(trim(content)) between 1 and 4000
            or coalesce(type, 'text') in (
              'image',
              'video',
              'product_link',
              'product_catalog',
              'order_summary',
              'rfq_request',
              'rfq_quote',
              'rfq_accepted',
              'rfq_declined'
            )
            or attachments is not null
          )
        )
      );
  end if;
end
$$;
