// Manual (no CI): RELAY=http://127.0.0.1:8797 NVIDIA_API_KEY=... node tests/live_discovery.mjs
const _f = globalThis.fetch; globalThis.fetch = (u, o = {}) => _f(u, { ...o, headers: { ...(o.headers || {}), ...(String(u).includes('musicbrainz') ? { 'User-Agent': 'ISyMusic/0.3 ( https://github.com/DannyBaanks/ISyMusic )' } : { Origin: 'https://dannybaanks.github.io' }) } });
globalThis.performance ??= { now: Date.now };
const { runDiscovery } = await import('../web/discovery.js');
const T = (artist, title, plays, fav) => ({ id: artist + title, artist, title, plays, fav, lastPlayed: Date.now() });
const ctx = { tracks: [T('The Dø', 'Despair, Hangover & Ecstasy', 14, true), T('Ratatat', 'Wildcat', 9, true), T('Múm', 'Green Grass of Tunnel', 6), T('Kensuke Ushio', 'HIS Heart', 11, true), T('Tino el Pingüino', 'Caravana', 2)],
  history: [], consent: { library: true, stats: true }, explore: 0.4, feedback: {}, seen: new Set() };
const t0 = Date.now();
const r = await runDiscovery({ relay: process.env.RELAY, key: process.env.NVIDIA_API_KEY }, ctx, { onStep: (s) => s.state !== 'run' && console.log(`[${s.state.toUpperCase()}]`, s.name, s.ms + 'ms', s.detail || '') });
console.log(`--- ${r.items.length} recomendaciones (descartadas sin verificar: ${r.dropped}), ${r.toolCalls} tool calls, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
for (const x of r.items) console.log(`${x.section.padEnd(26)} ${x.artist} — ${x.title} ${x.mbid ? '(' + x.mbid.slice(0, 8) + ')' : ''} :: ${x.reason}`);
