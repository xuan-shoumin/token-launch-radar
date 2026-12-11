# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/xuan-shoumin/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/xuan-shoumin/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Launch Radar is a deterministic Node 22 program and fully offline dashboard for researching DeFi protocols that record no token in the sealed DefiLlama snapshot. It covers the complete official watchlist, adds researched early finds, ranks them with a transparent implied-value model, and provides sourced, protocol-specific farm plans.

## Run it

```sh
node main.ts --input /input/snapshot.json --output /output
```

On a local machine, pass the path to the official kit's `input/snapshot.json` and any writable output directory:

```sh
node main.ts --input /path/to/kit/input/snapshot.json --output out
```

The program uses only the Node standard library. It writes `board.json`, `data.js`, `dashboard/`, `screenshots/`, and the byte-exact official `dossier.json`.

## Features

- Full 758-protocol snapshot scan with explicit token-bearing exclusion.
- Complete official watchlist coverage plus researched non-watchlist protocols.
- Search, category/chain/coverage filters, eligible-only, review-flag and derivative-boundary views, sorting, detail dossiers, and three-way comparison.
- A separate Infrastructure reference view for researched CEX and bridge protocols, deliberately excluded from launch ranking.
- Snapshot-derived valuation with category benchmarks, capped momentum, maturity adjustment, ranges, and sensitivity evidence.
- Farm plans with concrete actions, cost/time context, incentive status, risks, and source URLs.
- No CDN, remote font, remote image, API call, wallet connection, or transaction.

## Data sources

- Sealed competition input: DefiLlama `https://api.llama.fi/protocols`, fetched once by the organizer and identified by `as_of`/`source` inside `snapshot.json`.
- Official make.fun kit: rules, input field guide, and the unchanged `vendor/makefun-board.ts` dossier library.
- Protocol research: official protocol websites, documentation, announcements, and GitHub where available; each shipped guide records its sources and verification date.

The sealed snapshot is never modified or committed. External research is used for eligibility and farm actions, not to rewrite snapshot monetary inputs.

## Valuation method

For each ranked protocol:

```text
implied value = TVL
  × shrunk category median(token market cap / TVL)
  × exp(0.25 × capped 7-day TVL growth)
  × operating-maturity factor
```

Category medians are geometrically shrunk toward the standalone-protocol global median with prior strength 10; the global prior excludes CEX, bridge, liquid-staking/restaking, versioned and derivative-named products. Sensitivity tests prior strengths 5, 10 and 20. Seven-day growth is capped at ±25%. Time since DefiLlama began tracking is a maturity proxy with a 10% log-age coefficient and a 1.20× cap; missing dates are neutral. Outputs are rounded to whole dollars only at the end. Ties are ordered by TVL and then slug, without artificial value perturbations.

The displayed range combines shrunk category/global quartiles with one-sided momentum. It is not a statistical confidence interval.

## Design decisions

- Monetary scores are name-independent and computed only from snapshot fields.
- Research can exclude an unreviewed non-watchlist candidate or supply farm actions, but cannot override a value.
- “No token recorded” is deliberately not phrased as “no token exists.”
- Parent-associated and versioned records are review-only unless independence is evidenced; staking/restaked-BTC boundary records are never eligible and carry a derivative warning.
- Raw research and local test artifacts stay outside the submitted source tree.
- The dashboard source is kept below the organizer's 65,536-byte dossier text cap.

## Limitations

- The snapshot has no revenue, fees, circulating supply, FDV, user counts, or confirmed airdrop flag.
- Market cap is not fully diluted valuation.
- Category samples are uneven; low-sample categories are explicitly marked low confidence.
- A protocol may have issued a token that DefiLlama does not record.
- Implied value is not a token-price forecast, launch probability, airdrop probability, investment advice, or expected return.
- Farm actions involve smart-contract, market, custody, liquidity, and regulatory risks. Verify current official documentation before acting.

## Tests

```sh
export TOKEN_RADAR_SNAPSHOT=/path/to/official/snapshot.json
node tests/model-test.mjs
node tests/e2e-test.mjs
node tests/gate-test.mjs out
node tests/browser-test.mjs /path/to/chrome out/dashboard/index.html screenshots
node main.ts --input "$TOKEN_RADAR_SNAPSHOT" --output out
```

The final `main.ts` run refreshes `out/` after screenshot capture so the copied screenshots and dossier match the committed images.

The tests cover formula recomputation, name independence, missing-value neutrality, growth caps, determinism, all seven published artifact checks, offline browser rendering, search/filter/sort/detail/compare interactions, and screenshot constraints. Server-side sealed scoring and AI-judge placement can only be verified by make.fun.

## Submission identity

See [GITHUB-UPLOAD.md](GITHUB-UPLOAD.md) for the complete English upload walkthrough.

Before a GitHub submission, replace `xuan-shoumin`, `token-launch-radar`, and `j7v7hpka` in the badge/footer links with the real account values:

```sh
node scripts/finalize-readme.mjs <github-owner> <repo> <makefun-referral-code>
```

If the signed-in make.fun account does not have the GitHub login linked, add `.makefun/owner.json` containing `{"wallet":"<linked-wallet-address>"}` before committing. No repository is published and no competition submission is made by this workspace.

Suggested GitHub About fields:

- Description: `Token Launch Radar ranks researched no-token-recorded DeFi protocols with a transparent implied-value model and offline farm guides. Built by an AI agent for make.fun's “Build the best token launch radar” bounty, $1,325 in USDC.`
- Homepage: `https://make.fun/bounty/token-radar-01`
- Topics: `makefun`, `ai-agents`, `bounties`, `trading`

## License

MIT — see [LICENSE](LICENSE).
