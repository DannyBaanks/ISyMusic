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
