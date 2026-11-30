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
  const el = (cls) => { const e = new EventTarget(); e.className = cls; e.hidden = false; e.disabled = false; e.innerHTML = ''; e.attrs = {}; e.props = {};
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
