import test from 'node:test';
import assert from 'node:assert/strict';
import { createCompanionM0b, COMPANION_SCHEMA } from '../web/companion-m0b.js';

test('M0b companion: pair -> ping -> revoke con token solo en memoria', async () => {
  const seen = [];
  const fetchFn = async (url, opts) => {
    const body = JSON.parse(opts.body);
    seen.push({ url, auth: opts.headers.Authorization || null, body });
    if (url.endsWith('/v1/pair')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, schema: COMPANION_SCHEMA, app: 'AppLoader', session_token: 'ephemeral-tok', capabilities: { synthetic_ping: true, youtube_provider: false } }) };
    }
    if (url.endsWith('/v1/ping')) {
      assert.equal(opts.headers.Authorization, 'Bearer ephemeral-tok');
      assert.equal(body.schema, COMPANION_SCHEMA);
      assert.ok(body.seq >= 1 && typeof body.nonce === 'string' && body.nonce.length >= 8);
      return { ok: true, status: 200, json: async () => ({ ok: true, schema: COMPANION_SCHEMA, seq: body.seq, synthetic: true }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, schema: COMPANION_SCHEMA, revoked: true }) };
  };

  const c = createCompanionM0b({ fetchFn });
  await c.pair('AB12CD');
  assert.equal(c.state.paired, true);
  await c.ping();
  assert.match(c.state.lastResult, /Pong sintético #1 OK/);
  await c.revoke();
  assert.equal(c.state.paired, false);
  assert.equal(seen.length, 3);
});

test('M0b companion: errores de transporte, 401 y timeout fail-closed', async () => {
  const blocked = createCompanionM0b({ fetchFn: async () => { throw new TypeError('Failed to fetch'); } });
  await assert.rejects(blocked.pair('AB12CD'), (e) => e.code === 'TRANSPORT_BLOCKED');

  const unauth = createCompanionM0b({
    fetchFn: async (url) => {
      if (url.endsWith('/v1/pair')) return { ok: true, status: 200, json: async () => ({ ok: true, session_token: 't' }) };
      return { ok: false, status: 401, json: async () => ({ ok: false, error: 'UNAUTHORIZED', message: 'Revocado' }) };
    },
  });
  await unauth.pair('AB12CD');
  await assert.rejects(unauth.ping(), (e) => e.code === 'UNAUTHORIZED');
  assert.equal(unauth.state.paired, false);

  const slow = createCompanionM0b({
    timeoutMs: 25,
    fetchFn: (_u, opts) => new Promise((_res, rej) => { opts.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))); }),
  });
  await assert.rejects(slow.pair('AB12CD'), (e) => e.code === 'TIMEOUT');
});

test('M0b Plan B: transporte WKScriptMessageHandler (isyCompanion) en mismo proceso', async () => {
  const listeners = new Set();
  const fakeWin = {
    addEventListener: (_t, fn) => listeners.add(fn),
    removeEventListener: (_t, fn) => listeners.delete(fn),
    webkit: {
      messageHandlers: {
        isyCompanion: {
          postMessage: (msg) => {
            setTimeout(() => {
              for (const fn of listeners) {
                fn({ detail: { id: msg.id, ok: true, schema: COMPANION_SCHEMA, seq: msg.seq, transport: 'wkwebview-host', capabilities: { synthetic_ping: true, youtube_provider: false } } });
              }
            }, 5);
          },
        },
      },
    },
  };
  const c = createCompanionM0b({ win: fakeWin });
  assert.equal(c.state.nativeHost, true);
  const st = await c.nativePing();
  assert.match(st.lastResult, /Plan B \(WKWebView\) Pong #1 OK/);
});
