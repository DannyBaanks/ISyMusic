// Validación estricta y fail-closed de respaldos JSON del catálogo de ISyMusic.
// No ejecuta mutaciones persistentes; devuelve un objeto normalizado o lanza un Error descriptivo.

export const BACKUP_LIMITS = Object.freeze({
  maxBytes: 10 * 1024 * 1024,
  maxDepth: 8,
  maxTracks: 100_000,
  maxPlaylists: 5_000,
  maxPlaylistTracks: 50_000,
  maxHistory: 1_000,
  maxIdLength: 128,
  maxNameLength: 200,
  maxPlays: 10_000_000,
});

/** Lee como máximo maxBytes del File antes de crear el texto completo que consumirá JSON.parse. */
export async function readCatalogBackup(file) {
  if (!(file instanceof Blob)) throw new Error('Archivo de respaldo inválido');
  if (file.size > BACKUP_LIMITS.maxBytes) throw new Error('Respaldo demasiado grande');
  const reader = file.stream().getReader();
  const decoder = new TextDecoder();
  const parts = [];
  let total = 0, complete = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) throw new Error('No se pudo leer el respaldo');
      total += value.byteLength;
      if (total > BACKUP_LIMITS.maxBytes) throw new Error('Respaldo demasiado grande');
      parts.push(decoder.decode(value, { stream: true }));
    }
    if (total !== file.size) throw new Error('No se pudo leer el respaldo completo');
    parts.push(decoder.decode());
    complete = true;
  } finally {
    if (!complete) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const text = parts.join('');
  if (text.length > BACKUP_LIMITS.maxBytes) throw new Error('Respaldo demasiado grande');
  return text;
}

const SUPPORTED_VERSIONS = new Set([1, 2]);
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SECRET_KEYS = new Set(['key', 'apikey', 'api_key', 'token', 'secret', 'password', 'authorization', 'discovery', 'relay', 'credentials']);
const SECRET_VALUE_RE = /(?:^|[\s:])(?:nvapi-[A-Za-z0-9_-]{8,}|Bearer\s+[\w.-]{10,})/;
// Compatible con SHA-256 hex, pl-<timestamp>, provider:id y claves legítimas; prohíbe HTML/quotes/control.
const SAFE_ID_RE = /^[A-Za-z0-9._:@/-]{1,128}$/;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

function checkTree(value, depth = 0) {
  if (depth > BACKUP_LIMITS.maxDepth) throw new Error('Respaldo demasiado profundo');
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'string' && SECRET_VALUE_RE.test(value)) {
      throw new Error('El respaldo contiene texto con formato de credencial');
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) checkTree(value[i], depth + 1);
    return;
  }
  for (const key of Object.keys(value)) {
    if (DANGEROUS_KEYS.has(key)) throw new Error(`Clave peligrosa no permitida: ${key}`);
    if (SECRET_KEYS.has(key.toLowerCase())) throw new Error(`El respaldo no puede incluir el campo sensible: ${key}`);
    checkTree(value[key], depth + 1);
  }
}

export function isValidBackupId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= BACKUP_LIMITS.maxIdLength && SAFE_ID_RE.test(id);
}

const HEX_RE = /^#[0-9a-f]{6}$/i;
/** Color del reproductor elegido a mano. Es un adorno: si viene incompleto se ignora, no invalida el respaldo. */
function cleanManualPalette(p) {
  if (!p || typeof p !== 'object' || p.manual !== true || !HEX_RE.test(p.selected)) return null;
  if (!Array.isArray(p.roles) || p.roles.length !== 3 || !p.roles.every((c) => HEX_RE.test(c))) return null;
  if (!Array.isArray(p.colors) || !p.colors.length || p.colors.length > 12) return null;
  const colors = p.colors.filter((c) => c && HEX_RE.test(c.hex) && Number.isFinite(c.weight) && c.weight >= 0 && c.weight <= 1).map((c) => ({ hex: c.hex, weight: c.weight }));
  if (colors.length !== p.colors.length) return null;
  const out = { colors, roles: p.roles.slice(), selected: p.selected, manual: true };
  if (typeof p.artworkHash === 'string' && /^[\w:]{1,80}$/.test(p.artworkHash)) out.artworkHash = p.artworkHash;
  if (Number.isInteger(p.version)) out.version = p.version;
  return out;
}

/**
 * Valida y normaliza el JSON de un respaldo de catálogo.
 * Falla cerrado ante cualquier estructura inválida, duplicado o campo peligroso.
 */
export function validateCatalogBackup(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) throw new Error('Respaldo vacío');
  if (rawText.length > BACKUP_LIMITS.maxBytes) throw new Error('Respaldo demasiado grande');

  let d;
  try { d = JSON.parse(rawText); } catch { throw new Error('JSON malformado'); }
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('Estructura de respaldo inválida');
  checkTree(d);

  if (d.app !== 'isymusic') throw new Error('No es un respaldo de ISyMusic');
  const ver = d.version ?? d.v;
  if (ver !== undefined && (!Number.isInteger(ver) || !SUPPORTED_VERSIONS.has(ver))) {
    throw new Error(`Versión de respaldo no compatible: ${ver}`);
  }
  if (d.exportedAt !== undefined && (typeof d.exportedAt !== 'string' || d.exportedAt.length > 64)) {
    throw new Error('Campo exportedAt inválido');
  }

  // tracks
  const tracks = [];
  const seenTrackIds = new Set();
  if (d.tracks !== undefined) {
    if (!Array.isArray(d.tracks)) throw new Error('Campo tracks debe ser un arreglo');
    if (d.tracks.length > BACKUP_LIMITS.maxTracks) throw new Error('Demasiadas canciones en el respaldo');
    for (const r of d.tracks) {
      if (!r || typeof r !== 'object' || Array.isArray(r)) throw new Error('Entrada de canción inválida');
      if (!isValidBackupId(r.id)) throw new Error('Identificador de canción inválido');
      if (seenTrackIds.has(r.id)) throw new Error(`Identificador de canción duplicado: ${r.id}`);
      seenTrackIds.add(r.id);
      if (r.fav !== undefined && typeof r.fav !== 'boolean') throw new Error('Campo fav inválido');
      if (r.plays !== undefined && (!Number.isInteger(r.plays) || r.plays < 0 || r.plays > BACKUP_LIMITS.maxPlays)) {
        throw new Error('Campo plays inválido');
      }
      const t = { id: r.id, fav: !!r.fav, plays: r.plays || 0 };
      const palette = cleanManualPalette(r.palette);
      if (palette) t.palette = palette;
      tracks.push(t);
    }
  }

  // playlists
  const playlists = [];
  const seenPlaylistIds = new Set();
  if (d.playlists !== undefined) {
    if (!Array.isArray(d.playlists)) throw new Error('Campo playlists debe ser un arreglo');
    if (d.playlists.length > BACKUP_LIMITS.maxPlaylists) throw new Error('Demasiadas playlists en el respaldo');
    for (const p of d.playlists) {
      if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error('Playlist inválida');
      if (!isValidBackupId(p.id)) throw new Error('Identificador de playlist inválido');
      if (seenPlaylistIds.has(p.id)) throw new Error(`Identificador de playlist duplicado: ${p.id}`);
      seenPlaylistIds.add(p.id);
      if (typeof p.name !== 'string' || !p.name.trim() || p.name.length > BACKUP_LIMITS.maxNameLength || CONTROL_CHAR_RE.test(p.name)) {
        throw new Error('Nombre de playlist inválido');
      }
      if (!Array.isArray(p.trackIds) || p.trackIds.length > BACKUP_LIMITS.maxPlaylistTracks) {
        throw new Error('Lista de pistas de playlist inválida');
      }
      if (p.createdAt !== undefined && (!Number.isFinite(p.createdAt) || p.createdAt < 0)) {
        throw new Error('Fecha createdAt de playlist inválida');
      }
      const cleanTrackIds = [];
      const seenInPl = new Set();
      for (const tid of p.trackIds) {
        if (!isValidBackupId(tid)) throw new Error('Referencia de pista inválida en playlist');
        if (!seenInPl.has(tid)) { seenInPl.add(tid); cleanTrackIds.push(tid); }
      }
      const pl = { id: p.id, name: p.name.trim(), trackIds: cleanTrackIds };
      if (p.createdAt !== undefined) pl.createdAt = p.createdAt;
      playlists.push(pl);
    }
  }

  // history
  const history = [];
  if (d.history !== undefined) {
    if (!Array.isArray(d.history)) throw new Error('Campo history debe ser un arreglo');
    if (d.history.length > BACKUP_LIMITS.maxHistory) throw new Error('Historial demasiado grande');
    for (const hid of d.history) {
      if (!isValidBackupId(hid)) throw new Error('Identificador inválido en historial');
      history.push(hid);
    }
  }

  return { app: 'isymusic', version: ver ?? 1, tracks, playlists, history };
}
