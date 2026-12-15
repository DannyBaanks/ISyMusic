import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

test('G01/G02/G05: pages.yml publica con [test], sigue corriendo E2E y cubre todos los JS/MJS', () => {
  const yml = readFileSync(new URL('../.github/workflows/pages.yml', import.meta.url), 'utf8');
  // Decisión de Daniel (2026-12-15): sin GPU en GitHub Actions las E2E fallan al azar,
  // así que la publicación espera solo las unitarias y el job browser queda como aviso.
  assert.match(yml, /deploy:[\s\S]*?if:\s*github\.ref == 'refs\/heads\/main'\s*\n\s*needs:\s*\[test\]/);
  assert.match(yml, /\n  browser:\n[\s\S]*?- run: npm run e2e/, 'el job browser debe seguir corriendo las E2E');
  assert.ok(!/continue-on-error:\s*true/.test(yml), 'no debe haber continue-on-error que salte gates');
  assert.ok(yml.includes('web/ipa/*.js'), 'node --check debe cubrir web/ipa/*.js');
  assert.ok(yml.includes('relay/*.mjs'), 'node --check debe cubrir relay/*.mjs');

  // Control negativo del grafo de despliegue
  const needs = ['test'];
  const canDeploy = (outcomes) => needs.every((j) => outcomes[j] === 'success');
  assert.equal(canDeploy({ test: 'failure', browser: 'success' }), false, 'unit fallido bloquea deploy');
  assert.equal(canDeploy({ test: 'success', browser: 'failure' }), true, 'E2E fallido solo avisa');
  assert.equal(canDeploy({ test: 'success', browser: 'success' }), true, 'ambos PASS habilitan deploy');
});

test('G03: SW respeta allowlist de caché, ignora query/no-store y tolera QuotaExceededError en cache.put', async () => {
  const src = readFileSync(new URL('../web/sw.js', import.meta.url), 'utf8');
  const listeners = new Map();
  const puts = [];
  let failPut = false;
  const cacheObj = {
    async match() { return undefined; },
    async put(req) {
      if (failPut) throw new DOMException('quota', 'QuotaExceededError');
      puts.push(typeof req === 'string' ? req : req.url);
    },
  };
  const makeResp = (url, headers = {}) => {
    const h = new Headers(headers);
    const r = { ok: true, status: 200, type: 'basic', headers: h, url, clone() { return r; } };
    return r;
  };
  const ctx = {
    URL,
    Request: class Req { constructor(u) { this.url = u; this.method = 'GET'; } },
    self: {
      registration: { scope: 'https://dannybaanks.github.io/ISyMusic/' },
      addEventListener(type, fn) { listeners.set(type, fn); },
      skipWaiting() {},
      clients: { claim: async () => {} },
    },
    caches: {
      async open() { return cacheObj; },
      async keys() { return []; },
      async delete() {},
    },
    fetch: async (req) => {
      const u = typeof req === 'string' ? req : req.url;
      if (u.includes('private.json')) return makeResp(u, { 'cache-control': 'no-store' });
      return makeResp(u);
    },
  };
  vm.runInNewContext(src, ctx);
  const onFetch = listeners.get('fetch');
  const runFetch = async (url) => {
    let p;
    onFetch({ request: { method: 'GET', url, mode: 'cors' }, respondWith(x) { p = x; } });
    return p;
  };

  // Permitido: recurso estático bajo ipa/ sin query
  await runFetch('https://dannybaanks.github.io/ISyMusic/ipa/runtime.js');
  assert.equal(puts.length, 1);

  // Denegado: query string (?artifact=...)
  await runFetch('https://dannybaanks.github.io/ISyMusic/ipa/index.html?artifact=x.ipa');
  assert.equal(puts.length, 1, 'no debe cachear rutas con query string');

  // Denegado: fuera de allowlist
  await runFetch('https://dannybaanks.github.io/ISyMusic/random/unlisted.json');
  assert.equal(puts.length, 1, 'no debe cachear rutas fuera de allowlist');

  // Denegado: Cache-Control: no-store
  await runFetch('https://dannybaanks.github.io/ISyMusic/ipa/private.json');
  assert.equal(puts.length, 1, 'no debe cachear respuestas no-store');

  // QuotaExceededError en cache.put no rompe la respuesta de red
  failPut = true;
  const r = await runFetch('https://dannybaanks.github.io/ISyMusic/ipa/program.wasm');
  assert.equal(r.ok, true);
});
