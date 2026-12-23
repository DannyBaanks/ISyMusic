// Importación: exclusión mutua y commit con reversión. Sin DOM; dependencias inyectadas.

// La cuota es orientativa. Si WebKit no la expone, la escritura real decide
// y commitTrack mantiene la reversión ante errores de almacenamiento.
export async function hasSpace(storage, size) {
  let est;
  try { est = await storage?.estimate?.(); } catch { return true; }
  if (!est?.quota || !Number.isFinite(est.usage)) return true;
  return est.usage + size * 1.1 <= est.quota;
}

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
  const { saveAudio, removeAudio, putCover, delCover, putTrack, canReclaimOrphan } = deps;
  let storage = null, coverWritten = false;
  try {
    try {
      storage = await saveAudio(id, file);
    } catch (e) {
      const exists = e?.name === 'ConstraintError' || /already exists/i.test(e?.message || '');
      if (!exists || typeof canReclaimOrphan !== 'function' || !(await canReclaimOrphan(id))) throw e;
      // Audio huérfano verificado (no está en tracks ni en transacción pendiente): limpiar y reintentar una vez.
      for (const st of ['opfs', 'idb']) await removeAudio(id, st).catch(() => {});
      storage = await saveAudio(id, file);
    }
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

/**
 * El archivo ya está en el catálogo. Si su audio falta o quedó cortado en el almacenamiento, lo
 * guarda de nuevo sin tocar favoritos, playlists ni reproducciones. Devuelve el almacenamiento usado,
 * o null si el audio estaba bien (o la canción se conoce solo por un SHA anterior).
 */
export async function repairAudio(track, file, { loadAudio, removeAudio, saveAudio, room = async () => true }) {
  if (!track) return null;
  let kept = null;
  try { kept = await loadAudio(track); } catch (e) { if (e?.name !== 'NotFoundError') throw e; }
  if (kept && kept.size === file.size) return null;
  if (!await room()) throw new Error('Almacenamiento insuficiente');
  for (const st of ['opfs', 'idb']) await removeAudio(track.id, st).catch(() => {});
  return saveAudio(track.id, file);
}
