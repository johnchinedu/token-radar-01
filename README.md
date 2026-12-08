# Meridian Launch Desk

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/john-chinedu/meridian-launch-desk/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/john-chinedu/meridian-launch-desk/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**Meridian Launch Desk** is a deterministic, zero-network pre-token protocol valuation radar and tactical DeFi farming workstation built for make.fun's `token-radar-01` competition.

Given the sealed DefiLlama protocol universe (`758` protocols at `>= $5,000,000` TVL), Meridian partitions every protocol cleanly into:
- **40 Watchlist Protocols (`>= $50M` TVL floor):** 100% covered as the mandatory baseline.
- **138 Early-Stage Pre-Token Protocols (`$5M–$50M` TVL):** Clean sub-floor pre-token discoveries surfaced after filtering out bridges, canonical bridges, liquid staking/restaking, restaked BTC, CEXs, wrapped/staked assets, versioned sub-pools, and exchange-prefixed wrappers.
- **416 Live-Token Protocols (`119` non-CEX peers with live market cap & TVL):** Separated cleanly into a dedicated **Live-Token Comps** benchmark view and used to calibrate empirical `MCap / TVL` multiples.
- **164 Excluded Pre-Token Records:** Transparently accounted for so `178 Ranked + 416 Live + 164 Filtered = 758` (`100%` universe reconciliation).

## Main Functionality

1. **Empirical Peer-Shrunk Valuation Model (`meridian-v2`):**
   - Derives category base multiples directly from live-token peers in the sealed snapshot using winsorized log-space (geometric) Empirical-Bayes shrinkage (`k = 6`) toward the global live peer median (`0.2460x`), preventing noisy `n = 1` sectors from distorting valuations.
   - Scores every pre-token candidate with a single deterministic 6-factor closed-form equation over snapshot fields alone (`tvl_usd`, shrunk peer sector multiple, sub-floor scale convexity, asymmetric 7-day TVL velocity, no-token runway duration from `listed_at` to `as_of`, and multi-chain reach)—zero protocol names are hardcoded.
   - Runs an automatic runtime verification (`verifyAllBoardMath()` in `dashboard/app.js`) proving `computeImpliedValue()` in the browser matches `board.json` to the single dollar across all `178 / 178` rows.
2. **Chain- & Category-Aware Tactical Farm Playbooks (`lib/farm.ts`):**
   - Evaluates DefiLlama's TVL-ordered `chains` array to keep `chains[0]` (deepest liquidity) whenever it is already low-gas, routing away from high-gas L1 mainnet only when a top-3 liquidity venue offers lower gas fees.
   - Generates 5 concrete, actionable steps per protocol across 13+ specialized DeFi playbooks (Risk Curators, Onchain Capital Allocators, Lending loops, CDP mints, Concentrated DEX LP, Delta-Neutral Perps, Basis Trading, Tokenized RWA, Prediction Markets, Restaking, Native Chains, Insurance, and Yield splitting) with explicit capital sizing, chain-specific gas estimates, and epoch hold windows.
3. **Offline Interactive Editorial Dashboard (`dashboard/`):**
   - Renders with zero external network calls (`index.html`, `app.css`, `app.js` totaling ~36 KB—100% included whole inside `dossier.json`'s `65,536`-byte source window).
   - Supports multi-axis filtering (Cohort tabs, text search, clickable empirical sector strip, sector & chain dropdowns, `7d Inflow > 0%`, `Low Gas <= $1.50`), sortable columns, an interactive **Model Sandbox** sensitivity tuner, URL hash deep-linking, and a slide-over **Protocol Detail Inspector** with a 6-factor valuation waterfall and 5-step playbook.

## Technologies Used

- **Runtime:** Node.js `>= 22.18` native TypeScript execution (`node main.ts`, standard library only, zero `npm` runtime dependencies).
- **Frontend:** Vanilla HTML5, custom CSS variables with tabular monospace typography, and zero-dependency ES5/ES6 JavaScript (`dashboard/app.js`).
- **Dossier Packaging:** Official `vendor/makefun-board.ts` (`makefun/dossier/v1`).

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
```

Inside the competition container (`/input/snapshot.json` mounted read-only, `/bot` read-only, `/output` writable):

```sh
node /bot/main.ts
```

This writes `/output/board.json`, `/output/data.js`, `/output/dashboard/`, `/output/screenshots/`, and `/output/dossier.json` deterministically across runs with `0644` file permissions.

## Testing & Verification

1. **Deterministic Two-Run Sandbox Check:**
   Run `main.ts` twice into two clean directories (`out-run-1` and `out-run-2`) from `cwd: /` and compare SHA-256 digests of every output file (`board.json`, `data.js`, `dashboard/*`, `screenshots/*`, `dossier.json`).
2. **Gate Invariant Verification:**
   Verify all 7 gate checks: `dashboard_files` (no `http://` or `https://` in HTML attributes, CSS, or JS imports), `board_file` (`178` valid rows), `sorted_by_value` (`rank 1..178` non-increasing), `coverage` (`40 / 40` watchlist slugs), `farm_steps` (`5` steps/row, `20..600` trimmed chars), `screenshots` (`3` PNGs at `1440x900`, each `< 512 KiB`), and `dossier_matches` (`< 1.5 MiB`, exact `buildDossier` byte match).
3. **Official Make.fun Kit Check:**
   ```sh
   cd ../token-radar-01-kit
   node cli/makefun.mjs check --kit . --repo ../FINAL-DELIVERY/bounty-project --transcripts ../FINAL-DELIVERY/transcripts.tar.gz
   ```

---

<sub>Entered on [make.fun](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
