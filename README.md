# DeltaBench — Trading Journal, Behavioral Analytics & Portfolio Terminal

**Live App:** [https://deltabench.zachtech.ca](https://deltabench.zachtech.ca)

**Walkthrough:** [90-second video](https://deltabench.zachtech.ca/walkthrough.mp4) · **How it's built:** [engineering write-up](docs/ENGINEERING.md) · **Comparison:** [DeltaBench and paid trading journals](https://deltabench.zachtech.ca/compare)

DeltaBench is an all-in-one trading journal, behavioral analytics engine, strategy validation workbench, and flexible long-term portfolio manager built for both active power users and newer traders learning disciplined habits. Every calculation runs deterministically in the browser using DeltaBench's pure TypeScript engines with **59 test files (569 unit tests)** and zero runtime backend calls.

> **Disclaimer:** Live demo · sample data · not investment or tax advice · changes aren't saved. All market and watchlist bars are synthetic and deterministically generated.

---

## Product Tour & Screenshots

| Dashboard, Pre-Session Check-In & Watchlist Strip | Journal Review Queue, 3-Tap Debrief & My Playbook |
|---|---|
| ![DeltaBench Dashboard](docs/screenshots/dashboard.png) | ![Journal Unjournaled Review Queue](docs/screenshots/journal-review.png) |

| Habit Simulator, Personal Rules & AI Claim Guardrail | 2-Pane Strategy Lab, Candlesticks & Baseline Compare |
|---|---|
| ![Habit Report and Discipline Rules](docs/screenshots/habit-report-receipts.png) | ![Strategy Lab Workbench](docs/screenshots/backtest-validation.png) |

| Flexible Rebalancing Studio & Payday Share Router | Precious Metals, Broad Indices & GLD/SPY Ratio Tracker |
|---|---|
| ![Flexible Portfolio Rebalancer](docs/screenshots/rebalance-studio.png) | ![Metals and Watchlist Regime Tracker](docs/screenshots/metals-watchlist.png) |

| Year-End Tax-Loss Harvest Cart & TFSA/RRSP/Margin Optimizer | Complete Net Worth, Crypto, Polymarket & Collectibles |
|---|---|
| ![Tax-Loss Harvest Cart and Account Location](docs/screenshots/tax-loss-cart.png) | ![Complete Net Worth and Alternatives](docs/screenshots/net-worth-alts.png) |

| Portfolio Benchmarking, Exposure & Compounding | 4-Stage Client-Side CSV Import Pipeline |
|---|---|
| ![Portfolio Analytics and Benchmarking](docs/screenshots/portfolio-benchmark.png) | ![Client-Side CSV Import Pipeline](docs/screenshots/import-engine.png) |

| Trades Ledger, Filters & Saved Views | Trade Review, Checklist Grading & Share Card |
|---|---|
| ![Trades Ledger with Filters](docs/screenshots/trades-ledger.png) | ![Trade Review Page](docs/screenshots/trade-review.png) |

| Report Explorer, Questions & Strategy Table | Phone Header & Menu (390 px) |
|---|---|
| ![Habit Report Explorer](docs/screenshots/report-explorer.png) | <img src="docs/screenshots/phone-dashboard.png" alt="Dashboard on a phone" width="220" /> <img src="docs/screenshots/phone-menu.png" alt="Phone menu open" width="220" /> |

---

## Core Capabilities

- **Daily Trader Workflow & Guardrails:** Pre-session Sleep/Focus/Mindset check-in and Daily Risk Budget synced directly into the **Position Sizer** (with a **100-Trade Risk-of-Ruin Sandbox** comparing 1% vs. 5%+ sizing), **Learn Mode** plain-English guides (1-click toggle off for power users), and global **`Ctrl+K` Command Palette**.
- **Frictionless Journaling & Playbook:** **Unjournaled Trades Review Queue** sorted by largest dollar impact or newest with mechanical revenge/size-up flags, a **3-Tap Guided Debrief** (`Save & Next Trade`), and **My Playbook** setup checklists with live Win Rate and Expectancy per setup.
- **Behavioral Habit Report & Discipline Rank:** Interactive What-If mistake elimination simulator, personal rule compliance replay (`max_trades_per_day`, `max_daily_loss`, `cooldown_after_losses`, `max_open_positions`) showing **Rules Followed vs. Rules Broken** P&L, 8-tier process-only **Discipline Rank**, and a live `validateNumericClaims()` AI guardrail audit.
- **2-Pane Interactive Strategy Lab:** Visual entry/exit rule builder over `src/signals/engine.ts`, OHLC candlestick chart with SMA overlay and exact next-bar-open fill markers, **Pin Baseline & Compare** deltas, 4-check mechanical readiness diagnostics, purged/embargoed walk-forward OOS folds, and 4-axis seeded Monte Carlo perturbation.
- **Flexible Portfolio Rebalancing & Payday Auto-Router:** Switch between **Buy the Discount (No-Sell)** cash routing (lets winners run, flags single-company stocks vs. broad index ETFs), **Gold / Reserve Buffer Rotation**, and **Traditional Rigid Target** bands — outputting an exact **Whole-Share Broker Order Ticket** with Copy & CSV Export.
- **Asset & Precious Metals Regime Tracker:** Track Gold (`GLD`), Silver (`SLV`), broad indices (`SPY`, `QQQ`, `XEQT`), bonds (`ZAG`), custom tickers, and live **Relative-Strength Ratios** (`GLD/SPY`, `SLV/SPY`, `GLD/QQQ`) with configurable Short/Long SMA crossovers and EOD rule alerts.
- **Tax-Loss Harvest Cart, Canadian ACB & Account-Location Optimizer:** Pack unrealized losers into a target write-off shopping cart with 30-day superficial-loss / wash-sale filtering and CSV export, audit Canadian ACB lots, and optimize **TFSA / RRSP / Taxable Margin** placement for US dividend withholding tax and bond interest drag.
- **Complete Net Worth & Alternative Assets:** Unified tracking for core portfolios, spot crypto, Polymarket-style event contracts (with **Probability Calibration** comparing implied odds vs. realized hit rates), physical bullion, graded collectibles, and digital items — with a liquid/illiquid toggle and numeric-claim-verified AI briefing.
- **Deterministic Broker CSV Pipeline:** NinjaTrader 8, named broker presets (Tradovate, Charles Schwab, Interactive Brokers, thinkorswim, Webull) & generic CSV auto-detection, DST-aware IANA timezone normalization, SHA-256 content-hash deduplication, atomic >10% error quarantine, and FIFO position derivation with reversals.
- **Trades Ledger & Trade Review:** Filter trades by date, instrument, direction, outcome and tag, keep saved views, and open any trade on its own review page with its fills, strategy checklist grading, session screenshots, and journal notes.
- **Report Explorer & Questions:** Break the Habit Report down by dimension with sample-size badges, pick from a fixed list of questions answered only from engine numbers, compare strategies in one table, export share cards as images, and carry a ready-made prompt to your own assistant (nothing is sent from the demo).
- **Accessible, Phone-Ready Shell:** Grouped navigation, a first-run path on the dashboard, a one-row phone header with a Menu button that closes on Escape and after navigating, a "Skip to content" link, and an installable web manifest. Every page and dialog passes axe-core WCAG 2.1 A and AA checks in all four palettes at 390 px and 1440 px.

The full multi-tenant application (auth, PostgreSQL persistence, 115 API routes, and per-user isolation tests) lives in a separate private repository.

---

## Pure Engine Modules & Test Suite

All calculation engines live directly in `src/` with colocated Vitest suites (**59 test files, 569 tests**, ~1.5 s total runtime):

| Module | Responsibility |
|---|---|
| `src/domain/` | FIFO position matcher with reversals, instrument specs, contract rules |
| `src/import/` | CSV/JSON parser, column auto-guesser, DST timezone conversion, SHA-256 dedup, receipts |
| `src/metrics/` | Canonical stats catalog, realized equity curves, drawdowns, local-day calendar rollups, holdings, position sizing, excursions |
| `src/behavioral/` | Tag performance, mistake-cost ledger, revenge/tilt heuristics, conviction calibration, size escalations |
| `src/backtest/` | Deterministic next-bar-open backtester + lookahead parity tests |
| `src/validation/` | Purged/embargoed walk-forward folds + 4-axis seeded Monte Carlo sensitivity |
| `src/signals/` | Composable EOD indicator rules (`SMA`, `EMA`, `RSI`, `ATR`, rolling highs/lows, volume Z-score, gaps) |
| `src/rules/` & `src/discipline/` | Pre-trade checks, post-trade compliance replay, process-only discipline scoring & ranks |
| `src/monitors/` | Prop-firm daily-loss and trailing-drawdown guardrail monitors |
| `src/cash/` & `src/forex/` | Running-balance per-currency cash ledgers and ISO-4217 FX pip math |
| `src/investor/` & `src/exposure/` | Portfolio drift, DCA/MER projections, Canadian ACB & 30d superficial-loss scanner, exposure aggregation |
| `src/demo-app/investor-tools.ts` | Flexible rebalancing, payday whole-share router, SMA/ratio regime engine, tax-loss cart, TFSA/RRSP/Margin optimizer, unified net worth & event calibration |
| `src/taxonomy/` | Bounded 38-tag behavioral vocabulary (`emotion`, `mistake`, `discipline`, `context`) |

---

## Sample Workspaces Included

1. **Apex 50k Eval → PA (Alex Mercer · Prop Futures — USD):** 80 trading days on `ES@CME`, `NQ@CME`, and `MES@CME` from NinjaTrader 8 CSV, showing a disciplined start, a mid-arc revenge/tilt sequence, recovery, and prop drawdown guardrails.
2. **IBKR Margin Swing (Maya Chen · Multi-Asset Swing — USD):** US equities, 100× equity options, and major FX pairs with open holdings, stop-risk R-multiples, and FOMO / early-exit behavioral tracking.
3. **Questrade TFSA + Margin (Jordan Patel · Long-Term Investor — CAD / USD):** Core Canadian & US ETF holdings, quarterly dividends, monthly DCA contributions, covered-call overlays, separate CAD/USD cash sleeves, and Canadian ACB tracking.

---

## Local Development & Verification

```bash
npm install
npm run qa      # pulls demo bundle, typechecks, runs all 569 tests, builds dist/, runs hygiene scan
npm run dev     # starts local Vite dev server
npm run build   # emits static dist/ ready for Cloudflare Pages
```

### Build-Time Data Configuration (Cloudflare Pages)

`npm run data:pull` bundles the demo data into `src/generated/demo-bundle.json` at build time:

- **Local dev:** reads from sibling `../deltabench-demo-data/data` (or `DEMO_DATA_DIR`).
- **Cloudflare Pages:** set `DEMO_DATA_REPO` and a read-only `DEMO_DATA_TOKEN` build secret; the build clones the private data repo into a temporary directory, bundles the static JSON, and deletes the clone immediately. No tokens are stored in this repository or in `dist/`.
