// Flujo completo del chat contra un servidor compatible con OpenAI de mentira en localhost:
// el puente nativo simulado hace el POST real (sin clave: la clave nunca vive en la página)
// y reenvía las líneas SSE tal como haría ModelClient en el iPhone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createModelChat, createPhoneMemory } from '../web/model-chat.js';

const profile = { id: 'p1', name: 'Mock local', host: '127.0.0.1', model: 'mock/modelo' };
const memdb = () => { const m = new Map(); return { get: async (s, k) => structuredClone(m.get(k)), put: async (s, v, k) => { m.set(k, structuredClone(v)); } }; };
const chunk = (delta) => ({ choices: [{ delta }] });
const toolChunk = (name, args) => [
  chunk({ tool_calls: [{ index: 0, id: 'c1', function: { name, arguments: '' } }] }),
  chunk({ tool_calls: [{ index: 0, function: { arguments: JSON.stringify(args) } }] }),
];

/** Servidor falso: contesta en orden; cada respuesta es {stream:[chunks]} o {json:obj} o {status,body}. */
async function mockServer(replies) {
  const seen = [];
  const server = createServer((req, res) => {
    let body = ''; req.on('data', (d) => { body += d; });
    req.on('end', () => {
      seen.push({ url: req.url, auth: req.headers.authorization || null, body: JSON.parse(body || '{}') });
      const r = replies.shift() || { stream: [chunk({ content: 'sin guion' })] };
      if (r.status) { res.writeHead(r.status, { 'content-type': 'application/json' }); return res.end(JSON.stringify(r.body)); }
      if (r.json) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(r.json)); }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const c of r.stream) res.write(`data: ${JSON.stringify(c)}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { base: `http://127.0.0.1:${server.address().port}/v1`, seen, close: () => server.close() };
}

/** Puente nativo simulado: POST real al mock y líneas de vuelta, como ModelClient. */
function setup(base, { answer = false, pages = {} } = {}) {
  const listeners = [], asked = [], played = [], db = memdb();
  const native = {
    on: (t, f) => listeners.push(f),
    async call(m, a) {
      if (m === 'fetch.get') { if (!pages[a.url]) throw Error('No pude abrir esa página'); return { url: a.url, status: 200, type: 'text/plain', text: pages[a.url] }; }
      if (m !== 'llm.start') return null;
      const res = await fetch(`${base}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...a.request, stream: true }) });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        listeners.forEach((f) => f({ id: a.stream, done: true, error: { status: res.status, message: err.error?.message || '', retryAfter: '' } }));
        return null;
      }
      const text = await res.text();
      const lines = text.includes('data:')
        ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).filter((l) => l && l !== '[DONE]')
        : [text]; // respuesta sin streaming: un solo objeto chat.completion
      listeners.forEach((f) => f({ id: a.stream, lines }));
      listeners.forEach((f) => f({ id: a.stream, done: true }));
      return null;
    },
  };
  const music = { search: () => ({ matches: 1, songs: [{ id: 'abc', title: 'Luna', artist: 'Zoé' }] }),
    now: () => ({ playing: false }), play: async (id) => { played.push(id); return { playing: true }; }, control: async (action) => ({ action }) };
  const chat = createModelChat({ native, db, music, memory: createPhoneMemory(db),
    consent: async (q) => { asked.push(q); return answer; } });
  return { chat, asked, played, ask: (prompt, x = {}) => chat.request('ask', { prompt, profile, ...x }) };
}

test('mock en localhost: streaming con herramienta de música, sin clave en el cable', async (t) => {
  const mock = await mockServer([
    { stream: toolChunk('library_search', { query: 'luna' }) },
    { stream: toolChunk('play_song', { id: 'abc' }) },
    { stream: [chunk({ content: 'Ya suena ' }), chunk({ content: '**Luna** — Zoé' })] },
  ]);
  t.after(() => mock.close());
  const s = setup(mock.base);
  const r = await s.ask('pon luna');
  assert.equal(r.text, 'Ya suena **Luna** — Zoé');
  assert.deepEqual(s.played, ['abc']);
  assert.equal(mock.seen.length, 3);
  assert.ok(mock.seen.every((x) => x.url === '/v1/chat/completions' && x.auth === null));
  assert.equal(mock.seen[0].body.tools.length, 7);
  assert.ok(!JSON.stringify(mock.seen).includes('api_key'));
  assert.match(mock.seen[2].body.messages.at(-1).content, /playing/);
});

test('mock en localhost: respuesta sin streaming (un solo JSON) también se entiende', async (t) => {
  const mock = await mockServer([{ json: { choices: [{ message: { role: 'assistant', content: 'Hola sin streaming' } }] } }]);
  t.after(() => mock.close());
  const s = setup(mock.base);
  assert.equal((await s.ask('hola')).text, 'Hola sin streaming');
});

test('mock en localhost: permiso de página denegado no abre nada; concedido sí lee', async (t) => {
  const url = 'https://raro.example/nota';
  const mock = await mockServer([
    { stream: toolChunk('fetch_page', { url }) }, { stream: [chunk({ content: 'No pude leerla' })] },
    { stream: toolChunk('fetch_page', { url }) }, { stream: [chunk({ content: 'Dice hola' })] },
  ]);
  t.after(() => mock.close());
  const denied = setup(mock.base, { answer: false, pages: { [url]: 'hola' } });
  assert.equal((await denied.ask('lee esa página')).text, 'No pude leerla');
  assert.deepEqual(denied.asked, [{ host: 'raro.example', url }]);
  assert.match(mock.seen[1].body.messages.at(-1).content, /no dio permiso/);
  const granted = setup(mock.base, { answer: 'once', pages: { [url]: 'hola' } });
  assert.equal((await granted.ask('lee esa página')).text, 'Dice hola');
  assert.match(mock.seen[3].body.messages.at(-1).content, /hola/);
});

test('mock en localhost: error del proveedor se explica sin repetir secretos', async (t) => {
  const mock = await mockServer([{ status: 401, body: { error: { message: 'bad key' } } }]);
  t.after(() => mock.close());
  const s = setup(mock.base);
  await assert.rejects(s.ask('hola'), /no aceptó la clave/);
});
