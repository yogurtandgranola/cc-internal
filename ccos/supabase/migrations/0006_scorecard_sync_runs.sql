-- Durable, aggregate-only receipts. No source records, free text, names or credentials.
-- Additive migration; observations and historical records remain unchanged.
create table public.scorecard_sync_runs (
  id uuid primary key,
  source text not null check (source in ('native_cron','native_catchup','native_manual','aggregate_import')),
  report_date date not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running','complete','partial','already_captured','failed','conflict')),
  expected integer not null default 0 check (expected >= 0),
  processed integer not null default 0 check (processed >= 0),
  inserted integer not null default 0 check (inserted >= 0),
  unchanged integer not null default 0 check (unchanged >= 0),
  conflicts integer not null default 0 check (conflicts >= 0),
  unmatched integer not null default 0 check (unmatched >= 0),
  missing_cash integer not null default 0 check (missing_cash >= 0),
  missing_counts integer not null default 0 check (missing_counts >= 0),
  missing_balance integer not null default 0 check (missing_balance >= 0),
  check ((status = 'running') = (finished_at is null))
);
create index scorecard_sync_runs_date on public.scorecard_sync_runs (report_date desc, started_at desc);
alter table public.scorecard_sync_runs enable row level security;
alter table public.scorecard_sync_runs force row level security;
revoke all on public.scorecard_sync_runs from anon, authenticated;
-- Only server ingestion jobs may write. Management reads use the scoped DAL.
