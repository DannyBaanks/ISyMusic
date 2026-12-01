// Escritura de etiquetas dentro del archivo de audio (sin DOM, testeable en Node).
// Solo toca la zona de metadatos: los bytes de audio se copian tal cual (Blob.slice), nunca se
// recodifica. Formatos: ID3v2.3/2.4 (MP3) y MP4/M4A (ilst de iTunes). Cualquier estructura que
// no se entienda con certeza devuelve {skip: motivo} y el llamador conserva la edición solo en
// la biblioteca. Nunca se escribe "a medias": el resultado es un Blob nuevo o nada.

const enc = new TextEncoder();
const latin1 = (u8) => String.fromCharCode(...u8);
const u32 = (u8, o) => ((u8[o] << 24) | (u8[o + 1] << 16) | (u8[o + 2] << 8) | u8[o + 3]) >>> 0;
const w32 = (u8, o, v) => { u8[o] = (v >>> 24) & 255; u8[o + 1] = (v >>> 16) & 255; u8[o + 2] = (v >>> 8) & 255; u8[o + 3] = v & 255; };
const MAX_SYNCSAFE = 0x0fffffff; // 28 bits (268,435,455)
const MAX_ID3_FRAMES = 4096;
/** Lee un entero syncsafe ID3v2 de 28 bits; devuelve -1 si falta algún byte o algún bit 7 está en 1. */
export function readSyncsafe(u8, o) {
  if (!u8 || o < 0 || o + 4 > u8.length) return -1;
  const b0 = u8[o], b1 = u8[o + 1], b2 = u8[o + 2], b3 = u8[o + 3];
  if ((b0 | b1 | b2 | b3) & 0x80) return -1;
  return ((b0 << 21) | (b1 << 14) | (b2 << 7) | b3) >>> 0;
}
const wSync = (u8, o, v) => { u8[o] = (v >>> 21) & 127; u8[o + 1] = (v >>> 14) & 127; u8[o + 2] = (v >>> 7) & 127; u8[o + 3] = v & 127; };
const fourcc = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0)); // \xa9nam: 4 bytes latin-1, no UTF-8
const cat = (parts) => { const n = parts.reduce((a, p) => a + p.length, 0); const o = new Uint8Array(n); let i = 0; for (const p of parts) { o.set(p, i); i += p.length; } return o; };
async function bytes(file, a, b) { return new Uint8Array(await file.slice(a, b).arrayBuffer()); }

/** Campos editables -> claves de cada formato. Solo se escriben los presentes (string). */
const FIELDS = ['title', 'artist', 'album', 'albumArtist'];
const ID3_ID = { title: 'TIT2', artist: 'TPE1', album: 'TALB', albumArtist: 'TPE2' };
const MP4_ID = { title: '\xa9nam', artist: '\xa9ART', album: '\xa9alb', albumArtist: 'aART' };
const pick = (tags) => FIELDS.filter((k) => typeof tags[k] === 'string');

// ---------------- ID3v2 ----------------
function textFrame(ver, id, value) {
  // v2.4: UTF-8 (enc 3). v2.3: UTF-16 con BOM (enc 1), lo más compatible con lectores antiguos.
  let body;
  if (ver === 4) body = cat([Uint8Array.of(3), enc.encode(value)]);
  else {
    const u = new Uint8Array(2 + value.length * 2); u[0] = 0xff; u[1] = 0xfe;
    for (let i = 0; i < value.length; i++) { const c = value.charCodeAt(i); u[2 + i * 2] = c & 255; u[3 + i * 2] = c >> 8; }
    body = cat([Uint8Array.of(1), u]);
  }
  const h = new Uint8Array(10); h.set(fourcc(id), 0);
  ver === 4 ? wSync(h, 4, body.length) : w32(h, 4, body.length);
  return cat([h, body]);
}

/** Actualiza ID3v1 (si existe) para que no contradiga al v2. Latin-1, 30 bytes por campo. */
function patchID3v1(tail, tags) {
  const t = tail.slice();
  const put = (off, s) => { for (let i = 0; i < 30; i++) { const c = i < s.length ? s.charCodeAt(i) : 0; t[off + i] = c > 255 ? 63 : c; } };
  if (typeof tags.title === 'string') put(3, tags.title);
  if (typeof tags.artist === 'string') put(33, tags.artist);
  if (typeof tags.album === 'string') put(63, tags.album);
  return t;
}

export async function writeID3(file, tags, { canCreate = true } = {}) {
  const head = await bytes(file, 0, Math.min(10, file.size));
  const has = head.length >= 3 && latin1(head.subarray(0, 3)) === 'ID3';
  let ver = 3, frames = [], oldEnd = 0, oldBodySize = 0;
  if (has) {
    if (head.length < 10) return { skip: 'Cabecera ID3 truncada' };
    ver = head[3];
    const flags = head[5];
    if (ver !== 3 && ver !== 4) return { skip: `ID3v2.${ver} no soportado para escritura` };
    if (flags & 0x80) return { skip: 'ID3 con desincronización: no se reescribe' };
    if (flags & 0x40) return { skip: 'ID3 con cabecera extendida: no se reescribe' };
    if (ver === 4 && flags & 0x10) return { skip: 'ID3v2.4 con pie: no se reescribe' };
    oldBodySize = readSyncsafe(head, 6);
    if (oldBodySize < 0) return { skip: 'Tamaño syncsafe de cabecera ID3 inválido' };
    oldEnd = 10 + oldBodySize;
    if (oldEnd > file.size) return { skip: 'Etiqueta ID3 truncada' };
    const u8 = await bytes(file, 10, oldEnd);
    const drop = new Set(pick(tags).map((k) => ID3_ID[k]));
    let o = 0, count = 0;
    while (o + 10 <= u8.length) {
      if (++count > MAX_ID3_FRAMES) return { skip: 'Demasiadas tramas ID3' };
      const id = latin1(u8.subarray(o, o + 4));
      if (!/^[A-Z0-9]{4}$/.test(id)) break; // padding
      const fs = ver === 4 ? readSyncsafe(u8, o + 4) : u32(u8, o + 4);
      if (fs < 0) return { skip: 'Tamaño syncsafe de trama ID3 inválido' };
      const next = o + 10 + fs;
      if (next <= o || next > u8.length) return { skip: 'Trama ID3 corrupta' };
      if (!drop.has(id)) frames.push(u8.slice(o, next)); // copia exacta (flags incluidos)
      o = next;
    }
  } else if (!canCreate) return { skip: 'El archivo no tiene etiqueta ID3' };
  for (const k of pick(tags)) if (tags[k]) frames.push(textFrame(ver, ID3_ID[k], tags[k]));
  const body = cat(frames);
  // Si cabe en el espacio anterior se reutiliza el relleno: el audio no se desplaza.
  const size = has && body.length <= oldBodySize ? oldBodySize : body.length + 1024;
  if (size > MAX_SYNCSAFE) return { skip: 'Etiqueta ID3 excede el límite syncsafe' };
  const tag = new Uint8Array(10 + size); tag.set(fourcc('ID3'), 0); tag[3] = ver; tag[4] = 0; tag[5] = 0; wSync(tag, 6, size); tag.set(body, 10);
  const parts = [tag];
  let audioEnd = file.size;
  if (file.size - oldEnd >= 128) {
    const tail = await bytes(file, file.size - 128, file.size);
    if (latin1(tail.subarray(0, 3)) === 'TAG') { audioEnd = file.size - 128; parts.push(file.slice(oldEnd, audioEnd), patchID3v1(tail, tags)); }
  }
  if (audioEnd === file.size) parts.push(file.slice(oldEnd));
  return { blob: new Blob(parts, { type: file.type || 'audio/mpeg' }), format: 'id3', audioOffset: { from: oldEnd, to: tag.length } };
}

// ---------------- MP4 ----------------
const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'udta', 'meta', 'edts', 'dinf']);
/** Árbol mínimo de cajas. Las no contenedoras se guardan como bytes crudos. */
function parseBoxes(u8, start, end) {
  const out = [];
  let o = start;
  while (o + 8 <= end) {
    let size = u32(u8, o), hdr = 8;
    const type = latin1(u8.subarray(o + 4, o + 8));
    if (size === 1) { if (u32(u8, o + 8)) throw new Error('caja > 4 GB'); size = u32(u8, o + 12); hdr = 16; }
    if (size === 0 || size < hdr || o + size > end) throw new Error(`caja ${JSON.stringify(type)} con tamaño inválido`);
    const box = { type };
    if (CONTAINERS.has(type)) {
      const pre = type === 'meta' ? 4 : 0; // meta es FullBox (versión+flags)
      box.prefix = u8.slice(o + hdr, o + hdr + pre);
      box.children = parseBoxes(u8, o + hdr + pre, o + size);
    } else box.body = u8.slice(o + hdr, o + size);
    out.push(box);
    o += size;
  }
  if (o !== end) throw new Error('bytes sobrantes en caja contenedora');
  return out;
}
function serialize(boxes) {
  return cat(boxes.map((b) => {
    const inner = b.children ? cat([b.prefix || new Uint8Array(0), serialize(b.children)]) : b.body;
    const h = new Uint8Array(8); w32(h, 0, inner.length + 8); h.set(fourcc(b.type), 4);
    return cat([h, inner]);
  }));
}
const find = (boxes, type) => boxes.find((b) => b.type === type);
function ensure(parent, type, make) { let b = find(parent.children, type); if (!b) { b = make(); parent.children.push(b); } return b; }

function ilstItem(type, value) {
  const payload = enc.encode(value);
  const data = new Uint8Array(16 + payload.length);
  w32(data, 0, data.length); data.set(fourcc('data'), 4); w32(data, 8, 1); /* UTF-8 */ w32(data, 12, 0); data.set(payload, 16);
  return { type, body: data };
}
const HDLR_MDIR = Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, ...enc.encode('mdirappl'), 0, 0, 0, 0, 0, 0, 0, 0, 0]);

function forEachChunkTable(boxes, fn) {
  for (const b of boxes) {
    if (b.children) forEachChunkTable(b.children, fn);
    else if (b.type === 'stco' || b.type === 'co64') fn(b);
  }
}
function shiftOffsets(boxes, threshold, delta) {
  forEachChunkTable(boxes, (b) => {
    const u8 = b.body, n = u32(u8, 4);
    const wide = b.type === 'co64';
    if (u8.length < 8 + n * (wide ? 8 : 4)) throw new Error(`${b.type} truncada`);
    for (let i = 0; i < n; i++) {
      const p = 8 + i * (wide ? 8 : 4);
      const v = wide ? u32(u8, p) * 2 ** 32 + u32(u8, p + 4) : u32(u8, p);
      if (v < threshold) continue;
      const nv = v + delta;
      if (nv < 0 || (!wide && nv > 0xffffffff)) throw new Error('desplazamiento fuera de rango');
      if (wide) { w32(u8, p, Math.floor(nv / 2 ** 32)); w32(u8, p + 4, nv >>> 0); } else w32(u8, p, nv);
    }
  });
}

/** Lista de cajas de primer nivel: [{type, off, size}]. */
async function topLevel(file) {
  const out = []; let off = 0;
  while (off + 8 <= file.size) {
    const h = await bytes(file, off, off + 16);
    let size = u32(h, 0);
    const type = latin1(h.subarray(4, 8));
    if (size === 1) size = u32(h, 8) * 2 ** 32 + u32(h, 12);
    else if (size === 0) size = file.size - off;
    if (size < 8 || off + size > file.size) return { error: `caja ${JSON.stringify(type)} inválida en ${off}` };
    out.push({ type, off, size, hdr: u32(h, 0) === 1 ? 16 : 8 });
    off += size;
  }
  return { boxes: out };
}

export async function writeMP4(file, tags) {
  const top = await topLevel(file);
  if (top.error) return { skip: `MP4 no reconocido: ${top.error}` };
  const moovs = top.boxes.filter((b) => b.type === 'moov');
  if (moovs.length !== 1) return { skip: 'MP4 sin un único moov' };
  if (top.boxes.some((b) => b.type === 'moof' || b.type === 'sidx')) return { skip: 'MP4 fragmentado: no se reescribe' };
  if (!top.boxes.some((b) => b.type === 'mdat')) return { skip: 'MP4 sin mdat' };
  const mv = moovs[0];
  const raw = await bytes(file, mv.off, mv.off + mv.size);
  let moov;
  try { moov = { type: 'moov', prefix: new Uint8Array(0), children: parseBoxes(raw, mv.hdr, raw.length) }; }
  catch (e) { return { skip: `MP4 no reconocido: ${e.message}` }; }

  const udta = ensure(moov, 'udta', () => ({ type: 'udta', prefix: new Uint8Array(0), children: [] }));
  const meta = ensure(udta, 'meta', () => ({ type: 'meta', prefix: new Uint8Array(4), children: [{ type: 'hdlr', body: HDLR_MDIR.slice() }] }));
  if (!find(meta.children, 'hdlr')) meta.children.unshift({ type: 'hdlr', body: HDLR_MDIR.slice() });
  let ilst = find(meta.children, 'ilst');
  let items = [];
  if (ilst) { try { items = parseBoxes(ilst.body, 0, ilst.body.length); } catch (e) { return { skip: `ilst no reconocido: ${e.message}` }; } }
  else { ilst = { type: 'ilst', body: new Uint8Array(0) }; meta.children.splice(1, 0, ilst); }
  const drop = new Set(pick(tags).map((k) => MP4_ID[k]));
  items = items.filter((b) => !drop.has(b.type));
  for (const k of pick(tags)) if (tags[k]) items.push(ilstItem(MP4_ID[k], tags[k]));
  ilst.body = serialize(items);

  let out = serialize([moov]);
  const delta = out.length - mv.size;
  if (delta) {
    // Los offsets absolutos de los chunks que estén después del moov se desplazan delta bytes.
    try { shiftOffsets(moov.children, mv.off + mv.size, delta); } catch (e) { return { skip: `MP4: ${e.message}` }; }
    out = serialize([moov]);
  }
  const blob = new Blob([file.slice(0, mv.off), out, file.slice(mv.off + mv.size)], { type: file.type || 'audio/mp4' });
  return { blob, format: 'mp4', delta };
}

/**
 * Punto de entrada. `container` viene de sniffContainer(). Devuelve {blob, format} o {skip}.
 * Solo campos string de `tags` se escriben; vacío = se borra la etiqueta.
 */
export async function writeTags(file, tags, container) {
  if (!pick(tags).length) return { skip: 'Nada que escribir' };
  const head = await bytes(file, 0, 3);
  try {
    if (latin1(head) === 'ID3') return await writeID3(file, tags);
    if (container === 'mp3') return await writeID3(file, tags, { canCreate: true });
    if (container === 'm4a' || container === 'mp4') return await writeMP4(file, tags);
  } catch (e) { return { skip: `Error al escribir etiquetas: ${e.message || e}` }; }
  return { skip: `Formato ${container || 'desconocido'}: solo se edita en la biblioteca` };
}

/** Aplica una edición a nivel de biblioteca (sin tocar el archivo). Conserva el original una vez. */
export function applyLibraryEdit(t, tags) {
  if (!t.orig) t.orig = { title: t.title, artist: t.artist, album: t.album, year: t.year };
  if (!('albumArtist' in t.orig)) t.orig.albumArtist = t.albumArtist;
  // El agrupado por artista usa albumArtist || artist: si seguía al artista, lo acompaña.
  if (typeof tags.artist === 'string' && typeof tags.albumArtist !== 'string' && t.albumArtist && t.albumArtist === t.artist) tags = { ...tags, albumArtist: tags.artist };
  for (const k of pick(tags)) t[k] = tags[k].trim();
  if (!t.title) t.title = t.orig.title || t.fileName || 'Sin título';
  t.userEdited = true;
  t.editedAt = Date.now();
  return t;
}

/**
 * Sustituye oldId por newId en todas las referencias (cola, historial, playlists, cola de
 * enriquecimiento). Puro e idempotente: se puede volver a ejecutar tras una interrupción.
 * Si newId ya aparece junto a oldId en una lista, no se duplica.
 */
export function remapIds({ queue = [], qi = -1, history = [], playlists = [], enrich = null }, oldId, newId) {
  const swap = (arr) => { const out = []; for (const x of arr) { const v = x === oldId ? newId : x; if (v === newId && out.includes(newId)) continue; out.push(v); } return out; };
  const q2 = queue.map((x) => (x === oldId ? newId : x)); // la cola admite repeticiones; se conserva la posición
  const changed = [];
  const pls = playlists.map((p) => { if (!p.trackIds.includes(oldId)) return p; changed.push(p.id); return { ...p, trackIds: swap(p.trackIds) }; });
  let en = enrich;
  if (enrich) en = { ...enrich, queue: swap(enrich.queue || []), review: (enrich.review || []).map((r) => (r.id === oldId ? { ...r, id: newId } : r)) };
  return { queue: q2, qi, history: swap(history), playlists: pls, changedPlaylists: changed, enrich: en };
}

/**
 * Reescritura con migración segura. Orden:
 *  0. marcador `pending` {oldId,newId} persistido ANTES de escribir nada
 *  1. nuevo audio -> portada copiada -> registro nuevo  (si algo falla: se borra SOLO lo nuevo)
 *  2. referencias remapeadas (idempotente)
 *  3. registro/portada/audio viejos borrados -> marcador eliminado
 * Si la app muere en medio, resumeRehash() al arrancar completa (si el registro nuevo existe)
 * o descarta lo nuevo (si no). El registro viejo solo se borra cuando el nuevo ya está guardado.
 */
export async function rehashTrack({ track, blob, newId, deps }) {
  const { saveAudio, removeAudio, getCover, putCover, delCover, getTrack, putTrack, delTrack, setPending, migrateRefs, dropOld } = deps;
  const oldId = track.id;
  if (newId === oldId) return { status: 'same', track };
  if (await getTrack(newId)) return { status: 'collision' };
  let storage = null, coverCopied = false, putNew = false;
  const nt = { ...track, id: newId, size: blob.size, prevIds: [...(track.prevIds || []), oldId], tagsWrittenAt: Date.now() };
  const pending = { oldId, newId, oldStorage: track.storage };
  try {
    await setPending(pending);
    storage = await saveAudio(newId, blob);
    nt.storage = storage; pending.newStorage = storage;
    if (track.hasCover) { const c = await getCover(oldId); if (c) { await putCover(newId, c); coverCopied = true; } else nt.hasCover = false; }
    await putTrack(nt); putNew = true;
  } catch (e) {
    if (putNew) await delTrack(newId).catch(() => {});
    if (coverCopied) await delCover(newId).catch(() => {});
    if (storage) await removeAudio(newId, storage).catch(() => {});
    await setPending(null).catch(() => {});
    return { status: 'error', error: e };
  }
  try {
    await migrateRefs(oldId, newId, nt);
    await dropOld({ oldId, oldStorage: track.storage });
    await setPending(null);
    return { status: 'ok', track: nt, oldId };
  } catch (e) {
    // Commit boundary ya cruzado: newId existe en tracks y `pending` sigue persistido para resumeRehash().
    if (e && typeof e === 'object') { e.rehashCommitted = true; e.newId = newId; e.track = nt; }
    throw e;
  }
}

/** Recuperación al arrancar. pending = {oldId,newId,oldStorage,newStorage?}. */
export async function resumeRehash(pending, { getTrack, migrateRefs, dropOld, setPending, removeAudio, delCover }) {
  if (!pending) return 'none';
  const nt = await getTrack(pending.newId);
  if (nt) {
    await migrateRefs(pending.oldId, pending.newId, nt);
    if (await getTrack(pending.oldId) || pending.oldStorage) await dropOld({ oldId: pending.oldId, oldStorage: pending.oldStorage });
    await setPending(null); return 'completed';
  }
  // El registro nuevo no llegó a guardarse: el viejo sigue intacto. Se limpian restos del nuevo.
  for (const st of ['opfs', 'idb']) await removeAudio(pending.newId, st).catch(() => {});
  await delCover(pending.newId).catch(() => {});
  await setPending(null); return 'discarded';
}
