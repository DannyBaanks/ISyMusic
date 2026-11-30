import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appHeight, installViewportFix } from '../web/viewport.js';

test('pantalla completa: corrige el alto corto de la PWA en iPhone', () => {
  const base = { innerWidth: 390, screenWidth: 390, screenHeight: 844 };
  assert.equal(appHeight({ ...base, innerHeight: 797, iosStandalone: true }), 844, 'falta la barra de estado: usa la pantalla');
  assert.equal(appHeight({ ...base, innerHeight: 844, iosStandalone: true }), 844);
  assert.equal(appHeight({ ...base, innerHeight: 797, iosStandalone: false }), 797, 'Safari normal / Android: no tocar');
  assert.equal(appHeight({ ...base, innerHeight: 500, iosStandalone: true }), 500, 'teclado abierto u otra rareza: no inventar alto');
  assert.equal(appHeight({ innerWidth: 844, innerHeight: 360, screenWidth: 390, screenHeight: 844, iosStandalone: true }), 390, 'horizontal');
  assert.equal(appHeight({ ...base, innerHeight: 900, iosStandalone: true }), 900, 'nunca encoge');
});

test('installViewportFix publica --app-h y --app-dy y se recalcula al girar/redimensionar', () => {
  const props = {}, win = Object.assign(new EventTarget(), {
    innerHeight: 797, innerWidth: 390, screen: { width: 390, height: 844 }, navigator: { standalone: true },
    document: { documentElement: { style: { setProperty: (k, v) => { props[k] = v; } } } },
  });
  assert.equal(installViewportFix(win), 844);
  assert.deepEqual(props, { '--app-h': '844px', '--app-dy': '47px' });
  win.innerHeight = 844; win.dispatchEvent(new Event('resize'));
  assert.deepEqual(props, { '--app-h': '844px', '--app-dy': '0px' });
  win.navigator.standalone = undefined; win.innerHeight = 700; win.dispatchEvent(new Event('resize'));
  assert.deepEqual(props, { '--app-h': '700px', '--app-dy': '0px' }, 'fuera de la PWA de iOS no corrige');
});

test('CSS: reproductor, vista, pestañas y mini reproductor usan el alto corregido', () => {
  const css = readFileSync('web/app.css', 'utf8');
  assert.match(css, /#player\{top:0;bottom:auto;height:100vh;height:var\(--app-h,100lvh\)/);
  assert.match(css, /#tabs\{bottom:calc\(-1 \* var\(--app-dy,0px\)\)\}/);
  assert.match(css, /#view\{bottom:calc\(-1 \* var\(--app-dy,0px\)\)\}/);
  assert.match(css, /#mini\{bottom:calc\([^}]*- var\(--app-dy,0px\)\)\}/);
});

test('precache: viewport.js está en el shell', () => {
  const sw = readFileSync('web/sw.js', 'utf8'), SHELL = JSON.parse(sw.match(/const SHELL = (\[[^\]]*\]);/)[1].replace(/'/g, '"'));
  assert.ok(SHELL.includes('viewport.js'));
});
