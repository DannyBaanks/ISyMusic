// Prueba manual contra MusicBrainz/CAA reales (no corre en CI): node tests/live_mb.mjs
import { identify, fetchCover } from '../web/enrich.js';
const _f = globalThis.fetch; globalThis.fetch = (u, o = {}) => _f(u, { ...o, headers: { ...(o.headers || {}), 'User-Agent': 'ISyMusic/0.2 ( https://github.com/DannyBaanks/ISyMusic )' } });
const cases = [['Despair, Hangover & Ecstasy','The Dø',0],['Wildcat','Ratatat',0],['HIS Heart','Kensuke Ushio',0],['Caravana','Tino el Pingüino',0],['Green Grass of Tunnel','Múm',0],['Zzqx Nonexistent Song','Nadie Nunca',0]];
for (const [title, artist, duration] of cases) {
  try { const r = await identify({ title, artist, duration });
    let cov = ''; if (r.status === 'match') { const c = await fetchCover(r.data); cov = c ? `cover ${c.blob.type} ${c.blob.size}B` : 'sin portada'; }
    console.log(r.status.padEnd(9), `${artist} — ${title}`, r.data ? `=> ${r.data.album} (${r.data.year}) ${cov}` : `cands=${(r.candidates||[]).length}`);
  } catch (e) { console.log('ERROR    ', title, e.message); }
}
