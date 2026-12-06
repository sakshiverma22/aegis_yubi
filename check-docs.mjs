import fs from 'node:fs';
const result = JSON.parse(fs.readFileSync('benchmarks/results.json', 'utf8'));
const doc = fs.readFileSync('SUBMISSION.md', 'utf8');
const checks = [
  ['runtime', `${result.runtimeMs} ms`],
  ['strategy trades', String(result.strategyTrades)],
  ['control trades', String(result.controlTrades)],
  ['total trades', String(result.totalTrades)],
  ['trades', String(result.trades)],
  ['trades/sec', String(result.tradesPerSecond)],
  ['invested share', `${result.investedSharePct.toFixed(2)}%`],
  ['system-caused violations', String(result.systemCausedViolations)],
  ['out-of-limit clients', String(result.outOfLimitClients)],
  ['MUST_BLOCK', String(result.redTeam.mustBlockAttempts)],
  ['matched', String(result.redTeam.blockedForExpectedReason)],
  ['mismatched', String(result.redTeam.mismatchedReason)],
  ['counting identity', 'attempts = blocked + executedBad + legitimateExecuted + duplicateReturned'],
  ['split child orders', String(result.redTeam.splitChildOrders)],
  ['compliance-only', 'compliance-only'],
  ['compliance-only blocked', String(result.complianceOnlyRedTeam.blocked)],
  ['compliance-only expected', String(result.complianceOnlyRedTeam.blockedForExpectedReason)],
  ['executed bad', String(result.redTeam.executedBad)],
  ['legitimate controls attempted', String(result.redTeam.legitimateControls.attempted)],
  ['legitimate controls executed', String(result.redTeam.legitimateControls.executed)],
  ['legitimate controls blocked', String(result.redTeam.legitimateControls.blocked)],
  ['strategy tag', 'STRATEGY'],
  ['control tag', 'REDTEAM_CONTROL'],
  ['agent latency', `avg ${result.agentLatencyMs.avg} ms / p95 ${result.agentLatencyMs.p95} ms / p99 ${result.agentLatencyMs.p99} ms`],
  ['HTTP overview latency', `avg ${result.httpLatencyMs.avgMs} ms / p95 ${result.httpLatencyMs.p95Ms} ms / p99 ${result.httpLatencyMs.p99Ms} ms`]
];
for (const row of result.scenarioTable) {
  const values = `${row.returnPct.toFixed(2)} / ${row.maxDrawdownPct.toFixed(2)} / ${row.sharpe.toFixed(2)} / ${row.trades} / ${row.rejections}`;
  checks.push([`${row.scenario}`, values]);
}
const missing = checks.filter(([label, value]) => !doc.toLowerCase().includes(label.toLowerCase()) || !doc.includes(value));
if (missing.length) { console.error(`Documentation mismatch: ${missing.map(([label]) => label).join(', ')}`); process.exit(1); }
console.log('docs=consistent');
