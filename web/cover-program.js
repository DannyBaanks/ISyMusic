// ISyMusic — La portada como programa.
//
// Descompone la foto en capas que los sistemas visuales pueden «ejecutar», en vez de pintar
// alrededor de un cuadro:
//   · rgb / lum   — color y luz por celda (N×N)
//   · flow        — campo de flujo: dirección de los trazos de la imagen (tensor de estructura
//                   suavizado; tangente a los bordes) y coherencia 0..1 (cuánto «fluye» ahí)
//   · edge        — magnitud de borde 0..1
//   · figure      — máscara figura/fondo 0..1 (distancia al color del borde + bordes + centro)
//   · regions     — k-means de color: { rgb, share, cx, cy } ordenadas por área
//   · atoms       — la foto como lista de primitivas: una por celda, con posición, color,
//                   dirección, figura y borde. Reconstruye la imagen y se puede mover.
// Todo es puro (arrays tipados), corre en ~5 ms para N=64 y se prueba en Node.

export const PROGRAM_SIZE = 64;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function blur3(src, n, passes = 1) {
  let a = src;
  for (let p = 0; p < passes; p++) {
    const b = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let s = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= n) continue; for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx < 0 || xx >= n) continue; s += a[xx + yy * n]; c++; } }
      b[x + y * n] = s / c;
    }
    a = b;
  }
  return a;
}

/** Programa a partir de píxeles RGBA n×n (Uint8ClampedArray). */
export function programFromPixels(data, n, { k = 6 } = {}) {
  const N = n * n;
  if (!data || data.length < N * 4 || n < 4) return null;
  const rgb = new Uint8Array(N * 3), lum = new Float32Array(N);
  for (let i = 0, q = 0; i < N; i++, q += 4) {
    rgb[i * 3] = data[q]; rgb[i * 3 + 1] = data[q + 1]; rgb[i * 3 + 2] = data[q + 2];
    lum[i] = (0.2126 * data[q] + 0.7152 * data[q + 1] + 0.0722 * data[q + 2]) / 255;
  }
  const L = (x, y) => lum[Math.min(n - 1, Math.max(0, x)) + Math.min(n - 1, Math.max(0, y)) * n];

  // Sobel + tensor de estructura.
  const jxx = new Float32Array(N), jyy = new Float32Array(N), jxy = new Float32Array(N), mag = new Float32Array(N);
  let maxMag = 1e-6;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const gx = (L(x + 1, y - 1) + 2 * L(x + 1, y) + L(x + 1, y + 1)) - (L(x - 1, y - 1) + 2 * L(x - 1, y) + L(x - 1, y + 1));
    const gy = (L(x - 1, y + 1) + 2 * L(x, y + 1) + L(x + 1, y + 1)) - (L(x - 1, y - 1) + 2 * L(x, y - 1) + L(x + 1, y - 1));
    const i = x + y * n;
    jxx[i] = gx * gx; jyy[i] = gy * gy; jxy[i] = gx * gy;
    mag[i] = Math.hypot(gx, gy); if (mag[i] > maxMag) maxMag = mag[i];
  }
  const sxx = blur3(jxx, n, 2), syy = blur3(jyy, n, 2), sxy = blur3(jxy, n, 2);
  const angle = new Float32Array(N), coherence = new Float32Array(N), edge = new Float32Array(N);
  let maxCoh = 1e-6;
  for (let i = 0; i < N; i++) {
    // Dirección dominante del gradiente; la tangente (el «trazo») es perpendicular.
    const a = 0.5 * Math.atan2(2 * sxy[i], sxx[i] - syy[i]);
    angle[i] = a + Math.PI / 2;
    const tr = sxx[i] + syy[i], det = Math.sqrt((sxx[i] - syy[i]) ** 2 + 4 * sxy[i] * sxy[i]);
    coherence[i] = tr > 1e-9 ? det / tr : 0;
    edge[i] = clamp01(mag[i] / maxMag);
    const strength = coherence[i] * Math.sqrt(tr);
    if (strength > maxCoh) maxCoh = strength;
  }
  // Coherencia ponderada por energía: zonas planas no «fluyen».
  for (let i = 0; i < N; i++) coherence[i] = clamp01(coherence[i] * Math.sqrt(sxx[i] + syy[i]) / maxCoh * 1.6);

  // Figura/fondo: color medio del marco exterior y distancia a él.
  let br = 0, bg = 0, bb = 0, bc = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (x > 1 && y > 1 && x < n - 2 && y < n - 2) continue;
    const i = (x + y * n) * 3; br += rgb[i]; bg += rgb[i + 1]; bb += rgb[i + 2]; bc++;
  }
  br /= bc; bg /= bc; bb /= bc;
  const rawFig = new Float32Array(N);
  let maxD = 1e-6;
  for (let i = 0; i < N; i++) {
    const d = Math.hypot(rgb[i * 3] - br, rgb[i * 3 + 1] - bg, rgb[i * 3 + 2] - bb) / 441.7;
    rawFig[i] = d; if (d > maxD) maxD = d;
  }
  const edgeBlur = blur3(edge, n, 2);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = x + y * n, cx = x / (n - 1) - 0.5, cy = y / (n - 1) - 0.5;
    const center = 1 - Math.min(1, Math.hypot(cx, cy) * 1.5);
    rawFig[i] = 0.62 * (rawFig[i] / maxD) + 0.23 * edgeBlur[i] + 0.15 * center;
  }
  const figSm = blur3(rawFig, n, 2);
  // Umbral adaptativo (Otsu sobre 32 cubos) → máscara suave alrededor del corte.
  const hist = new Float32Array(32); let fmin = Infinity, fmax = -Infinity;
  for (const v of figSm) { if (v < fmin) fmin = v; if (v > fmax) fmax = v; }
  const span = fmax - fmin || 1;
  for (const v of figSm) hist[Math.min(31, ((v - fmin) / span * 32) | 0)]++;
  let best = 0, bestT = 16, w0 = 0, s0 = 0; const sAll = hist.reduce((s, h, i) => s + h * i, 0);
  for (let t = 0; t < 32; t++) {
    w0 += hist[t]; s0 += hist[t] * t; const w1 = N - w0; if (!w0 || !w1) continue;
    const m0 = s0 / w0, m1 = (sAll - s0) / w1, between = w0 * w1 * (m0 - m1) ** 2;
    if (between > best) { best = between; bestT = t; }
  }
  const thr = fmin + (bestT + 0.5) / 32 * span, soft = span * 0.12;
  const figure = new Float32Array(N);
  let figArea = 0, fcx = 0, fcy = 0;
  for (let i = 0; i < N; i++) {
    const f = clamp01((figSm[i] - thr) / soft * 0.5 + 0.5);
    figure[i] = f * f * (3 - 2 * f);
    figArea += figure[i]; fcx += (i % n) * figure[i]; fcy += ((i / n) | 0) * figure[i];
  }

  const regions = kmeans(rgb, N, n, k);

  // Átomos: la imagen como lista de primitivas (una por celda, en orden de fila).
  const atoms = {
    count: N,
    x: new Float32Array(N), y: new Float32Array(N),
    angle, figure, edge,
    rgb,
  };
  for (let i = 0; i < N; i++) { atoms.x[i] = ((i % n) + 0.5) / n; atoms.y[i] = (((i / n) | 0) + 0.5) / n; }

  const cohMean = coherence.reduce((s, v) => s + v, 0) / N;
  let dx = 0, dy = 0;
  for (let i = 0; i < N; i++) { const w = coherence[i]; dx += Math.cos(2 * angle[i]) * w; dy += Math.sin(2 * angle[i]) * w; }
  return Object.freeze({
    size: n, rgb, lum, flow: Object.freeze({ angle, coherence }), edge, figure, regions, atoms,
    summary: Object.freeze({
      figureShare: +(figArea / N).toFixed(3),
      figureCenter: [+(figArea ? fcx / figArea / (n - 1) : 0.5).toFixed(3), +(figArea ? fcy / figArea / (n - 1) : 0.5).toFixed(3)],
      flowAngle: +(0.5 * Math.atan2(dy, dx)).toFixed(3),
      flowCoherence: +cohMean.toFixed(3),
      regions: regions.length,
    }),
  });
}

/** k-means de color (inicialización determinista por cuantiles de luz). */
export function kmeans(rgb, N, n, k = 6, iters = 8) {
  const order = Array.from({ length: N }, (_, i) => i).sort((a, b) => (rgb[a * 3] + rgb[a * 3 + 1] * 2 + rgb[a * 3 + 2]) - (rgb[b * 3] + rgb[b * 3 + 1] * 2 + rgb[b * 3 + 2]));
  const cent = [];
  for (let c = 0; c < k; c++) { const i = order[Math.min(N - 1, Math.floor((c + 0.5) / k * N))]; cent.push([rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]]); }
  const asg = new Uint8Array(N);
  for (let it = 0; it < iters; it++) {
    const acc = cent.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < N; i++) {
      let bi = 0, bd = Infinity;
      for (let c = 0; c < k; c++) { const d = (rgb[i * 3] - cent[c][0]) ** 2 + (rgb[i * 3 + 1] - cent[c][1]) ** 2 + (rgb[i * 3 + 2] - cent[c][2]) ** 2; if (d < bd) { bd = d; bi = c; } }
      asg[i] = bi; const a = acc[bi]; a[0] += rgb[i * 3]; a[1] += rgb[i * 3 + 1]; a[2] += rgb[i * 3 + 2]; a[3]++;
    }
    for (let c = 0; c < k; c++) if (acc[c][3]) cent[c] = [acc[c][0] / acc[c][3], acc[c][1] / acc[c][3], acc[c][2] / acc[c][3]];
  }
  const out = cent.map((c) => ({ rgb: c.map((v) => Math.round(v)), share: 0, cx: 0, cy: 0 }));
  for (let i = 0; i < N; i++) { const r = out[asg[i]]; r.share++; r.cx += (i % n) / (n - 1); r.cy += ((i / n) | 0) / (n - 1); }
  for (const r of out) { if (r.share) { r.cx = +(r.cx / r.share).toFixed(3); r.cy = +(r.cy / r.share).toFixed(3); } r.share = +(r.share / N).toFixed(3); }
  // Fusiona centroides casi iguales (portadas de pocos colores) y ordena por área.
  const merged = [];
  for (const r of out.filter((r) => r.share > 0).sort((a, b) => b.share - a.share)) {
    const m = merged.find((q) => Math.hypot(q.rgb[0] - r.rgb[0], q.rgb[1] - r.rgb[1], q.rgb[2] - r.rgb[2]) < 18);
    if (m) m.share = +(m.share + r.share).toFixed(3); else merged.push(r);
  }
  return merged;
}

/** Ángulo del flujo (tangente) en (u,v) ∈ [0,1]², por vecino más cercano. */
export function flowAt(program, u, v) {
  const n = program.size, x = Math.min(n - 1, Math.max(0, (u * n) | 0)), y = Math.min(n - 1, Math.max(0, (v * n) | 0));
  const i = x + y * n;
  return { angle: program.flow.angle[i], coherence: program.flow.coherence[i] };
}
