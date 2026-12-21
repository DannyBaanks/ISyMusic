// ISyMusic — Paleta de tres colores de la portada (local: la imagen nunca sale del dispositivo).
// No abre AudioContext ni toca la ruta de reproducción.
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
  const bins = new Map();
  let total = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    let bin = bins.get(key);
    if (!bin) bins.set(key, bin = { r: 0, g: 0, b: 0, n: 0 });
    bin.r += data[i]; bin.g += data[i + 1]; bin.b += data[i + 2]; bin.n++; total++;
  }
  if (!total) return [...DEFAULT_PALETTE];

  // Agrupar cajas parecidas en zonas: una degradación o una sombra cuentan como un solo color.
  const zones = [];
  for (const b of [...bins.values()].sort((x, y) => y.n - x.n)) {
    const c = { r: b.r / b.n, g: b.g / b.n, b: b.b / b.n };
    const z = zones.find((s) => dist(s, c) < 22);
    if (z) {
      const n = z.n + b.n;
      z.r = (z.r * z.n + c.r * b.n) / n; z.g = (z.g * z.n + c.g * b.n) / n; z.b = (z.b * z.n + c.b * b.n) / n; z.n = n;
    } else zones.push({ ...c, n: b.n });
  }
  for (const z of zones) { z.share = z.n / total; z.vivid = vivid(z); z.light = light(z); }
  const present = zones.filter((z) => z.share >= 0.03);
  const pool = present.length ? present : zones;

  const pick = (list, score) => list.reduce((best, z) => { const s = score(z); return s > best.s ? { z, s } : best; }, { z: null, s: -1 }).z;
  // 1) Color principal: presencia y color a la vez. Un detalle diminuto muy saturado ya no gana.
  const c1 = pick(pool, (z) => Math.sqrt(z.share) * Math.pow(0.12 + z.vivid, 1.5));
  // 2) Segundo color: distinto del principal, con espacio propio; la distancia ayuda hasta cierto punto.
  const c2 = pick(pool.filter((z) => z !== c1 && dist(z, c1) >= 26),
    (z) => Math.pow(z.share, 0.6) * (0.3 + z.vivid) * Math.min(1, dist(z, c1) / 90))
    || shade(c1, c1.light > 0.5 ? -0.4 : 0.35);
  // 3) Tono profundo: la zona oscura que más ocupa; si la portada no tiene, el principal oscurecido.
  const darkZones = pool.filter((z) => z !== c1 && z !== c2 && z.light < 0.32);
  let c3 = darkZones.length ? pick(darkZones, (z) => z.share * (1.05 - z.light)) : shade(c1, -0.72);
  if (light(c3) > 0.32) c3 = shade(c3, -0.6);
  return [c1, c2, c3].map(toHex);
}

/** Devuelve solo los colores. La imagen permanece local, nunca se envía a la red. */
export async function paletteFromImage(url) {
  if (!url || !url.startsWith('blob:')) return [...DEFAULT_PALETTE];
  const image = new Image();
  await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = url; });
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 48;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [...DEFAULT_PALETTE];
  ctx.drawImage(image, 0, 0, 48, 48);
  return paletteFromPixels(ctx.getImageData(0, 0, 48, 48).data);
}
