import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coverSurface } from '../web/cover-fx.js';

test('superficie: la imagen conserva sus dos lados y se centra sin recorte horizontal', () => {
  for (const [w, h] of [[390,844], [390,797], [320,568], [844,390], [1280,900], [3840,2160]]) {
    for (const anchor of [0, h / 3, h / 2, h]) {
      const s = coverSurface(w,h,anchor);
      assert.equal(s.x,0); assert.equal(s.side,w);
      // Los extremos u=0 y u=1 se presentan exactamente en los bordes; no zoom tipo cover.
      assert.equal(s.x+s.side,w);
      if (h >= w) assert.ok(s.y >= 0 && s.y+s.side <= h, 'portada completa también en vertical');
      assert.ok(s.bufferWidth <= 960 && s.bufferHeight <= 960);
      assert.ok(s.side*s.pixelRatio <= 960.001);
    }
  }
});

test('superficie: no asigna buffers con viewport vacío o dimensiones no finitas', () => {
  for (const [w,h] of [[0,844], [390,0], [-1,10], [Infinity,10], [10,NaN]]) assert.equal(coverSurface(w,h),null);
});
