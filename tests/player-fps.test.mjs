import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frameRates } from '../web/player-fps.js';

test('FPS separa cuadros de portada y fondo, incluso si el temporizador llega tarde', () => {
  const a = { time: 80, scene: 'agua', cover: 200, stage: 400 };
  const b = { time: 1580, scene: 'agua', cover: 218, stage: 445 };
  assert.deepEqual(frameRates(a, b), { cover: 12, stage: 30 });
  assert.deepEqual(frameRates(a, { ...b, cover: 200, stage: null }), { cover: 0, stage: null });
  assert.equal(frameRates(a, a), null);
  assert.equal(frameRates(a, { ...b, scene: 'cromo' }), null);
});
