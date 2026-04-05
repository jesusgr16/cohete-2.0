/* ─────────────────────────────────────────────
   PROPULSOR — script.js
   Rocket combustion simulator
───────────────────────────────────────────── */

/* ── STARS ── */
(function () {
  const canvas = document.getElementById('starCanvas');
  const ctx = canvas.getContext('2d');
  let stars = [], W, H;

  function resize() {
    W = canvas.width  = innerWidth;
    H = canvas.height = innerHeight;
    stars = Array.from({ length: 260 }, () => ({
      x:  Math.random() * W,
      y:  Math.random() * H,
      r:  Math.random() * 1.4 + 0.1,
      a:  Math.random() * 0.55 + 0.06,
      sp: Math.random() * 0.5 + 0.04,
      twinklePhase: Math.random() * Math.PI * 2
    }));
  }

  function draw(t) {
    ctx.clearRect(0, 0, W, H);
    stars.forEach(s => {
      s.twinklePhase += s.sp * 0.012;
      const alpha = s.a + Math.sin(s.twinklePhase) * 0.18;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(190,210,255,${Math.max(0.02, Math.min(0.85, alpha))})`;
      ctx.fill();
    });
    requestAnimationFrame(draw);
  }

  resize();
  addEventListener('resize', resize);
  requestAnimationFrame(draw);
})();

/* ── TICKER ── */
(function () {
  const data = [
    'MISIÓN FÍSICA-001', '<span class="hi">SISTEMA ACTIVO</span>',
    'TSIOLKOVSKY ENGINE SIM v3.0', '<span class="hi">PROPELENTE CARGADO</span>',
    'FLUJO MÁSICO LISTO', '<span class="hi">ECUACIONES DIFERENCIALES</span>',
    'DELTA-V MONITOR ON', '<span class="hi">ISP CALIBRADO</span>',
    'CONTROL DE VUELO ACTIVADO', '<span class="hi">CÁMARA DE COMBUSTIÓN OK</span>'
  ];
  const doubled = [...data, ...data];
  const el = document.getElementById('tickerContent');
  if (el) el.innerHTML = doubled.map(d => `<span>${d}</span>`).join('');
})();

/* ── SIMULATOR STATE ── */
let running = false;
let animFrame = null;
let lastTimestamp = null;
let simTime = 0;
let t = 0;
let dt = 0.12;
let massData = [], velData = [], timeData = [];
let mChart, vChart;
let maxV = 0;

/* ── DOM HELPERS ── */
const $ = id => document.getElementById(id);

function getP() {
  return {
    m0: +$('m0').value,
    mf: +$('mf').value,
    ve: +$('ve').value,
    md: +$('md').value
  };
}

function updateLabel(id, val) {
  $(id).textContent = val;
}

/* ── CHART SETUP ── */
function makeCharts() {
  if (mChart) mChart.destroy();
  if (vChart) vChart.destroy();

  const gc = 'rgba(80,130,255,0.06)';
  const tc = '#2e3758';
  const tk = '#6a78a8';

  const baseOpts = (label, color) => ({
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    plugins: { legend: { display: false }, tooltip: {
      backgroundColor: 'rgba(13,17,32,0.92)',
      borderColor: 'rgba(80,130,255,0.3)',
      borderWidth: 0.5,
      titleColor: '#6a78a8',
      bodyColor: color,
      titleFont: { family: "'Space Mono', monospace", size: 9 },
      bodyFont:  { family: "'Space Mono', monospace", size: 11, weight: '700' },
      padding: 8,
      displayColors: false
    }},
    scales: {
      x: {
        grid: { color: gc, lineWidth: 0.5 },
        ticks: { color: tk, font: { family: "'Space Mono',monospace", size: 8 }, maxTicksLimit: 5 },
        title: { display: true, text: 'Tiempo (s)', color: tc, font: { family: "'Space Mono',monospace", size: 8 } }
      },
      y: {
        grid: { color: gc, lineWidth: 0.5 },
        ticks: { color: tk, font: { family: "'Space Mono',monospace", size: 8 }, maxTicksLimit: 5 },
        title: { display: true, text: label, color: tc, font: { family: "'Space Mono',monospace", size: 8 } }
      }
    }
  });

  mChart = new Chart($('massChart'), {
    type: 'line',
    data: {
      labels: [],
      datasets: [{
        data: [], borderColor: '#ff5c1a',
        backgroundColor: 'rgba(255,92,26,0.07)',
        borderWidth: 1.5, pointRadius: 0, fill: true, tension: 0.45
      }]
    },
    options: baseOpts('Masa (kg)', '#ff5c1a')
  });

  vChart = new Chart($('velChart'), {
    type: 'line',
    data: {
      labels: [],
      datasets: [{
        data: [], borderColor: '#00e5ff',
        backgroundColor: 'rgba(0,229,255,0.06)',
        borderWidth: 1.5, pointRadius: 0, fill: true, tension: 0.45
      }]
    },
    options: baseOpts('Δv (m/s)', '#00e5ff')
  });
}

/* ── RESET ── */
function reset() {
  running = false;
  if (animFrame) cancelAnimationFrame(animFrame);
  animFrame = null;
  lastTimestamp = null;
  simTime = 0;
  t = 0;
  maxV = 0;

  $('startBtn').textContent = '▶  INICIAR';
  $('flameGroup').className = '';
  $('engineGlow').className = '';
  ['ep1','ep2','ep3'].forEach(id => $('exhaustEl' + id.slice(2)) && null);
  document.querySelectorAll('.exhaust-p').forEach(el => el.classList.remove('on'));
  document.querySelector('.rocket-panel').classList.remove('burning');

  massData = []; velData = []; timeData = [];

  const p = getP();
  const thrust = Math.round(p.md * p.ve);
  const burnTime = p.mf / p.md;

  $('cv').textContent = '0';
  $('cd').textContent = '0';
  $('cm').textContent = Math.round(p.m0).toLocaleString();
  $('ct').textContent = thrust.toLocaleString();
  $('ctmax').textContent = thrust.toLocaleString();
  $('burnTime').textContent = burnTime.toFixed(1) + 's';
  $('fuelFill').style.height = '100%';
  $('fuelPct').textContent = '100%';
  $('burnBar').style.width = '0%';
  $('burnPct').textContent = '0%';
  $('simTimeEl').innerHTML = 'T+ <span>00:00</span>';

  // Card bars
  $('barV') && ($('barV').style.width = '0%');
  $('barD') && ($('barD').style.width = '0%');
  $('barM') && ($('barM').style.width = '100%');
  $('barT') && ($('barT').style.width = '100%');

  makeCharts();
}

/* ── SIMULATION STEP ── */
function step(timestamp) {
  if (!running) return;

  if (!lastTimestamp) lastTimestamp = timestamp;
  const elapsed = (timestamp - lastTimestamp) / 1000;
  lastTimestamp = timestamp;
  simTime += elapsed;
  t += elapsed * 1.0; // real-time speed

  const { m0, mf, ve, md } = getP();
  const burnTime = mf / md;

  if (t >= burnTime) {
    t = burnTime;
    finishSim();
    return;
  }

  const m = Math.max(m0 - md * t, m0 - mf);
  const v = ve * Math.log(m0 / m);
  const dist = 0.5 * v * t;
  const ff = 1 - (t / burnTime);
  const bf = t / burnTime;
  const thrust = Math.round(md * ve);
  if (v > maxV) maxV = v;

  // Update DOM
  $('cv').textContent = Math.round(v).toLocaleString();
  $('cd').textContent = Math.round(dist).toLocaleString();
  $('cm').textContent = Math.round(m).toLocaleString();
  $('ct').textContent = thrust.toLocaleString();
  $('fuelFill').style.height = (ff * 100).toFixed(1) + '%';
  $('fuelPct').textContent   = Math.round(ff * 100) + '%';
  $('burnBar').style.width   = (bf * 100).toFixed(1) + '%';
  $('burnPct').textContent   = Math.round(bf * 100) + '%';

  // Card bars
  const maxExpectedV = ve * Math.log(m0 / (m0 - mf));
  const maxExpectedD = 0.5 * maxExpectedV * burnTime;
  if ($('barV')) $('barV').style.width = Math.min(100, (v / maxExpectedV) * 100).toFixed(1) + '%';
  if ($('barD')) $('barD').style.width = Math.min(100, (dist / maxExpectedD) * 100).toFixed(1) + '%';
  if ($('barM')) $('barM').style.width = ((m / m0) * 100).toFixed(1) + '%';
  if ($('barT')) $('barT').style.width = '100%';

  // Timer
  const min = String(Math.floor(t / 60)).padStart(2, '0');
  const sec = String(Math.floor(t % 60)).padStart(2, '0');
  $('simTimeEl').innerHTML = `T+ <span>${min}:${sec}</span>`;

  // Chart update every ~8 frames worth of data
  const every = Math.max(1, Math.floor(burnTime / 60));
  if (Math.round(t / 0.1) % every === 0) {
    timeData.push(t.toFixed(1));
    massData.push(Math.round(m));
    velData.push(Math.round(v));
    mChart.data.labels = timeData;
    mChart.data.datasets[0].data = massData;
    vChart.data.labels = timeData;
    vChart.data.datasets[0].data = velData;
    mChart.update('none');
    vChart.update('none');
  }

  animFrame = requestAnimationFrame(step);
}

/* ── STOP / FINISH ── */
function stopSim() {
  running = false;
  if (animFrame) cancelAnimationFrame(animFrame);
  animFrame = null;
  lastTimestamp = null;
  $('startBtn').textContent = '▶  INICIAR';
  $('flameGroup').className = '';
  $('engineGlow').className = '';
  document.querySelectorAll('.exhaust-p').forEach(el => el.classList.remove('on'));
  document.querySelector('.rocket-panel').classList.remove('burning');
}

function finishSim() {
  stopSim();
  // Final values at burnout
  const { m0, mf, ve, md } = getP();
  const finalV = ve * Math.log(m0 / (m0 - mf));
  const burnTime = mf / md;
  $('cv').textContent = Math.round(finalV).toLocaleString();
  $('cd').textContent = Math.round(0.5 * finalV * burnTime).toLocaleString();
  $('cm').textContent = Math.round(m0 - mf).toLocaleString();
  $('fuelFill').style.height = '0%';
  $('fuelPct').textContent = '0%';
  $('burnBar').style.width = '100%';
  $('burnPct').textContent = '100%';
  if ($('barV')) $('barV').style.width = '100%';
  if ($('barM')) $('barM').style.width = ((( m0 - mf) / m0) * 100).toFixed(1) + '%';
}

/* ── TOGGLE ── */
function toggleSim() {
  if (running) { stopSim(); return; }
  running = true;
  lastTimestamp = null;
  $('startBtn').textContent = '⏸  PAUSAR';
  $('flameGroup').className = 'on';
  $('engineGlow').className = 'on';
  document.querySelectorAll('.exhaust-p').forEach(el => el.classList.add('on'));
  document.querySelector('.rocket-panel').classList.add('burning');
  animFrame = requestAnimationFrame(step);
}

/* ── EXPOSE GLOBALS ── */
window.updateLabel = updateLabel;
window.reset       = reset;
window.toggleSim   = toggleSim;

/* ── INIT ── */
reset();
