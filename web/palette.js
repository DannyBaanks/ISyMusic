// ISyMusic — paleta de la portada para el visualizador.
// Función pura sobre píxeles RGBA (testeable en Node) + lector de imagen para el navegador.
// Sin red: la portada ya es un blob/URL local.

export const FALLBACK_PALETTE = Object.freeze([[156, 105, 250], [241, 220, 255], [74, 37, 151], [255, 138, 196]]);

const HUE_BINS = 18;

export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60; if (h < 0) h += 360;
  return [h, s, l];
}

export function hslToRgb(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

/** Ajusta un color para que brille dentro de la bola: ni casi negro ni blanco quemado. */
export function liftColor([r, g, b], minL = 0.38, maxL = 0.82) {
  const [h, s, l] = rgbToHsl(r, g, b);
  return hslToRgb(h, s, Math.min(maxL, Math.max(minL, l)));
}

/**
 * Colores representativos de una imagen. `data` es RGBA (ImageData.data).
 * Agrupa por tono y pondera por saturación y presencia, así un rojo vivo pequeño
 * gana a un fondo gris enorme, pero un fondo de color sí cuenta.
 * Devuelve `count` colores [r,g,b] ordenados por peso; si la imagen es gris, una
 * escala de grises suave con el tono dominante.
 */
export function extractPalette(data, count = 4) {
  const bins = Array.from({ length: HUE_BINS }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
  let gray = { w: 0, r: 0, g: 0, b: 0 }, n = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    const a = data[i + 3]; if (a < 128) continue;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const [h, s, l] = rgbToHsl(r, g, b); n++;
    if (l < 0.08 || l > 0.96) continue; // negro/blanco puro no aporta color
    if (s < 0.18) { gray.w += 1; gray.r += r; gray.g += g; gray.b += b; continue; }
    const w = s * s * (1 - Math.abs(l - 0.55));
    const bin = bins[Math.floor(h / (360 / HUE_BINS)) % HUE_BINS];
    bin.w += w; bin.r += r * w; bin.g += g * w; bin.b += b * w;
  }
  const avg = (x) => [Math.round(x.r / x.w), Math.round(x.g / x.w), Math.round(x.b / x.w)];
  const total = bins.reduce((a, x) => a + x.w, 0);
  if (!n || total < n * 0.004) {
    if (!gray.w) return FALLBACK_PALETTE.map((c) => c.slice());
    const [, , l] = rgbToHsl(...avg(gray));
    return [0.55, 0.85, 0.3, 0.7].slice(0, count).map((k) => hslToRgb(0, 0, Math.min(0.9, Math.max(0.25, l * 0.4 + k * 0.6))));
  }
  // Fusiona tonos vecinos para no devolver tres naranjas casi iguales.
  const ranked = bins.map((x, i) => ({ ...x, i })).filter((x) => x.w > 0).sort((a, b) => b.w - a.w);
  const picked = [];
  for (const x of ranked) {
    if (picked.length >= count) break;
    if (picked.some((p) => { const d = Math.abs(p.i - x.i); return Math.min(d, HUE_BINS - d) <= 1; })) continue;
    if (x.w < total * 0.02 && picked.length >= 2) continue;
    picked.push(x);
  }
  const out = picked.map((x) => liftColor(avg(x)));
  // Completa con variaciones claras/oscuras del dominante: la bruma necesita contraste.
  const [h, s] = rgbToHsl(...out[0]);
  const fill = [[h, s * 0.6, 0.86], [h, Math.min(1, s * 1.1), 0.32], [(h + 30) % 360, s, 0.6]];
  for (let k = 0; out.length < count; k++) out.push(hslToRgb(...fill[k % fill.length]));
  return out;
}

/** Paleta para portadas generadas (sin imagen): mismo tono que el degradado de fondo. */
export function paletteFromHue(h) {
  return [hslToRgb(h, 0.65, 0.58), hslToRgb(h, 0.5, 0.86), hslToRgb(h, 0.7, 0.32), hslToRgb((h + 40) % 360, 0.6, 0.62)];
}

export const toCss = ([r, g, b], a = 1) => `rgba(${r},${g},${b},${a})`;

const cache = new Map();
/** Lee la portada (URL local) a 40×40 y extrae la paleta. Nunca lanza: devuelve la de reserva. */
export async function paletteFromURL(url) {
  if (!url) return FALLBACK_PALETTE.map((c) => c.slice());
  if (cache.has(url)) return cache.get(url);
  let pal;
  try {
    const img = new Image(); img.decoding = 'async'; img.src = url;
    await img.decode();
    const S = 40, c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, S, S);
    pal = extractPalette(g.getImageData(0, 0, S, S).data);
  } catch { pal = FALLBACK_PALETTE.map((c) => c.slice()); }
  if (cache.size > 24) cache.delete(cache.keys().next().value);
  cache.set(url, pal);
  return pal;
}
