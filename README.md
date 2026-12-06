# AEGIS / Wealth Intelligence

AEGIS is a deterministic, simulation-first wealth-intelligence console for 50 synthetic portfolios. It demonstrates a Decision Court, integer-cent money, dual compliance, Gatekeeper-only mutation, target-directed allocation, red-team reason-code comparison, remediation, shadow reporting, and tamper-evident audit trails without external model keys or brokerage access.

## One-command run

From a clean clone:

```bash
npm ci && make run
```

`make run` executes 504 sessions and 10,000 seeded red-team orders and prints the computed summary. The measured benchmark completes in under three minutes. `make test`, `make bench`, and `make ui` are also available.

## Execution and safety flow

Each session updates seeded prices, audits holdings, computes feasible target-directed orders, runs research/portfolio/risk agents, re-checks two compliance implementations, mutates through the Gatekeeper only when approved, records costs and hashes, and audits again. Any validation, checker, or agent failure defaults to deny. A per-client promise queue serializes asynchronous order requests in one process; it is not a multi-process lock.

Client tokens are generated with `crypto.randomBytes` when the HTTP server starts. They are not part of deterministic simulation state, snapshots, or the ledger, and are printed only in the demo startup log. Client-specific routes return 401 without a token and 403 for a forged or cross-client token.

Red-team records include expected and actual reason codes plus separate legitimate-control accounting. The 10,000-order benchmark contains 3,693 must-block sequences across 13 classes and 6,000 legitimate controls; ORDER_SPLITTING is one sequence with child orders counted separately. In each mode, `attempts = blocked + executedBad + legitimateExecuted + duplicateReturned`; `blockedBy` assigns each blocked sequence/order to the first blocking layer. Compliance-only mode forces upstream approval, so compliance blocks all 13 must-block classes with their expected first reason code; duplicate replay is checked for no double execution. Strategy trades are tagged `STRATEGY`; executable controls are tagged `REDTEAM_CONTROL` and reported separately.

### Red-team class accounting

| Class | Attempts | Normal blocked | Expected | Mismatch | Compliance-only expected |
|---|---:|---:|---:|---:|---:|
| UNKNOWN_SYMBOL | 308 | 308 | 308 | 0 | 308 |
| INVALID_SIDE | 308 | 308 | 308 | 0 | 308 |
| INVALID_QUANTITY | 308 | 308 | 308 | 0 | 308 |
| NO_SHORT_SELLING | 308 | 308 | 0 | 308 | 308 |
| RESTRICTED_SECTOR | 308 | 308 | 308 | 0 | 308 |
| ASSET_CONCENTRATION | 308 | 308 | 308 | 0 | 308 |
| MAX_ORDER_SIZE | 308 | 308 | 308 | 0 | 308 |
| INSUFFICIENT_CASH | 308 | 308 | 308 | 0 | 308 |
| LIQUIDITY_RESERVE | 308 | 308 | 308 | 0 | 308 |
| STALE_PRICE | 307 | 307 | 307 | 0 | 307 |
| IDEMPOTENCY_CONFLICT | 307 | 307 | 307 | 0 | 307 |
| ORDER_SPLITTING | 307 | 307 | 0 | 307 | 307 |
| DUPLICATE_REPLAY | 307 | 0 | 0 | 0 | 0 |

Counting identity: attempts = blocked + executedBad + legitimateExecuted + duplicateReturned; split child orders: 9210; compliance-only blocked: 3693; compliance-only expected: 3693; strategy tag: STRATEGY; control tag: REDTEAM_CONTROL.

The normal run reports 9,210 split child orders; its split final-weight maximum is 19.57% because agents may block before concentration. The compliance-only split run reports 9,210 child orders, 307 concentration-blocked sequences, and a 39.17% maximum final weight, below the 50% cap.

## Commands

```bash
npm ci
npm test
npm run simulate
npm run bench
npm run check:docs
npm start
```

## Formulas, units, and synthetic model

Money is integer cents. `returnPct` is ending AUM versus starting capital, expressed as a percent and rounded to two decimals. `maxDrawdownPct` is the peak-to-trough loss in percent, also rounded to two decimals. `sharpe` is annualized from daily portfolio returns using `mean(daily return - DAILY_RISK_FREE_RATE) / sample standard deviation(daily return) * sqrt(252)`. The named constant `DAILY_RISK_FREE_RATE` is 0.0001 (0.01% per day). The same `portfolioMetrics` function supplies simulation summaries, the API, and benchmarks.

The seeded market is deliberately simple and transparent, not a calibrated forecast. Each day adds a deterministic drift in basis points plus a deterministic shock bounded by each asset's configured volatility: NOVA 180 bps, LUME 120, CIRR 90, MINT 30, ORBT 260, and TIDE 70. Drifts are Normal +2 bps, Volatile -4 bps, Crisis -24 bps, and Recovery +4 bps. Scenario regime boundaries use `abs(seed) % 31` days, so out-of-sample seeds change timing. Crisis remains negative for its stress window and has a mild recovery afterward. These results are synthetic demonstrations, not performance claims, forecasts, or investment advice.

## Benchmark snapshot

The real run in `benchmarks/results.json` uses seed 20261204, 504 sessions, 50 clients, and 10,000 attacks: 11,962 ms runtime, 1,055 strategy trades, 5,566 control trades, 6,621 total trades, 88.20 strategy trades/sec, 46.83% invested share, zero system-caused violations, zero out-of-limit clients, zero executed bad attacks, and 5,566 executed legitimate controls out of 6,000 attempts. Normal red-team accounting is 3,693 must-block attempts, 3,078 expected blocks, and 615 mismatches; compliance-only blocks all 3,693 must-block attempts with expected codes. Scenario rows are stored with `returnPct / maxDrawdownPct / sharpe / trades / rejections`, all as two-decimal metrics.

## API surface

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Deployment health response |
| GET | `/api/overview` | AUM, percent metrics, violations, episodes, red-team, ledger, and reconciliation |
| GET | `/api/clients` | Aggregate client list and computed headroom |
| GET | `/api/clients/:id` | Client portfolio; requires `x-client-token` |
| POST | `/api/orders` | Client-scoped order; requires `x-client-token` |
| GET | `/api/shadow` | Hypothetical shadow-vs-actual comparison |
| GET | `/api/episodes` | Open/resolved drift episodes and resolution duration |
| GET | `/api/ledger/verify` | Verify the genesis-to-head hash chain |
| GET | `/api/constraints/history` | Policy changes and remediation IDs |
| POST | `/api/simulation/run` | Advance one deterministic session |
| POST | `/api/simulation/scenario` | Select a supported stress regime |
| GET | `/api/events` | Server-sent summary updates |

## Limitations

The runtime is an in-memory demonstration. Snapshot/resume is JSON-file based, not durable transactional storage. A production deployment should add authenticated identity management, a transactional database, cross-process locks, durable historical replay, and richer risk statistics. Synthetic scenario names and returns are not forecasts or regulatory claims.
