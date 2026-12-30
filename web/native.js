// Puente con la app instalada (carpeta native/). En Safari o como PWA no existe y todo sigue igual.
// La app solo atiende a la página de ISyMusic en el marco principal; aquí solo se nombran órdenes.

/** La app contesta «CÓDIGO|mensaje» cuando algo falla. */
export class NativeError extends Error {
  constructor(text) {
    const [, code, message] = /^([A-Z]+)\|([\s\S]*)$/.exec(String(text || '')) || [null, 'FAILED', String(text || 'La app no respondió')];
    super(message); this.name = 'NativeError'; this.code = code;
  }
}

export function createNative(scope = globalThis) {
  const handler = scope.webkit?.messageHandlers?.isymusic;
  if (!handler) return null;
  const listeners = new Map();
  // La app espera la promesa: mientras no termine, mantiene despierta a la página en segundo plano.
  scope.__isyNative = async (event) => {
    for (const fn of listeners.get(event?.type) || []) {
      try { await fn(event); } catch (e) { console.warn('[ISyMusic] app', event?.type, e); }
    }
    return true;
  };
  return {
    async call(m, a = {}) {
      try { return await handler.postMessage({ m, a }); }
      catch (e) { throw new NativeError(e?.message ?? e); }
    },
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      return () => listeners.get(type).delete(fn);
    },
  };
}

// La selección pertenece a una sola página. Libera la copia temporal incluso sin espacio.
export async function withMusicSelection(native, consume) {
  const { session, tracks } = await native.call('music.pick');
  if (!tracks.length) return;
  try {
    return await consume(tracks.map(({ title, id }, index) => ({
      name: (title || 'Pista ' + (index + 1)).replace(/[/\\\0]/g, '_') + '.m4a',
      title, id, session, index,
    })));
  } finally {
    await native.call('music.close', { session });
  }
}

const decode = (text) => Uint8Array.from(atob(text), c => c.charCodeAt(0));

// Una pista por vez. No se conserva la biblioteca completa en la memoria de WebKit.
export async function readMusicItem(native, item) {
  const { session, index } = item;
  const { size, cover, ...tags } = await native.call('music.export', { session, index });
  if (!Number.isSafeInteger(size) || size < 1 || size > 128 * 1024 * 1024) throw new Error('Tamaño inválido. Usa Archivos.');
  const parts = [];
  for (let offset = 0; offset < size;) {
    const bytes = decode(await native.call('music.read', { session }));
    if (!bytes.length || offset + bytes.length > size) throw new Error('Copia incompleta. Intenta de nuevo.');
    parts.push(bytes);
    offset += bytes.length;
  }
  const meta = {};
  if (item.title) meta.title = item.title;
  for (const key of ['artist', 'album', 'albumArtist', 'genre', 'duration', 'trackNo', 'discNo']) {
    if (tags[key]) meta[key] = tags[key];
  }
  if (cover) meta.cover = new Blob([decode(cover)], { type: 'image/jpeg' });
  return { file: new File(parts, item.name, { type: 'audio/mp4' }), meta };
}
