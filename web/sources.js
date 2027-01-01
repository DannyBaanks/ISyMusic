// Combina las fuentes de metadatos: MusicBrainz primero (identificadores abiertos y estables);
// si no hay coincidencia clara, iTunes. Las portadas: Cover Art Archive y, si falta, iTunes.
// Mismo contrato que identify(): {status, data?, candidates?, via}.
import { identify as mbIdentify, fetchCover as caaCover } from './enrich.js';
import { itunesIdentify, fetchItunesCover } from './itunes.js';
import { sanitizeRemoteArtwork } from './cover-safety.js';

const isAbort = (e) => e?.name === 'AbortError';

export function createIdentifier({ mb = mbIdentify, itunes = itunesIdentify, useItunes = () => true } = {}) {
  return async function identifyAll(t, signal) {
    let r = null, mbErr = null;
    try { r = await mb(t, signal); } catch (e) { if (isAbort(e)) throw e; mbErr = e; }
    if (r?.status === 'match') return { ...r, via: ['musicbrainz'] };
    if (!useItunes()) { if (mbErr) throw mbErr; return { ...r, via: ['musicbrainz'] }; }
    let it = null;
    try { it = await itunes(t, signal); } catch (e) { if (isAbort(e)) throw e; if (!r) throw mbErr || e; return { ...r, via: ['musicbrainz'] }; }
    const via = r ? ['musicbrainz', 'itunes'] : ['itunes'];
    if (it.status === 'match') return { ...it, via };
    const candidates = [...(r?.candidates || []), ...(it.candidates || [])].slice(0, 8);
    return { status: candidates.length ? 'ambiguous' : 'none', candidates, via };
  };
}

/** Un resultado cacheado antes de activar iTunes no impide buscar en iTunes ahora. */
export const acceptCached = (useItunes) => (hit) => hit.status === 'match' || !useItunes() || (hit.via || []).includes('itunes');

export function createCoverFetcher({
  caa = caaCover, itunesCover = fetchItunesCover, itunes = itunesIdentify,
  useItunes = () => true, sanitize = sanitizeRemoteArtwork,
} = {}) {
  return async function fetchAnyCover(data, signal) {
    const clean = async (cover) => {
      if (!cover) return null;
      const blob = await sanitize(cover.blob, signal);
      return blob ? { ...cover, blob } : null;
    };
    if (data?.source === 'itunes') return clean(await itunesCover(data, signal));
    const c = await clean(await caa(data, signal));
    if (c || !useItunes() || !data?.title) return c;
    // MusicBrainz encontró la canción pero Cover Art Archive no tiene portada: buscarla en iTunes.
    let it;
    try { it = await itunes({ title: data.title, artist: data.artist, duration: data.duration }, signal); }
    catch (e) { if (isAbort(e)) throw e; return null; }
    return it.status === 'match' ? clean(await itunesCover(it.data, signal)) : null;
  };
}
