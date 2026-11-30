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

export const db = {
  all: async (s) => req((await store(s)).getAll()),
  get: async (s, k) => req((await store(s)).get(k)),
  put: async (s, v, k) => req((await store(s, 'readwrite')).put(v, k)),
  del: async (s, k) => req((await store(s, 'readwrite')).delete(k)),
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
    const h = await (await opfsDir()).getFileHandle(id, { create: true });
    const w = await h.createWritable();
    await w.write(file); await w.close();
    return 'opfs';
  }
  await db.put('blobs', file, id);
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
