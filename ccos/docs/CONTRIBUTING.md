# Who can edit this, and how

## Give a teammate access (the owner does this, about 3 minutes each)
1. GitHub: open the repository `yogurtandgranola/cc-internal`, then Settings, Collaborators, Add people. Choose the **Write** role. Write can open pull requests and push branches. Only Admin can change settings.
2. Vercel: open team `cc-5748`, then Settings, Members, Invite. Choose **Developer** (can deploy and see logs) or **Member**. Keep **Owner** for the owner only. Billing stays with the owner.
3. Turn on branch protection on `main`: Settings, Branches, require a pull request and a passing CI check before merge. Require the current-base CI check, no bypass, and no force pushes or deletion. Protecting main is independent of deployment approval.

Confirm current collaborators before requiring a second approving GitHub account. Never add reviewers or grant new access without owner approval.

## How a teammate makes a change
1. Create a branch from `main`. Do not push to `main`.
2. Make the change inside `ccos/`. Read `ccos/AGENTS.md` first.
3. Run `npm run check` and both browser suites on synthetic data.
4. Open a draft pull request with evidence, rollback and risk notes. CI must pass on the current base. For explicitly authorized previews use separate synthetic-only credentials; for no-deploy work use the disabled review branch.
5. Obtain owner approval for the exact merge and, separately, the release. The proposed release gate disables automatic main deployments; a merge alone is not permission to deploy.
6. Database/role changes follow the separately approved migration procedure in `production-ops-runbook.md`. Do not migrate during application builds.

## What never goes into git
Passwords, API keys, tenant data, investor data, real financial figures. Put keys in Vercel Environment Variables.

## Using AI to edit
Any AI tool can work in this repo. Give it `ccos/docs/HANDOFF.md` and `ccos/AGENTS.md`. The rules there apply to people and AI equally.
