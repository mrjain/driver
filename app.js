/**
 * app.js — trip lifecycle, scoring, and UI wiring.
 *
 * Scoring: every trip starts at 100. Each harsh event deducts points,
 * scaled a little by how far past the threshold it went. Keep the water
 * in the glass and you keep your 100.
 */

const PENALTIES = { hardBrake: 5, rapidAccel: 4, sharpTurn: 5, spill: 2 };
const EVENT_LABELS = {
  hardBrake: 'Hard brake!',
  rapidAccel: 'Easy on the gas!',
  sharpTurn: 'Sharp turn!',
};

const els = {
  score: document.getElementById('scoreValue'),
  gLat: document.getElementById('gLat'),
  gLon: document.getElementById('gLon'),
  speed: document.getElementById('speed'),
  counts: {
    hardBrake: document.getElementById('countBrake'),
    rapidAccel: document.getElementById('countAccel'),
    sharpTurn: document.getElementById('countTurn'),
    spill: document.getElementById('countSpill'),
  },
  cards: {
    hardBrake: document.getElementById('cardBrake'),
    rapidAccel: document.getElementById('cardAccel'),
    sharpTurn: document.getElementById('cardTurn'),
    spill: document.getElementById('cardSpill'),
  },
  toast: document.getElementById('toast'),
  btnStart: document.getElementById('btnStart'),
  btnStop: document.getElementById('btnStop'),
  btnDemo: document.getElementById('btnDemo'),
  hint: document.getElementById('hint'),
  overlay: document.getElementById('summaryOverlay'),
};

const state = {
  running: false,
  demo: false,
  score: 100,
  startedAt: null,
  counts: { hardBrake: 0, rapidAccel: 0, sharpTurn: 0, spill: 0 },
};

// --- Wiring ---------------------------------------------------------------

const glass = new WaterGlass(document.getElementById('glassCanvas'), onSpill);
const detector = new EventDetector(onHarshEvent);

function handleSample(latG, lonG) {
  glass.setForces(latG, lonG);
  els.gLat.textContent = Math.abs(latG).toFixed(2);
  els.gLon.textContent = Math.abs(lonG).toFixed(2);
  if (state.running) detector.feed(latG, lonG);
}

const tracker = new MotionTracker(handleSample);
const demo = new DemoDriver(handleSample);

// GPS speed readout refresh.
setInterval(() => {
  if (state.running && !state.demo && tracker.speedKmh !== null) {
    els.speed.textContent = Math.round(tracker.speedKmh);
  }
}, 1000);

// --- Events & scoring -------------------------------------------------------

function onHarshEvent(type, peakG) {
  if (!state.running) return;
  state.counts[type]++;
  els.counts[type].textContent = state.counts[type];
  flashCard(type);

  // Severity bonus: 1 extra point per 0.1 g past the threshold.
  const over = Math.max(0, peakG - 0.3);
  applyPenalty(PENALTIES[type] + Math.floor(over * 10));
  showToast(`${EVENT_LABELS[type]} (${peakG.toFixed(2)} g)`);

  if (navigator.vibrate) navigator.vibrate(200);
}

function onSpill() {
  if (!state.running) return;
  state.counts.spill++;
  els.counts.spill.textContent = state.counts.spill;
  flashCard('spill');
  applyPenalty(PENALTIES.spill);
}

function applyPenalty(points) {
  state.score = Math.max(0, state.score - points);
  els.score.textContent = state.score;
  els.score.classList.toggle('mid', state.score < 80 && state.score >= 50);
  els.score.classList.toggle('low', state.score < 50);
}

function flashCard(type) {
  const card = els.cards[type];
  card.classList.add('flash');
  setTimeout(() => card.classList.remove('flash'), 600);
}

let toastTimer = null;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { els.toast.hidden = true; }, 2200);
}

// --- Trip lifecycle ---------------------------------------------------------

function resetTrip() {
  state.score = 100;
  state.counts = { hardBrake: 0, rapidAccel: 0, sharpTurn: 0, spill: 0 };
  state.startedAt = Date.now();
  els.score.textContent = '100';
  els.score.classList.remove('mid', 'low');
  for (const key of Object.keys(els.counts)) els.counts[key].textContent = '0';
  els.speed.textContent = '--';
}

function setRunningUI(running, demoMode) {
  els.btnStart.hidden = running;
  els.btnDemo.hidden = running;
  els.btnStop.hidden = !running;
  els.btnStop.textContent = demoMode ? 'Stop demo' : 'End trip';
  els.hint.textContent = running
    ? (demoMode ? 'Simulated drive — watch the water.' : 'Trip in progress. Keep the water in the glass.')
    : 'Mount your phone upright on the dash, then tap Start trip. Keep the water in the glass.';
}

els.btnStart.addEventListener('click', async () => {
  els.btnStart.disabled = true;
  els.hint.textContent = 'Calibrating… keep the car still.';
  try {
    await tracker.start();
    resetTrip();
    state.running = true;
    state.demo = false;
    setRunningUI(true, false);
  } catch (err) {
    els.hint.textContent = err.message;
  } finally {
    els.btnStart.disabled = false;
  }
});

els.btnDemo.addEventListener('click', () => {
  resetTrip();
  state.running = true;
  state.demo = true;
  demo.start();
  setRunningUI(true, true);
});

els.btnStop.addEventListener('click', () => {
  state.running = false;
  if (state.demo) demo.stop(); else tracker.stop();
  setRunningUI(false, false);
  showSummary();
});

// --- Trip summary -----------------------------------------------------------

function showSummary() {
  const s = state.score;
  const grade = s >= 90 ? 'A' : s >= 80 ? 'B' : s >= 65 ? 'C' : s >= 50 ? 'D' : 'F';
  const headline =
    s >= 90 ? 'Smooth as glass. Your instructor would be proud.' :
    s >= 80 ? 'Solid drive — a few ripples in the water.' :
    s >= 65 ? 'The water got nervous a few times.' :
    s >= 50 ? 'That glass needs a refill.' :
              'The dash is soaked. Practice makes perfect.';

  const gradeEl = document.getElementById('summaryGrade');
  gradeEl.textContent = grade;
  gradeEl.classList.toggle('mid', s < 80 && s >= 50);
  gradeEl.classList.toggle('low', s < 50);
  document.getElementById('summaryHeadline').textContent = headline;
  document.getElementById('sumScore').textContent = s;
  document.getElementById('sumBrakes').textContent = state.counts.hardBrake;
  document.getElementById('sumAccels').textContent = state.counts.rapidAccel;
  document.getElementById('sumTurns').textContent = state.counts.sharpTurn;
  document.getElementById('sumSpills').textContent = state.counts.spill;

  const secs = Math.round((Date.now() - state.startedAt) / 1000);
  document.getElementById('sumDuration').textContent =
    `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

  els.overlay.hidden = false;
}

document.getElementById('btnCloseSummary').addEventListener('click', () => {
  els.overlay.hidden = true;
});

// Keep the screen awake during a trip (supported browsers only).
let wakeLock = null;
document.addEventListener('visibilitychange', acquireWakeLock);
async function acquireWakeLock() {
  if (!('wakeLock' in navigator)) return;
  if (state.running && document.visibilityState === 'visible') {
    try { wakeLock = await navigator.wakeLock.request('screen'); } catch { /* optional */ }
  }
}
els.btnStart.addEventListener('click', acquireWakeLock);
els.btnDemo.addEventListener('click', acquireWakeLock);
els.btnStop.addEventListener('click', () => { wakeLock?.release(); wakeLock = null; });

// PWA service worker for offline use.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
