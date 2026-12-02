import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { viewportState, installViewportFix } from '../web/viewport.js';

const base = { innerWidth: 390, innerHeight: 797, screenWidth: 390, screenHeight: 844, iosStandalone: true };

test('viewportState: mide lo pintado, nunca empuja fuera de pantalla', () => {
  assert.deepEqual(viewportState({ ...base, paintH: 797 }), { h: 797, gap: 47 }, 'iOS 26 no pinta el borde: hueco de 47');
  assert.deepEqual(viewportState({ ...base, paintH: 844 }), { h: 844, gap: 0 }, 'innerHeight corto pero la capa fija llega al borde: sin hueco');
  assert.deepEqual(viewportState({ ...base, paintH: 797, iosStandalone: false }), { h: 797, gap: 0 }, 'Safari normal / Android: no tocar');
  assert.deepEqual(viewportState({ ...base, paintH: 500 }), { h: 500, gap: 0 }, 'teclado abierto: no es el hueco de iOS');
  assert.deepEqual(viewportState({ ...base, innerWidth: 844, innerHeight: 343, paintH: 343 }), { h: 343, gap: 0 }, 'horizontal');
  assert.deepEqual(viewportState({ ...base, paintH: 0 }), { h: 797, gap: 47 }, 'sin sonda: innerHeight');
});

function fakeWin(paint) {
  const props = {}, classes = new Set();
  const probe = { style: {}, isConnected: true, setAttribute() {}, getBoundingClientRect: () => ({ bottom: paint.h }) };
  const doc = Object.assign(new EventTarget(), {
    visibilityState: 'visible',
    createElement: () => probe,
    body: { append() {} },
    documentElement: { style: { setProperty: (k, v) => { props[k] = v; } }, classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) } },
  });
  const win = Object.assign(new EventTarget(), { innerHeight: 797, innerWidth: 390, screen: { width: 390, height: 844 }, navigator: { standalone: true }, document: doc });
  return { win, props, classes };
}

test('installViewportFix: --app-h y html.ios-gap siguen a la sonda (sin --app-dy)', () => {
  const paint = { h: 797 }, { win, props, classes } = fakeWin(paint);
  assert.equal(installViewportFix(win), 797);
  assert.deepEqual(props, { '--app-h': '797px' });
  assert.ok(classes.has('ios-gap'));
  assert.equal(win.__isyViewport.gap, 47);
  paint.h = 844; win.dispatchEvent(new Event('pageshow'));
  assert.deepEqual(props, { '--app-h': '844px' });
  assert.ok(!classes.has('ios-gap'), 'iOS volvió a pintar la pantalla entera');
});

test('CSS: nada se empuja por debajo de lo pintado; en el hueco se quita el safe area de abajo', () => {
  const css = readFileSync('web/app.css', 'utf8');
  assert.match(css, /#player\{top:0;bottom:auto;height:100vh;height:var\(--app-h,100lvh\)/);
  assert.doesNotMatch(css, /app-dy/, 'el empuje con --app-dy recortaba la barra en iOS 26');
  assert.match(css, /html\.ios-gap\{--sb:0px\}/);
  assert.match(css, /--tb:max\(6px,calc\(var\(--sb\) - 16px\)\)/, '--tb depende de --sb: en el hueco baja a 6px');
});

test('precache: viewport.js está en el shell', () => {
  const sw = readFileSync('web/sw.js', 'utf8'), SHELL = JSON.parse(sw.match(/const SHELL = (\[[^\]]*\]);/)[1].replace(/'/g, '"'));
  assert.ok(SHELL.includes('viewport.js'));
});
