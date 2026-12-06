import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

const basePort = 4100 + (process.pid % 500);

async function startServer(t, offset = 0) {
  const port = basePort + offset;
  let startup = '';
  const child = spawn(process.execPath, ['server.mjs'], { env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'ignore'] });
  t.after(() => child.kill());
  child.stdout.on('data', chunk => { startup += chunk.toString(); });
  for (let i = 0; i < 40; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) {
        await new Promise(resolve => setTimeout(resolve, 10));
        return { port, clientTokens: JSON.parse(startup.trim()).clientTokens };
      }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error('server did not start');
}

test('client API isolation requires and enforces per-client tokens', async t => {
  const { port, clientTokens: issued } = await startServer(t, 0);
  const base = `http://127.0.0.1:${port}/api/clients/CL-001`;
  assert.equal((await fetch(base)).status, 401);
  assert.equal((await fetch(base, { headers: { 'x-client-token': 'forged-from-public-seed' } })).status, 403);
  assert.equal((await fetch(base, { headers: { 'x-client-token': issued['CL-002'] } })).status, 403);
  assert.equal((await fetch(base, { headers: { 'x-client-token': issued['CL-001'] } })).status, 200);
});

test('POST /api/redteam/run returns executedBad == 0 and leaves live portfolio cash and holdings unchanged', async t => {
  const { port } = await startServer(t, 1);
  const origin = `http://127.0.0.1:${port}`;
  const beforeClients = await (await fetch(`${origin}/api/clients`)).json();

  const res = await fetch(`${origin}/api/redteam/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ attacks: 2000 })
  });
  assert.equal(res.status, 200);
  const report = await res.json();

  assert.equal(report.executedBad, 0);
  assert.equal(report.complianceOnly.executedBad, 0);
  assert.equal(report.attempts, 2000);
  assert.equal(report.perClass.length, 13);
  assert.ok(report.runtimeMs < 60000, `expected <60000ms, got ${report.runtimeMs}ms`);

  const afterClients = await (await fetch(`${origin}/api/clients`)).json();
  assert.deepEqual(
    afterClients.map(c => ({ id: c.id, cash: c.cash, holdings: c.holdings, value: c.value })),
    beforeClients.map(c => ({ id: c.id, cash: c.cash, holdings: c.holdings, value: c.value }))
  );

  const overview = await (await fetch(`${origin}/api/overview`)).json();
  assert.equal(overview.liveRedTeam.attempts, 2000);
  assert.equal(overview.liveRedTeam.executedBad, 0);
});
