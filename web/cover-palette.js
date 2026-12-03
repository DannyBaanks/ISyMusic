// ISyMusic — Paleta de tres colores de la portada (local: la imagen nunca sale del dispositivo).
// No abre AudioContext ni toca la ruta de reproducción.
export const DEFAULT_PALETTE = Object.freeze(['#ecd2ff', '#bd00ec', '#6b34bb']);

/** Tres colores representativos de una muestra RGBA. Sin píxeles suficientes usa la paleta de reserva. */
export function paletteFromPixels(data) {
  const bins = new Map();
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    let bin = bins.get(key);
    if (!bin) bins.set(key, bin = { r: 0, g: 0, b: 0, n: 0 });
    bin.r += data[i]; bin.g += data[i + 1]; bin.b += data[i + 2]; bin.n++;
  }
  if (!bins.size) return [...DEFAULT_PALETTE];
  const candidates = [...bins.values()].map((b) => ({ r: Math.round(b.r / b.n), g: Math.round(b.g / b.n), b: Math.round(b.b / b.n), n: b.n })).sort((a, b) => b.n - a.n);
  const chosen = [candidates[0]];
  // Buscar tonos distintos sin dejar que un píxel aislado domine la paleta.
  while (chosen.length < 3) {
    let best = null, score = 0;
    for (const c of candidates) {
      const distance = Math.min(...chosen.map((x) => Math.hypot(c.r - x.r, c.g - x.g, c.b - x.b)));
      const value = distance * Math.sqrt(c.n / candidates[0].n);
      if (value > score) { score = value; best = c; }
    }
    if (!best || score < 3) break;
    chosen.push(best);
  }
  while (chosen.length < 3) chosen.push(chosen[chosen.length - 1]);
  return chosen.map(({ r, g, b }) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join(''));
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
