// Quitar una copia duplicada sin perder lo que el usuario construyó sobre ella.
// Puro: recibe el estado y devuelve qué cambia; app.js persiste y borra el audio.

/** Copia que se conserva: la de mayor tamaño (mejor calidad probable) entre las demás del grupo. */
export function pickKeeper(group, dropId) {
  const rest = group.filter((t) => t.id !== dropId);
  return rest.slice().sort((a, b) => (b.size || 0) - (a.size || 0))[0] || null;
}

/**
 * Pasa las referencias de `drop` a `keep`: playlists (sin duplicar, misma posición), favorito,
 * reproducciones, historial y cola. No muta la entrada.
 * Devuelve { playlists: [playlists modificadas], queue, qi, history, keepPatch }.
 */
export function transferRefs({ drop, keep, playlists, queue, qi, history }) {
  const swap = (ids) => { const out = []; for (const id of ids) { const v = id === drop.id ? keep.id : id; if (v === keep.id && out.includes(v)) continue; out.push(v); } return out; };
  const changed = playlists.filter((p) => p.trackIds.includes(drop.id)).map((p) => ({ ...p, trackIds: swap(p.trackIds) }));
  // Cola: drop → keep; si keep queda dos veces, se conserva la que suena (o la primera).
  const mapped = queue.map((id) => (id === drop.id ? keep.id : id));
  const keepAt = qi >= 0 && mapped[qi] === keep.id ? qi : mapped.indexOf(keep.id);
  const q = []; let nqi = qi < 0 ? qi : -1;
  mapped.forEach((id, i) => { if (id === keep.id && i !== keepAt) return; if (i === qi) nqi = q.length; q.push(id); });
  const hist = []; for (const id of history) { const v = id === drop.id ? keep.id : id; if (hist[hist.length - 1] !== v) hist.push(v); }
  const keepPatch = { fav: !!(keep.fav || drop.fav), plays: (keep.plays || 0) + (drop.plays || 0) };
  return { playlists: changed, queue: q, qi: nqi, history: hist, keepPatch };
}
