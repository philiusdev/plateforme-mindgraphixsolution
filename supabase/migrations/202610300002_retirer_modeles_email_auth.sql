-- Retire la creation automatique de modeles d'e-mail par espace client.
--
-- Le hook `auth-send-email` n'utilise plus `public.auth_email_branding` : les
-- sujets et les textes sont fixes dans le code. La table est conservee pour ne
-- pas casser un ancien deploiement du hook pendant la transition, mais elle ne
-- doit plus recevoir de nouvelle ligne. Le trigger et sa fonction sont retires.
--
-- 202610300002 - Fin de la personnalisation des e-mails d'authentification.

drop trigger if exists tenants_creer_modele_email on public.tenants;
drop function if exists public.creer_modele_email_nouveau_tenant();

comment on table public.auth_email_branding is
  'Anciens modeles d''e-mail Auth, conserves pour rollback. Plus lus ni alimentes par le hook actuel.';
