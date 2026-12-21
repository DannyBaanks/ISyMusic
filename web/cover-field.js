// ISyMusic — Campo de portada: convierte la portada actual en la materia prima del entorno.
//
// Produce, de forma local (la imagen nunca sale del dispositivo):
//   · surface  — lienzo 128×128 (potencia de dos: mipmaps en WebGL1) que los shaders refractan/reflejan
//   · grid     — rejilla G×G de RGB y luminancia que los motores 2D muestrean (tinta, trazos, relieve)
//   · stats    — luz media, contraste, saturación, temperatura, energía de bordes y centro de masa luminosa
//   · program  — la portada como programa (cover-program.js): flujo, bordes, figura, regiones, átomos
//   · image    — la portada recortada a cuadrado en alta resolución (≤ 512 px) para dibujarla nítida
// Sin portada se sintetiza una a partir de la paleta (degradados), así el resto del sistema no se ramifica.

import { programFromPixels, PROGRAM_SIZE } from './cover-program.js';

export const GRID = 48;
export const SURFACE = 128;

/** Estadísticas de composición de una rejilla RGBA (Uint8ClampedArray, w×h). Pura y testeable. */
export function coverStatsFromPixels(data, w, h) {
  const n = w * h;
  if (!data || data.length < n * 4 || !n) return neutralStats();
  const lum = new Float32Array(n);
  let sumL = 0, sumS = 0, sumWarm = 0, cx = 0, cy = 0, mass = 0;
  for (let i = 0, k = 0; i < n; i++, k += 4) {
    const r = data[k] / 255, g = data[k + 1] / 255, b = data[k + 2] / 255;
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    lum[i] = l; sumL += l;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    sumS += mx > 0 ? (mx - mn) / mx : 0;
    sumWarm += r - b;
    const x = i % w, y = (i / w) | 0;
    // Centro de masa de lo que «pesa» visualmente: luz y saturación.
    const wgt = l * l + (mx - mn) * 0.5;
    cx += x * wgt; cy += y * wgt; mass += wgt;
  }
  const mean = sumL / n;
  let varL = 0, edge = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = x + y * w, l = lum[i];
    varL += (l - mean) * (l - mean);
    if (x + 1 < w) edge += Math.abs(lum[i + 1] - l);
    if (y + 1 < h) edge += Math.abs(lum[i + w] - l);
  }
  const r4 = (v) => Number(v.toFixed(4));
  return Object.freeze({
    lum: r4(mean),
    contrast: r4(Math.min(1, Math.sqrt(varL / n) * 2.5)),
    saturation: r4(sumS / n),
    warmth: r4(Math.max(-1, Math.min(1, (sumWarm / n) * 2))),
    edge: r4(Math.min(1, (edge / (n * 2)) * 6)),
    centroid: Object.freeze([r4(mass ? cx / mass / Math.max(1, w - 1) : 0.5), r4(mass ? cy / mass / Math.max(1, h - 1) : 0.5)]),
  });
}

export function neutralStats() {
  return Object.freeze({ lum: 0.35, contrast: 0.4, saturation: 0.5, warmth: 0, edge: 0.3, centroid: Object.freeze([0.5, 0.5]) });
}

/** Color de la rejilla en (u,v) ∈ [0,1]² con interpolación bilineal. Devuelve [r,g,b] 0..255. */
export function sampleGrid(field, u, v, out = [0, 0, 0]) {
  const g = field?.rgb, n = field?.size || GRID;
  if (!g) { out[0] = out[1] = out[2] = 128; return out; }
  const x = Math.max(0, Math.min(n - 1.001, u * (n - 1))), y = Math.max(0, Math.min(n - 1.001, v * (n - 1)));
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
  for (let c = 0; c < 3; c++) {
    const a = g[(x0 + y0 * n) * 3 + c], b = g[(x0 + 1 + y0 * n) * 3 + c];
    const d = g[(x0 + (y0 + 1) * n) * 3 + c], e = g[(x0 + 1 + (y0 + 1) * n) * 3 + c];
    out[c] = (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy;
  }
  return out;
}

/** Luminancia de la rejilla en (u,v) ∈ [0,1]² (0..1), bilineal. */
export function sampleLum(field, u, v) {
  const L = field?.lum, n = field?.size || GRID;
  if (!L) return 0.35;
  const x = Math.max(0, Math.min(n - 1.001, u * (n - 1))), y = Math.max(0, Math.min(n - 1.001, v * (n - 1)));
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
  return (L[x0 + y0 * n] * (1 - fx) + L[x0 + 1 + y0 * n] * fx) * (1 - fy) + (L[x0 + (y0 + 1) * n] * (1 - fx) + L[x0 + 1 + (y0 + 1) * n] * fx) * fy;
}

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h);
  if (typeof document !== 'undefined') return Object.assign(document.createElement('canvas'), { width: w, height: h });
  return null;
}

/** Portada sintética a partir de la paleta: misma forma de datos que una portada real. */
function paintSynthetic(ctx, size, palette) {
  const [c1, c2, c3] = palette;
  const g = ctx.createLinearGradient(0, 0, size, size);
  g.addColorStop(0, c3); g.addColorStop(0.55, c2); g.addColorStop(1, c3);
  ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  const r = ctx.createRadialGradient(size * 0.36, size * 0.32, 0, size * 0.36, size * 0.32, size * 0.62);
  r.addColorStop(0, c1); r.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = r; ctx.fillRect(0, 0, size, size);
}

function fromSurface(surface, synthetic, image = null) {
  const small = makeCanvas(GRID, GRID);
  const sctx = small?.getContext('2d', { willReadFrequently: true });
  if (!sctx) return null;
  sctx.drawImage(surface, 0, 0, GRID, GRID);
  const px = sctx.getImageData(0, 0, GRID, GRID).data;
  const rgb = new Uint8Array(GRID * GRID * 3), lum = new Float32Array(GRID * GRID);
  for (let i = 0, k = 0; i < GRID * GRID; i++, k += 4) {
    rgb[i * 3] = px[k]; rgb[i * 3 + 1] = px[k + 1]; rgb[i * 3 + 2] = px[k + 2];
    lum[i] = (0.2126 * px[k] + 0.7152 * px[k + 1] + 0.0722 * px[k + 2]) / 255;
  }
  let program = null;
  try {
    const pc = makeCanvas(PROGRAM_SIZE, PROGRAM_SIZE), pctx = pc?.getContext('2d', { willReadFrequently: true });
    if (pctx) { pctx.drawImage(image || surface, 0, 0, PROGRAM_SIZE, PROGRAM_SIZE); program = programFromPixels(pctx.getImageData(0, 0, PROGRAM_SIZE, PROGRAM_SIZE).data, PROGRAM_SIZE); }
  } catch { program = null; }
  return Object.freeze({ surface, image: image || surface, program, size: GRID, rgb, lum, stats: coverStatsFromPixels(px, GRID, GRID), synthetic, version: Date.now() });
}

/**
 * Analiza la portada (blob: local) y devuelve el campo. Con url vacía, ajena o ilegible,
 * sintetiza una portada con la paleta. Nunca lanza.
 */
export async function analyzeCover(url, palette = ['#ff5e3a', '#7b3fe4', '#14213d']) {
  const surface = makeCanvas(SURFACE, SURFACE);
  const ctx = surface?.getContext('2d');
  if (!ctx) return null;
  let synthetic = true, hi = null;
  if (url && url.startsWith('blob:') && typeof Image === 'function') {
    try {
      const img = new Image();
      await new Promise((ok, ko) => { img.onload = ok; img.onerror = ko; img.src = url; });
      // En iPhone, onload puede llegar antes de que la imagen esté decodificada y se dibujaría vacía.
      if (img.decode) await img.decode().catch(() => {});
      // Recorte centrado a cuadrado (portadas no cuadradas de YouTube/vídeo).
      const s = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height) || 1;
      const sx = ((img.naturalWidth || img.width) - s) / 2, sy = ((img.naturalHeight || img.height) - s) / 2;
      ctx.drawImage(img, sx, sy, s, s, 0, 0, SURFACE, SURFACE);
      const big = Math.min(512, s);
      hi = makeCanvas(big, big);
      hi?.getContext('2d')?.drawImage(img, sx, sy, s, s, 0, 0, big, big);
      synthetic = false;
    } catch { synthetic = true; }
  }
  if (synthetic) paintSynthetic(ctx, SURFACE, palette);
  try { return fromSurface(surface, synthetic, hi); } catch { return null; }
}
