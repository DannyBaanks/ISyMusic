// ISyMusic — Paleta de tres colores de la portada (local: la imagen nunca sale del dispositivo).
// No abre AudioContext ni toca la ruta de reproducción.
import { ARTWORK_MAX_EDGE, ARTWORK_MAX_PIXELS, inspectArtworkBlob } from './cover-safety.js';

export const DEFAULT_PALETTE = Object.freeze(['#e0b49a', '#b0683f', '#3c4a43']);

const toHex = ({ r, g, b }) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const dist = (a, b) => {
  // Distancia RGB con pesos aproximados a cómo los percibe el ojo (rojo medio).
  const rm = (a.r + b.r) / 2, dr = a.r - b.r, dg = a.g - b.g, db = a.b - b.b;
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db) / 3;
};
const light = (c) => (Math.max(c.r, c.g, c.b) + Math.min(c.r, c.g, c.b)) / 510;
// Cuánto color se ve en una zona: 0 en grises, negros y blancos; los tonos muy oscuros cuentan poco.
const vivid = (c) => {
  const chroma = (Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b)) / 255, l = light(c);
  return chroma * Math.min(1, Math.max(0, (l - 0.08) / 0.3)) * Math.min(1, Math.max(0, (0.95 - l) / 0.25));
};
const shade = (c, k) => (k >= 0
  ? { r: c.r + (255 - c.r) * k, g: c.g + (255 - c.g) * k, b: c.b + (255 - c.b) * k }
  : { r: c.r * (1 + k), g: c.g * (1 + k), b: c.b * (1 + k) });

/**
 * Tres colores representativos de una muestra RGBA:
 * 1) el color que caracteriza la portada (con color y con presencia, no el fondo negro ni un detalle mínimo),
 * 2) un segundo color distinto que también ocupe espacio,
 * 3) un tono profundo para el fondo.
 * Una portada gris o en blanco y negro devuelve grises: eso es lo que tiene.
 */
export function paletteFromPixels(data) {
  const zs = coverZones(data);
  return zs ? rolesFromZones(zs).map(toHex) : [...DEFAULT_PALETTE];
}

// Zonas de color de una muestra RGBA: cajas parecidas se agrupan (una degradación o una sombra
// cuentan como un solo color). null si la muestra no tiene píxeles visibles (imagen sin decodificar).
function coverZones(data) {
  const bins = new Map();
  let total = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    let bin = bins.get(key);
    if (!bin) bins.set(key, bin = { r: 0, g: 0, b: 0, n: 0 });
    bin.r += data[i]; bin.g += data[i + 1]; bin.b += data[i + 2]; bin.n++; total++;
  }
  if (!total) return null;
  const zones = mergeZones([...bins.values()].map((b) => ({ r: b.r / b.n, g: b.g / b.n, b: b.b / b.n, n: b.n })), 22);
  for (const z of zones) { z.share = z.n / total; z.vivid = vivid(z); z.light = light(z); }
  return zones;
}
function mergeZones(items, within) {
  const zones = [];
  for (const c of [...items].sort((x, y) => y.n - x.n)) {
    const z = zones.find((s) => dist(s, c) < within);
    if (z) {
      const n = z.n + c.n;
      z.r = (z.r * z.n + c.r * c.n) / n; z.g = (z.g * z.n + c.g * c.n) / n; z.b = (z.b * z.n + c.b * c.n) / n; z.n = n;
    } else zones.push({ r: c.r, g: c.g, b: c.b, n: c.n });
  }
  return zones;
}
const pick = (list, score) => list.reduce((best, z) => { const s = score(z); return s > best.s ? { z, s } : best; }, { z: null, s: -1 }).z;
const secondScore = (c1) => (z) => Math.pow(z.share, 0.6) * (0.3 + z.vivid) * Math.min(1, dist(z, c1) / 90);

// Los tres papeles: principal (o el elegido a mano), segundo color distinto y tono profundo.
function rolesFromZones(zones, chosen = null) {
  const present = zones.filter((z) => z.share >= 0.03);
  const pool = present.length ? present : zones;
  // 1) Color principal: presencia y color a la vez. Un detalle diminuto muy saturado ya no gana.
  const c1 = chosen || pick(pool, (z) => Math.sqrt(z.share) * Math.pow(0.12 + z.vivid, 1.5));
  // 2) Segundo color: distinto del principal, con espacio propio; la distancia ayuda hasta cierto punto.
  const c2 = pick(pool.filter((z) => z !== c1 && dist(z, c1) >= 26), secondScore(c1))
    || shade(c1, light(c1) > 0.5 ? -0.4 : 0.35);
  // 3) Tono profundo: la zona oscura que más ocupa; si la portada no tiene, el principal oscurecido.
  const darkZones = pool.filter((z) => z !== c1 && z !== c2 && dist(z, c1) >= 12 && z.light < 0.32);
  let c3 = darkZones.length ? pick(darkZones, (z) => z.share * (1.05 - z.light)) : shade(c1, -0.72);
  if (light(c3) > 0.32) c3 = shade(c3, -0.6);
  return [c1, c2, c3];
}

const hexToRgb = (hex) => { const n = parseInt(String(hex).slice(1), 16); return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }; };
const isHex = (c) => /^#[0-9a-f]{6}$/i.test(String(c || ''));
export const PALETTE_VERSION = 1;

/**
 * Análisis completo de una portada para guardarlo en la biblioteca:
 * colors: los tonos que ocupan una parte visible de la imagen (para elegir), con su peso;
 * roles: los tres colores automáticos (principal, segundo, profundo).
 * null si la muestra está vacía: nunca se devuelve un color de respaldo como si fuera de la portada.
 */
export function analyzeCoverPixels(data, { maxColors = 6, minWeight = 0.04 } = {}) {
  const zones = coverZones(data);
  if (!zones) return null;
  const roles = rolesFromZones(zones);
  // Para elegir: los tonos que ocupan al menos un 4 % de la imagen (en una foto quedan los que
  // dominan, no los cientos de matices), del que más ocupa al que menos.
  let colors = zones.map((z) => ({ hex: toHex(z), weight: z.share, z }))
    .filter((c) => c.weight >= minWeight).sort((a, b) => b.weight - a.weight).slice(0, maxColors);
  // El principal y el segundo automáticos siempre están entre los círculos.
  for (const r of roles.slice(0, 2)) {
    if (zones.includes(r) && !colors.some((c) => dist(c.z, r) < 22)) colors.push({ hex: toHex(r), weight: r.share, z: r });
  }
  colors = colors.slice(0, maxColors + 2).map((c) => ({ hex: c.hex.toUpperCase(), weight: Math.round(c.weight * 100) / 100 }));
  return { colors, roles: roles.map((c) => toHex(c).toUpperCase()) };
}

/** Los tres colores del reproductor a partir de la paleta guardada; respeta la elección manual. */
export function paletteForSelection(palette) {
  if (!palette || !Array.isArray(palette.roles) || palette.roles.length < 3 || !palette.roles.every(isHex)) return null;
  if (!palette.manual || !isHex(palette.selected)) return palette.roles.map((c) => c.toLowerCase());
  const chosen = hexToRgb(palette.selected);
  const zones = (palette.colors || []).filter((c) => isHex(c.hex)).map((c) => {
    const z = hexToRgb(c.hex); return { ...z, share: c.weight || 0, vivid: vivid(z), light: light(z) };
  });
  for (const r of palette.roles) { const z = hexToRgb(r); if (!zones.some((x) => dist(x, z) < 8)) zones.push({ ...z, share: 0.03, vivid: vivid(z), light: light(z) }); }
  const own = zones.find((z) => dist(z, chosen) < 4) || { ...chosen, share: 0.05, vivid: vivid(chosen), light: light(chosen) };
  if (!zones.includes(own)) zones.push(own);
  return rolesFromZones(zones, own).map(toHex);
}

/** Al cambiar la portada: la elección manual se mantiene si ese tono sigue en la nueva imagen. */
export function carryManualChoice(prev, next) {
  if (!next || !prev?.manual || !isHex(prev.selected)) return next;
  const want = hexToRgb(prev.selected);
  const near = (next.colors || []).find((c) => isHex(c.hex) && dist(hexToRgb(c.hex), want) < 30);
  return near ? { ...next, selected: near.hex, manual: true } : next;
}

/** Lee la portada guardada (Blob) ya decodificada. Sin carreras: espera a que la imagen esté lista. */
export async function pixelsFromBlob(blob, size = 48) {
  if (!blob || typeof document === 'undefined') return null;
  if (!await inspectArtworkBlob(blob)) return null;
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  let drawn = false;
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob);
      const safe = bmp.width <= ARTWORK_MAX_EDGE && bmp.height <= ARTWORK_MAX_EDGE
        && bmp.width <= Math.floor(ARTWORK_MAX_PIXELS / bmp.height);
      if (safe) { ctx.drawImage(bmp, 0, 0, size, size); drawn = true; }
      bmp.close?.();
    } catch {}
  }
  if (!drawn) {
    const url = URL.createObjectURL(blob);
    try {
      const image = new Image(); image.src = url;
      if (image.decode) await image.decode();
      else await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; });
      if (image.naturalWidth > ARTWORK_MAX_EDGE || image.naturalHeight > ARTWORK_MAX_EDGE
          || image.naturalWidth > Math.floor(ARTWORK_MAX_PIXELS / image.naturalHeight)) return null;
      ctx.drawImage(image, 0, 0, size, size); drawn = true;
    } catch { return null; } finally { URL.revokeObjectURL(url); }
  }
  const data = ctx.getImageData(0, 0, size, size).data;
  for (let i = 3; i < data.length; i += 4) if (data[i] >= 128) return data;
  return null; // nada visible: la imagen no se decodificó; mejor reintentar que guardar un color falso
}

/** Huella de la imagen (SHA-256) para compartir la paleta entre canciones con la misma portada. */
export async function artworkHash(blob) {
  if (!await inspectArtworkBlob(blob)) throw new Error('portada fuera de límites');
  const buf = await blob.arrayBuffer();
  if (globalThis.crypto?.subtle) {
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
    return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 2166136261; const u = new Uint8Array(buf);
  for (let i = 0; i < u.length; i++) { h ^= u[i]; h = Math.imul(h, 16777619); }
  return 'fnv:' + (h >>> 0).toString(16) + ':' + u.length;
}

/** Paleta completa lista para guardar en la canción, o null si la portada no se pudo leer. */
export async function analyzeCoverBlob(blob) {
  const data = await pixelsFromBlob(blob);
  const hash = data && await artworkHash(blob);
  const a = data && analyzeCoverPixels(data);
  if (!a) return null;
  return { colors: a.colors, roles: a.roles, selected: a.roles[0], manual: false, artworkHash: hash, version: PALETTE_VERSION };
}

/** Devuelve solo los colores. La imagen permanece local, nunca se envía a la red. */
export async function paletteFromImage(url) {
  if (!url || !url.startsWith('blob:')) return [...DEFAULT_PALETTE];
  const image = new Image();
  image.src = url;
  if (image.decode) await image.decode();
  else await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; });
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 48;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [...DEFAULT_PALETTE];
  ctx.drawImage(image, 0, 0, 48, 48);
  const zs = coverZones(ctx.getImageData(0, 0, 48, 48).data);
  if (!zs) throw new Error('portada sin decodificar'); // nunca el naranja de respaldo como si fuera la portada
  return rolesFromZones(zs).map(toHex);
}
