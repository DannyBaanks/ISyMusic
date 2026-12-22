// Bun child of card-browser.mjs. Run the real ISyMCP music tools against a disposable library.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(process.argv[2]);
assert.equal(homedir(), process.argv[3], 'Fixture requires an isolated HOME');
assert.deepEqual(readdirSync(homedir()).filter(n=>n!=='.bun'), [], 'Expected a fresh test directory');
const load = path => import(join(root, path));
const sdk = 'node_modules/@modelcontextprotocol/sdk/dist/esm/';
const { McpServer } = await load(sdk + 'server/mcp.js');
const { Client } = await load(sdk + 'client/index.js');
const { InMemoryTransport } = await load(sdk + 'inMemory.js');
const { registerMusic } = await load('src/music/register.ts');
const { setupFolder } = await load('src/editing/folder.ts');
const { MusicStore, musicHome } = await load('src/music/sync-store.ts');
assert.equal(musicHome, join(homedir(), '.local/share/isymusic-sync'));
mkdirSync(musicHome, { recursive: true });
const store = new MusicStore(join(musicHome, 'music.sqlite'));
const song = { id: 'local-test', title: 'In The Zone', artist: 'Airbird & Napolian', addedAt: 1 };
try {
  store.sync({ device: crypto.randomUUID(), control: false, stats: false, plays: [], tracks: [song],
    current: { ...song, position: 20, duration: 173, playing: false, bpm: null } });
} finally { store.db.close(); }
const folder = join(homedir(), 'Edicion-ISyMCP');
const owner = setupFolder(folder);
owner.pair('test', readFileSync(join(folder, 'Vincular ChatGPT.txt'), 'utf8').split('\n')[0]);
const server = new McpServer({ name: 'card-test', version: '1' });
registerMusic(server, owner, () => { throw Error('No device access in a card test'); });
const client = new Client({ name: 'chat-test', version: '1' });
const [a, b] = InMemoryTransport.createLinkedPair();
await Promise.all([server.connect(a), client.connect(b)]);
try {
  const { tools } = await client.listTools();
  const uri = tools.find(t => t.name === 'music_suggest_cover')._meta.ui.resourceUri;
  assert.equal(uri, tools.find(t => t.name === 'music_match_tracks')._meta.ui.resourceUri);
  assert.match(uri, /^ui:\/\/isymcp\/music-player-v[\d-]+\.html$/);
  const [card] = (await client.readResource({ uri })).contents;
  assert.equal(card.mimeType, 'text/html;profile=mcp-app');
  const call = (name, args) => client.callTool({ name, arguments: args,
    _meta: { 'openai/subject': 'test', 'openai/session': 'test-thread' } });
  // Only the download is simulated. The validator, conversion, matching and resource are real.
  const file = { file_id: 'test', download_url: 'https://files.openai.com/test.png' };
  const cover = { trackId: song.id, file, chatRef: "isychat-"+"a".repeat(32) };
  const suggest = () => call('music_suggest_cover', cover);
  globalThis.fetch = async () => new Response('expired', { status: 403 });
  const expired = await suggest();
  assert.equal(expired.isError, true);
  assert(!expired._meta?.player);
  const png = readFileSync(new URL('../../web/icons/icon-512.png', import.meta.url));
  globalThis.fetch = async url => {
    assert.equal(String(url), file.download_url);
    return new Response(png, { headers: { 'content-type': 'image/png' } });
  };
  const proposal = await suggest();
  assert(!proposal.isError, proposal.content[0].text);
  assert.equal(proposal.structuredContent.linked,true);
  assert(proposal.structuredContent.selection[0].coverPending);
  assert(proposal._meta.player.suggestions[song.id]);
  const album = { artist: song.artist, album: 'Mr. Foolish', year: 2015,
    tracks: [{ title: song.title, duration: 173 }, { title: 'Special', duration: 207 }] };
  const match = await call('music_match_tracks', album);
  assert(!match.isError, match.content[0].text);
  assert.equal(match._meta.player.album.tracks[0].trackId, song.id);
  assert(!match._meta.player.album.tracks[1].trackId);
  process.stdout.write(JSON.stringify({ uri, html: card.text, expired: expired.content[0].text,
    cases: [{ args: cover, result: proposal }, { args: album, result: match }] }));
} finally { await client.close(); await server.close(); }
