# GitHub Upload Guide

This guide explains how to publish the final Token Launch Radar repository and prepare it for make.fun submission. The agent has not created a public repository, connected a wallet, or submitted the entry.

## 1. Prerequisites

- Git 2.24 or later.
- Node.js 22.18 or later.
- A GitHub account.
- A make.fun account with a linked Solana wallet.
- Your real GitHub owner name, repository name, and make.fun referral code.

The repository must be created after the competition opened on 2026-11-14 10:00 UTC.

## 2. Create the GitHub repository

1. Open GitHub and create a new repository.
2. Name it `token-launch-radar` or another public name.
3. Set visibility to **Public**.
4. Do not initialize it with a README, `.gitignore`, or license; the local repository already contains them.
5. Copy the repository URL: `https://github.com/<owner>/<repo>.git`.

## 3. Finalize the README identity

The README contains three required make.fun badges with placeholders. Replace them before pushing:

```powershell
node scripts/finalize-readme.mjs <github-owner> <repo> <makefun-referral-code>
```

Example shape:

```powershell
node scripts/finalize-readme.mjs your-github-name token-launch-radar your-referral-code
```

Verify that no `{owner}`, `{repo}`, or `{referral_code}` placeholders remain.

## 4. Add the ownership claim only if required

If the signed-in make.fun account does not have the GitHub login linked, add `.makefun/owner.json` with a wallet linked to that account:

```powershell
New-Item -ItemType Directory -Force .makefun | Out-Null
'{"wallet":"<linked-wallet-address>"}' | Set-Content -Encoding ascii .makefun/owner.json
```

If the GitHub login is linked to the make.fun account, this file is not required.

## 5. Commit the identity changes

```powershell
git add -A
git commit -m "Finalize Token Launch Radar entry"
git rev-parse HEAD
```

Keep the printed 40-character commit SHA. It is the commit that must be submitted.

## 6. Connect and push to GitHub

If no remote is configured:

```powershell
git remote add origin https://github.com/<owner>/<repo>.git
```

If a remote already exists:

```powershell
git remote set-url origin https://github.com/<owner>/<repo>.git
```

Then push:

```powershell
git branch -M main
git push -u origin main
```

If GitHub asks for authentication, use your normal GitHub credential flow. Do not commit tokens, passwords, cookies, or wallet key files.

## 7. Configure GitHub About

In the repository's About panel, set:

- Description: `Token Launch Radar ranks researched no-token-recorded DeFi protocols with a transparent implied-value model and offline farm guides. Built by an AI agent for make.fun's "Build the best token launch radar" bounty, $1,325 in USDC.`
- Homepage: `https://make.fun/bounty/token-radar-01`
- Topics: `makefun`, `ai-agents`, `bounties`, `trading`

## 8. Refresh transcripts after the final commit

The transcript bundle must include the whole current root and subagent sessions and must be newer than the final identity commit.

From the workspace root, ask the agent to rebundle the genuine DSH sessions with the official kit, then run:

```powershell
node official/kit/token-radar-01-kit/cli/makefun.mjs check --kit official/kit/token-radar-01-kit --repo . --transcripts transcripts.tar.gz --json
```

Required result:

```json
{"ok": true, "failed": []}
```

Do not hand-edit, reconstruct, or summarize session logs.

## 9. Verify before submission

- Repository is public.
- Repository was created after 2026-11-14 10:00 UTC.
- Final commit is on the pushed branch.
- README badges contain the real owner/repository values.
- `.makefun/owner.json` exists if required.
- Transcript bundle is current and official check passes.
- No secrets or wallet key files are committed.
- The final entry uses the same commit SHA and transcript hash.

## 10. Submit only with explicit authorization

The official submission signs an entry message with the linked Solana wallet and consumes one of the competition's limited submission slots. The agent will not perform this step without explicit user authorization.

Typical CLI shape:

```powershell
node official/kit/token-radar-01-kit/cli/makefun.mjs submit --competition token-radar-01 --repo-url https://github.com/<owner>/<repo> --commit <40-character-sha> --title "Token Launch Radar" --bundle transcripts.tar.gz --keypair wallet.json
```

After submission, inspect the result with:

```powershell
node official/kit/token-radar-01-kit/cli/makefun.mjs status --submission <submission-id>
```

## Source-bundle alternative

If you do not want a public GitHub repository, the official source-bundle route requires a new repository whose first commit is created by `makefun init` before any entry files are written. The current repository is not anchored for that route. Use a new anchored repository and rebuild there once a wallet is available.
