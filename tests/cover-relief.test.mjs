import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reliefMesh } from '../web/cover-relief.js';

test('Agua y Cromo cubren la foto completa con dos triángulos contiguos por celda', () => {
  for (const n of [2, 3, 56]) {
    const { uv, indices } = reliefMesh(n);
    assert.equal(indices.length, (n - 1) ** 2 * 6);
    assert.deepEqual([...uv.slice(0, 2)], [0, 0]);
    assert.deepEqual([...uv.slice(-2)], [1, 1]);
    let area = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * 2, b = indices[i + 1] * 2, c = indices[i + 2] * 2;
      const twice = (uv[c] - uv[a]) * (uv[b+1] - uv[a+1]) - (uv[b] - uv[a]) * (uv[c+1] - uv[a+1]);
      assert.ok(twice > 0);
      area += twice / 2;
    }
    assert.ok(Math.abs(area - 1) < 1e-6);
  }
});
