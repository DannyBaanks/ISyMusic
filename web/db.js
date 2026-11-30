// Catálogo en IndexedDB; audio en OPFS si existe (con escritura), si no Blob en IndexedDB.
const DB = 'isymusic', VER = 1;
let dbp;
function open() {
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('tracks', { keyPath: 'id' });
      d.createObjectStore('blobs');      // audio (fallback sin OPFS)
      d.createObjectStore('covers');     // portadas incrustadas
      d.createObjectStore('playlists', { keyPath: 'id' });
      d.createObjectStore('kv');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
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
async function opfsDir() {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle('isymusic-audio', { create: true });
}
export async function audioBackend() {
  if (opfsOK !== null) return opfsOK ? 'opfs' : 'idb';
  try {
    const d = await opfsDir();
    const h = await d.getFileHandle('.probe', { create: true });
    if (!h.createWritable) throw 0;
    const w = await h.createWritable(); await w.write('x'); await w.close();
    await d.removeEntry('.probe');
    opfsOK = true;
  } catch { opfsOK = false; }
  return opfsOK ? 'opfs' : 'idb';
}
export async function saveAudio(id, file) {
  if ((await audioBackend()) === 'opfs') {
    const dir = await opfsDir();
    // Never overwrite an existing audio file, even when it is orphaned.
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
export async function deleteAudio(t) {
  try {
    if (t.storage === 'opfs') await (await opfsDir()).removeEntry(t.id);
    else await db.del('blobs', t.id);
  } catch {}
  await db.del('covers', t.id);
  await db.del('tracks', t.id);
}
/** Borra solo el audio (reversión de una importación fallida). No toca catálogo ni portada. */
export async function removeAudio(id, storage) {
  if (storage === 'opfs') await (await opfsDir()).removeEntry(id);
  else await db.del('blobs', id);
}
