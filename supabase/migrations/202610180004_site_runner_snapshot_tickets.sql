CREATE TABLE IF NOT EXISTS public.site_runner_snapshot_tickets (
  nonce uuid PRIMARY KEY,
  request_id uuid NOT NULL UNIQUE,
  site_id uuid NOT NULL REFERENCES public.sites(id) ON DELETE CASCADE,
  branch text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CONSTRAINT site_runner_snapshot_tickets_branch_scope
    CHECK (branch LIKE 'mgs/development/' || site_id::text || '/%'),
  CONSTRAINT site_runner_snapshot_tickets_expiration
    CHECK (expires_at > created_at AND expires_at <= created_at + interval '6 minutes')
);

CREATE INDEX IF NOT EXISTS site_runner_snapshot_tickets_expires_at_idx
  ON public.site_runner_snapshot_tickets (expires_at);

ALTER TABLE public.site_runner_snapshot_tickets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.site_runner_snapshot_tickets FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.site_runner_snapshot_tickets TO service_role;
