import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shapePeaks, placeholderPeaks, peaksFromChannels, wavePath, waveMask, computePeaks, WAVE_POINTS, WAVE_MAX_BYTES } from '../web/wave.js';

test('wave: la forma provisional es estable por id y distinta entre canciones', () => {
  const a = placeholderPeaks('abc'), b = placeholderPeaks('abc'), c = placeholderPeaks('xyz');
  assert.equal(a.length, WAVE_POINTS);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  assert.ok(a.every((v) => v > 0 && v <= 1));
});

test('wave: picos reales siguen la energía del audio (fuerte vs silencio) y afinan los bordes', () => {
  const len = 8000, ch = new Float32Array(len);
  for (let i = 0; i < len; i++) ch[i] = i < len / 2 ? 0.02 * Math.sin(i) : 0.9 * Math.sin(i); // mitad suave, mitad fuerte
  const p = peaksFromChannels([ch], 20);
  const avg = (xs) => xs.reduce((s, v) => s + v, 0) / xs.length;
  assert.ok(avg(p.slice(12, 17)) > avg(p.slice(3, 8)) * 2, 'la parte fuerte se ve más alta');
  assert.ok(p[19] < p[15], 'el borde se afina');
  assert.equal(peaksFromChannels([new Float32Array(100)], 20), null, 'silencio total: sin forma real');
  assert.equal(peaksFromChannels([], 20), null);
});

test('wave: contorno cerrado, finito y dentro del lienzo 100×24', () => {
  const d = wavePath(shapePeaks([0, 1, 0.5, 2, 0.1, 0.7]));
  assert.match(d, /^M0 [\d.]+C/);
  assert.match(d, /Z$/);
  const nums = d.match(/-?\d+(\.\d+)?/g).map(Number);
  assert.ok(nums.every((v) => Number.isFinite(v) && v >= -1 && v <= 101), 'sin NaN ni puntos fuera');
  const m = waveMask(placeholderPeaks('x'));
  assert.match(m, /^url\('data:image\/svg\+xml,%3Csvg/);
  assert.doesNotMatch(m.slice(5, -2), /['"<> ]/, 'URI segura dentro de style=""');
});

test('wave: computePeaks decodifica a 8 kHz mono y respeta el límite de tamaño', async () => {
  let made = null;
  class FakeOffline {
    constructor(ch, len, rate) { made = { ch, len, rate }; }
    decodeAudioData(buf) {
      const d = new Float32Array(4000).map((_, i) => Math.sin(i / 3) * (i / 4000));
      return Promise.resolve({ numberOfChannels: 1, getChannelData: () => d });
    }
  }
  const blob = new Blob([new Uint8Array(1000)]);
  const p = await computePeaks(blob, { Offline: FakeOffline });
  assert.deepEqual(made, { ch: 1, len: 8000, rate: 8000 });
  assert.equal(p.length, WAVE_POINTS);
  assert.ok(p[40] > p[8], 'crece como el audio');
  assert.equal(await computePeaks({ size: WAVE_MAX_BYTES + 1 }, { Offline: FakeOffline }), null);
  assert.equal(await computePeaks(blob, { Offline: undefined }), null, 'sin Web Audio: forma provisional');
});

test('app: el tiempo del reproductor ya no pisa la fila que suena (bug «0:02» en Biblioteca)', () => {
  const app = readFileSync('web/app.js', 'utf8');
  assert.doesNotMatch(app, /\$\('\.cur'\)/, "`$('.cur')` encontraba la fila .row.cur antes que el tiempo del reproductor");
  assert.doesNotMatch(app, /\$\('\.rem'\)/);
  assert.match(app, /const pCur = \$\('#player \.times \.cur'\)/);
  assert.match(app, /function nowRow\(/);
  assert.match(app, /closest\('\.row\.cur \.wave'\)/, 'tocar la onda salta a ese punto');
});

test('wave: precache y borrado de biblioteca', () => {
  const sw = readFileSync('web/sw.js', 'utf8'), db = readFileSync('web/db.js', 'utf8');
  assert.ok(JSON.parse(sw.match(/const SHELL = (\[[^\]]*\]);/)[1].replace(/'/g, '"')).includes('wave.js'));
  assert.match(db, /IDBKeyRange\.bound\('wave\|', 'wave\|\\uffff'\)/);
});
