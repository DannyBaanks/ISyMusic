// Importación: exclusión mutua y commit con reversión. Sin DOM; dependencias inyectadas.

/** Un solo trabajo a la vez. run() devuelve null si ya hay uno en curso (no se encolan en silencio). */
export function createExclusive() {
  let busy = null;
  return {
    get busy() { return !!busy; },
    async run(fn) {
      if (busy) return null;
      busy = (async () => fn())();
      try { return await busy; } finally { busy = null; }
    },
  };
}

/**
 * Guarda una pista de forma consistente: audio -> portada -> catálogo. Si un paso falla después
 * de escribir el audio o la portada, se revierten SOLO los objetos creados por esta importación
 * (nunca los de una pista ya existente), para no dejar audio huérfano ni catálogo sin audio.
 */
export async function commitTrack({ id, file, meta, build, deps }) {
  const { saveAudio, removeAudio, putCover, delCover, putTrack } = deps;
  let storage = null, coverWritten = false;
  try {
    storage = await saveAudio(id, file);
    if (meta.cover) { await putCover(id, meta.cover); coverWritten = true; }
    const t = build(storage);
    await putTrack(t);
    return t;
  } catch (e) {
    if (coverWritten) await delCover(id).catch(() => {});
    if (storage) await removeAudio(id, storage).catch(() => {});
    throw e;
  }
}
