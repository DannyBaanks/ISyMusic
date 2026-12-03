import test from 'node:test';
import assert from 'node:assert/strict';
import { frequencyBands, orbCanAnimate } from '../web/orb.js';
const fft = 2048, sr = 48000;
const empty = () => new Uint8Array(fft / 2);
const signal = (lo, hi) => {
  const a = empty();
  for (let i = 1; i < a.length; i++) if (i * sr / fft >= lo && i * sr / fft < hi) a[i] = 255;
  return frequencyBands(a, sr, fft);
};
test('silence does not invent energy', () => assert.deepEqual(frequencyBands(empty(), sr, fft), { bass: 0, mid: 0, high: 0 }));
test('bass stays in bass band', () => assert.deepEqual(signal(30, 160), { bass: 1, mid: 0, high: 0 }));
test('mid stays in mid band', () => assert.deepEqual(signal(160, 2000), { bass: 0, mid: 1, high: 0 }));
test('high stays in high band', () => assert.deepEqual(signal(2000, 8000), { bass: 0, mid: 0, high: 1 }));
test('truncated spectrum and invalid rate are finite', () => {
  assert.deepEqual(frequencyBands(new Uint8Array(0), sr, fft), { bass: 0, mid: 0, high: 0 });
  assert.deepEqual(frequencyBands(empty(), 0, fft), { bass: 0, mid: 0, high: 0 });
});
test('animation stops for each lifecycle gate', () => {
  const state = { enabled: true, visible: true, playing: true, open: true, reduced: false, running: true };
  assert.equal(orbCanAnimate(state), true);
  for (const key of Object.keys(state)) assert.equal(orbCanAnimate({ ...state, [key]: !state[key] }), false, key);
});

// ---------- V2 ----------
import { createBandReader, smooth, dueFrame, MAX_HZ, createOrbVisualizer } from '../web/orb.js';

test('V2: lector de bandas reutiliza el objeto de salida (sin asignar por frame)', () => {
  const r = createBandReader(sr, fft, fft / 2), out = { bass: 0, mid: 0, high: 0 }, d = empty();
  for (let i = 1; i < 8; i++) d[i] = 200;
  assert.equal(r.read(d, out), out); assert.ok(out.bass > 0 && out.high === 0);
  assert.deepEqual(r.read(d, out), frequencyBands(d, sr, fft));
});
test('V2: suavizado asimétrico (ataque rápido, caída lenta) y acotado', () => {
  const up = smooth(0, 1), down = smooth(1, 0);
  assert.ok(up > 0.5 && down > 0.8); let v = 0; for (let i = 0; i < 100; i++) v = smooth(v, 1); assert.ok(v <= 1 && v > 0.999);
});
test('V2: tope de muestreo en 30 Hz aunque rAF vaya a 60 o 120 Hz', () => {
  for (const hz of [60, 120]) {
    let last = -1e9, n = 0; for (let f = 0; f < hz; f++) { const t = f * 1000 / hz; if (dueFrame(t, last)) { last = t; n++; } }
    assert.ok(n <= MAX_HZ && n >= MAX_HZ - 2, `${hz} Hz -> ${n} muestras/s`);
  }
});

function fakeDOM() {
  const el = (cls) => { const e = new EventTarget(); e.className = cls; e.dataset = {}; e.hidden = false; e.disabled = false; e.innerHTML = ''; e.attrs = {}; e.props = {};
    e.style = { setProperty: (k, v) => { e.props[k] = v; } }; e.setAttribute = (k, v) => { e.attrs[k] = v; };
    const set = new Set(); e.classList = { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c), toggle: (c, on) => (on ?? !set.has(c)) ? set.add(c) : set.delete(c) };
    return e; };
  const ball = el('orb-ball'), halo = el('orb-halo'), panel = el('p-orb'), button = el('orb-toggle'), player = el('player');
  panel.querySelector = (s) => (s === '.orb-ball' ? ball : halo);
  player.querySelector = (s) => (s === '.orb-toggle' ? button : panel);
  const audio = new EventTarget(); Object.assign(audio, { paused: true, ended: false, seeking: false });
  const frames = new Map(); let id = 0, now = 0;
  const motion = { matches: false, addEventListener() {} };
  globalThis.window = { matchMedia: () => motion };
  globalThis.document = Object.assign(new EventTarget(), { hidden: false });
  globalThis.requestAnimationFrame = (f) => { frames.set(++id, f); return id; };
  globalThis.cancelAnimationFrame = (i) => frames.delete(i);
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  const tick = (ms) => { now += ms; const fs = [...frames.values()]; frames.clear(); fs.forEach((f) => f(now)); };
  return { player, button, panel, ball, audio, frames, motion, tick, clock: () => now };
}
const fakeAnalyser = () => { let calls = 0; return { fftSize: 2048, frequencyBinCount: 1024, get calls() { return calls; }, getByteFrequencyData(a) { calls++; a.fill(180, 1, 10); } }; };
const fakeCtx = () => Object.assign(new EventTarget(), { state: 'running', sampleRate: 48000 });

test('V2: sin DSP el botón explica cómo activarlo y no crea AudioContext', () => {
  const d = fakeDOM(); let need = 0, ctxCreated = 0;
  globalThis.AudioContext = class { constructor() { ctxCreated++; } };
  createOrbVisualizer({ player: d.player, audio: d.audio, onNeedDSP: () => need++, clock: d.clock });
  assert.equal(d.button.disabled, false); assert.match(d.button.innerHTML, /Visualizador/);
  d.button.dispatchEvent(new Event('click'));
  assert.equal(need, 1); assert.equal(ctxCreated, 0); assert.equal(d.panel.hidden, true);
});

test('V2: ciclo de vida: anima solo abierto+sonando+visible; para en pausa, oculto, cerrado y con movimiento reducido', () => {
  const d = fakeDOM(); const an = fakeAnalyser(), ctx = fakeCtx();
  const orb = createOrbVisualizer({ player: d.player, audio: d.audio, clock: d.clock });
  orb.attach(an, ctx); orb.setEnabled(true);
  assert.equal(orb.running, false, 'cerrado y en pausa: no hay frames');
  d.player.classList.add('open'); d.audio.paused = false; d.audio.dispatchEvent(new Event('play'));
  assert.equal(orb.running, true);
  orb.resetStats(); for (let i = 0; i < 60; i++) d.tick(1000 / 60);
  const st = orb.stats(); assert.ok(st.samples >= 28 && st.samples <= 31, `30 Hz: ${st.samples} muestras en 1 s`);
  assert.equal(an.calls, st.samples, 'FFT solo en frames muestreados');
  assert.ok(Number(d.ball.props['--orb-bass']) > 0);
  const gates = [
    () => { d.audio.paused = true; d.audio.dispatchEvent(new Event('pause')); }, () => { d.audio.paused = false; d.audio.dispatchEvent(new Event('play')); },
    () => { document.hidden = true; document.dispatchEvent(new Event('visibilitychange')); }, () => { document.hidden = false; document.dispatchEvent(new Event('visibilitychange')); },
    () => { d.player.classList.remove('open'); orb.sync(); }, () => { d.player.classList.add('open'); orb.sync(); },
    () => { d.motion.matches = true; orb.sync(); }, () => { d.motion.matches = false; orb.sync(); },
    () => { ctx.state = 'suspended'; ctx.dispatchEvent(new Event('statechange')); }, () => { ctx.state = 'running'; ctx.dispatchEvent(new Event('statechange')); },
  ];
  for (let i = 0; i < gates.length; i += 2) {
    gates[i](); assert.equal(orb.running, false, `gate ${i / 2}`); assert.equal(d.frames.size, 0, 'sin rAF pendiente');
    assert.equal(d.ball.props['--orb-bass'], '0.000');
    gates[i + 1](); assert.equal(orb.running, true);
  }
  d.button.dispatchEvent(new Event('click')); assert.equal(orb.running, false); assert.equal(d.panel.hidden, true, 'alterna a portada');
});

test('DSP en segundo plano: el visualizador se detiene si el audio audible no pasa por el grafo, y detach lo libera', () => {
  const d = fakeDOM(); let live = true;
  const orb = createOrbVisualizer({ player: d.player, audio: d.audio, clock: d.clock, live: () => live });
  const ctx = fakeCtx(); orb.attach(fakeAnalyser(), ctx); orb.setEnabled(true);
  d.player.classList.add('open'); d.audio.paused = false; d.audio.dispatchEvent(new Event('play'));
  assert.equal(orb.running, true);
  live = false; orb.sync();
  assert.equal(orb.running, false, 'ruta directa: nada que analizar');
  live = true; orb.sync(); assert.equal(orb.running, true);
  orb.detach();
  assert.equal(orb.attached, false); assert.equal(orb.running, false); assert.equal(d.panel.hidden, true);
  ctx.dispatchEvent(new Event('statechange')); // sin listener colgando
  orb.attach(fakeAnalyser(), fakeCtx()); assert.equal(orb.attached, true, 'se puede volver a adjuntar sin recargar');
});

// ---------- Esfera de humo: paleta y golpes sin dependencia de audio ----------
import { paletteFromPixels, applyOrbPalette, DEFAULT_PALETTE, createBeatDetector, createRipples } from '../web/orb-fluid.js';

test('paleta: detecta tres colores distintos y no utiliza píxeles transparentes', () => {
  const pixels = [];
  for (let i = 0; i < 100; i++) pixels.push(240, 40, 32, 255);
  for (let i = 0; i < 60; i++) pixels.push(20, 130, 230, 255);
  for (let i = 0; i < 50; i++) pixels.push(40, 210, 90, 255);
  for (let i = 0; i < 300; i++) pixels.push(255, 255, 255, 0);
  assert.deepEqual(paletteFromPixels(Uint8Array.from(pixels)), ['#f02820', '#1482e6', '#28d25a']);
});
test('paleta: imagen vacía usa reserva; imagen monocroma no inventa colores', () => {
  assert.deepEqual(paletteFromPixels(new Uint8Array()), [...DEFAULT_PALETTE]);
  assert.deepEqual(paletteFromPixels(Uint8Array.from([42, 100, 120, 255])), ['#2a6478', '#2a6478', '#2a6478']);
});
test('paleta: no acepta CSS arbitrario', () => {
  const d = fakeDOM(); applyOrbPalette(d.panel, ['#123456', 'url(javascript:alert(1))', '#aabbcc']);
  assert.equal(d.panel.props['--orb-color-1'], '#123456');
  assert.equal(d.panel.props['--orb-color-2'], DEFAULT_PALETTE[1]);
});
test('golpes: el silencio y un grave sostenido no generan una ráfaga de ondas', () => {
  const beat = createBeatDetector();
  assert.equal(beat.update(0, 0), false);
  assert.equal(beat.update(.8, 50), true);
  assert.equal(beat.update(.8, 100), false);
  for (let i = 0; i < 20; i++) beat.update(.8, 150 + i * 34);
  assert.equal(beat.update(.8, 900), false);
  for (let i = 0; i < 30; i++) beat.update(0, 1000 + i * 34);
  assert.equal(beat.update(.8, 2200), true);
});
test('ondas: tres anillos reutilizados y cancelados al detener', () => {
  let created = 0, canceled = 0;
  const ring = () => ({ animate() { created++; return { cancel() { canceled++; } }; } });
  const ripples = createRipples({ querySelectorAll: () => [ring(), ring(), ring()] });
  ripples.hit(); ripples.hit(); ripples.hit(); ripples.hit();
  assert.equal(created, 4); assert.equal(canceled, 1);
  ripples.stop(); assert.equal(canceled, 4);
});

test('paleta: una portada anterior que termina tarde no pisa la nueva', async () => {
  const d = fakeDOM(), images = [];
  const PreviousImage = globalThis.Image;
  globalThis.Image = class { set src(v) { this.url = v; images.push(this); } };
  document.createElement = () => ({ getContext: () => {
    let img; return { drawImage(i) { img = i; }, getImageData() { return { data: Uint8Array.from(img.url === 'blob:old' ? [220, 20, 30, 255] : [20, 80, 200, 255]) }; } };
  } });
  try {
    const orb = createOrbVisualizer({ player: d.player, audio: d.audio, clock: d.clock });
    const old = orb.setCover('blob:old'), current = orb.setCover('blob:new');
    images[1].onload(); await current; images[0].onload(); await old;
    assert.equal(d.panel.props['--orb-color-1'], '#1450c8');
  } finally { globalThis.Image = PreviousImage; }
});

test('ondas: el golpe también desplaza el humo y se detiene con la animación', () => {
  let moved = 0, canceled = 0;
  const anim = () => ({ cancel() { canceled++; } });
  const ball = {
    querySelectorAll: () => [{ animate: anim }],
    querySelector: () => ({ animate() { moved++; return anim(); } }),
  };
  const ripples = createRipples(ball); ripples.hit();
  assert.equal(moved, 1); ripples.stop(); assert.equal(canceled, 2);
});

test('golpe: la onda y la dispersión siguen la posición de la nube densa', () => {
  const ring = { style: {}, animate: () => ({ cancel() {} }) };
  const fluid = { style: {}, animate: () => ({ cancel() {} }) };
  let sourceRect = { left: 149, top: 239, width: 2, height: 2 };
  const density = { getBoundingClientRect: () => sourceRect };
  const ball = {
    getBoundingClientRect: () => ({ left: 100, top: 100, width: 200, height: 200 }),
    querySelectorAll: () => [ring],
    querySelector: (s) => s === '.orb-impulse' ? fluid : density,
  };
  const ripples = createRipples(ball); ripples.hit();
  assert.equal(ring.style.left, '25%'); assert.equal(ring.style.top, '70%');
  assert.equal(fluid.style.transformOrigin, '25% 70%');
  sourceRect = { left: 219, top: 199, width: 2, height: 2 }; ripples.hit();
  assert.equal(ring.style.left, '60%'); assert.equal(ring.style.top, '50%');
  assert.equal(fluid.style.transformOrigin, '60% 50%');
});

test('golpe: si la nube sale del borde, el origen queda dentro de la esfera', async () => {
  const { smokeImpactPosition } = await import('../web/orb-fluid.js');
  const pos = smokeImpactPosition({ left: 0, top: 0, width: 200, height: 200 }, { left: 400, top: 100, width: 0, height: 0 });
  assert.ok(pos.x <= 93.001 && pos.x >= 92.999); assert.equal(pos.y, 50);
  assert.deepEqual(smokeImpactPosition(null, null), { x: 50, y: 50 });
});

// ---------- V3: pulso precalculado (sin DSP) y toques ----------
test('V3: con pulso la bola funciona sin DSP, anima sonando y sigue los graves reales', () => {
  const d = fakeDOM(); let need = 0, beat = 0;
  const sample = { active: true, bass: 0.8, mid: 0.4, high: 0.2, seq: 0, epoch: 1, lastS: 1 };
  const orb = createOrbVisualizer({ player: d.player, audio: d.audio, clock: d.clock, onNeedDSP: () => need++, getPulse: () => { beat++; return sample; } });
  assert.equal(orb.source, 'pulse');
  assert.equal(d.button.classList.contains('needs-dsp'), false);
  d.button.dispatchEvent(new Event('click'));
  assert.equal(need, 0, 'no pide DSP'); assert.equal(orb.showing, true); assert.equal(d.panel.hidden, false);
  d.player.classList.add('open'); d.audio.paused = false; d.audio.dispatchEvent(new Event('play'));
  assert.equal(orb.running, true);
  for (let i = 0; i < 30; i++) { if (i === 10) sample.seq = 1; d.tick(1000 / 60); }
  assert.ok(Number(d.ball.props['--orb-bass']) > 0.7, `graves ${d.ball.props['--orb-bass']}`);
  assert.ok(beat > 10, 'lee el pulso en cada muestra');
  d.audio.paused = true; d.audio.dispatchEvent(new Event('pause'));
  assert.equal(orb.running, false, 'en pausa se detiene');
  assert.equal(d.frames.size, 0);
});

test('V3: un toque despierta la bola ~1.5 s aunque esté en pausa; oculta o con movimiento reducido lo ignora', () => {
  const d = fakeDOM();
  d.ball.getBoundingClientRect = () => ({ left: 100, top: 100, width: 200, height: 200 });
  const orb = createOrbVisualizer({ player: d.player, audio: d.audio, clock: d.clock, getPulse: () => ({ active: false }) });
  assert.equal(orb.impulse(200, 200), false, 'bola oculta (portada): no hace nada');
  orb.setEnabled(true); d.player.classList.add('open');
  assert.equal(orb.running, false, 'en pausa no anima');
  assert.equal(orb.impulse(200, 200), true);
  assert.equal(orb.running, true, 'el toque la despierta');
  for (let i = 0; i < 60; i++) d.tick(1000 / 60);
  assert.equal(orb.running, true, 'sigue a 1 s');
  for (let i = 0; i < 40; i++) d.tick(1000 / 60);
  assert.equal(orb.running, false, 'se vuelve a dormir sola');
  assert.equal(d.frames.size, 0, 'sin rAF colgando');
  assert.equal(orb.impulse(NaN, 1), false);
  d.motion.matches = true; assert.equal(orb.impulse(150, 150), false, 'movimiento reducido');
});

test('V3: un toque sobre la bola no reescribe el botón (si no, el click del botón se pierde)', () => {
  const d = fakeDOM();
  d.ball.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 });
  let writes = 0, html = '';
  Object.defineProperty(d.button, 'innerHTML', { get: () => html, set: (v) => { writes++; html = v; } });
  const orb = createOrbVisualizer({ player: d.player, audio: d.audio, clock: d.clock, getPulse: () => ({ active: false }) });
  orb.setEnabled(true); d.player.classList.add('open');
  const before = writes;
  for (let i = 0; i < 5; i++) orb.impulse(50, 50);
  orb.sync(); orb.sync();
  assert.equal(writes, before, 'sin cambios de estado, el botón no se toca');
  orb.setEnabled(false); assert.equal(writes, before + 1, 'cambia de estado: se repinta una vez');
});
