import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createBridge, EVENT, V0_CAPABILITIES } from '../web/provider-bridge.js';

test('I02: capabilities.changed aplica allowlist estricta (ignora claves desconocidas, tipos no booleanos y prototipos)', () => {
  const b = createBridge({ post: () => {} });
  const proto = { play: true };
  const inherited = Object.create(proto);
  inherited.seek = 'yes';
  inherited.download_everything = true;
  inherited.pause = true;

  assert.equal(b.receive({ seq: 1, kind: EVENT.CAPABILITIES_CHANGED, capabilities: inherited }), true);
  assert.equal(b.snapshot.capabilities.pause, true, 'clave conocida booleana propia aceptada');
  assert.equal(b.snapshot.capabilities.play, V0_CAPABILITIES.play, 'propiedad heredada rechazada');
  assert.equal(b.snapshot.capabilities.seek, V0_CAPABILITIES.seek, 'tipo no booleano rechazado');
  assert.equal('download_everything' in b.snapshot.capabilities, false, 'clave desconocida rechazada');
});

test('I01: ipa-link.js etiqueta título y grupo con data-ipa-entry para evitar títulos huérfanos', () => {
  const src = readFileSync(new URL('../web/ipa-link.js', import.meta.url), 'utf8');
  assert.match(src, /title\.dataset\.ipaEntry\s*=\s*"1"/);
  assert.match(src, /group\.dataset\.ipaEntry\s*=\s*"1"/);
});

test('H01/H02/H03: app.js cierra ImageBitmap, valida blob nulo, revoca exportCatalog y la bola no depende del DSP', () => {
  const src = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.match(src, /finally\s*\{\s*bmp\.close\?\.\(\);/);
  assert.match(src, /if \(!blob\) return toast/);
  assert.match(src, /setTimeout\(\(\) => URL\.revokeObjectURL\(url\), 10000\)/);
  // Antes la bola solo existía con DSP (necesitaba el AnalyserNode). Ahora lee el pulso precalculado.
  assert.match(src, /const orb = createOrbVisualizer\(\{[^}]*getPulse: livePulse/);
  assert.match(src, /const MAX_COVER_URLS = 250/);
});

test('I03: relay.mjs corta lectura en 413 con Connection: close y verifica up.body antes de iterar', () => {
  const src = readFileSync(new URL('../relay/relay.mjs', import.meta.url), 'utf8');
  assert.match(src, /413[\s\S]*Connection:\s*'close'[\s\S]*req\.destroy\(\)/);
  assert.match(src, /if \(up\.body\) for await/);
});
