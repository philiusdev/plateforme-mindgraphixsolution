begin;

-- These SECURITY DEFINER helpers are used by server-side trigger code, not as
-- client RPCs. Their arguments otherwise expose cross-account existence/status.
revoke all on function public.mgs_account_for(uuid)
  from public, anon, authenticated;
revoke all on function public.tenant_has_active_subscription(uuid)
  from public, anon, authenticated;

comment on function public.tenant_has_active_subscription(uuid) is
  'Internal privileged helper for server-side subscription checks; do not expose as an unscoped client RPC.';

commit;
