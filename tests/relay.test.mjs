import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRelayServer, UPSTREAM } from '../relay/relay.mjs';

const listen = (srv) => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));
const close = (srv) => new Promise((r) => { srv.closeAllConnections?.(); srv.close(() => r()); });
const KEY = 'Bearer nvapi-test-0123456789';

test('relay: por defecto reenvía solo a NVIDIA', () => {
  assert.equal(UPSTREAM, 'https://integrate.api.nvidia.com/v1/chat/completions');
});

test('relay: reenvía cuerpo y clave al upstream y devuelve su respuesta', async () => {
  let seen = null;
  const up = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    seen = { auth: req.headers.authorization, body: Buffer.concat(chunks).toString() };
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}');
  });
  const upPort = await listen(up);
  const relay = createRelayServer({ upstream: `http://127.0.0.1:${upPort}/`, log: () => {} });
  const port = await listen(relay);
  try {
    const r = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: 'POST', headers: { Authorization: KEY }, body: '{"m":1}' });
    assert.equal(r.status, 200);
    assert.equal(await r.text(), '{"ok":true}');
    assert.deepEqual(seen, { auth: KEY, body: '{"m":1}' });
  } finally { await close(relay); await close(up); }
});

test('relay: si el cliente cancela («Detener»), la llamada al upstream también se corta', async () => {
  let upstreamClosed;
  const closedP = new Promise((r) => { upstreamClosed = r; });
  // Upstream que tarda: manda cabeceras y un trozo, luego se queda colgado como un modelo pensando.
  const up = http.createServer((req, res) => {
    req.resume();
    res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write('data: {}\n\n');
    res.on('close', () => upstreamClosed(Date.now()));
  });
  const upPort = await listen(up);
  const relay = createRelayServer({ upstream: `http://127.0.0.1:${upPort}/`, timeout: 10_000, log: () => {} });
  const port = await listen(relay);
  try {
    const ac = new AbortController();
    const r = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: 'POST', headers: { Authorization: KEY }, body: '{}', signal: ac.signal });
    assert.equal(r.status, 200);
    const t0 = Date.now(); ac.abort();
    const closedAt = await Promise.race([closedP, new Promise((r) => setTimeout(() => r(null), 3000))]);
    assert.ok(closedAt, 'el upstream sigue abierto 3 s después de cancelar (antes duraba hasta el timeout de 120 s)');
    assert.ok(closedAt - t0 < 3000);
  } finally { await close(relay); await close(up); }
});

test('relay: rechaza origen ajeno y peticiones sin clave', async () => {
  const relay = createRelayServer({ upstream: 'http://127.0.0.1:9/', log: () => {} });
  const port = await listen(relay);
  try {
    const bad = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: 'POST', headers: { Origin: 'https://evil.example', Authorization: KEY }, body: '{}' });
    assert.equal(bad.status, 403);
    const noKey = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: 'POST', body: '{}' });
    assert.equal(noKey.status, 401);
  } finally { await close(relay); }
});
