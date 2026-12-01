// Funciones visuales compartidas por el prototipo y el visualizador oculto.
// No abren AudioContext ni tocan la ruta de reproducción.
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

/** Solo acepta colores generados localmente; nunca inserta HTML ni URLs. */
export function applyOrbPalette(element, palette) {
  for (let i = 0; i < 3; i++) {
    const color = /^#[0-9a-f]{6}$/i.test(palette?.[i] || '') ? palette[i] : DEFAULT_PALETTE[i];
    element.style.setProperty(`--orb-color-${i + 1}`, color);
  }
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

/** Detector simple de transitorios graves, no un detector musical perfecto. */
export function createBeatDetector({ threshold = 0.12, cooldown = 240 } = {}) {
  let baseline = 0, lastBeat = -Infinity;
  return {
    reset() { baseline = 0; lastBeat = -Infinity; },
    update(bass, now) {
      const value = Math.max(0, Math.min(1, Number.isFinite(bass) ? bass : 0));
      const hit = value > 0.16 && value - baseline > threshold && now - lastBeat >= cooldown;
      baseline += (value - baseline) * (value > baseline ? 0.16 : 0.07);
      if (hit) lastBeat = now;
      return hit;
    },
  };
}

/** Centro de la nube principal en coordenadas de la esfera, acotado al interior. */
export function smokeImpactPosition(ballRect, sourceRect) {
  if (!ballRect?.width || !ballRect?.height || !sourceRect) return { x: 50, y: 50 };
  let x = (sourceRect.left + sourceRect.width / 2 - ballRect.left) / ballRect.width - .5;
  let y = (sourceRect.top + sourceRect.height / 2 - ballRect.top) / ballRect.height - .5;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { x: 50, y: 50 };
  const distance = Math.hypot(x, y), limit = .43;
  if (distance > limit) { x *= limit / distance; y *= limit / distance; }
  return { x: (x + .5) * 100, y: (y + .5) * 100 };
}

/** Tres anillos reutilizables, centrados en la nube densa mientras esta se desplaza. */
export function createRipples(ball) {
  const rings = [...(ball.querySelectorAll?.('.orb-ripple') || [])];
  const animations = new Array(rings.length), fluid = ball.querySelector?.('.orb-impulse');
  const source = ball.querySelector?.('.orb-density');
  let next = 0, movement = null;
  return {
    hit() {
      if (!rings.length) return;
      const i = next++ % rings.length;
      movement?.cancel();
      const { x, y } = smokeImpactPosition(ball.getBoundingClientRect?.(), source?.getBoundingClientRect?.());
      if (rings[i].style) { rings[i].style.left = `${x}%`; rings[i].style.top = `${y}%`; }
      if (fluid?.style) fluid.style.transformOrigin = `${x}% ${y}%`;
      movement = fluid?.animate?.([
        { transform: 'scale(1) rotate(0deg)' },
        { transform: 'scale(1.22, .86) rotate(6deg)', offset: .22 },
        { transform: 'scale(.96, 1.07) rotate(-2deg)', offset: .58 },
        { transform: 'scale(1) rotate(0deg)' },
      ], { duration: 1150, easing: 'ease-out' });
      animations[i]?.cancel();
      animations[i] = rings[i].animate?.([
        { transform: 'translate(-50%, -50%) scale(.03)', opacity: 0 },
        { transform: 'translate(-50%, -50%) scale(.23)', opacity: .58, offset: .16 },
        { transform: 'translate(-50%, -50%) scale(1.55)', opacity: 0 },
      ], { duration: 1450, easing: 'cubic-bezier(.1,.45,.25,1)' });
    },
    stop() { movement?.cancel(); for (const animation of animations) animation?.cancel(); },
  };
}
