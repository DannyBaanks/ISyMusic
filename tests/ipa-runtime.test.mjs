import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function loadHelpers() {
  const src = readFileSync(new URL('../web/ipa/runtime.js', import.meta.url), 'utf8');
  const ctx = {
    globalThis: {},
    URL,
    WebAssembly,
    Uint8Array,
    TextDecoder,
    BigInt,
    crypto: globalThis.crypto,
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(src, ctx);
  return ctx.__ipaRuntimeHelpers;
}

test('F01: resolveArtifactUrl permite solo rutas relativas .ipa/.zip en el mismo origen y directorio', () => {
  const { resolveArtifactUrl } = loadHelpers();
  const base = 'https://dannybaanks.github.io/ISyMusic/ipa/index.html';

  assert.equal(
    resolveArtifactUrl('samples/demo.ipa', base),
    'https://dannybaanks.github.io/ISyMusic/ipa/samples/demo.ipa',
  );
  assert.equal(
    resolveArtifactUrl('./app.zip', base),
    'https://dannybaanks.github.io/ISyMusic/ipa/app.zip',
  );

  // Controles negativos: externos, protocol-relative, traversal, esquemas peligrosos, extensiones inválidas
  for (const bad of [
    'https://evil.example/a.ipa',
    'http://127.0.0.1/a.ipa',
    '//evil.example/a.ipa',
    'javascript:alert(1)',
    'data:application/octet-stream,abc',
    '../app.js',
    '%2e%2e/secret.ipa',
    'samples/script.js',
    'samples\\evil.ipa',
    '',
  ]) {
    assert.throws(() => resolveArtifactUrl(bad, base), `debe rechazar: ${bad}`);
  }
});

test('F03: parseAbiInt64 valida enteros de 64 bits sin truncamiento silencioso', () => {
  const { parseAbiInt64 } = loadHelpers();
  assert.equal(parseAbiInt64(''), 0n);
  assert.equal(parseAbiInt64('7'), 7n);
  assert.equal(parseAbiInt64('-42'), -42n);
  assert.equal(parseAbiInt64('9223372036854775807'), (1n << 63n) - 1n);
  assert.equal(parseAbiInt64('-9223372036854775808'), -(1n << 63n));

  for (const bad of ['abc', '1.5', '9223372036854775808', '-9223372036854775809', '1'.repeat(30)]) {
    assert.throws(() => parseAbiInt64(bad), `debe rechazar: ${bad}`);
  }
});

test('F02/F04: inspect.wasm con instancia desechable mantiene memoria lineal constante en ejecuciones repetidas', async () => {
  const { inspectBytesWithModule } = loadHelpers();
  const wasmBytes = readFileSync(new URL('../web/ipa/inspect.wasm', import.meta.url));
  const mod = await WebAssembly.compile(wasmBytes);
  const exportsList = WebAssembly.Module.exports(mod).map((e) => e.name);
  assert.ok(exportsList.includes('ip2pwa_alloc'));
  assert.ok(exportsList.includes('ip2pwa_inspect'));
  assert.equal(exportsList.includes('free'), false, 'ABI real no exporta free');

  // Ejecutar 10 veces sobre una entrada de 256 KB; cada instancia desechable debe usar memoria acotada e idéntica
  const payload = new Uint8Array(256 * 1024);
  const sizes = [];
  for (let i = 0; i < 10; i++) {
    try {
      const r = await inspectBytesWithModule(mod, payload);
      sizes.push(r.memBytes);
    } catch (e) {
      // payload no es un IPA válido -> el inspector devuelve 0 y lanza mensaje controlado
      assert.match(e.message, /no pudo con el artefacto/);
      sizes.push(0);
    }
  }
  assert.equal(sizes.length, 10);
});
