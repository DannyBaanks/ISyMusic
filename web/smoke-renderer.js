// Adaptador Canvas del pequeño motor 2D. No posee ni crea fuentes de audio.
import { createSmokeSimulation } from './smoke-sim.js';
import { DEFAULT_PALETTE } from './orb-fluid.js';

export function createSmokeRenderer(canvas, { size = 80 } = {}) {
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) throw new Error('Canvas 2D no disponible');
  const sim = createSmokeSimulation({ size });
  canvas.width = canvas.height = sim.size;
  const image = ctx.createImageData(sim.size, sim.size), pixels = image.data;
  // Extiende el color del fluido hasta el límite del canvas. El recorte visual suave
  // lo hace el círculo CSS; la máscara cuadriculada solo limita la simulación.
  const sample = new Int32Array(sim.mask.length), center = (sim.size - 1) / 2;
  const inner = sim.size * .475 - 2, outer = sim.size * .68;
  for (let i = 0; i < sample.length; i++) {
    if (sim.mask[i]) { sample[i] = i; continue; }
    const x = i % sim.size, y = Math.floor(i / sim.size), dx = x - center, dy = y - center, dist = Math.hypot(dx, dy);
    if (dist > outer || dist === 0) { sample[i] = -1; continue; }
    const sx = Math.round(center + dx * inner / dist), sy = Math.round(center + dy * inner / dist);
    sample[i] = sx + sy * sim.size;
  }
  let colors;
  function setPalette(palette) {
    colors = [0, 1, 2].map((i) => {
      const c = /^#[0-9a-f]{6}$/i.test(palette?.[i] || '') ? palette[i] : DEFAULT_PALETTE[i];
      return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
    });
  }
  function render() {
    const [a, b, c] = sim.dyes;
    for (let i = 0; i < sim.mask.length; i++) {
      const p = i * 4;
      const j = sample[i];
      if (j < 0) { pixels[p + 3] = 0; continue; }
      const total = a[j] + b[j] + c[j], opacity = Math.min(.92, total * .64);
      const weight = Math.max(total, .0001), tint = Math.min(.4, total * .2);
      for (let k = 0; k < 3; k++) {
        const smoke = (colors[0][k] * a[j] + colors[2][k] * b[j] + colors[1][k] * c[j]) / weight;
        const light = smoke * (1 - tint) + 255 * tint;
        pixels[p + k] = colors[1][k] * (1 - opacity) + light * opacity;
      }
      pixels[p + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }
  setPalette(DEFAULT_PALETTE); render();
  return { step: (dt) => sim.step(dt), kick: (strength, at) => sim.kick(strength, at), splat: (x, y, amount, radius) => sim.splat(x, y, amount, radius), setAmount: (amount) => sim.setAmount(amount), setPalette, render, simulation: sim };
}
