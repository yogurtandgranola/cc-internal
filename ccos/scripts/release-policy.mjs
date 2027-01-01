// The migration CLI must be an explicitly approved operation, never a build or CI side effect.
export function assertManualEnvironment(env) {
  if (["CI", "GITHUB_ACTIONS", "VERCEL", "VERCEL_ENV", "VERCEL_TARGET_ENV"].some((key) => env[key] !== undefined)) {
    throw new Error("Database migrations are disabled in automated builds and CI.");
  }
}

export function migrationPlan(args, env, git) {
  const fail = (message) => { throw new Error(message); };
  assertManualEnvironment(env);
  const flags = new Map();
  for (const arg of args) {
    const m = /^(--target|--approved-sha|--destination)=(.+)$/.exec(arg);
    const key = m ? m[1] : arg;
    if (flags.has(key) || (!m && !["--apply", "--backup-verified"].includes(key))) fail("Unexpected or duplicate migration argument.");
    flags.set(key, m ? m[2] : true);
  }
  const target = flags.get("--target");
  if (target !== "staging" && target !== "production") fail("Explicit staging or production target required.");
  if (flags.get("--apply") !== true) fail("Explicit --apply approval required.");
  if (target === "production" && flags.get("--backup-verified") !== true) fail("Production requires verified backup/restore and --backup-verified approval.");
  const sha = flags.get("--approved-sha");
  if (typeof sha !== "string" || !/^[a-f0-9]{40}$/.test(sha) || sha !== git.head) fail("Approved full commit SHA must match the checked-out commit.");
  if (git.dirty) fail("Migration requires a clean checkout of the approved commit.");
  const secret = env.CCOS_MIGRATION_URL;
  if (!secret) fail("Explicit CCOS_MIGRATION_URL required; no build credential fallback.");
  let url;
  try { url = new URL(secret); } catch { fail("Invalid migration database URL."); }
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname || !url.username || !url.password || url.hash ||
      !/^\/[a-zA-Z0-9_-]+$/.test(url.pathname) ||
      [...url.searchParams.keys()].some((key) => key !== "sslmode") ||
      (url.searchParams.has("sslmode") && !["require", "verify-full"].includes(url.searchParams.get("sslmode")))) {
    fail("Migration URL must specify an explicit PostgreSQL server, database and user without connection overrides.");
  }
  if (["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname)) fail("Use the isolated test harness for local databases.");
  const destination = url.username + "@" + url.hostname + ":" + (url.port || "5432") + url.pathname;
  if (flags.get("--destination") !== destination) fail("Migration destination does not match the independently approved database identity.");
  return { target, sha, url: secret };
}
