import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coverSurface } from '../web/cover-fx.js';

test('superficie: cobertura isotrópica de los dos ejes, incluso en horizontal y pantallas cortas', () => {
  for (const [w, h] of [[390,844], [390,797], [320,568], [844,390], [1280,900], [3840,2160]]) {
    const s = coverSurface(w,h);
    assert.ok(s.x <= 0 && s.y <= 0);
    assert.ok(s.x + s.side >= w && s.y + s.side >= h);
    // El máximo desplazamiento vertical del espectro no descubre un borde inferior.
    assert.ok(s.y + s.side * (1 - 0.06) >= h);
    assert.ok(s.bufferWidth <= 960 && s.bufferHeight <= 960);
    assert.ok(s.side * s.pixelRatio <= 960.001, 'texturas auxiliares también acotadas');
    assert.ok(Math.abs(s.bufferWidth / s.bufferHeight - w / h) < 0.01);
  }
});

test('superficie: no asigna buffers con viewport vacío o dimensiones no finitas', () => {
  for (const [w,h] of [[0,844], [390,0], [-1,10], [Infinity,10], [10,NaN]]) assert.equal(coverSurface(w,h),null);
});
