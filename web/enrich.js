// Enriquecimiento: MusicBrainz (grabación/lanzamiento) + Cover Art Archive (portada).
// Solo se envían título, artista y duración. Nunca audio. 1 petición/seg a MusicBrainz.
// Asignación automática solo con evidencia fuerte; lo dudoso queda "pendiente de revisión".

import { readBoundedArtworkResponse } from './cover-safety.js';

const MB = 'https://musicbrainz.org/ws/2';
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const VERSION_WORDS = /\b(live|remix|remaster(ed)?|acoustic|demo|edit|version|instrumental|mix|en vivo|directo)\b/;

let last = 0;
let mbGate = Promise.resolve();

/** Escapa texto para ser interpolado dentro de una frase entrecomillada Lucene ("..."). */
export function escapeLucene(s) {
  return String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/([\\"])/g, '\\$1').trim();
}

/** Parsea Retry-After en segundos o fecha HTTP. Siempre devuelve un entero finito en [0, maxMs]. */
export function parseRetryAfter(value, now = Date.now(), maxMs = 60_000) {
  if (value == null) return 0;
  const s = String(value).trim();
  if (!s) return 0;
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const ms = Math.round(Number(s) * 1000);
    return Number.isFinite(ms) ? Math.max(0, Math.min(maxMs, ms)) : 0;
  }
  const ts = Date.parse(s);
  if (!Number.isFinite(ts)) return 0;
  return Math.max(0, Math.min(maxMs, ts - now));
}

/** Espera cancelable: un abort durante la espera corta en el acto (no tras el siguiente fetch). */
export function sleep(ms, signal) {
  return new Promise((res, rej) => {
    if (signal?.aborted) return rej(new DOMException('Aborted', 'AbortError'));
    const t = setTimeout(() => { signal?.removeEventListener('abort', on); res(); }, ms);
    const on = () => { clearTimeout(t); rej(new DOMException('Aborted', 'AbortError')); };
    signal?.addEventListener('abort', on, { once: true });
  });
}

function acquireSlot(signal) {
  const prev = mbGate;
  let release;
  mbGate = new Promise((r) => { release = r; });
  return (async () => {
    try {
      await prev;
      const wait = Math.max(0, last + 1100 - Date.now());
      if (wait) await sleep(wait, signal);
      last = Date.now();
    } finally {
      release();
    }
  })();
}

export async function mbFetch(path, signal, fetchImpl = fetch) {
  for (let attempt = 0; attempt < 5; attempt++) {
    await acquireSlot(signal);
    const r = await fetchImpl(`${MB}${path}${path.includes('?') ? '&' : '?'}fmt=json`, { signal, headers: { Accept: 'application/json' } });
    if (r.status === 503 || r.status === 429) {
      const raMs = parseRetryAfter(r.headers?.get?.('Retry-After'));
      last = Math.max(last, Date.now() + Math.max(raMs, 3000 * 2 ** attempt) - 1100);
      continue;
    }
    if (!r.ok) throw new Error(`MusicBrainz HTTP ${r.status}`);
    return r.json();
  }
  throw new Error('MusicBrainz: límite de peticiones, reintenta más tarde');
}

/**
 * ¿Es la misma canción? Criterio común a todas las fuentes (MusicBrainz, iTunes…): mismo título,
 * artista compatible, duración a ±6 s y sin choque de versión (live/remix… solo si ambos lo dicen).
 * cand = { title, artist, durationSec }.
 */
export function sameTrack(t, cand) {
  const sameTitle = norm(cand.title) === norm(t.title);
  const na = norm(cand.artist), nt = norm(t.artist);
  const sameArtist = !!nt && !!na && (na === nt || na.includes(nt) || nt.includes(na));
  const durOK = !t.duration || !cand.durationSec || Math.abs(cand.durationSec - t.duration) <= 6;
  const versionClash = VERSION_WORDS.test(norm(cand.title)) !== VERSION_WORDS.test(norm(t.title));
  return { ok: sameTitle && sameArtist && durOK && !versionClash, sameTitle, sameArtist, durOK };
}
function score(t, rec) {
  const artist = (rec['artist-credit'] || []).map((a) => a.name + (a.joinphrase || '')).join('');
  return { ...sameTrack(t, { title: rec.title, artist, durationSec: rec.length ? rec.length / 1000 : 0 }), artist };
}

const PREF = (r) => !r ? 99 : (r.status === 'Official' ? 0 : 2) + (r['release-group']?.['primary-type'] === 'Album' ? 0 : 1) + ((r['release-group']?.['secondary-types'] || []).length ? 3 : 0);
function pickRelease(rec) {
  const rels = rec.releases || [];
  const pref = (r) => !r ? 99 : (r.status === 'Official' ? 0 : 2) + (r['release-group']?.['primary-type'] === 'Album' ? 0 : 1) + ((r['release-group']?.['secondary-types'] || []).length ? 2 : 0);
  return rels.slice().sort((a, b) => pref(a) - pref(b) || String(a.date || '9').localeCompare(String(b.date || '9')))[0];
}

// -> {status:'match'|'ambiguous'|'none', data?, candidates?}
export async function identify(t, signal, fetchImpl) {
  const q = `recording:"${escapeLucene(t.title)}"` + (t.artist ? ` AND artist:"${escapeLucene(t.artist)}"` : '');
  const res = await mbFetch(`/recording?limit=10&query=${encodeURIComponent(q)}`, signal, fetchImpl);
  const recs = (res.recordings || []).filter((r) => (r.score || 0) >= 80);
  const good = recs.map((r) => ({ r, s: score(t, r) })).filter((x) => x.s.ok);
  if (!good.length) return { status: recs.length ? 'ambiguous' : 'none', candidates: recs.slice(0, 5).map(brief) };
  // Varias grabaciones válidas: normal (mismo tema en varios discos). Elegimos el mejor lanzamiento oficial.
  // Entre grabaciones válidas, la que tenga el mejor lanzamiento (oficial, álbum de estudio, sin "Live"/compilación).
  good.forEach((x) => { x.rel = pickRelease(x.r); x.p = PREF(x.rel); });
  good.sort((a, b) => a.p - b.p);
  const { r, s, rel } = good[0];
  return {
    status: 'match',
    data: {
      recordingId: r.id, title: r.title, artist: s.artist,
      album: rel?.title || '', releaseId: rel?.id || '', releaseGroupId: rel?.['release-group']?.id || '',
      year: (rel?.date || r['first-release-date'] || '').slice(0, 4), duration: r.length ? r.length / 1000 : 0,
      fetchedAt: Date.now(), source: 'musicbrainz',
    },
  };
}
const brief = (r) => ({ id: r.id, title: r.title, artist: (r['artist-credit'] || []).map((a) => a.name).join(', '), album: r.releases?.[0]?.title || '', length: r.length });

export async function fetchCover(mb, signal, fetchImpl = fetch) {
  for (const path of [mb.releaseId && `release/${mb.releaseId}`, mb.releaseGroupId && `release-group/${mb.releaseGroupId}`].filter(Boolean)) {
    let r = null;
    try { r = await fetchImpl(`https://coverartarchive.org/${path}/front-500`, { signal }); }
    catch (e) { if (e?.name === 'AbortError') throw e; }
    const blob = await readBoundedArtworkResponse(r, { signal });
    if (blob) return { blob, source: `coverartarchive:${path}` };
  }
  return null;
}

/**
 * Fusión de una coincidencia sobre la pista. Los tags del archivo y las correcciones del usuario
 * mandan: MusicBrainz solo rellena huecos, salvo que el usuario haya pedido forzar (force).
 * Una portada elegida por el usuario (coverSource 'user') nunca se reemplaza.
 * Devuelve {needsCover} para que el llamador decida si descargar portada.
 */
/** Portada descargada de una fuente pública (no la del archivo ni la elegida por el usuario). */
export const isFetchedCover = (src) => typeof src === 'string' && (src.startsWith('coverart') || src.startsWith('itunes'));

export function mergeMatch(t, data, { force = false } = {}) {
  if (!t.orig) t.orig = { title: t.title, artist: t.artist, album: t.album, year: t.year };
  t.mb = data;
  // Lo que el usuario editó a mano (título, artista, álbum) no lo pisa ninguna fuente, ni forzando.
  if ((force && !t.userEdited) || !t.album) t.album = data.album || t.album;
  if (force || !t.year) t.year = data.year || t.year;
  if (!t.genre && data.genre) t.genre = data.genre;
  if (force && !t.userEdited) { t.title = data.title; t.artist = data.artist; }
  const needsCover = t.coverSource !== 'user' && (!t.hasCover || (force && isFetchedCover(t.coverSource)));
  return { needsCover };
}
