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
