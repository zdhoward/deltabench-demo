# DeltaBench — Live Static Engine Showcase

**Live Demo:** [https://deltabench.zachtech.ca](https://deltabench.zachtech.ca)

DeltaBench is a multi-asset trading journal, behavioral analytics engine, and deterministic backtest validation workbench. This repository holds the static browser showcase and the pure TypeScript calculation engines with their full unit test suite — running 100% client-side on bundled synthetic data with zero backend calls.

> **Disclaimer:** Live demo · sample data · not investment advice · changes aren't saved. All market bars are synthetic and deterministically generated.

---

## Screenshots

| Dashboard, What-If Overlay & Underwater Drawdown | Portfolio Benchmarking, Drift & Canadian ACB |
|---|---|
| ![DeltaBench Dashboard](docs/screenshots/dashboard.png) | ![Portfolio Analytics and Benchmarking](docs/screenshots/portfolio-benchmark.png) |

| Habit Simulator, Trade Receipts & AI Hallucination Guardrail | Client-Side CSV Pipeline (DST, SHA-256 Dedup, Quarantine) |
|---|---|
| ![Habit Report and AI Guardrail](docs/screenshots/habit-report-receipts.png) | ![Client-Side CSV Import Pipeline](docs/screenshots/import-engine.png) |

| Backtest, Monte Carlo Percentile Fan & Parameter Stability |
|---|
| ![Backtest and Validation Lab](docs/screenshots/backtest-validation.png) |

---

## Engineering Highlights

- **Positions Always Derived from Fills (FIFO with Reversals):** Every trade and open holding is derived deterministically from raw fills via `src/domain/matcher.ts`. Intraday reversals split cleanly into a closing leg and a new opening leg without hand-authored position overrides.
- **Cent-Exact Money Math & Per-Currency Separation:** Multi-asset multipliers (CME futures point values, 100× equity options, FX pip distances via `src/forex/pips.ts`) and cash ledgers (`src/cash/compute.ts`) are grouped strictly by currency — CAD and USD sleeves are never summed across currencies, and deposits/withdrawals never pollute trade P&L.
- **DST-Correct CSV Staging & Content-Hash Deduplication:** `src/import/` handles NinjaTrader 8 and generic broker CSVs with header auto-guessing, slash-date ambiguity detection, IANA timezone conversion across DST boundaries, atomic quarantine (>10% invalid rows blocks commit), and SHA-256 content-plus-occurrence dedup keys (`src/import/dedup.ts`).
- **Behavioral Habit Engine, What-If Simulator & AI Hallucination Guardrail:** `src/behavioral/engine.ts` computes tag performance, interactive what-if mistake elimination, revenge-window flags (<10 min post-loss), rolling 20-trade size escalations, and conviction calibration with explicit min-N guardrails (`N < 10` low sample, `N < 30` non-narratable). An interactive `validateNumericClaims()` inspector lets visitors inject a hallucinated number into an AI narrative and watch the deterministic guardrail reject it live.
- **Portfolio Benchmarking, Rebalance Drift, DCA Projector & Canadian ACB:** `src/investor/core.ts`, `src/exposure/compute.ts`, `src/metrics/holdings.ts`, and `src/metrics/volatility.ts` power normalized Index-100 benchmarking, XIRR money-weighted returns, irregular-series annualized volatility, interactive target-weight rebalance drift, DCA/dividend/MER fee-drag compounding projections, ≥50% single-name concentration alerts, and lot-level Canadian ACB with 30-day superficial-loss scanning.
- **One Metrics Truth Across Live Journal & Backtests:** Simulated fills from `src/backtest/engine.ts` flow through the exact same FIFO matcher and `src/metrics/catalog.ts` formulas as live journal imports. Validation runs purged/embargoed walk-forward folds (`src/validation/walkforward.ts`) and 4-axis seeded Monte Carlo perturbation (`src/validation/montecarlo.ts`: order shuffle, returns bootstrap, ±tick execution perturbation, and adjacent parameter sweep), stamped with SHA-256 config fingerprints.

The full production application runs on a private Next.js + PostgreSQL stack with multi-tenant per-user isolation tests.

---

## Pure Engine Modules & Test Suite

All calculation engines live directly in `src/` with colocated Vitest suites (**45 test files, 439 tests**, ~1.5 s total runtime):

| Module | Responsibility |
|---|---|
| `src/domain/` | FIFO position matcher, instrument specs, contract rules |
| `src/import/` | CSV/JSON parser, column auto-guesser, DST timezone conversion, SHA-256 dedup, receipts |
| `src/metrics/` | Canonical stats catalog, realized equity curves, drawdowns, local-day calendar rollups, holdings, excursions |
| `src/behavioral/` | Tag performance, mistake-cost ledger, revenge/tilt heuristics, conviction calibration, size escalations |
| `src/backtest/` | Deterministic next-bar-open backtester + lookahead parity tests |
| `src/validation/` | Purged/embargoed walk-forward folds + 4-axis seeded Monte Carlo sensitivity |
| `src/signals/` | Composable EOD indicator rules (`SMA`, `EMA`, `RSI`, `ATR`, volume Z-score, gaps) |
| `src/rules/` | Pre-trade checks, post-trade compliance replay, discipline scoring |
| `src/monitors/` | Prop-firm daily-loss and trailing-drawdown guardrail monitors |
| `src/cash/` & `src/forex/` | Running-balance cash ledgers and ISO-4217 FX pip math |
| `src/investor/` & `src/exposure/` | Investor portfolio math and open-position exposure aggregation |
| `src/taxonomy/` | Bounded 38-tag behavioral vocabulary (`emotion`, `mistake`, `discipline`, `context`) |

---

## Demo Personas Included

1. **Alex Mercer (Prop Futures Trader — USD):** 80 trading days on `ES@CME`, `NQ@CME`, and `MES@CME` imported from NinjaTrader 8 CSV, showing a disciplined start, a mid-arc revenge/tilt sequence, and recovery alongside prop drawdown guardrails.
2. **Maya Chen (Multi-Asset Swing Trader — USD):** US equities, 100× equity options, and major FX pairs with open holdings, stop-risk R-multiples, and FOMO / early-exit behavioral tracking.
3. **Jordan Patel (Long-Term Investor — CAD / USD):** Core Canadian & US ETF holdings, quarterly dividends, monthly DCA contributions, covered-call overlays, and separate CAD and USD cash sleeves.

---

## Local Development & Verification

```bash
npm install
npm run qa      # pulls demo bundle, typechecks, runs all 437 tests, builds dist/, runs hygiene scan
npm run dev     # starts local Vite dev server
npm run build   # emits static dist/ ready for Cloudflare Pages
```

### Build-Time Data Configuration (Cloudflare Pages)

`npm run data:pull` bundles the demo data into `src/generated/demo-bundle.json` at build time:

- **Local dev:** reads from sibling `../deltabench-demo-data/data` (or `DEMO_DATA_DIR`).
- **Cloudflare Pages:** set `DEMO_DATA_REPO` and a read-only `DEMO_DATA_TOKEN` build secret; the build clones the private data repo into a temporary directory, bundles the static JSON, and deletes the clone immediately. No tokens are stored in this repository or in `dist/`.
