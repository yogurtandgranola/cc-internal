# Connection status

Last verified: 2026-11-10, in the build environment. "Verified" means exercised by a test in this repo. Nothing here talks to a live external system.

## Integrations

| System | v1 role | Status | Evidence |
|---|---|---|---|
| Asana | Canonical tasks and deal CRM | Fixture adapter only. Live adapter not written, no token supplied | `lib/connectors/asana-fixture.ts`, `tests/sync.test.ts`, e2e sync test |
| Rent Manager | Canonical rent roll and accounting | Not connected. Stub reports `not_configured`. Demo metrics are synthetic fixtures | `lib/connectors/rentmanager.ts` |
| Notion | SOPs, plans | Not connected. Links only, and one fixture document used to test prompt injection | `lib/fixtures.ts` |
| Google Drive | Source documents | Not connected. Links only | none |
| Gmail, GHL, Meow | Optional later | Not connected, not started | none |
| Supabase Auth | Production sign-in | Built and tested with a fake Supabase and a real local Postgres. Not yet tested against the real project. Passwords are checked by Supabase. Roles come from our tables on every request. Owner set by `CCOS_OWNER_EMAIL`. See `docs/first-owner-setup.md` | `tests/live-auth.test.ts`, `lib/live-auth.ts` |
| Supabase Postgres | Production data store | Project installed through Vercel on 2026-11-11 (free plan) and linked to the site for preview and production. The older deployed release applied migrations during production builds. The proposed release gate removes that build side effect and uses a separately approved migration CLI. See the current production operations runbook. Schema and RLS are tested on a local Postgres 16. The app does not read from it yet | `supabase/migrations`, `tests/db/rls.test.sql` |
| AI providers | Optional analyst | Mock provider tested. OpenAI, Anthropic, Google adapters are registered stubs that report unavailable | `lib/ai/provider.ts`, `tests/ai.test.ts` |

## Repositories reviewed as hints (not touched)

The brief named `yogurtandgranola/rent-manager-mcp`, `yogurtandgranola/cc-mhc-uw`, and `yogurtandgranola/personal-os`. They were not cloned or read in this build, because the session had access to only the target repository. Nothing was copied from them. Unverified assumptions:

- `rent-manager-mcp` is a candidate reference for a live Rent Manager read adapter. Review its README, security model, and licence first, and call only read methods.
- `cc-mhc-uw` is the underwriting source. Import approved output metadata only, never the Excel master.
- `personal-os` is not part of the company OS and must not be linked or copied.

## Existing code reuse

An earlier static Padcount dashboard exists in this repository's `app/` folder on `main` (Cloudflare Pages plus a KV store). It has no per-record authorization, no audit, and no database. CCOS does not reuse it, and it is left unchanged.

## Rent Manager (live occupancy)
Code is built and reads only. It fills in once the owner adds these in Vercel (Settings, Environment Variables, Production):
RENTMANAGER_BASE_URL (https://ccmhc.api.rentmanager.com), RENTMANAGER_USERNAME, RENTMANAGER_PASSWORD, RENTMANAGER_LOCATION_ID, CRON_SECRET (any long random text).
Use a Rent Manager user with read-only rights. Adding these turns the demo sign-in off, by design.
Vercel runs the refresh daily at 11:00 UTC. Shows occupied sites, total sites and occupancy per property. Collections and delinquency are not synced yet.

## Manual upload (Rent Manager weekly packet)
Owner and operations manager see "Upload data". Drop in the weekly packet PDF, check the preview, press Save.
Reads occupied and total sites, charged and paid so far this month, amount owed, move-ins and move-outs per property.
Built for properties that are not in the live Rent Manager login (Emporia, Parktown, Spring Brook). Only totals are kept. No tenant names are stored.
Saved rows are labelled "Uploaded Rent Manager weekly packet" with the report date, and every upload is recorded in the audit log.

## Scorecard preview
Local-only, synthetic observations. No API connection, cron, real data, or database persistence. The proposed future adapters remain read-only. Real Rent Manager reporting, 3PM packets, Asana, accounting, bank and plan source mappings must be reconciled and approved before connecting production. No production changes.

### Automated scorecard
Daily Vercel Rent Manager refresh also records immutable scorecard snapshots. The server-only production SCORECARD_IMPORT_TOKEN authorizes POST /api/sync/scorecard for validated aggregate third-party packets and matched evidence. Schema: lib/scorecard-import.ts. A restricted aggregate client may request an initial read-only Rent Manager refresh; never expose credentials, tenant data or original financial reports. Report date, received timestamp, property ID and source reference are mandatory. Replays are idempotent and conflicts are surfaced. No preview imports.

### Production operations workflow
* Live start page, Operations, property details, property search, JSON and CSV now use the verified scorecard DAL. Prototype modules are not available to live accounts. The former raw-file/manual upload interface is disabled; only the existing validated aggregate ingestion and native capture remain.
* Native, catch-up and aggregate import receipts are persisted in the new private aggregate-only table. A native receipt identifies the actual cron invocation separately from an existing snapshot. The 08:00 existing automation provides the catch-up; no additional scheduler is needed.
* Asana's existing Operations project remains the place to execute tasks. The portal links to the project and to the verified property-manual URLs from the private catalog. Individual task status and plan text are not pulled into the app; the existing weekly agent uses the authorized connectors and links real tasks. No new source credentials, tenant records, or upstream writes.
* Source-specific freshness, verified operating property IDs, distinct current-rent cash allocation, explicit gaps, same-cohort monthly comparisons and dated report provenance are used. Registered counts are not physical/economic occupancy. Unapproved thresholds, unsupported metrics and missing first reports are not converted into negative performance grades.
