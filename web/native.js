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
