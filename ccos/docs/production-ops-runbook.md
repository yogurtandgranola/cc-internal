# Operating reliability and release acceptance
Cornell OS is an operational intelligence layer, not a second task tracker. Work is done in existing systems; no staff-entered scorecards, no raw attachments or tenant details in the portal. Data issues are distinct from operational exceptions. Missing verified targets or inputs are unavailable, not failures against a guessed target.

## Release gates (effective after this PR is merged; no deployment is authorized by the PR)
- GitHub: require the existing `check` CI status on the current base, PR-only merges, no force pushes or branch deletion. Owner approval of the exact commit is still required. The CI job must run on every PR to main, including documentation and workflow changes.
- Vercel: `git.deploymentEnabled` disables Git auto-deployment for main and the `safety/release-gate` branch. Other feature branches can still request previews; explicitly check authorization first. A merge is NOT a release. Keep preview sign-in protection on, use synthetic data and distinct preview-only credentials; check target metadata rather than reveal values. Existing deployments keep their previous environment snapshot.
- Build: `npm run build` only builds; it must not run database migrations, write role seeds, import production data, or trigger a deployment.
- Production release approval: after CI on the exact approved SHA, verify backup and restore eligibility, check compatibility with the currently live code, review the migration and role diff, and obtain separate approval for any database write. A release without database/role changes skips migration entirely.
- After an approved database change, stage an approved production build without moving domains, run health/auth/permission smoke checks, then obtain approval to promote that exact build. Do not expose real data in logs or tests. If any step fails, stop and preserve the previous live alias.
- Application rollback changes the deployed code, not the database; destructive/incompatible changes are prohibited. Never restore over the live database as a test.

### Explicit database operation (only after owner approval)
1. Replay all migrations, including role-seed behavior, in a throwaway Postgres via `npm run test:db` and run both browser suites. Review additive/backward-compatible changes, and confirm whether a schema or role change actually requires migration.
2. Confirm the approved full commit SHA is on the reviewed branch/main, check out that exact SHA with a clean working tree and obtain the separately authorized **direct, non-pooling** database credential via the approved secret store. Confirm the database identity (user, host, port, name) against independent environment settings. Never copy a production secret to preview or CI, print a connection URL, or store it in Git.
3. Use a separate manual session outside Vercel and CI. Supply `CCOS_MIGRATION_URL` securely via the process environment. The command requires the exact approved SHA, identity and explicit apply flag. Production additionally requires a verified backup/restore attestation. Example placeholders only:

   ```sh
   npm run migrate:approved -- --target=staging --approved-sha=APPROVED_FULL_SHA --destination=APPROVED_USER@APPROVED_HOST:5432/APPROVED_DB --apply
   # Production only, after independent backup/restore evidence plus explicit approval:
   npm run migrate:approved -- --target=production --approved-sha=APPROVED_FULL_SHA --destination=APPROVED_USER@APPROVED_HOST:5432/APPROVED_DB --apply --backup-verified
   ```

   The target name and backup flag are attestations, not proof of backup or database identity. Confirm them out of band. The CLI validates before connection, rejects URL overrides, rejects automated environments, serializes execution with an advisory lock, suppresses credential-bearing errors, and does not deploy. Use the existing isolated test harness for local databases.
4. Verify applied migration receipts, role/permission counts and expected aggregate coverage; if partial or failed, stop and review without destructive rollback or blind retries. Clear the manual session credential when done.

## Release checklist
1. Verify the current production alias and separately approved release SHA. Preserve the previous deployment as rollback candidate. Review the additive migration in a throwaway Postgres; replay migration runner. Run types, lint, all unit tests, DB/RLS tests, build and both Playwright suites with synthetic users.
2. Verify /api/health database ok, anonymous import and cron refused, and private scorecard requiring login. Check aggregate coverage using only the already approved server-scoped readback path. Do not trigger a manual import solely for testing and never access other credentials.
3. After the next established 11 UTC native run inspect the durable receipt, expected known native IDs, inserted/unchanged counts and field completeness. The 08:00 NY existing automation catches incomplete coverage on the same date, then verifies zero duplicate writes; no separate queue. A successful request alone is not proof of capture. A running receipt with no completion after 15 minutes is a failure to confirm, not success. Failed/partial/native missing fields, conflicting or late PM reports and unexpected roster changes require precise private reporting, not staff work.
4. Review first verified PM packet on actual receipt, not the planned date. Keep original timestamps and ownership cutoffs. Compare identical fixed cohorts and closed-period accounting basis. No pre-control results. Missing denominator is withheld. Never silently grade unapproved thresholds.
5. Exercise owner + ops manager, property-scoped staff and PM, unrelated user, anonymous, revoked and temporary password in isolated tests. Do not create actual production accounts just for QA; verify actual team access via normal authorized sessions when available.
6. Before relying on production recovery, verify database administrator backup retention, restore a copy into an isolated test environment, and compare aggregate coverage/date counts. Test rollback of application code to the prior known deployment (schema is additive). Do not access production backups or credentials without approved admin capability. Never restore over live data as a test.
7. If a production release fails, stop, keep the previous working deployment, review sanitized evidence and fix in branch. No production data rewrite, deletion or source-system edits.
8. Existing Tuesday and Friday meetings: use the scorecard, source links and three ranked decisions; use Asana for existing assignments. At the first two weekly meetings, review actual use and prune redundant steps. Keep weekly prep under five minutes; no manual collection. Approved property-specific targets remain in the existing plans.

## Coverage and alerts
Native receipt counts distinguish rows processed, inserted and unchanged; separate metrics missing cash, counts or balance. Compare actual daily record IDs, not arbitrary property counts. Third-party packet import is serialized and immutable; conflict is quarantined and reported. Only verified data goes into the strict aggregate API. Source links are generated from strict provenance IDs, not arbitrary URLs or untrusted source document content. No source names or financial amounts in receipts.
