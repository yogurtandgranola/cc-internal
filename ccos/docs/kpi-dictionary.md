# KPI dictionary

Code: `lib/kpi.ts`. Tests: `tests/kpi.test.ts`. A KPI with missing inputs returns `null` with a reason. It never becomes zero.

| KPI | Formula | Notes |
|---|---|---|
| Physical occupancy | `occupied_operational_sites / total_operational_rentable_sites` | Licensed, developed, and offline sites are shown separately. Occupied above rentable is rejected as a data error |
| Current-period collections | `payments_allocated_to_charges_due_this_period / net_current_period_charges_due` | Prior-period recoveries are a separate field and never enter the numerator. Above 100% shows a warning, not a silent cap. Credits and adjustments are netted into the denominator by the source mapping, which must be documented per source |
| TTM NOI | `sum(recognized operating income) - sum(operating expense)` over the same 12 complete calendar months | Excludes debt service, capex, owner contributions. Needs all 12 months. Missing expense is never inferred. Cash vs accrual follows the source policy and must be recorded |
| T1 annualized NOI | `most recent complete month NOI * 12` | Always labeled annualized T1, never TTM, always shows a volatility warning |
| Business plan variance | `actual - approved_target` | Periods must match. The plan version and approval date are shown |
| Net move-ins | `move_ins - move_outs` over the agreed date range | Rentals and home sales should be kept separate when sources allow |
| Deal pipeline value | Sum of one declared basis (asking price or LOI price) over canonical deals | Each deal counted once, deals without that basis are excluded and counted, bases are never mixed |
| IR commitments | Soft, signed, and collected summed separately | A bank deposit is not proof of commitment without an approved mapping |

## Collections grade (3PM scorecard)
Agreed: 95% or more passes. Below 90% is red. From 90% up to but not including 95% is watch. The two thresholds are editable by an admin and audited.

All other scorecard thresholds (occupancy, net move-ins, past due, work-order age, reporting accuracy) are proposed and configurable until approved. The screen says so.

## Freshness
A property is marked stale when its latest metric is more than 40 days old. Metrics show source name, period, and as-of date. A source with no data shows `Not connected`.

## Isolated weekly scorecard proposal (synthetic preview only)
Five measures are implemented as pure KPI functions and scoped demo DAL results:
- Rolling three closed calendar months NOI to approved same-period budget, weighted by actual and budget totals. Missing closed month, unavailable target or non-positive total target makes the property's metric unavailable.
- Net paying households: verified distinct income-producing household count at the weekly cutoff less the immediately previous cutoff. Registered occupancy remains a separate context metric. No proxy or stale value.
- Current period collections: allocated current charges paid / net charges due, both at the exact cutoff; prior-period recoveries excluded. Coverage is disclosed and values over 100% warn. MTD cutoffs aren't percentage changes across billing days.
- 30-day cash headroom: unrestricted cash less verified 30-day obligations. Reserve floor not approved. Negative cash headroom is an exception.
- Paying infill placements: new paying households from infill vs same-week approved target. Actual count shown with target and known placement cost. Actual/target are never mixed with missing observations.

Each source metric carries source-native object and property IDs, a precise period/as-of/received date, unit and value. Source-ID crosswalk must be confirmed and unique; identical replay is idempotent, conflicting replays go to review, later periods append. Aggregates use complete input pairs, disclose property coverage, and cannot be read as whole-portfolio totals when partial. These calculations use wholly fictional fixture histories. Actual targets/metric policy need approval at the Jan 5 workshop.

## Live operations scorecard
The native /operations/scorecard page is available to active owner and operations-manager roles, with the existing property financial access checks. Daily Rent Manager observations are appended, never reconstructed. Registered units and current tenants are not verified physical or paying occupancy. Cash collections use positive current-month Rent Charge, Lot Rent and Park Owned Home Monthly Rent charges, cash allocations linked to unreversed payments only (explicit DirectAllocation or PrepayAllocation; CreditAllocation excluded even if RM labels it cash); sales/RTO and prior-month charges are excluded. The numerator and denominator are displayed and unavailable on incomplete evidence. Fully cash-paid billed units are distinct units, not a household churn proxy; weekly change is only comparable within one billing month. Third-party packet totals are reported separately from cash collections, and conflicting denominators are withheld. NOI, cash headroom and infill require matched, sourced, closed/approved observations. No manual entry is required or fabricated; incomplete metrics stay unavailable. Exact report cutoffs and partial portfolio coverage are shown.

### Live reporting definitions
- Registered counts: native current tenant **accounts** divided by registered unit count is only a source proxy; not licensed, rentable, physically occupied or income-producing lots. Weekly PM counts are a separate source basis. Conflicted or unverified counts are withheld. Aggregate count-proxy cohorts are not combined across unlike sources.
- Native fully cash-paid billed units and verified third-party paying households are not interchangeable. Week-on-week change compares like source and the same billing month. Current rent cash uses a single matching source pair, never mixing one source's due with another source's paid.
- Closed NOI month-on-month variance compares exactly matching canonical property IDs with both closed months and same accounting basis. T12 is shown only for 12 consecutive verified closed months through its stated ending period. Missing periods are never annualized to create T12.
- Reporting availability: native daily (one day grace), PM weekly (one day grace); first report awaiting receipt is distinct from an overdue established cadence. Not a performance grade.
