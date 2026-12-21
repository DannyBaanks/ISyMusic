import assert from 'node:assert/strict';
import OpenAI from 'openai';
import { discoveryReader } from '../../web/discovery.js';
import { ask } from './session.mjs';

const ctx = { tracks: [{ title: 'In The Zone', artist: 'Airbird & Napolian',
  album: 'Mr. Foolish', fav: true, path: 'PRIVATE', audio: 'PRIVATE' }],
  history: [], consent: { library: false, stats: false } };
const reader = discoveryReader(ctx);
const query = { group_by: 'track', query: 'In The Zone' };
assert((await reader.call('library_query', query)).denied);
ctx.consent.library = true;
assert((await reader.call('taste_profile', {})).denied);
await assert.rejects(reader.call('request_import', {}), /UNKNOWN_TOOL/);
await assert.rejects(reader.call('library_query', { ...query, limit: 101 }), /bad limit/);
let turn = 0;
const call = { type: 'function_call', namespace: 'music', name: 'library_query',
  call_id: 'test-1', arguments: JSON.stringify(query) };
// No network. Exercise serialization and the official SSE parser with two fixture streams.
const client = new OpenAI({ apiKey: 'fixture-only', maxRetries: 0, fetch: async (url, options) => {
  assert.equal(String(url), 'https://api.openai.com/v1/responses');
  const req = JSON.parse(options.body);
  assert.equal(req.store, false);
  assert.equal(req.stream, true);
  assert.equal(req.tools[0].type, 'namespace');
  assert.deepEqual(req.tools[0].tools.map(t => t.name), ['library_query', 'taste_profile']);
  if (++turn === 2) {
    const result = req.input.at(-1);
    assert.equal(result.call_id, call.call_id);
    assert.equal(result.type, 'function_call_output');
    assert.equal(JSON.parse(result.output).items[0].album, 'Mr. Foolish');
    assert.doesNotMatch(result.output, /PRIVATE|fav/);
  }
  const output = turn === 1 ? [call] : [{ type: 'message', role: 'assistant',
    content: [{ type: 'output_text', text: 'Mr. Foolish' }] }];
  return new Response('data: ' + JSON.stringify({ type: 'response.completed', response: { output } }) + '\n\n',
    { headers: { 'Content-Type': 'text/event-stream' } });
} });
let track;
const args = { client, model: 'fixture', reader, prompt: '¿De qué álbum es In The Zone?',
  onResult: (_, result) => { track = result.items[0]; } };
const history = await ask(args);
assert.equal(turn, 2);
assert.equal(history.at(-1).content[0].text, track.album);
ctx.consent.library = false;
assert((await reader.call('library_query', query)).denied);
const incomplete = { responses: { async *create() {} } };
await assert.rejects(ask({ ...args, client: incomplete }), /INCOMPLETE/);
console.log(JSON.stringify(track));
