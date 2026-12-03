import test from 'node:test';
import assert from 'node:assert/strict';
import { pulseFromChannels, createPulseReader, createBeatFollower, isPulse, estimateBpm, PULSE_FPS } from '../web/pulse.js';

const SR = 8000;
// Ruido determinista (xorshift) para platos.
function rng(seed = 7) { let x = seed; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296 * 2 - 1; }; }

/** Pista sintética: bombo (55 Hz con caída) en cada negra a `bpm`, platos (ruido agudo) a contratiempo, pad suave de fondo. */
function synth({ bpm = 120, seconds = 20, offset = 0.25, hats = true } = {}) {
  const n = Math.floor(SR * seconds), x = new Float32Array(n), r = rng(), beat = 60 / bpm;
  const kicks = [];
  for (let t = offset; t < seconds - 0.3; t += beat) kicks.push(t);
  for (let i = 0; i < n; i++) x[i] = 0.02 * Math.sin(2 * Math.PI * 220 * i / SR); // pad
  for (const t0 of kicks) {
    const s = Math.floor(t0 * SR);
    for (let k = 0; k < SR * 0.25 && s + k < n; k++) { const t = k / SR; x[s + k] += 0.8 * Math.exp(-t / 0.06) * Math.sin(2 * Math.PI * (55 + 60 * Math.exp(-t / 0.02)) * t); }
    if (hats) {
      const h = Math.floor((t0 + beat / 2) * SR); let hp = 0, prev = 0;
      for (let k = 0; k < SR * 0.05 && h + k < n; k++) { const w = r(); hp = w - prev; prev = w; x[h + k] += 0.25 * Math.exp(-k / SR / 0.012) * hp; }
    }
  }
  return { x, kicks, beat };
}

test('pulso: detecta los golpes del bombo con error < 30 ms y estima el tempo', () => {
  for (const bpm of [96, 120, 128, 140]) {
    const { x, kicks } = synth({ bpm });
    const p = pulseFromChannels([x], SR);
    assert.ok(isPulse(p), 'estructura válida');
    assert.equal(p.n, Math.floor(x.length / (SR / PULSE_FPS)));
    let hit = 0, errSum = 0;
    for (const k of kicks) {
      let best = Infinity; for (const t of p.onsetT) best = Math.min(best, Math.abs(t - k));
      if (best < 0.03) { hit++; errSum += best; }
    }
    assert.ok(hit / kicks.length >= 0.95, `${bpm} BPM: ${hit}/${kicks.length} bombos detectados`);
    assert.ok(errSum / hit < 0.02, `${bpm} BPM: error medio ${(errSum / hit * 1000).toFixed(1)} ms`);
    const ratio = p.bpm / bpm; // se admite el doble/mitad (ambigüedad clásica de tempo) pero no otra cosa
    assert.ok([0.5, 1, 2].some((m) => Math.abs(ratio - m) < 0.03), `${bpm} BPM estimado como ${p.bpm}`);
  }
});

test('pulso: bandas separan bombo (graves) de platos (agudos)', () => {
  const { x, kicks, beat } = synth({ bpm: 120 });
  const p = pulseFromChannels([x], SR);
  const at = (arr, t) => arr[Math.round(t * p.fps)];
  let lowOnKick = 0, lowOnHat = 0, highOnKick = 0, highOnHat = 0;
  for (const k of kicks.slice(1, -1)) {
    lowOnKick += at(p.low, k + 0.02); lowOnHat += at(p.low, k + beat / 2 + 0.01);
    highOnKick += at(p.high, k + 0.02); highOnHat += at(p.high, k + beat / 2 + 0.01);
  }
  assert.ok(lowOnKick > lowOnHat * 1.5, `graves: bombo ${lowOnKick} vs plato ${lowOnHat}`);
  assert.ok(highOnHat > highOnKick, `agudos: plato ${highOnHat} vs bombo ${highOnKick}`);
});

test('pulso: silencio o audio vacío no inventa nada', () => {
  assert.equal(pulseFromChannels([new Float32Array(SR * 5)], SR), null);
  assert.equal(pulseFromChannels([], SR), null);
  assert.equal(pulseFromChannels([new Float32Array(10)], SR), null);
  assert.equal(estimateBpm(new Float32Array(PULSE_FPS * 10), PULSE_FPS), 0);
});

test('lector: cada golpe dispara una vez; seek y retroceso no disparan golpes falsos', () => {
  const { x, kicks } = synth({ bpm: 120, seconds: 10 });
  const r = createPulseReader(); r.set(pulseFromChannels([x], SR));
  const out = {};
  let fired = 0;
  for (let t = 0; t < 10; t += 1 / 60) { r.sample(t, out); if (out.beat > 0) fired++; }
  assert.ok(Math.abs(fired - kicks.length) <= 1, `60 fps: ${fired} golpes vs ${kicks.length} bombos`);
  // A 20 fps (iPhone con batería baja) los golpes no se pierden aunque caigan entre frames.
  r.reset(); fired = 0;
  for (let t = 0; t < 10; t += 1 / 20) { r.sample(t, out); if (out.beat > 0) fired++; }
  assert.ok(Math.abs(fired - kicks.length) <= 1, `20 fps: ${fired}`);
  // Seek hacia delante y hacia atrás: ningún golpe en la lectura del salto.
  r.sample(1.0, out); r.sample(7.3, out); assert.equal(out.beat, 0, 'seek adelante');
  r.sample(2.1, out); assert.equal(out.beat, 0, 'retroceso');
  // Tras el último frame o con t inválido: inactivo y en cero.
  r.sample(999, out); assert.equal(out.active, false); assert.equal(out.energy, 0);
  r.sample(NaN, out); assert.equal(out.active, false);
});

test('lector: transitorio decae tras el golpe y valores acotados 0..1; reutiliza el objeto', () => {
  const { x, kicks } = synth({ bpm: 120, seconds: 8 });
  const r = createPulseReader(); r.set(pulseFromChannels([x], SR));
  const out = {};
  r.sample(kicks[3] - 0.2, out);
  const a = { ...r.sample(kicks[3] + 0.01, out) }, b = { ...r.sample(kicks[3] + 0.2, out) };
  assert.ok(a.transient > 0.3 && b.transient < a.transient * 0.3, `transitorio ${a.transient} -> ${b.transient}`);
  for (let t = 0; t < 8; t += 0.013) {
    const o = r.sample(t, out);
    assert.equal(o, out);
    for (const k of ['energy', 'bass', 'mid', 'high', 'transient', 'beat', 'phase']) assert.ok(o[k] >= 0 && o[k] <= 1, `${k}=${o[k]}`);
  }
});

test('isPulse rechaza datos corruptos o de otra versión', () => {
  const p = pulseFromChannels([synth({ seconds: 6 }).x], SR);
  assert.ok(isPulse(p));
  assert.equal(isPulse({ ...p, v: 0 }), false);
  assert.equal(isPulse({ ...p, low: new Uint8Array(3) }), false);
  assert.equal(isPulse({ ...p, onsetS: new Uint8Array(p.onsetT.length + 1) }), false);
  assert.equal(isPulse(null), false);
  const r = createPulseReader(); r.set({ junk: 1 }); assert.equal(r.pulse, null);
});

test('seguidores: dos consumidores a tasas distintas ven cada golpe una vez; seek no dispara', () => {
  const { x, kicks } = synth({ bpm: 120, seconds: 10 });
  const r = createPulseReader(); r.set(pulseFromChannels([x], SR));
  const fast = createBeatFollower(), slow = createBeatFollower(), out = {};
  let nf = 0, ns = 0, frame = 0;
  for (let t = 0; t < 10; t += 1 / 60, frame++) {
    r.sample(t, out);
    if (fast(out)) nf++;
    if (frame % 2 === 0 && slow(out)) ns++; // la bola lee uno de cada dos frames
  }
  assert.ok(Math.abs(nf - kicks.length) <= 1, `fondo ${nf}/${kicks.length}`);
  assert.ok(Math.abs(ns - kicks.length) <= 1, `bola ${ns}/${kicks.length}`);
  r.sample(2.0, out); fast(out); r.sample(6.6, out); assert.equal(fast(out), 0, 'seek');
  r.set(null); r.sample(1, out); assert.equal(fast(out), 0, 'sin pulso');
});
