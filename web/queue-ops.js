// Operaciones puras sobre la cola (sin DOM ni almacenamiento): las usan los menús ··· y de toque largo.

/**
 * Inserta ids en la cola. where: 'next' (justo después de la que suena) | 'last' (al final).
 * Si un id ya estaba en la cola (y no es la que suena) se mueve, no se duplica.
 * Devuelve { queue, qi } nuevos; no muta la entrada.
 */
export function queueInsert(queue, qi, ids, where) {
  const curId = qi >= 0 ? queue[qi] : undefined;
  const add = [...new Set(ids)].filter((id) => id !== curId);
  if (!add.length) return { queue: queue.slice(), qi };
  const drop = new Set(add);
  const q = queue.filter((id, i) => i === qi || !drop.has(id));
  const nqi = curId === undefined ? -1 : q.indexOf(curId);
  if (where === 'next') q.splice(nqi + 1, 0, ...add); else q.push(...add);
  return { queue: q, qi: nqi };
}

/** Mezcla insesgada Fisher-Yates (devuelve copia nueva). */
export function fisherYates(arr, rand = Math.random) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = out[i]; out[i] = out[j]; out[j] = tmp;
  }
  return out;
}

/**
 * Activa o desactiva aleatorio preservando la pista actual y cualquier pista añadida manualmente.
 * Devuelve { queue, qi, origQueue, shuffle }.
 */
export function queueShuffleToggle({ queue = [], qi = -1, origQueue = null, shuffle = false }, rand = Math.random) {
  const curId = qi >= 0 && qi < queue.length ? queue[qi] : undefined;
  const nextShuffle = !shuffle;
  if (nextShuffle) {
    if (!queue.length) return { queue: [], qi: -1, origQueue: [], shuffle: true };
    const rest = queue.filter((_, i) => i !== qi);
    const mixed = fisherYates(rest, rand);
    return {
      queue: curId !== undefined ? [curId, ...mixed] : mixed,
      qi: curId !== undefined ? 0 : -1,
      origQueue: queue.slice(),
      shuffle: true,
    };
  }
  const activeSet = new Set(queue);
  const base = (Array.isArray(origQueue) && origQueue.length ? origQueue : queue).filter((id) => activeSet.has(id));
  const inBase = new Set(base);
  const extras = queue.filter((id) => !inBase.has(id));
  const restored = [...base, ...extras];
  const nqi = curId !== undefined ? restored.indexOf(curId) : -1;
  return {
    queue: restored,
    qi: nqi >= 0 ? nqi : (restored.length ? 0 : -1),
    origQueue: restored.slice(),
    shuffle: false,
  };
}

/**
 * Elimina un id de pista de forma coherente en cola, índice actual, origQueue, historial,
 * playlists y estado de enriquecimiento. Nunca muta los arreglos de entrada.
 */
export function queueRemoveTrack({ queue = [], qi = -1, origQueue = [], history = [], playlists = [], enrich = null }, id) {
  const wasCurrent = qi >= 0 && qi < queue.length && queue[qi] === id;
  let removedBefore = 0;
  const nextQueue = [];
  for (let i = 0; i < queue.length; i++) {
    if (queue[i] === id) {
      if (i < qi) removedBefore++;
    } else {
      nextQueue.push(queue[i]);
    }
  }
  let nextQi = qi < 0 ? -1 : qi - removedBefore;
  if (!nextQueue.length) nextQi = -1;
  else if (nextQi >= nextQueue.length) nextQi = nextQueue.length - 1;
  else if (nextQi < 0 && qi >= 0) nextQi = 0;

  const nextOrig = Array.isArray(origQueue) ? origQueue.filter((x) => x !== id) : [];
  const nextHistory = history.filter((x) => x !== id);
  const changedPlaylists = [];
  const nextPlaylists = playlists.map((p) => {
    if (!p.trackIds.includes(id)) return p;
    changedPlaylists.push(p.id);
    return { ...p, trackIds: p.trackIds.filter((x) => x !== id) };
  });
  let nextEnrich = enrich;
  if (enrich) {
    nextEnrich = {
      ...enrich,
      queue: (enrich.queue || []).filter((x) => x !== id),
      review: (enrich.review || []).filter((r) => r.id !== id),
    };
  }
  return {
    queue: nextQueue,
    qi: nextQi,
    origQueue: nextOrig,
    history: nextHistory,
    playlists: nextPlaylists,
    changedPlaylists,
    enrich: nextEnrich,
    wasCurrent,
  };
}
