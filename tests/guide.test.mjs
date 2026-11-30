// Guía de Discovery: accesible desde la app, disponible sin conexión y sin claves reales.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';

const html = readFileSync('web/guia-discovery.html', 'utf8');
const sw = readFileSync('web/sw.js', 'utf8');
const app = readFileSync('web/app.js', 'utf8');

test('la guía cubre la API key y la URL del relay con su formato', () => {
  for (const s of ['build.nvidia.com/settings/api-keys', 'Generate API Key', 'node relay/relay.mjs', 'tailscale serve --bg --set-path /nim 8797', '.ts.net/nim', '/nim/health', '{"error":null}']) assert.ok(html.includes(s), s);
});
test('Discovery abre la guía y la guía está en el precache', () => {
  assert.match(app, /data-act="dsGuide"/);
  assert.match(app, /src="guia-discovery\.html"/);
  for (const f of ['guia-discovery.html', 'guide/discovery-conectar.png']) { assert.ok(sw.includes(`'${f}'`), f); assert.ok(existsSync('web/' + f), f); }
});
test('el PDF existe y los recursos referenciados también', () => {
  assert.ok(statSync('web/guia-discovery.pdf').size > 10_000);
  assert.equal(readFileSync('web/guia-discovery.pdf').subarray(0, 5).toString(), '%PDF-');
  for (const [, src] of html.matchAll(/(?:src|href)="(?!https?:|\.\/|#)([^"]+)"/g)) assert.ok(existsSync('web/' + src), src);
});
test('la guía no contiene nada que parezca una clave real', () => {
  assert.doesNotMatch(html, /nvapi-[A-Za-z0-9_-]{20,}/);
});
