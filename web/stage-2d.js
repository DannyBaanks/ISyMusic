// ISyMusic — Motores Canvas 2D del escenario (ambientes con física propia en CPU).
//
//   procedural_smoke  · fluido euleriano (smoke-sim.js) teñido con la portada + chispas que suben
//   sound_spectrum    · campo vectorial: trazos que siguen los contornos de luz de la portada,
//                       anillo espectral con la onda real y pulsos de campo al tocar
//   editorial_minimal · litografía: relieve = luminosidad de la portada, malla elástica (ecuación
//                       de ondas 2D con muelles) que se perturba al tocar
//   resto (sin WebGL) · respaldo: portada ampliada + anillos, distinto por ambiente
//
// Coordenadas: x,y normalizadas 0..1 sobre el lienzo (cuadrado), y hacia abajo.

import { createSmokeSimulation } from './smoke-sim.js';
import { sampleGrid, sampleLum } from './cover-field.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function createStage2D({ quality = () => 'dynamic' } = {}) {
  // ---------- Humo ----------
  const smokeSim = createSmokeSimulation({ size: 68 });
  let smokeCanvas = null, smokeCtx = null, smokeImage = null;
  const smokeFade = (() => {
    const N = smokeSim.size, c = (N - 1) / 2, R = N * 0.475, f = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const d = Math.hypot(x - c, y - c) / R, t = Math.max(0, Math.min(1, (1 - d) / 0.28));
      f[x + y * N] = t * t * (3 - 2 * t);
    }
    return f;
  })();
  function ensureSmokeSurface() {
    if (smokeCanvas !== null) return smokeCtx;
    try {
      const N = smokeSim.size;
      smokeCanvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(N, N)
        : (typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: N, height: N }) : false);
      smokeCtx = smokeCanvas ? smokeCanvas.getContext('2d') : null;
      smokeImage = smokeCtx ? smokeCtx.createImageData(N, N) : null;
      if (!smokeImage) smokeCtx = null;
    } catch { smokeCanvas = false; smokeCtx = null; }
    return smokeCtx;
  }
  // Chispas: arrays planos, sin objetos por frame.
  const SPARKS = 180;
  const sp = { x: new Float32Array(SPARKS), y: new Float32Array(SPARKS), vx: new Float32Array(SPARKS), vy: new Float32Array(SPARKS), life: new Float32Array(SPARKS), col: new Array(SPARKS).fill('#fff') };
  let spNext = 0;

  // ---------- Campo vectorial ----------
  const FLOW_MAX = 560;
  const fl = { x: new Float32Array(FLOW_MAX), y: new Float32Array(FLOW_MAX), age: new Float32Array(FLOW_MAX), max: new Float32Array(FLOW_MAX), col: new Array(FLOW_MAX).fill('rgba(255,255,255,.5)') };
  let flowSeeded = false, flowFieldVersion = -1;
  const pulses = []; // pulsos de campo {x, y, age, s}

  // ---------- Malla litográfica ----------
  let meshL = 0, meshC = 0, disp = null, vel = null;
  function ensureMesh() {
    const L = quality() === 'immersive' ? 34 : 26, C = quality() === 'immersive' ? 64 : 48;
    if (L === meshL && C === meshC) return;
    meshL = L; meshC = C; disp = new Float32Array(L * C); vel = new Float32Array(L * C);
  }

  let lastEnv = '';
  const tmp = [0, 0, 0];

  // Coordenadas de portada para un punto del escenario: ampliada alrededor de su centro (como el shader).
  const coverUV = (S, x, y, zoom = 0.72) => [clamp01(0.5 + (x - S.origin[0]) * zoom), clamp01(0.5 + (y - S.origin[1]) * zoom)];

  function paletteMix(S, rgb) {
    const ps = [S.atm.rgb1, S.atm.rgb2, S.atm.rgb3];
    const w = ps.map((c) => 1 / (1 + Math.hypot(c[0] - rgb[0], c[1] - rgb[1], c[2] - rgb[2]) / 55) ** 2);
    const s = w[0] + w[1] + w[2] || 1;
    return w.map((v) => v / s);
  }

  function coverUnderlay(ctx, w, h, S, alpha, scale = 2.6) {
    const surf = S.field?.surface;
    if (!surf) return;
    const m = Math.max(w, h) * scale;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(surf, S.origin[0] * w - m / 2, S.origin[1] * h - m / 2, m, m);
    ctx.restore();
  }

  function baseGradient(ctx, w, h, S) {
    const [r1, g1, b1] = S.atm.rgb1, [r2, g2, b2] = S.atm.rgb2, [r3, g3, b3] = S.atm.rgb3;
    const ox = S.origin[0] * w, oy = S.origin[1] * h;
    const g = ctx.createRadialGradient(ox, oy, w * 0.05, ox, oy, Math.max(w, h) * 0.85);
    g.addColorStop(0, `rgba(${r1},${g1},${b1},${0.26 + S.bass * 0.22})`);
    g.addColorStop(0.5, `rgba(${r2},${g2},${b2},${0.16 + S.mid * 0.14})`);
    g.addColorStop(1, `rgba(${Math.round(r3 * 0.18)},${Math.round(g3 * 0.18)},${Math.round(b3 * 0.22)},1)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  // ======================= HUMO =======================
  function renderSmoke(ctx, w, h, dt, S) {
    ctx.clearRect(0, 0, w, h);
    baseGradient(ctx, w, h, S);
    coverUnderlay(ctx, w, h, S, 0.16 + S.bass * 0.08, 2.2);
    const [r1, g1, b1] = S.atm.rgb1, [r2, g2, b2] = S.atm.rgb2, [r3, g3, b3] = S.atm.rgb3;
    const N = smokeSim.size;
    smokeSim.setAmount(0.45 + S.bass * 0.55);
    if (S.beat) {
      smokeSim.kick(0.5 + S.beat * 0.6);
      // Cada golpe exhala humo desde la portada.
      smokeSim.splat(S.origin[0] * (N - 1), S.origin[1] * (N - 1), 0.35 * S.beat, N * 0.06);
    }
    smokeSim.step(Math.min(0.05, dt));
    const [da, db, dc] = smokeSim.dyes;
    const off = ensureSmokeSurface();
    if (off) {
      const px = smokeImage.data;
      for (let i = 0, k = 0; i < da.length; i++, k += 4) {
        const total = da[i] + db[i] + dc[i];
        if (total < 0.02) { px[k + 3] = 0; continue; }
        const inv = 1 / total, lift = Math.min(0.42, total * 0.3) * 255, keep = 1 - lift / 255;
        px[k] = (r1 * da[i] + r2 * db[i] + r3 * dc[i]) * inv * keep + lift;
        px[k + 1] = (g1 * da[i] + g2 * db[i] + g3 * dc[i]) * inv * keep + lift;
        px[k + 2] = (b1 * da[i] + b2 * db[i] + b3 * dc[i]) * inv * keep + lift;
        px[k + 3] = Math.min(0.86, total * 0.6) * 255 * smokeFade[i];
      }
      off.putImageData(smokeImage, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(smokeCanvas, 0, 0, w, h);
    }
    // Chispas: suben, frenan y se apagan; color de la portada donde nacieron.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const m = Math.min(w, h);
    for (let i = 0; i < SPARKS; i++) {
      if (sp.life[i] <= 0) continue;
      sp.life[i] -= dt * 0.75;
      sp.vx[i] *= Math.exp(-dt * 1.6); sp.vy[i] = sp.vy[i] * Math.exp(-dt * 1.6) - dt * 0.12;
      sp.vx[i] += Math.sin(sp.y[i] * 18 + S.phase * 2 + i) * dt * 0.05;
      const x0 = sp.x[i] * w, y0 = sp.y[i] * h;
      sp.x[i] += sp.vx[i] * dt; sp.y[i] += sp.vy[i] * dt;
      const a = Math.max(0, sp.life[i]);
      ctx.strokeStyle = sp.col[i];
      ctx.globalAlpha = a * a;
      ctx.lineWidth = 1 + a * 2.2 * (m / 420);
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(sp.x[i] * w, sp.y[i] * h); ctx.stroke();
    }
    ctx.restore();
  }
  function impulseSmoke(x, y, s, S) {
    const N = smokeSim.size;
    const [u, v] = coverUV(S, x, y);
    const rgb = sampleGrid(S.field, u, v, tmp);
    smokeSim.splat(x * (N - 1), y * (N - 1), 1.3 * s, N * 0.09, paletteMix(S, rgb));
    smokeSim.kick(0.8 * s, { x: x * (N - 1), y: y * (N - 1) });
    const col = `rgb(${Math.min(255, rgb[0] * 1.25 + 40) | 0},${Math.min(255, rgb[1] * 1.25 + 40) | 0},${Math.min(255, rgb[2] * 1.25 + 40) | 0})`;
    const n = quality() === 'immersive' ? 34 : 22;
    for (let k = 0; k < n; k++) {
      const i = spNext++ % SPARKS, a = Math.random() * Math.PI * 2, v0 = 0.12 + Math.random() * 0.5 * s;
      sp.x[i] = x; sp.y[i] = y; sp.vx[i] = Math.cos(a) * v0; sp.vy[i] = Math.sin(a) * v0 - 0.1; sp.life[i] = 0.7 + Math.random() * 0.5; sp.col[i] = col;
    }
  }

  // ======================= CAMPO VECTORIAL =======================
  function flowCount() { return quality() === 'immersive' ? FLOW_MAX : 300; }
  function spawnFlow(i, S, nearOrigin) {
    let x, y;
    if (nearOrigin) {
      const a = Math.random() * Math.PI * 2, r = 0.06 + Math.random() * 0.16;
      x = S.origin[0] + Math.cos(a) * r; y = S.origin[1] + Math.sin(a) * r;
    } else { x = Math.random(); y = Math.random(); }
    fl.x[i] = x; fl.y[i] = y; fl.age[i] = 0; fl.max[i] = 1.6 + Math.random() * 2.6;
    const [u, v] = coverUV(S, x, y);
    const c = sampleGrid(S.field, u, v, tmp);
    const boost = 1.35, lift = 36;
    fl.col[i] = `rgb(${Math.min(255, c[0] * boost + lift) | 0},${Math.min(255, c[1] * boost + lift) | 0},${Math.min(255, c[2] * boost + lift) | 0})`;
  }
  function flowAt(S, x, y, out) {
    const ox = S.origin[0], oy = S.origin[1], dx = x - ox, dy = y - oy, r = Math.hypot(dx, dy) + 1e-4;
    const t = S.phase * 0.35;
    // Remolino alrededor de la portada + ondulación + contornos de luz de la portada.
    let fx = -dy / r * 0.9 + dx / r * (0.25 + S.bass * 0.8);
    let fy = dx / r * 0.9 + dy / r * (0.25 + S.bass * 0.8);
    fx += Math.sin(y * 6.3 + t) * 0.55; fy += Math.cos(x * 5.7 - t * 1.1) * 0.55;
    const [u, v] = coverUV(S, x, y), e = 0.03;
    const gx = sampleLum(S.field, u + e, v) - sampleLum(S.field, u - e, v);
    const gy = sampleLum(S.field, u, v + e) - sampleLum(S.field, u, v - e);
    fx += -gy * 9; fy += gx * 9;
    for (const p of pulses) {
      const px = x - p.x, py = y - p.y, d = Math.hypot(px, py) + 1e-3;
      const k = p.s * Math.exp(-p.age * 2.6) * Math.exp(-d * 5) * 9;
      fx += px / d * k; fy += py / d * k;
    }
    const n = Math.hypot(fx, fy) || 1;
    out[0] = fx / n; out[1] = fy / n;
    return out;
  }
  function renderFlow(ctx, w, h, dt, S, fresh) {
    const [r3, g3, b3] = S.atm.rgb3;
    // El velo de abajo nunca llega a borrar del todo (se queda a unos niveles del tono): con otra
    // portada hay que limpiar, o los trazos de la canción anterior siguen ahí.
    if (fresh || flowFieldVersion !== (S.field?.version ?? 0)) {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = `rgb(${Math.round(r3 * 0.12)},${Math.round(g3 * 0.12)},${Math.round(b3 * 0.16)})`;
      ctx.fillRect(0, 0, w, h);
    }
    // Rastro: el lienzo no se borra, se cubre con un velo del tono oscuro de la portada.
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = `rgba(${Math.round(r3 * 0.12)},${Math.round(g3 * 0.12)},${Math.round(b3 * 0.16)},${0.1 + S.trans * 0.06})`;
    ctx.fillRect(0, 0, w, h);
    const count = flowCount();
    if (!flowSeeded || flowFieldVersion !== (S.field?.version ?? 0)) {
      for (let i = 0; i < FLOW_MAX; i++) { spawnFlow(i, S, i % 3 === 0); fl.age[i] = Math.random() * fl.max[i]; }
      flowSeeded = true; flowFieldVersion = S.field?.version ?? 0;
    }
    for (const p of pulses) p.age += dt;
    while (pulses.length && pulses[0].age > 1.6) pulses.shift();
    const speed = (0.05 + S.mid * 0.12 + S.bass * 0.16 + S.trans * 0.22) * dt;
    const v = [0, 0], m = Math.min(w, h);
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1, m / 300) * (1 + S.high * 0.6);
    for (let i = 0; i < count; i++) {
      fl.age[i] += dt;
      if (fl.age[i] > fl.max[i] || fl.x[i] < -0.02 || fl.x[i] > 1.02 || fl.y[i] < -0.02 || fl.y[i] > 1.02) { spawnFlow(i, S, Math.random() < 0.45); continue; }
      flowAt(S, fl.x[i], fl.y[i], v);
      const x0 = fl.x[i] * w, y0 = fl.y[i] * h;
      fl.x[i] += v[0] * speed; fl.y[i] += v[1] * speed;
      const lf = Math.sin(Math.PI * fl.age[i] / fl.max[i]);
      ctx.globalAlpha = 0.25 + lf * 0.65;
      ctx.strokeStyle = fl.col[i];
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(fl.x[i] * w, fl.y[i] * h); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // Rejilla de vectores visible alrededor de cada pulso de campo.
    if (pulses.length) {
      const [r1, g1, b1] = S.atm.rgb1;
      ctx.strokeStyle = `rgb(${r1},${g1},${b1})`;
      for (const p of pulses) {
        const a = Math.max(0, 1 - p.age / 1.6) * p.s;
        if (a <= 0) continue;
        const R = 0.08 + p.age * 0.32, step = 0.035;
        ctx.globalAlpha = a * 0.85; ctx.lineWidth = Math.max(1, m / 380);
        ctx.beginPath();
        for (let gy = p.y - R; gy <= p.y + R; gy += step) for (let gx = p.x - R; gx <= p.x + R; gx += step) {
          const d = Math.hypot(gx - p.x, gy - p.y);
          if (d > R || d < 0.02) continue;
          flowAt(S, gx, gy, v);
          const L = step * 0.42 * (1 - d / R);
          ctx.moveTo(gx * w, gy * h); ctx.lineTo((gx + v[0] * L) * w, (gy + v[1] * L) * h);
        }
        ctx.stroke();
        ctx.beginPath(); ctx.arc(p.x * w, p.y * h, R * m, 0, Math.PI * 2); ctx.globalAlpha = a * 0.35; ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    // Anillo espectral: la onda real de la pista alrededor de la portada.
    const peaks = S.peaks || [], prog = S.progress || 0;
    const count2 = peaks.length ? Math.min(96, peaks.length) : 64;
    const [r1, g1, b1] = S.atm.rgb1, [r2, g2, b2] = S.atm.rgb2;
    const cx = S.origin[0] * w, cy = S.origin[1] * h, baseR = m * (0.27 + S.bass * 0.03);
    ctx.lineWidth = Math.max(1.5, m / 220);
    for (let i = 0; i < count2; i++) {
      const ratio = i / count2, ang = ratio * Math.PI * 2 - Math.PI / 2;
      const pv = peaks.length ? (peaks[Math.min(peaks.length - 1, Math.floor(ratio * peaks.length))] || 0.1) : 0.15;
      const near = Math.abs(ratio - prog) < 0.04 ? 1 + S.trans * 1.2 : 1;
      const len = m * 0.11 * pv * near;
      ctx.strokeStyle = ratio <= prog ? `rgba(${r1},${g1},${b1},.9)` : `rgba(${r2},${g2},${b2},.38)`;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * baseR, cy + Math.sin(ang) * baseR);
      ctx.lineTo(cx + Math.cos(ang) * (baseR + len), cy + Math.sin(ang) * (baseR + len));
      ctx.stroke();
    }
  }
  function impulseFlow(x, y, s) {
    pulses.push({ x, y, age: 0, s });
    if (pulses.length > 4) pulses.shift();
  }

  // ======================= LITOGRAFÍA =======================
  function stepMesh(dt, S) {
    const L = meshL, C = meshC;
    const sub = Math.max(1, Math.ceil(dt / (1 / 90)));
    const h = dt / sub, k = 900, spring = 55, damp = 2.6;
    for (let s = 0; s < sub; s++) {
      for (let l = 0; l < L; l++) for (let c = 0; c < C; c++) {
        const i = c + l * C;
        const left = c > 0 ? disp[i - 1] : 0, right = c < C - 1 ? disp[i + 1] : 0;
        const up = l > 0 ? disp[i - C] : 0, down = l < L - 1 ? disp[i + C] : 0;
        // Acoplamiento horizontal fuerte (la línea es una cuerda) y vertical débil (malla).
        const lap = (left + right - 2 * disp[i]) + 0.35 * (up + down - 2 * disp[i]);
        vel[i] += (lap * k / C - spring * disp[i] - damp * vel[i]) * h;
      }
      for (let i = 0; i < L * C; i++) disp[i] += vel[i] * h;
    }
  }
  function kickMesh(x, y, s, radius = 0.12) {
    if (!disp) return;
    const L = meshL, C = meshC;
    for (let l = 0; l < L; l++) {
      const ly = 0.1 + 0.8 * (l / (L - 1));
      for (let c = 0; c < C; c++) {
        const lx = 0.06 + 0.88 * (c / (C - 1));
        const d2 = ((lx - x) ** 2 + (ly - y) ** 2) / (radius * radius);
        if (d2 < 6) vel[c + l * C] += s * 7 * Math.exp(-d2);
      }
    }
  }
  function renderLitho(ctx, w, h, dt, S) {
    ensureMesh();
    if (S.beat) kickMesh(S.origin[0], S.origin[1] + 0.12, 0.18 * S.beat, 0.1);
    stepMesh(Math.min(0.05, dt), S);
    const [r3, g3, b3] = S.atm.rgb3, [r1, g1, b1] = S.atm.rgb1;
    const bg = `rgb(${Math.round(r3 * 0.1 + 10)},${Math.round(g3 * 0.1 + 9)},${Math.round(b3 * 0.12 + 12)})`;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    const L = meshL, C = meshC, peaks = S.peaks || [], prog = S.progress || 0;
    const spacing = h * 0.8 / (L - 1);
    const xs = new Float32Array(C), ys = new Float32Array(C);
    ctx.lineJoin = 'round';
    for (let l = 0; l < L; l++) {
      const ly = 0.1 + 0.8 * (l / (L - 1));
      const yBase = ly * h;
      for (let c = 0; c < C; c++) {
        const lx = 0.06 + 0.88 * (c / (C - 1));
        const env = Math.sin(Math.PI * (c / (C - 1))) ** 1.6;
        const [u, v] = coverUV(S, lx, ly, 0.62);
        const relief = (sampleLum(S.field, u, v) - 0.25) * spacing * (3.2 + S.bass * 2.2) * env;
        const pi = peaks.length ? Math.min(peaks.length - 1, Math.floor(((c / (C - 1)) * 0.25 + prog) % 1 * peaks.length)) : 0;
        const breath = (peaks[pi] || 0.15) * spacing * (0.6 + S.mid * 1.4) * env * Math.sin(S.phase * 1.3 + l * 0.55 + c * 0.2);
        xs[c] = lx * w;
        ys[c] = yBase - Math.max(0, relief) - breath - disp[c + l * C] * spacing;
      }
      // Oclusión: cada línea tapa las de atrás (relieve litográfico).
      ctx.beginPath();
      ctx.moveTo(xs[0], ys[0]);
      for (let c = 1; c < C; c++) ctx.lineTo(xs[c], ys[c]);
      ctx.lineTo(xs[C - 1], yBase + spacing * 2); ctx.lineTo(xs[0], yBase + spacing * 2); ctx.closePath();
      ctx.fillStyle = bg; ctx.fill();
      const hot = Math.abs(ly - S.origin[1]) < 0.06;
      if (hot) ctx.strokeStyle = `rgba(${r1},${g1},${b1},.95)`;
      else {
        const grad = ctx.createLinearGradient(xs[0], 0, xs[C - 1], 0);
        for (let k = 0; k <= 6; k++) {
          const [u, v] = coverUV(S, 0.06 + 0.88 * (k / 6), ly, 0.62);
          const c = sampleGrid(S.field, u, v, tmp), m = (c[0] + c[1] + c[2]) / 3;
          const f = (x) => Math.round(Math.min(255, (m + (x - m) * 1.25) * 0.88 + 255 * 0.12));
          grad.addColorStop(k / 6, `rgba(${f(c[0])},${f(c[1])},${f(c[2])},.85)`);
        }
        ctx.strokeStyle = grad;
      }
      ctx.lineWidth = hot ? 2 : 1.25;
      ctx.beginPath();
      ctx.moveTo(xs[0], ys[0]);
      for (let c2 = 1; c2 < C; c2++) ctx.lineTo(xs[c2], ys[c2]);
      ctx.stroke();
    }
  }

  // ======================= RESPALDO SIN WEBGL =======================
  function renderFallback(ctx, w, h, dt, S) {
    const [r1, g1, b1] = S.atm.rgb1, [r2, g2, b2] = S.atm.rgb2;
    ctx.clearRect(0, 0, w, h);
    baseGradient(ctx, w, h, S);
    coverUnderlay(ctx, w, h, S, S.env === 'chrome' ? 0.32 : 0.22, S.env === 'deep_space' ? 3.2 : 2.4);
    const cx = S.origin[0] * w, cy = S.origin[1] * h, m = Math.min(w, h);
    const cfg = { liquid_crystal: [6, 48, 5], obsidian: [5, 6, 0], plasma: [5, 40, 3], deep_space: [3, 64, 0], chrome: [4, 64, 7] }[S.env] || [5, 36, 4];
    for (let i = 0; i < cfg[0]; i++) {
      const rad = m * (0.16 + i * 0.07 + S.bass * 0.04);
      ctx.beginPath();
      for (let s = 0; s <= cfg[1]; s++) {
        const a = (s / cfg[1]) * Math.PI * 2;
        const wob = cfg[2] ? Math.sin(a * cfg[2] + S.phase * (1.2 + i * 0.2)) * (5 + S.mid * 14) : 0;
        const sy = S.env === 'deep_space' ? 0.35 : 1;
        const px = cx + Math.cos(a) * (rad + wob), py = cy + Math.sin(a) * (rad + wob) * sy;
        if (s === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = i % 2 === 0 ? `rgba(${r1},${g1},${b1},${0.34 - i * 0.04 + S.high * 0.18})` : `rgba(${r2},${g2},${b2},${0.26 - i * 0.03 + S.bass * 0.15})`;
      ctx.lineWidth = S.env === 'chrome' ? 2.4 : 1.5;
      ctx.stroke();
    }
    for (const t of S.taps) {
      const lf = 1 - t.age / 1.2;
      if (lf <= 0) continue;
      ctx.beginPath();
      ctx.arc(t.x * w, t.y * h, m * (0.03 + t.age * 0.62), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${r1},${g1},${b1},${(lf * lf * 0.75 * t.s).toFixed(3)})`;
      ctx.lineWidth = 1.5 + lf * 5;
      ctx.stroke();
    }
  }

  return {
    smokeSim,
    render(ctx, w, h, dt, S) {
      const fresh = S.env !== lastEnv;
      lastEnv = S.env;
      if (S.env === 'procedural_smoke') return renderSmoke(ctx, w, h, dt, S);
      if (S.env === 'sound_spectrum') return renderFlow(ctx, w, h, dt, S, fresh);
      if (S.env === 'editorial_minimal') return renderLitho(ctx, w, h, dt, S);
      return renderFallback(ctx, w, h, dt, S);
    },
    impulse(env, x, y, s, S) {
      if (env === 'procedural_smoke') impulseSmoke(x, y, s, S);
      else if (env === 'sound_spectrum') impulseFlow(x, y, s);
      else if (env === 'editorial_minimal') { ensureMesh(); kickMesh(x, y, s); }
    },
    /** Reinicia estado acumulado (cambio de ambiente). */
    reset() { lastEnv = ''; pulses.length = 0; if (disp) { disp.fill(0); vel.fill(0); } sp.life.fill(0); },
  };
}
