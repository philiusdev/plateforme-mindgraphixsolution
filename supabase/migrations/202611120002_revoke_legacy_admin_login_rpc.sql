begin;

revoke all on function public.admin_bloquer_email(text, integer)
  from public, anon, authenticated;
revoke all on function public.admin_tentative_echouee(text, integer, integer)
  from public, anon, authenticated;
revoke all on function public.admin_tentative_reussie(text)
  from public, anon, authenticated;
revoke all on function public.admin_tentatives_reinitialisees(text)
  from public, anon, authenticated;
revoke all on function public.admin_tentatives_restantes(text, integer)
  from public, anon, authenticated;

grant execute on function public.admin_bloquer_email(text, integer)
  to service_role;
grant execute on function public.admin_tentative_echouee(text, integer, integer)
  to service_role;
grant execute on function public.admin_tentative_reussie(text)
  to service_role;
grant execute on function public.admin_tentatives_reinitialisees(text)
  to service_role;
grant execute on function public.admin_tentatives_restantes(text, integer)
  to service_role;

commit;
