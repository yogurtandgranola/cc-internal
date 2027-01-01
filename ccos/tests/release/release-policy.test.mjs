import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { migrationPlan } from "../../scripts/release-policy.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const sha = "a".repeat(40);
const destination = "test_user@staging.test.invalid:5432/postgres";
const url = "postgresql://test_user:synthetic-secret@staging.test.invalid/postgres";
const env = { CCOS_MIGRATION_URL: url };
const clean = { head: sha, dirty: false };
const approved = ["--target=staging", "--approved-sha=" + sha, "--destination=" + destination, "--apply"];
const production = approved.map((a) => a === "--target=staging" ? "--target=production" : a);
const check = (args = approved, environment = env, git = clean) => migrationPlan(args, environment, git);

test("approved staging request validates without any network connection", () => {
  assert.deepEqual(check(), { target: "staging", sha, url });
});
test("production requires separate backup attestation", () => {
  assert.throws(() => check(production), /backup/);
  assert.equal(check([...production, "--backup-verified"]).target, "production");
});
for (const key of ["CI", "GITHUB_ACTIONS", "VERCEL", "VERCEL_ENV", "VERCEL_TARGET_ENV"]) {
  test("refuses all automated environments: " + key, () => {
    assert.throws(() => check(approved, { ...env, [key]: "true" }), /automated/);
  });
}
test("never falls back to the Vercel production DB credential", () => {
  assert.throws(() => check(approved, { POSTGRES_URL_NON_POOLING: url }), /no build credential fallback/);
});
test("rejects a missing explicit apply approval", () => {
  assert.throws(() => check(approved.slice(0, -1)), /--apply/);
});
test("rejects a missing explicit target and unknown flags", () => {
  assert.throws(() => check(approved.slice(1)), /target/);
  assert.throws(() => check([...approved, "--wrong"]), /Unexpected/);
  assert.throws(() => check([...approved, "--apply"]), /duplicate/);
});
test("rejects older commit and dirty checkout", () => {
  assert.throws(() => check(approved, env, { ...clean, head: "b".repeat(40) }), /SHA/);
  assert.throws(() => check(approved, env, { ...clean, dirty: true }), /clean checkout/);
});
test("rejects different user, host, port and database", () => {
  for (const changed of [
    url.replace("test_user", "other_user"),
    url.replace("staging.test.invalid", "production.test.invalid"),
    url.replace("staging.test.invalid", "staging.test.invalid:5433"),
    url.replace("/postgres", "/other")
  ]) assert.throws(() => check(approved, { CCOS_MIGRATION_URL: changed }), /destination/);
});
test("rejects override parameters and unsafe transport settings", () => {
  for (const suffix of ["?host=other.example", "?port=5439", "?user=other", "?sslmode=disable", "#fragment"]) {
    assert.throws(() => check(approved, { CCOS_MIGRATION_URL: url + suffix }), /connection overrides/);
  }
});
test("never reveals the connection URL or secret when validation fails", () => {
  try { check(approved, { CCOS_MIGRATION_URL: "synthetic-secret" }); assert.fail("expected rejection"); }
  catch (error) { assert.doesNotMatch(error.message, /synthetic-secret/); }
});
test("migration executable fails closed on a simulated production build before importing pg", () => {
  const result = spawnSync(process.execPath, ["scripts/migrate.mjs", ...approved], {
    cwd: root, encoding: "utf8", env: { ...process.env, VERCEL_ENV: "production", POSTGRES_URL_NON_POOLING: url },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /disabled in automated builds and CI/);
  assert.doesNotMatch(result.stderr, /synthetic-secret/);
});
test("package build cannot invoke migrations; CI test command includes release policy", () => {
  const scripts = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).scripts;
  assert.equal(scripts.build, "next build");
  assert.equal(scripts["migrate:approved"], "node scripts/migrate.mjs");
  assert.match(scripts.check, /npm run test:release/);
});
test("hardening branch and production main do not auto-deploy; other feature previews remain enabled", () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
  assert.deepEqual(config.git.deploymentEnabled, { main: false, "safety/release-gate": false });
  assert.deepEqual(config.crons, [{ path: "/api/sync/rentmanager", schedule: "0 11 * * *" }]);
});
test("required CI check runs on all main PRs and includes tests without deployment credentials", () => {
  const ci = fs.readFileSync(path.join(root, "../.github/workflows/ccos-ci.yml"), "utf8");
  assert.match(ci, /pull_request:\s*\n\s+branches: \[main\]/);
  assert.doesNotMatch(ci, /\bpaths(?:-ignore)?:/);
  assert.match(ci, /jobs:\s*\n\s+check:/);
  assert.match(ci, /contents: read/);
  assert.match(ci, /persist-credentials: false/);
  for (const script of ["test:release", "typecheck", "lint", "test:db", "build", "test:e2e", "test:e2e:live"]) assert.ok(ci.includes("npm run " + script), script);
  assert.match(ci, /CCOS_SCORECARD_PREVIEW=1 npm run test:e2e -- e2e\/scorecard-preview\.spec\.ts/);
  assert.doesNotMatch(ci, /secrets\.|vercel deploy|wrangler/);
});

test("legacy Cloudflare workflow is manual-only, not an automatic main side effect", () => {
  const workflow = fs.readFileSync(path.join(root, "../.github/workflows/deploy.yml"), "utf8");
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /^\s+push:/m);
  assert.match(workflow, /DEPLOY_ENABLED/);
});
