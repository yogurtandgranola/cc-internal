-- Private, append-only aggregate observations. No resident identifiers or raw ledgers.
create table public.scorecard_snapshots (
  property_id text not null references public.properties(id),
  source text not null check (source in ('rm_live','rm_weekly_packet','rm_snapshot_upload','legacy_period')),
  report_date date not null,
  received_at timestamptz not null default now(),
  month date not null,
  registered_occupied integer check (registered_occupied >= 0),
  registered_units integer check (registered_units > 0),
  gross_delinquency numeric(14,2) check (gross_delinquency >= 0),
  rent_due numeric(14,2) check (rent_due >= 0),
  rent_cash numeric(14,2) check (rent_cash >= 0),
  cash_paid_units integer check (cash_paid_units >= 0),
  reported_charges numeric(14,2),
  reported_paid numeric(14,2),
  registered_move_ins integer,
  registered_move_outs integer,
  primary key (property_id, source, report_date),
  check (registered_occupied is null or registered_units is null or registered_occupied <= registered_units),
  check (cash_paid_units is null or registered_units is null or cash_paid_units <= registered_units),
  check (rent_cash is null or rent_due is not null and rent_cash <= rent_due),
  check (month = date_trunc('month', month)::date)
);
alter table public.scorecard_snapshots enable row level security;
alter table public.scorecard_snapshots force row level security;
revoke all on public.scorecard_snapshots from anon, authenticated;
grant select on public.scorecard_snapshots to authenticated;
create policy scorecard_read on public.scorecard_snapshots for select to authenticated using (
 exists (select 1 from public.properties p where p.id = scorecard_snapshots.property_id
 and app.can_row('view_property_financials','property',p.id,p.department,p.id,null,p.entity_id))
);
-- Preserve only the actually recorded date and source. No reconstructed historical weeks or inferred cash.
insert into public.scorecard_snapshots
(property_id, source, report_date, received_at, month, registered_occupied, registered_units, gross_delinquency, reported_charges, reported_paid, registered_move_ins, registered_move_outs)
select distinct on (property_id, (as_of at time zone 'America/New_York')::date)
 property_id, 'legacy_period', (as_of at time zone 'America/New_York')::date, as_of, month,
 case when property_id <> 'emporia' and occupied_sites >= 0 and rentable_sites > 0 and occupied_sites <= rentable_sites then occupied_sites end,
 case when property_id <> 'emporia' and rentable_sites > 0 then rentable_sites end,
 case when delinquent_balance >= 0 then delinquent_balance end, charges_due, payments_allocated, move_ins, move_outs
from public.property_period_metrics
where source in ('Rent Manager','Uploaded Rent Manager weekly packet','Rent Manager snapshot, uploaded')
order by property_id, (as_of at time zone 'America/New_York')::date, as_of desc, month desc
on conflict do nothing;
alter table public.scorecard_snapshots add column evidence_ref text check (length(evidence_ref)<=240);
alter table public.scorecard_snapshots add column quality_note text check (quality_note in ('count_conflict','denominator_unverified','source_totals_only'));
create table public.scorecard_evidence (
 property_id text not null references public.properties(id),
 metric text not null check (metric in ('noi_actual','noi_budget','unrestricted_cash','obligations_30d','infill_paying','infill_target','paying_households','rent_due','rent_cash')),
 period date not null,
 as_of date not null,
 received_at timestamptz not null,
 source_kind text not null check (source_kind in ('closed_accounting','approved_plan','bank_reconciliation','obligations_register','verified_infill','verified_pm')),
 source_ref text not null check (length(source_ref)<=240),
 value numeric(14,2) not null,
 primary key(property_id,metric,period,as_of,source_ref),
 check (metric='noi_actual' or metric='noi_budget' or value>=0),
 check (metric not in ('infill_paying','infill_target','paying_households') or value=trunc(value)),
 check (as_of <= (received_at at time zone 'America/New_York')::date)
);
alter table public.scorecard_evidence enable row level security;
alter table public.scorecard_evidence force row level security;
revoke all on public.scorecard_evidence from anon,authenticated;
grant select on public.scorecard_evidence to authenticated;
create policy scorecard_evidence_read on public.scorecard_evidence for select to authenticated using (
 exists (select 1 from public.properties p where p.id=scorecard_evidence.property_id
 and app.can_row('view_property_financials','property',p.id,p.department,p.id,null,p.entity_id))
);
