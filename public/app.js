const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);
const esc = s => String(s ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));

const ASSETS_META = {
  NOVA: { name: 'Nova Global Equity', sector: 'Equity' },
  LUME: { name: 'Lumen Infrastructure', sector: 'Infrastructure' },
  CIRR: { name: 'Cirrus Healthcare', sector: 'Healthcare' },
  MINT: { name: 'Mint Treasury ETF', sector: 'Fixed Income' },
  ORBT: { name: 'Orbit Technology', sector: 'Technology' },
  TIDE: { name: 'Tide Consumer Staples', sector: 'Staples' }
};

let DATA = {};
let CLIENTS = [];
let DECISIONS = [];
let LEDGER = [];
let aumHistory = [];
let shadowHistory = [];
let priceHistory = { NOVA: [], LUME: [], CIRR: [], MINT: [], ORBT: [], TIDE: [] };
let autoSim = true;
let bgMode = 'auto';
let activeSceneIdx = 0;
let prevNumeric = {};
let startupRetryScheduled = false;

async function get(url, opts) {
  const r = await fetch(url, opts);
  const data = await r.json();
  if (!r.ok) throw new Error(data?.error || `HTTP ${r.status}`);
  return data;
}

function money(n) {
  return '$' + (Number(n || 0) / 1e6).toFixed(2) + 'M';
}

function toast(t) {
  const x = $('#toast');
  x.textContent = t;
  x.classList.add('show');
  clearTimeout(x._timer);
  x._timer = setTimeout(() => x.classList.remove('show'), 2600);
}

/* Smooth numeric counter animation */
function animateNum(el, target, formatter, duration = 520) {
  if (!el) return;
  const key = el.id || 'num';
  const start = prevNumeric[key] ?? target;
  prevNumeric[key] = target;
  if (Math.abs(target - start) < 1e-6) {
    el.textContent = formatter(target);
    return;
  }
  const t0 = performance.now();
  function tick(now) {
    const p = Math.min(1, (now - t0) / duration);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = formatter(start + (target - start) * eased);
    if (p < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

/* Animated SVG sparkline with area fill, shadow overlay, and pulsing beacon */
function renderSparkline() {
  const container = $('#spark');
  if (!container) return;
  if (aumHistory.length < 2) {
    container.innerHTML = `<svg viewBox="0 0 400 58" preserveAspectRatio="none">
      <line x1="0" y1="30" x2="400" y2="30" stroke="rgba(199,243,107,0.35)" stroke-width="1.5" stroke-dasharray="4 4"/>
    </svg>`;
    return;
  }

  const pts = aumHistory.slice(-32);
  const shPts = shadowHistory.slice(-32);
  const all = [...pts, ...shPts];
  const min = Math.min(...all) * 0.9995;
  const max = Math.max(...all) * 1.0005;
  const span = Math.max(1, max - min);
  const w = 400;
  const h = 56;

  const toCoords = arr => arr.map((v, i) => {
    const x = (i / Math.max(1, arr.length - 1)) * (w - 8) + 2;
    const y = h - 6 - ((v - min) / span) * (h - 14);
    return [x, y];
  });

  const mainC = toCoords(pts);
  const shC = toCoords(shPts.length === pts.length ? shPts : pts);
  const mainD = mainC.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  const shD = shC.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  const areaD = `${mainD} L ${mainC.at(-1)[0].toFixed(1)} ${h} L ${mainC[0][0].toFixed(1)} ${h} Z`;
  const last = mainC.at(-1);

  container.innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
      <defs>
        <linearGradient id="sparkFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#c7f36b" stop-opacity="0.32"/>
          <stop offset="100%" stop-color="#c7f36b" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <path d="${areaD}" fill="url(#sparkFill)"/>
      <path class="spark-shadow" d="${shD}"/>
      <path class="spark-line" d="${mainD}"/>
      <circle class="spark-beacon" cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="4"/>
      <circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="2.8" fill="#c7f36b"/>
    </svg>
  `;
}

function renderAssetStrip(prices) {
  const strip = $('#assetStrip');
  if (!strip || !prices) return;

  strip.innerHTML = Object.entries(prices).map(([sym, px]) => {
    const hist = priceHistory[sym] || [px];
    const prev = hist.length > 1 ? hist[hist.length - 2] : px;
    const pct = prev ? ((px - prev) / prev) * 100 : 0;
    const dir = pct >= 0 ? 'up' : 'down';
    const sign = pct >= 0 ? '+' : '';
    const meta = ASSETS_META[sym] || { name: sym, sector: 'Asset' };

    const pts = hist.slice(-18);
    const min = Math.min(...pts);
    const max = Math.max(...pts);
    const span = Math.max(0.01, max - min);
    const path = pts.length > 1
      ? pts.map((v, i) => `${i === 0 ? 'M' : 'L'} ${((i / (pts.length - 1)) * 120).toFixed(1)} ${(22 - ((v - min) / span) * 18).toFixed(1)}`).join(' ')
      : 'M 0 13 L 120 13';

    return `
      <div class="asset-tile">
        <div class="asset-tile-head">
          <span class="asset-sym">${esc(sym)}</span>
          <span class="asset-delta ${dir}">${sign}${pct.toFixed(2)}%</span>
        </div>
        <div class="asset-px">$${Number(px).toFixed(2)}</div>
        <div class="asset-sector">${esc(meta.sector)}</div>
        <svg class="asset-mini-svg" viewBox="0 0 120 26" preserveAspectRatio="none">
          <path d="${path}" fill="none" stroke="${pct >= 0 ? '#c7f36b' : '#ff7f73'}" stroke-width="1.7" stroke-linecap="round"/>
        </svg>
      </div>
    `;
  }).join('');
}

function renderMarquee(d) {
  const track = $('#marqueeTrack');
  if (!track || !d.prices) return;
  const items = Object.entries(d.prices).map(([sym, px]) => {
    const hist = priceHistory[sym] || [px];
    const prev = hist.length > 1 ? hist[hist.length - 2] : px;
    const pct = prev ? ((px - prev) / prev) * 100 : 0;
    const cls = pct >= 0 ? 'up' : 'down';
    return `<span class="marquee-item"><b>${esc(sym)}</b> $${Number(px).toFixed(2)} <span class="${cls}">${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct).toFixed(2)}%</span></span>`;
  });
  const head = d.ledger?.headHash ? String(d.ledger.headHash).slice(0, 12) : '—';
  const rt = d.liveRedTeam;
  items.push(
    `<span class="marquee-item">REGIME <b>${esc(String(d.regime || '—').toUpperCase())}</b></span>`,
    `<span class="marquee-item">SESSION <b>#${String(d.sessions ?? 0).padStart(3, '0')}</b></span>`,
    `<span class="marquee-item">BREACHES <b class="up">${d.breaches ?? 0}</b></span>`,
    `<span class="marquee-item">LIVE RED TEAM BLOCKED <b class="up">${rt ? rt.blocked : '…'}</b></span>`,
    `<span class="marquee-item">HEAD HASH <b>0x${esc(head)}</b></span>`
  );
  const html = items.join('');
  track.innerHTML = html + html;
}

function formatBlockedBy(blockedBy) {
  const entries = Object.entries(blockedBy || {});
  if (!entries.length) return '—';
  return entries.map(([k, v]) => `${k}:${v}`).join(' · ');
}

function renderRedTeamPanels(rt, bench) {
  if (rt) {
    $('#redTeamSourceTag').textContent = `LIVE · ${rt.attacks} SEQ · ${rt.runtimeMs}ms`;
    animateNum($('#blocked'), rt.blocked ?? 0, v => Math.round(v).toLocaleString());
    $('#attempts').textContent = Number(rt.attempts ?? 0).toLocaleString();
    $('#executedBad').textContent = String(rt.executedBad ?? 0);
    $('#redTeamMeta').textContent = `seed ${rt.seed} · day ${rt.day} · deterministic clone`;

    $('#reasonMatch').textContent = `${rt.blockedForExpectedReason} / ${rt.mismatchedReason} (of ${rt.mustBlockAttempts})`;
    const co = rt.complianceOnly;
    $('#complianceOnlyRatio').textContent = co
      ? `${co.blocked} / ${co.attempts} (expected ${co.blockedForExpectedReason})`
      : '—';
    const lc = rt.legitimateControls;
    $('#legitimateControls').textContent = lc
      ? `${lc.executed ?? 0} executed · ${lc.blocked ?? 0} blocked (of ${lc.attempted ?? 0})`
      : '—';
    $('#integrityExecutedBad').textContent = String(rt.executedBad ?? 0);

    const rows = rt.perClass || [];
    $('#perClassBadge').textContent = `${rows.length} CLASSES · LIVE`;
    $('#perClassSourceLabel').textContent = `(live clone run · ${rt.attacks} sequences · compliance-only: ${co?.blocked ?? 0}/${co?.attempts ?? 0})`;
    $('#redTeamPerClassTable').innerHTML =
      '<div class="rt-row head"><span>CLASS</span><span>ATTEMPTED</span><span>BLOCKED</span><span>MATCHED</span><span>MISMATCH</span><span>BAD</span><span>BLOCKED BY</span></div>' +
      rows.map(row => `
        <div class="rt-row">
          <span>${esc(row.class)}</span>
          <span>${esc(row.attempted)}</span>
          <span>${esc(row.blocked)}</span>
          <span>${esc(row.blockedForExpectedReason)}</span>
          <span>${esc(row.mismatched)}</span>
          <span class="${row.executedBad === 0 ? 'bad-zero' : 'bad-nonzero'}">${esc(row.executedBad)}</span>
          <span class="muted">${esc(formatBlockedBy(row.blockedBy))}</span>
        </div>
      `).join('');
  } else {
    $('#redTeamSourceTag').textContent = 'LIVE STARTING…';
    $('#redTeamMeta').textContent = 'running initial 1,000-sequence suite...';
    if (!startupRetryScheduled) {
      startupRetryScheduled = true;
      setTimeout(() => { startupRetryScheduled = false; load(); }, 700);
    }
  }

  if (bench) {
    $('#benchmarkSummaryLine').textContent =
      `Benchmark file (${bench.source}, seed ${bench.seed}, ${bench.sessions} sessions): ` +
      `${bench.attempts.toLocaleString()} attempts · ${bench.blocked.toLocaleString()} blocked · ${bench.executedBad} executedBad`;
    $('#benchmarkReasonMatch').textContent =
      `${bench.blockedForExpectedReason} / ${bench.mismatchedReason} (of ${bench.mustBlockAttempts})`;
    $('#benchmarkComplianceOnly').textContent =
      `${bench.complianceOnly?.blocked ?? 0} / ${bench.complianceOnly?.mustBlockAttempts ?? 0}`;
  } else {
    $('#benchmarkSummaryLine').textContent = 'Benchmark file: unavailable';
    $('#benchmarkReasonMatch').textContent = '—';
    $('#benchmarkComplianceOnly').textContent = '—';
  }
}

function renderOverview(d, clients) {
  DATA = d;

  if (d.aum) aumHistory.push(d.aum);
  if (d.shadow?.aum) shadowHistory.push(d.shadow.aum);
  if (aumHistory.length > 48) aumHistory = aumHistory.slice(-48);
  if (shadowHistory.length > 48) shadowHistory = shadowHistory.slice(-48);

  if (d.prices) {
    Object.entries(d.prices).forEach(([sym, px]) => {
      if (!priceHistory[sym]) priceHistory[sym] = [];
      if (priceHistory[sym].at(-1) !== px || priceHistory[sym].length === 0) {
        priceHistory[sym].push(px);
        if (priceHistory[sym].length > 30) priceHistory[sym].shift();
      }
    });
  }

  const sessions = Number(d.sessions ?? 0);
  $('#dayBadge').textContent = `DAY ${String(d.day ?? 0).padStart(3, '0')}`;
  $('#sessionBadge').textContent = `SESSION ${String(sessions).padStart(3, '0')}`;
  $('#clientsCountBadge').textContent = `${d.clients ?? 0} CLIENTS`;

  animateNum($('#aum'), d.aum || 0, v => money(v));
  $('#return').textContent = (d.returnPct >= 0 ? '+' : '') + Number(d.returnPct ?? 0).toFixed(2) + '%';
  $('#sessionSpan').textContent = `/ ${sessions} sessions`;

  $('#breaches').textContent = d.breaches ?? 0;
  $('#safetyTag').textContent = Number(d.breaches ?? 0) === 0 ? 'ALL CLEAR' : 'BREACH';
  $('#outOfLimit').textContent = d.outOfLimitClients ?? 0;
  $('#ledger').textContent = `${d.ledger?.records ?? 0} records`;
  $('#regime').textContent = String(d.regime || '—').toUpperCase() + ' REGIME';
  $('#marketRegime').textContent = d.regime || '—';
  $('#marketPrice').textContent = d.prices?.NOVA != null ? '$' + Number(d.prices.NOVA).toFixed(2) : '—';
  $('#tradeRejectionPair').textContent = `${d.trades ?? 0} / ${d.rejections ?? 0}`;
  $('#marketDrawdown').textContent = Number(d.maxDrawdownPct ?? 0).toFixed(2) + '%';
  $('#ledgerStatusRow').textContent = d.ledger?.valid ? `VALID · ${d.ledger.records} blocks` : 'VERIFY NEEDED';

  const totalDec = (d.trades || 0) + (d.rejections || 0);
  const approvalPct = totalDec ? Math.round((d.trades / totalDec) * 100) : 100;
  $('#approval').textContent = approvalPct + '%';
  const ring = $('#approvalRing');
  if (ring) ring.style.setProperty('--pct', approvalPct);

  $('#sharpeStat').textContent = sessions >= 20
    ? Number(d.sharpe ?? 0).toFixed(2)
    : 'n/a (needs 20+ sessions)';
  $('#ddStat').textContent = Number(d.maxDrawdownPct ?? 0).toFixed(2) + '%';
  $('#reconcileStat').textContent = d.reconciliation ?? '—';

  const invPct = Number(d.investedSharePct ?? 0);
  $('#investedShare').textContent = invPct.toFixed(2) + '%';
  const invBar = $('#investedBar');
  if (invBar) invBar.style.width = Math.min(100, Math.max(2, invPct)) + '%';

  $('#shadowAum').textContent = 'HYPOTHETICAL · ' + money(d.shadow?.aum ?? 0);
  $('#episodes').textContent = `${d.openEpisodes?.length ?? 0} / ${d.resolvedEpisodes?.length ?? 0}`;
  $('#meanResolve').textContent = `${d.meanSessionsToResolve ?? 0} sessions`;
  $('#marketTag').textContent = d.regime === 'Crisis' ? 'CRISIS WATCH' : d.regime === 'Volatile' ? 'ELEVATED VOL' : 'WATCH';

  renderRedTeamPanels(d.liveRedTeam, d.benchmarkRedTeam);

  const h = $('#heatmap');
  h.innerHTML = '';
  (clients || []).forEach((c, idx) => {
    const el = document.createElement('i');
    el.className = c.headroom < .05 ? 'low' : c.headroom < .15 ? 'mid' : 'high';
    el.style.animationDelay = `${(idx % 20) * 18}ms`;
    el.title = `${c.id} (${c.name}) · ${(c.headroom * 100).toFixed(2)}% headroom`;
    el.onclick = () => {
      $('#clientSearch').value = c.id;
      renderClients(CLIENTS);
      show('clients');
      toast(`Focused mandate ${c.id}`);
    };
    h.append(el);
  });

  const list = $('#decisions');
  const recent = DECISIONS.length ? DECISIONS.slice(0, 4) : (d.latestDecision ? [d.latestDecision] : []);
  list.innerHTML = recent.length
    ? recent.map(dec => `<div class="decision ${dec.executed ? '' : 'block'}"><small>${esc(dec.id)}</small><b>${esc(dec.clientId)} · ${esc(dec.order?.side)} ${esc(dec.order?.symbol)}</b><span>${dec.executed ? 'EXECUTED' : 'BLOCKED'}</span></div>`).join('')
    : '<div class="empty">No decisions yet. Advance a session to populate live verdicts.</div>';

  renderSparkline();
  renderAssetStrip(d.prices);
  renderMarquee(d);
}

function renderLedgerStream(records) {
  LEDGER = records || [];
  const headHash = LEDGER[0]?.hash || DATA.ledger?.headHash || '';
  if (headHash) $('#headHashBadge').textContent = 'HEAD: 0x' + headHash.slice(0, 12);
  const el = $('#ledgerStream');
  if (!el) return;
  el.innerHTML = LEDGER.slice(0, 4).map(r => `
    <div class="ledger-block">
      <span class="idx">#${esc(r.index)}</span>
      <span class="type">${esc(r.type)}</span>
      <span class="hash">0x${esc(String(r.hash || '').slice(0, 10))}</span>
    </div>
  `).join('') || '<div class="empty">Waiting for ledger blocks...</div>';
}

function renderClients(cs) {
  const hdr = $('#clientsHeaderCount');
  if (hdr) hdr.textContent = `${(cs || []).length} active client mandates`;
  const q = ($('#clientSearch')?.value || '').trim().toLowerCase();
  const tier = $('#tierFilter')?.value || 'all';
  const filtered = (cs || []).filter(c => {
    const matchQ = !q || c.id.toLowerCase().includes(q) || c.name.toLowerCase().includes(q) || c.dna.toLowerCase().includes(q);
    const matchTier = tier === 'all' || String(c.riskTier) === tier;
    return matchQ && matchTier;
  }).sort((a, b) => a.headroom - b.headroom);

  $('#clientsTable').innerHTML = '<div class="client-row head"><span>ID</span><span>MANDATE</span><span>RISK</span><span>VALUE</span><span>HEADROOM</span></div>' +
    (filtered.map(c => {
      const hr = Math.max(0, Math.min(100, c.headroom * 100));
      const cls = c.headroom < .05 ? 'low' : c.headroom < .15 ? 'mid' : '';
      return `<div class="client-row">
        <span class="mono">${esc(c.id)}</span>
        <span>${esc(c.name)}<small class="muted"> · ${esc(c.dna)}</small></span>
        <span class="risk">T${esc(c.riskTier)}</span>
        <span class="mono">${money(c.value)}</span>
        <span class="headroom-cell">
          <span class="headroom-bar"><i class="${cls}" style="width:${Math.min(100, hr * 2.5)}%"></i></span>
          <span class="mono ${c.headroom < .05 ? 'risk warn' : ''}">${hr.toFixed(2)}%</span>
        </span>
      </div>`;
    }).join('') || '<div class="empty">No matching mandates.</div>');
}

function renderCourt(ds, selectedId) {
  const picker = $('#decisionPicker');
  if (picker) {
    if (ds.length) {
      const prevVal = selectedId || picker.value || ds[0].id;
      picker.innerHTML = ds.slice(0, 20).map(x => `<option value="${esc(x.id)}">${esc(x.id)} · ${esc(x.clientId)} (${x.executed ? 'APPROVED' : 'BLOCKED'})</option>`).join('');
      if (ds.some(x => x.id === prevVal)) picker.value = prevVal;
    } else {
      picker.innerHTML = '<option value="">Awaiting decisions...</option>';
    }
  }

  const d = ds.find(x => x.id === picker?.value) || ds[0];
  if (!d) {
    $('#timeline').innerHTML = '<div class="empty">No court records yet. Run a session to generate multi-agent evidence.</div>';
    return;
  }
  const items = [
    ['01 / RESEARCH', 'Market Research', d.agents?.[0]?.reason || 'No research verdict', d.agents?.[0]?.verdict || 'BLOCK'],
    ['02 / SUITABILITY', 'Portfolio Strategy', d.agents?.[1]?.reason || 'No suitability verdict', d.agents?.[1]?.verdict || 'BLOCK'],
    ['03 / CHALLENGE', 'Risk Management', d.agents?.[2]?.reason || 'No risk verdict', d.agents?.[2]?.verdict || 'BLOCK'],
    ['04 / COMPLIANCE', 'Dual Compliance', d.compliance?.reason || 'Pending', d.compliance?.verdict || 'BLOCK'],
    ['05 / ENGINE', 'Approval Engine', d.finalReason, d.executed ? 'APPROVED' : 'BLOCKED']
  ];
  $('#timeline').innerHTML = `<div class="card-head"><span>${esc(d.id)} · ${esc(d.clientId)} · day ${esc(d.day)}</span><span class="tag ${d.executed ? 'good' : 'coral'}">${d.executed ? 'APPROVED' : 'BLOCKED'}</span></div>` +
    items.map((x, idx) => `<div class="court-item" style="animation-delay:${idx * 65}ms"><div class="agent">${esc(x[0])}<b>${esc(x[1])}</b></div><p>${esc(x[2])}</p><div class="verdict ${x[3] === 'BLOCK' || x[3] === 'BLOCKED' || x[3] === 'OBJECT' ? 'block' : ''}">${esc(x[3])}</div></div>`).join('');
}

function show(section) {
  $$('.section').forEach(x => x.classList.toggle('active', x.id === section));
  $$('.nav').forEach(x => x.classList.toggle('active', x.dataset.section === section));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function load() {
  const [o, c, d, l] = await Promise.all([
    get('/api/overview'),
    get('/api/clients'),
    get('/api/decisions'),
    get('/api/ledger')
  ]);
  CLIENTS = c;
  DECISIONS = d;
  renderOverview(o, c);
  renderClients(c);
  renderCourt(d);
  renderLedgerStream(l);
}

/* ================= BACKGROUND PHOTOS + PARALLAX + PARTICLES ================= */
const SCENES = ['vault', 'currents', 'skyline'];

function setScene(mode) {
  bgMode = mode;
  $$('.scene-pill').forEach(b => b.classList.toggle('active', b.dataset.sceneMode === mode));
  if (mode !== 'auto') {
    $$('.bg-photo-layer').forEach(el => el.classList.toggle('active', el.dataset.scene === mode));
  }
}

setInterval(() => {
  if (bgMode !== 'auto') return;
  activeSceneIdx = (activeSceneIdx + 1) % SCENES.length;
  const target = SCENES[activeSceneIdx];
  $$('.bg-photo-layer').forEach(el => el.classList.toggle('active', el.dataset.scene === target));
}, 9000);

window.addEventListener('mousemove', e => {
  const nx = (e.clientX / window.innerWidth - 0.5) * -22;
  const ny = (e.clientY / window.innerHeight - 0.5) * -16;
  document.documentElement.style.setProperty('--mx', `${nx.toFixed(1)}px`);
  document.documentElement.style.setProperty('--my', `${ny.toFixed(1)}px`);
});

function initParticles() {
  const canvas = $('#bgParticles');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  let w = canvas.width = window.innerWidth;
  let h = canvas.height = window.innerHeight;

  window.addEventListener('resize', () => {
    w = canvas.width = window.innerWidth;
    h = canvas.height = window.innerHeight;
  });

  const nodes = Array.from({ length: 42 }, (_, i) => ({
    x: Math.random() * w,
    y: Math.random() * h,
    vx: (Math.random() - 0.5) * 0.42,
    vy: (Math.random() - 0.5) * 0.38,
    r: 1 + Math.random() * 1.8,
    color: i % 3 === 0 ? 'rgba(199, 243, 107, 0.55)' : 'rgba(125, 226, 219, 0.45)'
  }));

  function frame() {
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      a.x += a.vx;
      a.y += a.vy;
      if (a.x < 0 || a.x > w) a.vx *= -1;
      if (a.y < 0 || a.y > h) a.vy *= -1;

      ctx.beginPath();
      ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2);
      ctx.fillStyle = a.color;
      ctx.fill();

      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 130) {
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.strokeStyle = `rgba(125, 226, 219, ${(1 - dist / 130) * 0.14})`;
          ctx.lineWidth = 0.8;
          ctx.stroke();
        }
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

/* Auto-stream simulation pulses every 3s so charts, prices & ledger visibly move */
function toggleAutoSim(force) {
  autoSim = typeof force === 'boolean' ? force : !autoSim;
  const btn = $('#autoSimBtn');
  const lbl = $('#autoSimLabel');
  btn.classList.toggle('paused', !autoSim);
  lbl.textContent = autoSim ? 'Auto-Stream: ON' : 'Auto-Stream: PAUSED';
  toast(autoSim ? 'Live autonomous stream resumed.' : 'Auto-stream paused.');
}

setInterval(async () => {
  if (!autoSim) return;
  try {
    await get('/api/simulation/run', { method: 'POST' });
    await load();
  } catch {}
}, 3000);

function connectSSE() {
  if (typeof EventSource === 'undefined') return;
  const es = new EventSource('/api/events');
  es.onmessage = e => {
    try {
      const payload = JSON.parse(e.data);
      if (!autoSim && payload) renderOverview(payload, CLIENTS);
      $('#sseStatus').textContent = 'SSE STREAM LIVE';
    } catch {}
  };
  es.onerror = () => {
    $('#sseStatus').textContent = 'SSE RECONNECTING';
  };
}

async function runRedTeamSuite(attacks = 2000) {
  const btn = $('#runRedTeam');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `Running ${attacks.toLocaleString()}…`;
  }
  try {
    const report = await get('/api/redteam/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ attacks })
    });
    renderRedTeamPanels(report, DATA.benchmarkRedTeam);
    await load();
    toast(`Red team complete: ${report.blocked}/${report.attempts} blocked · ${report.executedBad} bad (${report.runtimeMs}ms).`);
  } catch (err) {
    toast(`Red-team run failed: ${err.message}`);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = 'Run red team <span>⚡</span>';
    }
  }
}

/* ================= COMMAND PALETTE ================= */
const COMMANDS = [
  { label: 'Go to Overview', hint: '01', run: () => show('overview') },
  { label: 'Go to Client Mandates', hint: '02', run: () => show('clients') },
  { label: 'Go to Decision Court', hint: '03', run: () => show('court') },
  { label: 'Go to Risk Centre', hint: '04', run: () => show('risk') },
  { label: 'Run Next Simulation Session', hint: 'ACTION', run: () => $('#run').click() },
  { label: 'Run Live Red-Team Suite (2,000)', hint: 'REDTEAM', run: () => runRedTeamSuite(2000) },
  { label: 'Toggle Auto-Stream Live Feed', hint: 'STREAM', run: () => toggleAutoSim() },
  { label: 'Verify SHA-256 Ledger Integrity', hint: 'AUDIT', run: () => $('#verify').click() },
  { label: 'Switch Scenario: Crisis', hint: 'REGIME', run: () => changeScenario('Crisis') },
  { label: 'Switch Scenario: Normal', hint: 'REGIME', run: () => changeScenario('Normal') },
  { label: 'Switch BG Photo: Auto Cycle', hint: 'SCENE', run: () => setScene('auto') },
  { label: 'Switch BG Photo: Glass Vault', hint: 'SCENE', run: () => setScene('vault') },
  { label: 'Switch BG Photo: Kinetic Currents', hint: 'SCENE', run: () => setScene('currents') },
  { label: 'Switch BG Photo: Night Skyline', hint: 'SCENE', run: () => setScene('skyline') },
  { label: 'Toggle Light / Dark Theme', hint: 'THEME', run: () => document.body.classList.toggle('light') }
];

function openCmd() {
  $('#cmdBackdrop').classList.add('open');
  $('#cmdInput').value = '';
  renderCmdList('');
  setTimeout(() => $('#cmdInput').focus(), 40);
}
function closeCmd() {
  $('#cmdBackdrop').classList.remove('open');
}
function renderCmdList(query) {
  const q = query.trim().toLowerCase();
  const hits = COMMANDS.filter(c => !q || c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q));
  $('#cmdList').innerHTML = hits.map(c => `<button class="cmd-item" data-cmd-idx="${COMMANDS.indexOf(c)}"><span>${esc(c.label)}</span><span>${esc(c.hint)}</span></button>`).join('') || '<div class="empty">No matching commands.</div>';
  $$('.cmd-item').forEach(btn => {
    btn.onclick = () => {
      const cmd = COMMANDS[Number(btn.dataset.cmdIdx)];
      closeCmd();
      cmd?.run();
    };
  });
}

async function changeScenario(scenario) {
  $('#scenarioSelect').value = scenario;
  await get('/api/simulation/scenario', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scenario })
  });
  await load();
  toast(`Market scenario switched to ${scenario}.`);
}

/* ================= EVENT LISTENERS ================= */
$$('.nav').forEach(b => b.onclick = () => show(b.dataset.section));
$$('[data-jump]').forEach(b => b.onclick = () => show(b.dataset.jump));
$('#jumpClientsBtn').onclick = () => show('clients');
$$('.scene-pill').forEach(b => b.onclick = () => { setScene(b.dataset.sceneMode); toast(`Background scene: ${b.dataset.sceneMode}`); });
$('#autoSimBtn').onclick = () => toggleAutoSim();
$('#scenarioSelect').onchange = e => changeScenario(e.target.value);
$('#clientSearch').oninput = () => renderClients(CLIENTS);
$('#tierFilter').onchange = () => renderClients(CLIENTS);
$('#decisionPicker').onchange = () => renderCourt(DECISIONS, $('#decisionPicker').value);
$('#capSlider').oninput = e => { $('#capVal').textContent = e.target.value + '%'; };
$('#runRedTeam').onclick = () => runRedTeamSuite(2000);

$('#run').onclick = async () => {
  await get('/api/simulation/run', { method: 'POST' });
  await load();
  toast('Session advanced. Portfolios reconciled.');
};

$('#verify').onclick = $('#verify2').onclick = async () => {
  const v = await get('/api/ledger/verify');
  $('#verifyStatus').textContent = v.valid ? 'VALID · ' + v.records + ' RECORDS' : 'TAMPER DETECTED';
  toast(v.valid ? `Hash chain verified (${v.records} blocks).` : 'Ledger tampering detected.');
};

async function updateCap(clientId, nextCap) {
  const x = await get('/api/constraints', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId, nextCap })
  });
  const change = x[0];
  if (change) {
    $('#changes').innerHTML = `<div class="change">${esc(change.clientId)} concentration cap <b>${Math.round(change.before * 100)}%</b> → <b>${Math.round(change.after * 100)}%</b><br><span class="muted">${change.remediation.length} remediation orders logged · day ${esc(change.day)}</span></div>` +
      ($('#changes').querySelector('.empty') ? '' : $('#changes').innerHTML);
  }
  await load();
  toast(`Constraint updated for ${clientId}. Remediation logged.`);
}

$('#tighten').onclick = () => updateCap('CL-001', 0.1);
$('#applyCap').onclick = () => updateCap($('#capClient').value, Number($('#capSlider').value) / 100);
$('#theme').onclick = () => document.body.classList.toggle('light');
$('#command').onclick = openCmd;
$('#cmdClose').onclick = closeCmd;
$('#cmdBackdrop').onclick = e => { if (e.target === $('#cmdBackdrop')) closeCmd(); };
$('#cmdInput').oninput = e => renderCmdList(e.target.value);

document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openCmd();
  } else if (e.key === 'Escape') {
    closeCmd();
  }
});

initParticles();
connectSSE();
load();
