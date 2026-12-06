import os from 'node:os';
import { spawn } from 'node:child_process';
import { runSimulation, createSimulation, marketResearchAgent, portfolioMetrics } from './src/engine.mjs';

const seed = Number(process.env.SEED || 20261204);
const scenarios = ['Normal', 'Volatile', 'Crisis', 'RateHike', 'LiquidityShortage'];
const seeds = [seed, seed + 1, seed + 2];
const before = process.memoryUsage().rss;
const start = performance.now();
const out = runSimulation(seed, { sessions: 504, attacks: 10000 });
const complianceOnly = runSimulation(seed, { sessions: 504, attacks: 10000, redTeamMode: 'complianceOnly' });
const elapsed = performance.now() - start;
const rejected = out.state.redTeam.reasons;
const agentState = createSimulation(seed);
const agentOrder = { symbol: 'MINT', side: 'BUY', quantity: 1, idempotencyKey: 'bench-agent' };
const agentTimes = [];
for (let i = 0; i < 100; i++) { const t = performance.now(); marketResearchAgent(agentState, agentOrder); agentTimes.push(performance.now() - t); }
const percentile = (xs, p) => { const sorted = [...xs].sort((a,b) => a-b); return Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))].toFixed(3)); };

const scenarioTable = [];
for (const scenario of scenarios) for (const scenarioSeed of seeds) {
  const result = runSimulation(scenarioSeed, { sessions: 504, scenario, attacks: 0 });
  const s = result.state;
  const metrics = portfolioMetrics(s);
  const overview = {
    scenario, seed: scenarioSeed, returnPct: metrics.returnPct,
    maxDrawdownPct: metrics.maxDrawdownPct, sharpe: metrics.sharpe,
    strategyTrades: s.trades.filter(t=>t.source!=='REDTEAM_CONTROL').length, controlTrades: s.trades.filter(t=>t.source==='REDTEAM_CONTROL').length, totalTrades: s.trades.length, trades: s.trades.filter(t=>t.source!=='REDTEAM_CONTROL').length, rejections: s.decisions.filter(d => !d.executed).length,
    systemCausedViolations: s.systemCausedViolations.length, outOfLimitClients: s.outOfLimitClients.length, openEpisodes: s.openEpisodes.length
  };
  scenarioTable.push(overview);
}

async function httpLatency() {
  const port = 3900 + (process.pid % 500);
  const child = spawn(process.execPath, ['server.mjs'], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
  const samples = [];
  try { for (let i = 0; i < 30; i++) { let ready = false; for (let j = 0; j < 20 && !ready; j++) { try { const r = await fetch(`http://127.0.0.1:${port}/api/health`); ready = r.ok; } catch {} if (!ready) await new Promise(r => setTimeout(r, 25)); } if (!ready) break; const t = performance.now(); await fetch(`http://127.0.0.1:${port}/api/overview`); samples.push(performance.now() - t); } } finally { child.kill('SIGTERM'); }
  return { samples: samples.length, avgMs: samples.length ? Number((samples.reduce((a,b)=>a+b,0)/samples.length).toFixed(3)) : null, p95Ms: samples.length ? percentile(samples,.95) : null, p99Ms: samples.length ? percentile(samples,.99) : null };
}
const http = await httpLatency();
const result = { node: process.version, platform: process.platform, cpus: os.cpus().length, seed, sessions: 504, clients: 50, attacks: 10000, runtimeMs: Math.round(elapsed), memoryRssMb: Number((process.memoryUsage().rss / 1024 / 1024).toFixed(2)), memoryDeltaMb: Number(((process.memoryUsage().rss - before) / 1024 / 1024).toFixed(2)), strategyTrades: out.state.trades.filter(t=>t.source!=='REDTEAM_CONTROL').length, controlTrades: out.state.trades.filter(t=>t.source==='REDTEAM_CONTROL').length, totalTrades: out.state.trades.length, trades: out.state.trades.filter(t=>t.source!=='REDTEAM_CONTROL').length, tradesPerSecond: Number((out.state.trades.filter(t=>t.source!=='REDTEAM_CONTROL').length / (elapsed / 1000)).toFixed(2)), investedSharePct: out.state.clients.reduce((n,c)=>n+Object.entries(c.holdings).reduce((m,[sym,q])=>m+q*out.state.prices[sym],0),0) / out.state.clients.reduce((n,c)=>n+(c.cashCents+Object.entries(c.holdings).reduce((m,[sym,q])=>m+q*out.state.prices[sym],0)),0) * 100, systemCausedViolations: out.state.systemCausedViolations.length, outOfLimitClients: out.state.outOfLimitClients.length, redTeam: out.state.redTeam, complianceOnlyRedTeam: complianceOnly.state.redTeam, rejectionBreakdown: rejected, agentLatencyMs: { avg: Number((agentTimes.reduce((a,b)=>a+b,0)/agentTimes.length).toFixed(3)), p95: percentile(agentTimes,.95), p99: percentile(agentTimes,.99) }, httpLatencyMs: http, scenarioTable, openEpisodes: out.state.openEpisodes.length, resolvedEpisodes: out.state.resolvedEpisodes.length, ledgerValid: out.state.ledger.length > 0 };
console.log(JSON.stringify(result, null, 2));
