// Caché persistente de consultas a MusicBrainz (resultado de identify()).
// Local-first: evita repetir peticiones entre sesiones y respeta el límite del servicio.
// Almacenamiento inyectable ({get,set,del}) para poder probarlo sin IndexedDB.

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Clave estable: título y artista normalizados + duración en cubetas de 5 s. */
export function mbKey({ title, artist, duration } = {}) {
  return `mb1|${norm(title)}|${norm(artist)}|${duration ? Math.round(duration / 5) : 0}`;
}

export const TTL = { match: 90 * 864e5, ambiguous: 14 * 864e5, none: 7 * 864e5 };

export function createMbCache({ store, max = 1500, now = () => Date.now(), indexKey = 'mbcache-index' }) {
  let index = null; // { key: lastUsedAt }
  async function idx() { return index ||= ((await store.get(indexKey)) || {}); }
  let saveT = null;
  const saveIndex = () => { clearTimeout(saveT); saveT = setTimeout(() => store.set(indexKey, index), 300); };
  async function flush() { clearTimeout(saveT); if (index) await store.set(indexKey, index); }

  async function get(track) {
    const k = mbKey(track), i = await idx();
    if (!(k in i)) return null;
    const e = await store.get(k);
    if (!e || now() - e.at > (TTL[e.value?.status] ?? TTL.none)) { await store.del(k); delete i[k]; saveIndex(); return null; }
    i[k] = now(); saveIndex();
    return e.value;
  }
  async function set(track, value) {
    if (!value || !['match', 'ambiguous', 'none'].includes(value.status)) return; // errores no se cachean
    const k = mbKey(track), i = await idx();
    await store.set(k, { at: now(), value });
    i[k] = now();
    const keys = Object.keys(i);
    if (keys.length > max) {
      keys.sort((a, b) => i[a] - i[b]);
      for (const old of keys.slice(0, keys.length - max)) { delete i[old]; await store.del(old); }
    }
    saveIndex();
  }
  async function size() { return Object.keys(await idx()).length; }
  async function clear() { const i = await idx(); for (const k of Object.keys(i)) await store.del(k); index = {}; await flush(); }
  return { get, set, size, clear, flush };
}

/** identify() con caché delante. Solo consulta la red cuando falta o caducó. */
export function cachedIdentify(identify, cache, accept = () => true) {
  return async (t, signal) => {
    const hit = await cache.get(t);
    if (hit && accept(hit)) return { ...hit, cached: true };
    const r = await identify(t, signal);
    await cache.set(t, r);
    return r;
  };
}
