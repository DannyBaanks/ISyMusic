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

/** Mueve la canción de `from` a `to` dentro de lo que falta por sonar. La que suena y las anteriores no se tocan. */
export function queueMove(queue, qi, from, to) {
  const min = qi + 1, max = queue.length - 1;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < min || from > max) return queue.slice();
  const out = queue.slice(), [id] = out.splice(from, 1);
  out.splice(Math.max(min, Math.min(max, to)), 0, id);
  return out;
}

/** Quita de la cola la posición `at` (solo lo que falta por sonar). También sale del orden sin aleatorio, para que no vuelva. */
export function queueDrop({ queue, qi, origQueue }, at) {
  const orig = Array.isArray(origQueue) ? origQueue.slice() : [];
  if (!Number.isInteger(at) || at <= qi || at >= queue.length) return { queue: queue.slice(), origQueue: orig };
  const i = orig.lastIndexOf(queue[at]);
  if (i >= 0) orig.splice(i, 1);
  return { queue: queue.filter((_, k) => k !== at), origQueue: orig };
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

/**
 * Reconstruye la cola guardada al abrir la app. `exists(id)` dice si la pista sigue en la biblioteca.
 * - La pista actual se localiza por su id (`trackId`), no por el índice: si faltan pistas anteriores
 *   el índice guardado apuntaría a otra canción.
 * - `origQueue` (orden sin aleatorio) se restaura si se guardó; estados antiguos sin él usan la cola.
 * Devuelve { queue, qi, origQueue, shuffle, repeat, history }.
 */
export function restoreQueueState(st, exists) {
  const keep = (arr) => (Array.isArray(arr) ? arr.filter((id) => typeof id === 'string' && exists(id)) : []);
  const rawQueue = Array.isArray(st?.queue) ? st.queue : [];
  const queue = keep(rawQueue);
  let qi = -1;
  if (queue.length) {
    const rawQi = Number.isInteger(st.qi) ? st.qi : -1;
    const wanted = typeof st.trackId === 'string' ? st.trackId : rawQueue[rawQi];
    if (wanted && exists(wanted)) {
      // Si la pista aparece varias veces, la ocurrencia que corresponde al índice guardado.
      const before = rawQueue.slice(0, Math.max(0, rawQi)).filter((id) => exists(id)).length;
      const occ = queue.reduce((a, id, i) => (id === wanted ? [...a, i] : a), []);
      qi = occ.find((i) => i >= before) ?? occ[0] ?? -1;
    }
    if (qi < 0 && rawQi >= 0) qi = Math.min(rawQueue.slice(0, rawQi).filter((id) => exists(id)).length, queue.length - 1);
  }
  const shuffle = !!st?.shuffle;
  const savedOrig = keep(st?.origQueue);
  let origQueue = queue.slice();
  if (shuffle && savedOrig.length) {
    const inOrig = new Set(savedOrig), inQueue = new Set(queue);
    origQueue = [...savedOrig.filter((id) => inQueue.has(id)), ...queue.filter((id) => !inOrig.has(id))];
  }
  return {
    queue, qi, origQueue, shuffle,
    repeat: ['off', 'all', 'one'].includes(st?.repeat) ? st.repeat : 'off',
    history: keep(st?.history),
  };
}
