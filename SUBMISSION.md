# Problem 5 - Autonomous Portfolio Management System

**Name:** Sakshi Verma  
**College | Roll Number:** VIT | 23BCE11689 
**Repo URL:** https://github.com/sakshiverma22/aegis_yubi  
**Commit SHA:** ee5c1fb4aee57defbfce411c983f4d2408f8c6c8

## 1 Problem Definition
AEGIS manages 50 synthetic client mandates over a deterministic two-year horizon, preventing unsuitable or non-compliant orders from executing while keeping an explainable decision and ledger trail.

## 2 Solution Approach
A seeded market updates prices; the auditor detects drift; research, portfolio, and risk agents issue typed opinions; dual compliance checks live state; and the Gatekeeper performs the only cash/holding mutation. Orders are sized toward feasible risk-tier targets while respecting reserves, caps, restricted sectors, fees, and order-size limits. The shadow portfolio is separate and hypothetical.

## 3 User Interface Design
Signal Room (navy, acid-lime, mono figures) shows a headroom heatmap, Decision Court timeline, red-team scoreboard, drift episodes, scenario controls, ledger verification, and shadow-vs-actual reporting. API output is escaped before rendering.

## 4 System Architecture and Technical Approach
`src/engine.mjs` contains the deterministic market, agents, compliance, Gatekeeper, auditor, snapshots, shadow state, shared metrics, and hash ledger. `server.mjs` exposes JSON/SSE APIs and issues random per-start client tokens (`crypto.randomBytes`), kept out of state, snapshots, and the ledger. `evaluateOrderQueued` serializes asynchronous orders per state. Market parameters and regime boundaries are documented in the README.

## 5 Invariants, Concurrency and Edge Conditions
Validation rejects malformed quantities, unknown assets, stale prices, invalid sides, missing keys, and unknown clients. Both checkers enforce no short selling, reserves, cash, sectors, order size, concentration, and drawdown controls. Idempotency is client/key scoped. Tests cover token forgery, cross-client isolation, 200 concurrent orders, ledger tampering, snapshot resume, and 10,000 adversarial orders. The concurrency test proves ordered serialized handling in one process, not multi-process safety.

## 6 Empirical Benchmarks
Node v20.15.1/Windows/12 CPUs, seed 20261204, 504 sessions, 50 clients, 10,000 attacks: **runtime 21480 ms; strategy trades 1055; control trades 5566; total trades 6621; trades/sec 49.12; invested share 46.83%; system-caused violations 0; out-of-limit clients 0; executed bad attacks 0; MUST_BLOCK 3693; matched 3078; mismatched 615; legitimate controls attempted 6000; legitimate controls executed 5566; legitimate controls blocked 434.** Agent latency was avg 0.004 ms / p95 0.003 ms / p99 0.165 ms. HTTP overview latency was avg 2.612 ms / p95 4.308 ms / p99 8.755 ms.

Red team: 13 attack classes (per-class table in README). With all upstream agents forced to approve, compliance alone blocked 3693 of 3693 must-block attacks with the expected reason code, including all 307 order-splitting sequences. Counting identity: attempts = blocked + executedBad + legitimateExecuted + duplicateReturned. split child orders: 9210; compliance-only blocked: 3693; compliance-only expected: 3693; strategy tag: STRATEGY; control tag: REDTEAM_CONTROL. Scenario rows are `returnPct / maxDrawdownPct / sharpe / trades / rejections`.

| Scenario | Seed 20261204 | Seed 20261205 | Seed 20261206 |
|---|---|---|---|
| Normal | -4.05 / 4.92 / -4.15 / 1037 / 2881 | 3.34 / 2.77 / -0.51 / 882 / 2613 | -1.98 / 4.99 / -1.90 / 1424 / 1826 |
| Volatile | -2.93 / 3.85 / -4.92 / 1249 / 3429 | 3.11 / 2.93 / -0.80 / 1171 / 2978 | 0.09 / 4.37 / -1.95 / 1720 / 2611 |
| Crisis | -7.75 / 8.24 / -10.71 / 1756 / 3273 | -4.54 / 7.87 / -5.39 / 1914 / 3025 | -7.02 / 9.01 / -6.90 / 2236 / 2784 |
| RateHike | -6.27 / 6.30 / -9.21 / 1637 / 3344 | -4.13 / 4.99 / -5.70 / 1995 / 2942 | -6.35 / 6.73 / -6.03 / 2307 / 2618 |
| LiquidityShortage | -6.58 / 6.58 / -11.01 / 271 / 4769 | -4.78 / 5.05 / -5.70 / 636 / 4404 | -6.60 / 6.74 / -8.07 / 475 / 4565 |

All scenario rows had zero system-caused violations, zero out-of-limit clients, and zero open episodes.

## 7 Trade-Off Analysis and Scalability Limits
The in-memory engine favors replayability over production persistence. Memory (about 374 MB RSS with 10,000 stored attack decisions) is the first bottleneck; the fix is compact or archived decision storage. Production needs transactional storage, cross-process locks, and real identity management.

## 8 AI Assistance Audit Log
AI tools used: Claude Code

Defects in AI-generated code were found by adversarial testing, not by trusting passing tests. Example: the first engine approved a SELL of an asset the client did not own, creating cash from nothing (about 0.8 million became 10.9 million), and accepted NaN and negative quantities, turning cash into NaN. Hostile orders sent directly to the engine exposed it: holdings and finite integer quantities were never validated. The fix was strict validation, no short selling and Gatekeeper post-conditions, with regression tests that fail on the old code. Later defects: auditor blind to concentration drift, colliding remediation keys, forgeable tokens, red-team counts ignoring reason codes. Tests: 24/24 passing.
