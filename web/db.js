// Catálogo en IndexedDB; audio en OPFS si existe (con escritura), si no Blob en IndexedDB.
const DB = 'isymusic', VER = 1;
let dbp = null;
let onBlockedHandler = null;
export function setDbBlockedHandler(fn) { onBlockedHandler = typeof fn === 'function' ? fn : null; }

function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('tracks')) d.createObjectStore('tracks', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs');      // audio (fallback sin OPFS)
      if (!d.objectStoreNames.contains('covers')) d.createObjectStore('covers');     // portadas incrustadas
      if (!d.objectStoreNames.contains('playlists')) d.createObjectStore('playlists', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
    };
    r.onblocked = () => {
      onBlockedHandler?.('Otra pestaña está bloqueando la actualización de la base de datos.');
    };
    r.onsuccess = () => {
      const d = r.result;
      d.onversionchange = () => { d.close(); dbp = null; };
      d.onclose = () => { dbp = null; };
      res(d);
    };
    r.onerror = () => {
      dbp = null;
      rej(r.error);
    };
  });
  return dbp;
}
function req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
async function store(name, mode = 'readonly') { return (await open()).transaction(name, mode).objectStore(name); }

// A request's success is not a commit: the transaction may still abort afterwards.
export function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new DOMException('Transaction aborted', 'AbortError'));
    tx.onerror = () => {}; // onabort delivers the final error
  });
}
async function write(name, operation) {
  const tx = (await open()).transaction(name, 'readwrite');
  const done = transactionDone(tx);
  try { operation(tx.objectStore(name)); } catch (e) { tx.abort(); await done.catch(() => {}); throw e; }
  await done;
}

export const db = {
  // All selected rows, cover backups and replay marker share a single IDB transaction.
  commitCatalogEdit: async (id, prepared, allowed) => {
    const tx = (await open()).transaction(['tracks', 'covers', 'kv'], 'readwrite');
    const done = transactionDone(tx), tracks = tx.objectStore('tracks'), kv = tx.objectStore('kv');
    const covers = tx.objectStore('covers'), key = 'catalogEdit|' + id;
    const marker = kv.get(key), backups = [], updated = [];
    marker.onsuccess = () => {
      if (marker.result) return;
      for (const item of prepared) {
        const r = tracks.get(item.id);
        r.onsuccess = () => {
          try {
            if (!r.result || !allowed()) throw Error('conflict');
            backups.push(item.change(r.result));
            tracks.put(r.result);
            if (item.cover === null) covers.delete(item.id);
            else if (item.cover) covers.put(item.cover, item.id);
            updated.push(r.result);
            if (updated.length === prepared.length) kv.add(backups, key);
          } catch { tx.abort(); }
        };
      }
    };
    await done;
    return updated;
  },
  pendingPlays: async () => req((await store('kv')).getAll(IDBKeyRange.bound('musicPlay|', 'musicPlay|\uffff'), 100)),
  ackPlays: ids => ids.length ? write('kv', o => ids.forEach(id => o.delete('musicPlay|' + id))) : Promise.resolve(),
  dropMusicSync: () => write('kv', o => {
    o.delete('musicSync.v1');
    o.delete(IDBKeyRange.bound('musicPlay|', 'musicPlay|\uffff'));
  }),
  all: async (s) => req((await store(s)).getAll()),
  get: async (s, k) => req((await store(s)).get(k)),
  put: (s, v, k) => write(s, (o) => o.put(v, k)),
  add: (s, v, k) => write(s, (o) => o.add(v, k)),
  del: (s, k) => write(s, (o) => o.delete(k)),
  // Atomic existence check + update. Callback must be synchronous.
  changeTrack: async (id, change, cover) => {
    const tx = (await open()).transaction(['tracks', 'covers'], 'readwrite');
    const done = transactionDone(tx); let result = null, failure;
    const tracks = tx.objectStore('tracks'), r = tracks.get(id);
    r.onsuccess = () => {
      if (!r.result) return;
      try {
        result = change(r.result);
        if (result) { tracks.put(result); const blob = typeof cover === 'function' ? cover() : cover; if (blob) tx.objectStore('covers').put(blob, id); }
      } catch (e) { failure = e; tx.abort(); }
    };
    try { await done; } catch (e) { throw failure || e; }
    return result;
  },
  replaceTrack: (t) => db.changeTrack(t.id, () => t),
};

// ---------- audio ----------
let opfsOK = null;
let opfsProbe = null;
async function opfsDir() {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle('isymusic-audio', { create: true });
}
export async function audioBackend() {
  if (opfsOK !== null) return opfsOK ? 'opfs' : 'idb';
  if (opfsProbe) return opfsProbe;
  opfsProbe = (async () => {
    try {
      if (!navigator.storage?.getDirectory) { opfsOK = false; return 'idb'; }
      const d = await opfsDir();
      const h = await d.getFileHandle('.probe', { create: true });
      if (!h.createWritable) { await d.removeEntry('.probe').catch(() => {}); opfsOK = false; return 'idb'; }
      const w = await h.createWritable(); await w.write('x'); await w.close();
      await d.removeEntry('.probe').catch(() => {});
      opfsOK = true;
      return 'opfs';
    } catch (e) {
      // Errores transitorios (bloqueo/cuota) no degradan permanentemente a IDB.
      const transient = e && (e.name === 'NoModificationAllowedError' || e.name === 'QuotaExceededError' || e.name === 'AbortError');
      if (!transient) opfsOK = false;
      return 'idb';
    } finally {
      opfsProbe = null;
    }
  })();
  return opfsProbe;
}
export async function saveAudio(id, file) {
  if ((await audioBackend()) === 'opfs') {
    const dir = await opfsDir();
    // Never overwrite an existing audio file unless reclaimed explicitly by caller.
    try { await dir.getFileHandle(id); throw new Error('Audio already exists'); }
    catch (e) { if (e.name !== 'NotFoundError') throw e; }
    let w, created = false;
    try {
      const h = await dir.getFileHandle(id, { create: true }); created = true;
      w = await h.createWritable();
      await w.write(file); await w.close();
    } catch (e) {
      if (w) await w.abort().catch(() => {});
      if (created) await dir.removeEntry(id).catch(() => {});
      throw e;
    }
    return 'opfs';
  }
  await db.add('blobs', file, id);
  return 'idb';
}
export async function loadAudio(t) {
  if (t.storage === 'opfs') return (await (await opfsDir()).getFileHandle(t.id)).getFile();
  return db.get('blobs', t.id);
}
/**
 * Eliminación recuperable: primero borra tracks+covers en una única transacción IDB (evita
 * registros fantasma sin audio), luego borra el audio. Si el borrado del audio falla por un
 * error distinto de NotFoundError, lo reporta en `audioError` (y encola en audioGC) sin silenciarlo.
 */
export async function deleteAudio(t) {
  const tx = (await open()).transaction(['tracks', 'covers'], 'readwrite');
  const done = transactionDone(tx);
  tx.objectStore('tracks').delete(t.id);
  tx.objectStore('covers').delete(t.id);
  await done;
  try {
    if (t.storage === 'opfs') await (await opfsDir()).removeEntry(t.id);
    else await db.del('blobs', t.id);
    return { ok: true, audioError: null };
  } catch (e) {
    if (e?.name === 'NotFoundError') return { ok: true, audioError: null };
    return { ok: false, audioError: e };
  }
}
/** Borra solo el audio (reversión de una importación fallida o limpieza de huérfano). */
export async function removeAudio(id, storage) {
  if (storage === 'opfs') {
    try { await (await opfsDir()).removeEntry(id); } catch (e) { if (e?.name !== 'NotFoundError') throw e; }
  } else {
    await db.del('blobs', id);
  }
}
/** Limpia exclusivamente la biblioteca de ISyMusic (incluyendo huérfanos OPFS/blobs y datos derivados de ella), preservando credenciales/ajustes (discovery, eq) en kv. */
export async function wipeLibraryData() {
  const tx = (await open()).transaction(['tracks', 'blobs', 'covers', 'playlists', 'kv'], 'readwrite');
  const done = transactionDone(tx);
  tx.objectStore('tracks').clear();
  tx.objectStore('blobs').clear();
  tx.objectStore('covers').clear();
  tx.objectStore('playlists').clear();
  const kv = tx.objectStore('kv');
  kv.delete('state');
  kv.delete(IDBKeyRange.bound('catalogEdit|', 'catalogEdit|\uffff'));
  kv.delete(IDBKeyRange.bound('musicPlay|', 'musicPlay|\uffff'));
  kv.delete('audioGC');
  kv.delete('rehash');
  // Restos que nombran canciones de la biblioteca borrada: progreso de enriquecimiento,
  // historial de errores (títulos, archivos) y caché de MusicBrainz (claves mb1|título|artista).
  kv.delete('enrich');
  kv.delete('youtubeLibrary.v1'); // referencias de YouTube guardadas (solo en línea)
  kv.delete('errlog');
  kv.delete('mbcache-index');
  kv.delete(IDBKeyRange.bound('mb1|', 'mb1|\uffff'));
  kv.delete(IDBKeyRange.bound('wave|', 'wave|\uffff')); // formas de onda por canción
  kv.delete(IDBKeyRange.bound('pulse', 'pulse\uffff')); // pulso por canción (pulse1|<id>, versiones futuras)
  await done;
  if (navigator.storage?.getDirectory) {
    try {
      const dir = await opfsDir();
      if (dir.keys) {
        const names = [];
        for await (const name of dir.keys()) names.push(name);
        for (const name of names) await dir.removeEntry(name).catch(() => {});
      }
    } catch { /* OPFS no disponible */ }
  }
}
