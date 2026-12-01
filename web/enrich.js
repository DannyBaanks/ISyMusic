// Enriquecimiento: MusicBrainz (grabación/lanzamiento) + Cover Art Archive (portada).
// Solo se envían título, artista y duración. Nunca audio. 1 petición/seg a MusicBrainz.
// Asignación automática solo con evidencia fuerte; lo dudoso queda "pendiente de revisión".

const MB = 'https://musicbrainz.org/ws/2';
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const VERSION_WORDS = /\b(live|remix|remaster(ed)?|acoustic|demo|edit|version|instrumental|mix|en vivo|directo)\b/;

let last = 0;
/** Espera cancelable: un abort durante la espera corta en el acto (no tras el siguiente fetch). */
export function sleep(ms, signal) {
  return new Promise((res, rej) => {
    if (signal?.aborted) return rej(new DOMException('Aborted', 'AbortError'));
    const t = setTimeout(() => { signal?.removeEventListener('abort', on); res(); }, ms);
    const on = () => { clearTimeout(t); rej(new DOMException('Aborted', 'AbortError')); };
    signal?.addEventListener('abort', on, { once: true });
  });
}
export async function mbFetch(path, signal, fetchImpl = fetch) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const wait = Math.max(0, last + 1100 - Date.now());
    if (wait) await sleep(wait, signal);
    last = Date.now();
    const r = await fetchImpl(`${MB}${path}${path.includes('?') ? '&' : '?'}fmt=json`, { signal, headers: { Accept: 'application/json' } });
    if (r.status === 503 || r.status === 429) {
      const ra = +(r.headers?.get?.('Retry-After') || 0);
      last = Date.now() + Math.max(ra * 1000, 3000 * 2 ** attempt); continue;
    }
    if (!r.ok) throw new Error(`MusicBrainz HTTP ${r.status}`);
    return r.json();
  }
  throw new Error('MusicBrainz: límite de peticiones, reintenta más tarde');
}

function score(t, rec) {
  const artist = (rec['artist-credit'] || []).map((a) => a.name + (a.joinphrase || '')).join('');
  const sameTitle = norm(rec.title) === norm(t.title);
  const sameArtist = !!t.artist && (norm(artist) === norm(t.artist) || norm(artist).includes(norm(t.artist)) || norm(t.artist).includes(norm(artist)));
  const durOK = !t.duration || !rec.length || Math.abs(rec.length / 1000 - t.duration) <= 6;
  // Una versión (live/remix…) solo cuadra si ambos títulos la mencionan.
  const versionClash = VERSION_WORDS.test(norm(rec.title)) !== VERSION_WORDS.test(norm(t.title));
  return { ok: sameTitle && sameArtist && durOK && !versionClash, sameTitle, sameArtist, durOK, artist };
}

const PREF = (r) => !r ? 99 : (r.status === 'Official' ? 0 : 2) + (r['release-group']?.['primary-type'] === 'Album' ? 0 : 1) + ((r['release-group']?.['secondary-types'] || []).length ? 3 : 0);
function pickRelease(rec) {
  const rels = rec.releases || [];
  const pref = (r) => !r ? 99 : (r.status === 'Official' ? 0 : 2) + (r['release-group']?.['primary-type'] === 'Album' ? 0 : 1) + ((r['release-group']?.['secondary-types'] || []).length ? 2 : 0);
  return rels.slice().sort((a, b) => pref(a) - pref(b) || String(a.date || '9').localeCompare(String(b.date || '9')))[0];
}

// -> {status:'match'|'ambiguous'|'none', data?, candidates?}
export async function identify(t, signal, fetchImpl) {
  const q = `recording:"${t.title.replace(/"/g, '')}"` + (t.artist ? ` AND artist:"${t.artist.replace(/"/g, '')}"` : '');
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

export async function fetchCover(mb, signal) {
  for (const path of [mb.releaseId && `release/${mb.releaseId}`, mb.releaseGroupId && `release-group/${mb.releaseGroupId}`].filter(Boolean)) {
    const r = await fetch(`https://coverartarchive.org/${path}/front-500`, { signal }).catch(() => null);
    if (r && r.ok) { const b = await r.blob(); if (b.size > 1000 && b.type.startsWith('image/')) return { blob: b, source: `coverartarchive:${path}` }; }
  }
  return null;
}

/**
 * Fusión de una coincidencia sobre la pista. Los tags del archivo y las correcciones del usuario
 * mandan: MusicBrainz solo rellena huecos, salvo que el usuario haya pedido forzar (force).
 * Una portada elegida por el usuario (coverSource 'user') nunca se reemplaza.
 * Devuelve {needsCover} para que el llamador decida si descargar portada.
 */
export function mergeMatch(t, data, { force = false } = {}) {
  if (!t.orig) t.orig = { title: t.title, artist: t.artist, album: t.album, year: t.year };
  t.mb = data;
  if (force || !t.album) t.album = data.album;
  if (force || !t.year) t.year = data.year;
  if (force && !t.userEdited) { t.title = data.title; t.artist = data.artist; }
  const needsCover = t.coverSource !== 'user' && (!t.hasCover || (force && !!t.coverSource?.startsWith('coverart')));
  return { needsCover };
}
