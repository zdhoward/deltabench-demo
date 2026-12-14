# DeltaBench: a trading journal that does its own math

**Live demo:** https://deltabench-demo.pages.dev · **Walkthrough:** [90-second silent screen recording](https://deltabench-demo.pages.dev/walkthrough.mp4)

## The problem

Most trading journals are spreadsheets with nicer fonts. You type in trades, and they show you a P&L chart. The question that actually matters goes unanswered: *which of my habits are costing me money, and how much?*

DeltaBench reads a broker's CSV export, rebuilds every position from the raw fills, and turns the journal notes you write into a behavioral report. Example: "your 10 trades tagged *chased entry* cost $1,905; here are the exact trades." Every number on screen links to the trades it came from.

## The rules I built it around

I wrote down four invariants before writing any feature code. Tests enforce them, and most of the design follows from them.

1. **The LLM never computes numbers.** All statistics come from plain TypeScript or SQL. When an AI layer writes prose, it gets a context pack: deterministic, provenance-tagged evidence plus an allowlist of the numbers it may use. `validateNumericClaims()` rejects any output that mentions a number outside that allowlist. The demo runs this guardrail live so you can watch it catch a made-up figure.
2. **Positions are always derived from fills.** Nobody edits a "trade" by hand. A FIFO matcher (with reversals) rebuilds positions from the fill log, and re-deriving is idempotent. Trade IDs are content hashes of their fills, so a journal entry stays attached to its trade across re-imports.
3. **Honesty is mechanical.** Statistics carry sample-size badges (under 3 trades: too few; under 30: low sample). Behavioral findings are labeled "heuristic, not a diagnosis". Stops the user never recorded are never guessed.
4. **Compliance is architectural.** The product gives no buy/sell advice, and that's enforced in code rather than left to copywriting. A signal renders as "your rule fired: <condition> on <symbol> as of <EOD date>", and a regex test suite fails the build if advice language shows up anywhere.

## Architecture

The project is split into three repositories:

| Repo | Visibility | What it is |
|---|---|---|
| `deltabench` | private | The full app: Next.js, PostgreSQL via Drizzle (checked-in migrations), auth, per-user isolation, 115 API routes. |
| `deltabench-demo` | public | A static Vite + React 19 single-page app. It runs the same calculation engines entirely in the browser, with zero backend calls. |
| `deltabench-demo-data` | private | A seeded generator for three synthetic personas and their market data. Its output is checked to be byte-identical across runs. |

The engines are pure TypeScript modules with no I/O: the FIFO matcher, import pipeline, metrics catalog, behavioral engine, backtester, walk-forward validation, Monte Carlo, rules and discipline scoring, and investor math. A sync script (`npm run demo:sync`) copies them from the private app into the public demo and fails if any file imports something it shouldn't, such as database, auth or AI code. The live demo therefore runs the production math, not a rewritten copy of it.

Cloudflare Pages builds the demo. At build time, a read-only token pulls the private data repo, bundles the JSON, and deletes the clone. No token or raw data ends up in the shipped files.

## A few things worth calling out

**Import pipeline.** A broker CSV goes through four stages: auto-detect the format (NinjaTrader 8 or generic), map columns, normalize timestamps to UTC using the account's IANA timezone (DST-aware), and deduplicate. The dedup key is a SHA-256 over the normalized fill plus its position among identical rows, so importing an overlapping export twice doesn't double-count. Bad rows are quarantined with their reasons. If more than 10% fail, the mapping is probably wrong, so the import stops instead of going ahead. The import commits in one transaction that holds the account's row lock.

**The habit report shows its sources.** The What-If simulator lets you remove a mistake tag (for example *revenge trade* or *no stop*) and see the equity curve without those trades. A receipts drawer lists the exact trades behind every figure. The report gets its numbers from the same metrics catalog as everything else and adds no formulas of its own.

**Backtesting that tries not to fool you.** Fills happen at the next bar's open, and parity tests check that no signal can see the future. Walk-forward validation uses purged, embargoed out-of-sample folds. A seeded Monte Carlo perturbs four axes: trade order, execution prices (within stated tick bounds), bootstrap-resampled returns, and neighboring parameter values. A strategy shows as "ready" only after passing four mechanical checks: enough samples, out-of-sample folds, parameter stability, and worst-case drawdown.

**Money never sums across currencies.** A Canadian investor with CAD and USD accounts sees separate sleeves and per-currency totals. Rather than invent an exchange rate, the app shows two numbers.

**Determinism everywhere.** Tests and demos use a seeded PRNG (`mulberry32`) and explicit dates, never `Date.now()` or `Math.random()`. The demo CLI produces byte-identical output, and so does the data generator.

## Testing

- **Private app:** 1,398 unit tests across 143 files, plus 144 database integration tests against real Postgres. Every API route needs a cross-user isolation test case or CI fails. One command runs the gate: lint, typecheck, tests and a deterministic demo run.
- **Public demo:** 453 tests across 47 files, a hygiene scanner for leaked paths or secrets, a pre-push guard, and headless Playwright checks at four viewport sizes.
- TypeScript runs in strict mode with `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess` turned on. They're noisy, but they caught real bugs.

## What I'd do differently

- I'd extract the pure engines into their own package from day one. I extracted them after the fact, which is why the sync script and its import checks exist.
- I'd write the invariants down even earlier. Every time a feature felt ambiguous, they settled it.

## Stack

TypeScript · Next.js · React 19 · PostgreSQL + Drizzle · Vite · Tailwind v4 · lightweight-charts · Zod · Vitest · Playwright · Cloudflare Pages · a Python bridge for TA-Lib and exchange calendars.
