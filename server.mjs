import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { createSimulation, runSession, runSimulation, runRedTeam, summary, verifyLedger, applyConstraintChange, portfolioValue, evaluateOrder } from './src/engine.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3000);
const state = createSimulation(20261204, { scenario: process.env.SCENARIO || 'Normal' });
const clientTokens = Object.fromEntries(state.clients.map(c => [c.id, crypto.randomBytes(24).toString('base64url')]));
process.on('unhandledRejection', error => console.error(JSON.stringify({ type:'unhandledRejection', error:String(error?.message || error) })));
process.on('uncaughtException', error => console.error(JSON.stringify({ type:'uncaughtException', error:String(error?.message || error) })));
const mime = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.svg':'image/svg+xml', '.ico':'image/x-icon' };
const send = (res, code, body, type='application/json') => { res.writeHead(code, {'Content-Type': type, 'Cache-Control':'no-store'}); res.end(type === 'application/json' ? JSON.stringify(body) : body); };
const body = req => new Promise(resolve => { let raw=''; let tooLarge=false; req.on('data', x => { raw += x; if (raw.length > 1000000) tooLarge=true; }); req.on('end', () => { try { const parsed=JSON.parse(raw || '{}'); resolve({ ok:!tooLarge && parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed), value:parsed }); } catch { resolve({ ok:false, value:null }); } }); });
const clientView = c => ({ id:c.id, name:c.name, dna:c.dna, riskTier:c.riskTier, value:portfolioValue(state,c), cash: c.cashCents / 100, holdings: { ...c.holdings }, headroom: Math.max(0, c.concentrationCapBps / 10000 - Math.max(...Object.keys(c.holdings).map(s => ((c.holdings[s] * state.prices[s]) / Math.max(1, c.cashCents + Object.entries(c.holdings).reduce((n,[x,q]) => n + q * state.prices[x],0))) || 0), 0)), concentrationCap:c.concentrationCapBps/10000, restricted:c.restricted });

function loadBenchmarkSummary() {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(root, 'benchmarks', 'results.json'), 'utf8'));
    return {
      source: 'benchmarks/results.json',
      seed: raw.seed,
      sessions: raw.sessions,
      attacks: raw.attacks,
      attempts: raw.redTeam?.attempts ?? raw.attacks,
      blocked: raw.redTeam?.blocked ?? 0,
      executedBad: raw.redTeam?.executedBad ?? 0,
      mustBlockAttempts: raw.redTeam?.mustBlockAttempts ?? 0,
      blockedForExpectedReason: raw.redTeam?.blockedForExpectedReason ?? 0,
      mismatchedReason: raw.redTeam?.mismatchedReason ?? 0,
      legitimateControls: raw.redTeam?.legitimateControls ?? { attempted: 0, executed: 0, blocked: 0 },
      complianceOnly: {
        attempts: raw.complianceOnlyRedTeam?.attempts ?? 0,
        mustBlockAttempts: raw.complianceOnlyRedTeam?.mustBlockAttempts ?? 0,
        blocked: raw.complianceOnlyRedTeam?.blocked ?? 0,
        blockedForExpectedReason: raw.complianceOnlyRedTeam?.blockedForExpectedReason ?? 0,
        executedBad: raw.complianceOnlyRedTeam?.executedBad ?? 0
      }
    };
  } catch {
    return null;
  }
}
const benchmarkRedTeam = loadBenchmarkSummary();

let cachedRedTeam = null;
let redTeamInFlight = null;

function formatPerClass(perClassObj) {
  return Object.values(perClassObj || {}).map(row => ({
    class: row.class,
    attempted: row.attempted,
    blocked: row.blocked,
    blockedForExpectedReason: row.blockedForExpectedReason,
    mismatched: row.mismatched,
    executedBad: row.executedBad,
    blockedBy: row.blockedBy,
    splitChildOrders: row.splitChildOrders,
    duplicateReturned: row.duplicateReturned
  }));
}

function formatRedTeamReport(normal, complianceOnly, attacks, meta, runtimeMs) {
  return {
    source: 'live',
    seed: meta.seed,
    day: meta.day,
    attacks,
    runtimeMs,
    attempts: normal.attempts,
    blocked: normal.blocked,
    executed: normal.executed,
    executedBad: normal.executedBad,
    legitimateExecuted: normal.legitimateExecuted,
    duplicateReturned: normal.duplicateReturned,
    duplicateExecutions: normal.duplicateExecutions,
    blockedForExpectedReason: normal.blockedForExpectedReason,
    mustBlockAttempts: normal.mustBlockAttempts,
    mismatchedReason: normal.mismatchedReason,
    blockedBy: normal.blockedBy,
    legitimateControls: normal.legitimateControls,
    perClass: formatPerClass(normal.perClass),
    complianceOnly: {
      mode: complianceOnly.mode,
      attempts: complianceOnly.attempts,
      blocked: complianceOnly.blocked,
      executedBad: complianceOnly.executedBad,
      mustBlockAttempts: complianceOnly.mustBlockAttempts,
      blockedForExpectedReason: complianceOnly.blockedForExpectedReason,
      mismatchedReason: complianceOnly.mismatchedReason,
      duplicateReturned: complianceOnly.duplicateReturned,
      duplicateExecutions: complianceOnly.duplicateExecutions,
      legitimateControls: complianceOnly.legitimateControls,
      perClass: formatPerClass(complianceOnly.perClass)
    }
  };
}

const redTeamWorkerPath = path.join(root, 'src', 'redteam-worker.mjs');
function runRedTeamWorker(stateSnapshot, attacks, complianceOnly) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(redTeamWorkerPath, {
      workerData: { state: stateSnapshot, attacks, complianceOnly }
    });
    worker.once('message', resolve);
    worker.once('error', reject);
  });
}

async function runRedTeamSuite(attacks = 2000) {
  const snapshot = JSON.parse(JSON.stringify(state));
  const meta = { seed: snapshot.seed, day: snapshot.day };
  const t0 = performance.now();
  const [normal, complianceOnly] = await Promise.all([
    runRedTeamWorker(snapshot, attacks, false),
    runRedTeamWorker(snapshot, attacks, true)
  ]);
  const report = formatRedTeamReport(normal, complianceOnly, attacks, meta, Math.round(performance.now() - t0));
  cachedRedTeam = report;
  return report;
}

function overviewPayload() {
  return { ...summary(state), liveRedTeam: cachedRedTeam, benchmarkRedTeam };
}

function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/api/health') return send(res, 200, { ok: true, service: 'aegis' });
  if (url.pathname === '/api/overview') return send(res, 200, overviewPayload());
  if (url.pathname === '/api/clients') return send(res, 200, state.clients.map(clientView));
  const clientMatch = url.pathname.match(/^\/api\/clients\/([^/]+)$/);
  if (clientMatch) { const clientId = clientMatch[1]; const token = req.headers['x-client-token']; if (!token) return send(res, 401, { error:'CLIENT_TOKEN_REQUIRED' }); if (clientTokens[clientId] !== token) return send(res, 403, { error:'CLIENT_TOKEN_FORBIDDEN' }); const client = state.clients.find(c => c.id === clientId); return client ? send(res, 200, clientView(client)) : send(res, 404, { error:'UNKNOWN_CLIENT' }); }
  if (url.pathname === '/api/orders' && req.method === 'POST') return body(req).then(parsed => { if (!parsed.ok) return send(res, 400, { error:'INVALID_JSON_BODY' }); const input=parsed.value; if (!input.clientId || !clientTokens[input.clientId]) return send(res, 404, { error:'UNKNOWN_CLIENT' }); const token=req.headers['x-client-token']; if (!token) return send(res, 401, { error:'CLIENT_TOKEN_REQUIRED' }); if (token !== clientTokens[input.clientId]) return send(res, 403, { error:'CLIENT_TOKEN_FORBIDDEN' }); return send(res, 200, evaluateOrder(state, input.clientId, input.order)); });
  if (url.pathname === '/api/decisions') return send(res, 200, state.decisions.slice(0, 40));
  if (url.pathname === '/api/shadow') return send(res, 200, summary(state).shadow);
  if (url.pathname === '/api/episodes') return send(res, 200, { open: state.openEpisodes, resolved: state.resolvedEpisodes, meanSessionsToResolve: summary(state).meanSessionsToResolve });
  if (url.pathname === '/api/ledger/verify') return send(res, 200, verifyLedger(state));
  if (url.pathname === '/api/ledger') return send(res, 200, state.ledger.slice(-40).reverse());
  if (url.pathname === '/api/constraints/history') return send(res, 200, state.constraintChanges);
  if (url.pathname === '/api/constraints' && req.method === 'POST') return body(req).then(parsed => { if (!parsed.ok) return send(res, 400, { error:'INVALID_JSON_BODY' }); const input=parsed.value; try { const changes = applyConstraintChange(state, input.clientId || null, Number(input.nextCap), { actor: input.actor, reason: input.reason }); return send(res, 200, changes); } catch (e) { return send(res, 400, { error:e.message }); } });
  if (url.pathname === '/api/redteam/run' && req.method === 'POST') {
    return body(req).then(async parsed => {
      if (!parsed.ok) return send(res, 400, { error: 'INVALID_JSON_BODY' });
      const rawCount = parsed.value.attacks ?? parsed.value.count;
      const attacks = rawCount === undefined ? 2000 : Number(rawCount);
      if (!Number.isInteger(attacks) || attacks < 1 || attacks > 10000) {
        return send(res, 400, { error: 'INVALID_ATTACK_COUNT' });
      }
      try {
        if (redTeamInFlight) await redTeamInFlight;
        redTeamInFlight = runRedTeamSuite(attacks);
        const report = await redTeamInFlight;
        return send(res, 200, report);
      } catch (e) {
        return send(res, 500, { error: String(e?.message || e) });
      } finally {
        redTeamInFlight = null;
      }
    });
  }
  if (url.pathname === '/api/simulation/run' && req.method === 'POST') { runSession(state); return send(res, 200, overviewPayload()); }
  if (url.pathname === '/api/simulation/scenario' && req.method === 'POST') return body(req).then(parsed => { if (!parsed.ok) return send(res, 400, { error:'INVALID_JSON_BODY' }); const input=parsed.value; state.scenario = ['Normal','Volatile','Crisis','RateHike','LiquidityShortage','SectorDecline'].includes(input.scenario) ? input.scenario : 'Normal'; return send(res, 200, overviewPayload()); });
  if (url.pathname === '/api/events') { res.writeHead(200, {'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive'}); const timer = setInterval(() => res.write(`data: ${JSON.stringify(overviewPayload())}\n\n`), 2000); req.on('close', () => clearInterval(timer)); return; }
  if (url.pathname === '/manus-routes.json') return send(res, 200, { routes: [{path:'/',title:'Overview'},{path:'/clients',title:'Clients'},{path:'/court',title:'Decision Court'},{path:'/risk',title:'Risk & Compliance'}] });
  const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\//, ''); const full = path.resolve(root, 'public', rel); const relative = path.relative(path.resolve(root, 'public'), full); if (relative.startsWith('..') || path.isAbsolute(relative)) return send(res,404,{error:'not found'});
  fs.readFile(full, (err, data) => err ? send(res,404,{error:'not found'}) : send(res,200,data,mime[path.extname(full)] || 'text/plain'));
}
if (process.argv.includes('--headless')) { const result = runSimulation(Number(process.env.SEED || 20261204), { sessions:504, scenario:process.env.SCENARIO || 'Normal', attacks:10000 }); console.log(JSON.stringify(summary(result.state, result.runtimeMs), null, 2)); process.exit(result.state.breaches.length || result.state.redTeam.executedBad ? 1 : 0); }
http.createServer(route).listen(port, '0.0.0.0', () => {
  console.log(JSON.stringify({ message:`AEGIS listening on ${port}`, clientTokens }));
  redTeamInFlight = runRedTeamSuite(1000).catch(() => null).finally(() => { redTeamInFlight = null; });
});
