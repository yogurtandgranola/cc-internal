// Applies supabase/migrations/*.sql and the generated role seed to the database, once each, in order.
// Explicit release operation only. Never called by build, preview or CI.
// See docs/production-ops-runbook.md for the approved migration procedure.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { assertManualEnvironment, migrationPlan } from "./release-policy.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

export async function runMigrations(client, dir = path.join(root, "supabase"), log = console.log) {
  await client.query(`create table if not exists public.ccos_migrations (name text primary key, applied_at timestamptz not null default now())`);
  await client.query(`alter table public.ccos_migrations enable row level security`); // no policy: only the owner role can read it
  const files = fs.readdirSync(path.join(dir, "migrations")).filter((f) => f.endsWith(".sql")).sort();
  let applied = 0;
  for (const f of files) {
    const done = await client.query("select 1 from public.ccos_migrations where name = $1", [f]);
    if (done.rowCount) continue;
    const sql = fs.readFileSync(path.join(dir, "migrations", f), "utf8");
    await client.query("begin");
    try {
      await client.query(sql);
      await client.query("insert into public.ccos_migrations (name) values ($1)", [f]);
      await client.query("commit");
    } catch (e) {
      await client.query("rollback");
      throw new Error(`Migration ${f} failed: ${e.message}`);
    }
    log(`applied ${f}`);
    applied++;
  }
  // The role seed is re-applied every time, in one transaction, so a permission removed in code really disappears.
  const seed = fs.readFileSync(path.join(dir, "seed_roles.sql"), "utf8");
  await client.query("begin");
  try {
    await client.query("delete from public.role_permissions");
    await client.query("delete from public.role_home_department");
    await client.query(seed);
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    throw new Error(`Role seed failed: ${e.message}`);
  }
  log(applied ? `migrations done (${applied} new), roles refreshed` : "migrations already up to date, roles refreshed");
  return applied;
}

async function main() {
  // Validate and reject before importing a driver or opening a connection.
  assertManualEnvironment(process.env);
  const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const plan = migrationPlan(process.argv.slice(2), process.env, {
    head: git(["rev-parse", "HEAD"]),
    dirty: Boolean(git(["status", "--porcelain", "--untracked-files=normal"]))
  });
  const { default: pg } = await import("pg");
  const { pgConfig } = await import("../lib/pg-config.ts");
  const client = new pg.Client(pgConfig(plan.url));
  try {
    await client.connect();
    // Serialize migration and seed transactions on the direct database connection.
    await client.query("select pg_advisory_lock(58379906308375::bigint)");
    await runMigrations(client);
  } catch {
    throw new Error("Approved migration failed; stop the release and inspect sanitized database evidence.");
  } finally {
    try { await client.end(); } catch { throw new Error("Migration connection could not be closed; stop and inspect sanitized evidence."); }
  }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
