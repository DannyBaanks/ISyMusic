// Fuente de metadatos y portadas: iTunes Search API (Apple). Sin clave, con CORS abierto.
// Solo se envían título y artista (nunca audio). Apple pide no pasar de ~20 consultas/minuto:
// aquí, una cada 3 s como mínimo. Asignación automática solo con evidencia fuerte (sameTrack).
import { sameTrack, sleep } from './enrich.js';
import { readBoundedArtworkResponse } from './cover-safety.js';

const API = 'https://itunes.apple.com/search';
export const ITUNES_LIMIT = { gapMs: 3000 }; // mutable solo para pruebas
let last = 0;
let gate = Promise.resolve();

function slot(signal) {
  const prev = gate; let release;
  gate = new Promise((r) => { release = r; });
  return (async () => {
    try { await prev; const wait = Math.max(0, last + ITUNES_LIMIT.gapMs - Date.now()); if (wait) await sleep(wait, signal); last = Date.now(); }
    finally { release(); }
  })();
}

/** País de la tienda según el idioma del dispositivo (es-MX -> mx). Catálogos y nombres varían. */
export function storeCountry(lang = globalThis.navigator?.language || '') {
  const m = /^[a-z]{2,3}[-_]([A-Za-z]{2})\b/.exec(String(lang));
  return m ? m[1].toLowerCase() : 'us';
}

/** URL de portada en alta resolución a partir de artworkUrl100 (mismo recurso, otro tamaño). */
export function artworkUrl(url100, size = 600) {
  if (typeof url100 !== 'string' || !/^https:\/\/[a-z0-9-]+\.mzstatic\.com\//.test(url100)) return '';
  return url100.replace(/\/\d+x\d+bb\.(jpg|png)$/, `/${size}x${size}bb.jpg`);
}

const toData = (r) => ({
  title: r.trackName || '', artist: r.artistName || '', album: r.collectionName || '',
  year: String(r.releaseDate || '').slice(0, 4), genre: r.primaryGenreName || '',
  duration: r.trackTimeMillis ? r.trackTimeMillis / 1000 : 0,
  itunesTrackId: r.trackId || 0, itunesCollectionId: r.collectionId || 0,
  artwork: artworkUrl(r.artworkUrl100), fetchedAt: Date.now(), source: 'itunes',
});
const brief = (r) => ({ id: `itunes:${r.trackId}`, title: r.trackName || '', artist: r.artistName || '', album: r.collectionName || '', length: r.trackTimeMillis || 0, source: 'itunes' });

/** Igual contrato que identify() de MusicBrainz: {status:'match'|'ambiguous'|'none', data?, candidates?}. */
export async function itunesIdentify(t, signal, fetchImpl = fetch, country = storeCountry()) {
  if (!t?.title) return { status: 'none', candidates: [] };
  const term = [t.artist, t.title].filter(Boolean).join(' ').slice(0, 200);
  const url = `${API}?term=${encodeURIComponent(term)}&media=music&entity=song&limit=15&country=${encodeURIComponent(country)}`;
  await slot(signal);
  const r = await fetchImpl(url, { signal, headers: { Accept: 'application/json' } });
  if (r.status === 403 || r.status === 429) throw new Error('iTunes: límite de peticiones, reintenta más tarde');
  if (!r.ok) throw new Error(`iTunes HTTP ${r.status}`);
  const body = await r.json();
  const results = (Array.isArray(body?.results) ? body.results : []).filter((x) => x && x.kind === 'song' && x.trackName && x.artistName);
  const good = results.filter((x) => sameTrack(t, { title: x.trackName, artist: x.artistName, durationSec: x.trackTimeMillis / 1000 }).ok);
  if (!good.length) return { status: results.length ? 'ambiguous' : 'none', candidates: results.slice(0, 5).map(brief) };
  // Preferir el álbum frente a sencillos/recopilatorios, y luego el lanzamiento más antiguo.
  const pref = (x) => (/ - (single|ep)$/i.test(x.collectionName || '') ? 1 : 0) + (/(greatest hits|grandes éxitos|best of|compilation)/i.test(x.collectionName || '') ? 2 : 0);
  good.sort((a, b) => pref(a) - pref(b) || String(a.releaseDate || '9').localeCompare(String(b.releaseDate || '9')));
  return { status: 'match', data: toData(good[0]) };
}

/** Portada 600×600 de iTunes. Devuelve {blob, source} o null. */
export async function fetchItunesCover(data, signal, fetchImpl = fetch) {
  const url = artworkUrl(data?.artwork);
  if (!url) return null;
  let r = null;
  try { r = await fetchImpl(url, { signal }); } catch (e) { if (e?.name === 'AbortError') throw e; return null; }
  const blob = await readBoundedArtworkResponse(r, { signal });
  return blob ? { blob, source: `itunes:${data.itunesCollectionId || data.itunesTrackId || 'art'}` } : null;
}
