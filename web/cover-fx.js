// ISyMusic — La portada hecha del sistema (no un cuadro encima del fondo).
//
// Un lienzo sobre la portada (más grande que ella, para que la materia pueda salir) dibuja la foto
// a partir de su programa (cover-program.js):
//
//   orbit · Órbita     la foto es un disco de materia. En reposo se ve nítida; el borde se deshace
//                      en polvo que entra en órbita siguiendo el flujo de la propia imagen, los golpes
//                      arrancan polvo de los bordes fuertes y el dedo dispersa los píxeles, que
//                      vuelven a su sitio con muelles. Donde falta un píxel se ve el espacio.
//   litho · Malla      la foto grabada en líneas: el grosor es la luz, el color es el de la foto a lo
//                      largo de cada línea, el relieve sale de la luz y la malla es elástica (el dedo
//                      y los golpes la deforman, y con ella la foto).
//
// Fuera de esos ambientes, en calidad Minimalista o sin programa, no hace nada y la portada DOM se
// ve como siempre.

import { createBeatFollower } from './pulse.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const MODES = { deep_space: 'orbit', editorial_minimal: 'litho' };
const MARGIN = 0.22; // el lienzo sobresale este tanto (fracción de la portada) por cada lado

export function fxModeFor(env, quality) {
  return quality === 'minimal' ? null : (MODES[env] || null);
}

/** Muestreo bilineal de un canal de luz n×n en coordenadas de portada (fuera de 0..1 se pega al borde). */
export function lumAt(program, u, v) {
  const n = program.size, L = program.lum;
  const x = Math.min(n - 1.001, Math.max(0, u * n - 0.5)), y = Math.min(n - 1.001, Math.max(0, v * n - 0.5));
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
  return (L[x0 + y0 * n] * (1 - fx) + L[x0 + 1 + y0 * n] * fx) * (1 - fy) + (L[x0 + (y0 + 1) * n] * (1 - fx) + L[x0 + 1 + (y0 + 1) * n] * fx) * fy;
}
export function rgbAt(program, u, v, out = [0, 0, 0]) {
  const n = program.size, g = program.rgb;
  const x = Math.min(n - 1, Math.max(0, (u * n) | 0)), y = Math.min(n - 1, Math.max(0, (v * n) | 0)), i = (x + y * n) * 3;
  out[0] = g[i]; out[1] = g[i + 1]; out[2] = g[i + 2];
  return out;
}
/** Color vivo para dibujar sobre fondo oscuro: algo más saturado y sin negros muertos. */
export function vivid([r, g, b], lift = 0.12, sat = 1.18) {
  const m = (r + g + b) / 3;
  const f = (c) => Math.round(Math.min(255, (m + (c - m) * sat) * (1 - lift) + 255 * lift));
  return [f(r), f(g), f(b)];
}

/** Rejilla n×n {size, rgb, lum} de una imagen (para muestrear con más detalle que el programa). */
function gridFrom(img, n) {
  const c = document.createElement('canvas'); c.width = c.height = n;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, n, n);
  const d = x.getImageData(0, 0, n, n).data, rgb = new Uint8Array(n * n * 3), lum = new Float32Array(n * n);
  for (let i = 0, k = 0; i < n * n; i++, k += 4) { rgb[i * 3] = d[k]; rgb[i * 3 + 1] = d[k + 1]; rgb[i * 3 + 2] = d[k + 2]; lum[i] = (0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2]) / 255; }
  return { size: n, rgb, lum };
}

export function createCoverFx({ art, cover, getSignal = () => null, getQuality = () => 'dynamic', getMaxFps = () => 30 }) {
  const canvas = document.createElement('canvas');
  canvas.className = 'p-cover-fx';
  canvas.setAttribute('aria-hidden', 'true');
  art.append(canvas);
  const ctx = canvas.getContext('2d');
  const follow = createBeatFollower();
  const reducedQ = matchMedia('(prefers-reduced-motion: reduce)');

  let env = '', field = null, prog = null, open = false, visible = !document.hidden;
  let mode = null, raf = 0, last = 0, W = 0, H = 0, dpr = 1;
  let box = { x: 0, y: 0, s: 1 };            // portada dentro del lienzo, px CSS
  const stats = { frames: 0, awake: 0, emitted: 0, bursts: 0, touches: 0, mode: null };

  // ---------------- órbita: estado por átomo ----------------
  let n = 0, A = 0, ox, oy, vx, vy, free, awake, inDisc, rimList, edgeList, colA, colB;
  let disc = null, discKey = '';
  function buildAtoms() {
    n = prog.size; A = n * n;
    ox = new Float32Array(A); oy = new Float32Array(A); vx = new Float32Array(A); vy = new Float32Array(A);
    free = new Float32Array(A); awake = new Uint8Array(A); inDisc = new Uint8Array(A);
    colA = new Array(A); colB = new Array(A);
    const rim = [], edges = [];
    for (let i = 0; i < A; i++) {
      const u = prog.atoms.x[i] - 0.5, v = prog.atoms.y[i] - 0.5, r = Math.max(Math.abs(u), Math.abs(v));
      inDisc[i] = 1;
      if (r > 0.42) rim.push(i); // el contorno (misma forma que la portada) es lo que se deshace
      if (prog.edge[i] > 0.35) edges.push(i);
      const c = [prog.rgb[i * 3], prog.rgb[i * 3 + 1], prog.rgb[i * 3 + 2]];
      colA[i] = `rgb(${c[0]},${c[1]},${c[2]})`;
      const b = vivid(c, 0.28, 1.3);
      colB[i] = `rgb(${b[0]},${b[1]},${b[2]})`;
    }
    // El fondo se desprende antes que la figura.
    rimList = Int32Array.from(rim.sort((a, b) => prog.figure[a] - prog.figure[b]));
    edgeList = Int32Array.from(edges);
  }
  function wake(i, f, ux, uy) { awake[i] = 1; free[i] = Math.max(free[i], f); vx[i] += ux; vy[i] += uy; }
  function emit(i, speed = 1) {
    const hx = prog.atoms.x[i] + ox[i] - 0.5, hy = prog.atoms.y[i] + oy[i] - 0.5, r = Math.max(0.05, Math.hypot(hx, hy));
    const v = Math.sqrt(G / r) * speed;
    wake(i, 2.2 + Math.random() * 3.2, (-hy / r) * v, (hx / r) * v);
    stats.emitted++;
  }
  const G = 0.3;
  let emitAcc = 0;
  function stepOrbit(dt, sig, beat) {
    const playing = !!sig?.active;
    // Polvo del borde: más con los graves.
    emitAcc += dt * (playing ? 8 + 120 * (sig.bass || 0) + 40 * (sig.mid || 0) : 2);
    while (emitAcc >= 1 && rimList.length) { emitAcc -= 1; const k = Math.min(rimList.length - 1, (Math.random() ** 2 * rimList.length) | 0); const i = rimList[k]; if (!free[i]) emit(i, 0.85 + Math.random() * 0.3); }
    // Golpe: los bordes fuertes de la imagen sueltan una ráfaga hacia fuera.
    if (beat > 0 && edgeList.length) {
      stats.bursts++;
      const cnt = Math.round(5 + 16 * beat);
      for (let k = 0; k < cnt; k++) {
        const i = edgeList[(Math.random() * edgeList.length) | 0];
        const hx = prog.atoms.x[i] - 0.5, hy = prog.atoms.y[i] - 0.5, r = Math.max(0.05, Math.hypot(hx, hy));
        wake(i, 0.45 + beat * 0.5, (hx / r) * 0.35 * beat, (hy / r) * 0.35 * beat);
      }
    }
    let count = 0;
    const ang = prog.flow.angle, coh = prog.flow.coherence;
    for (let i = 0; i < A; i++) {
      if (!awake[i]) continue;
      count++;
      const px = prog.atoms.x[i] + ox[i] - 0.5, py = prog.atoms.y[i] + oy[i] - 0.5;
      if (free[i] > 0) {
        const r = Math.max(0.1, Math.hypot(px, py)), g = G / (r * r * r);
        vx[i] -= px * g * dt; vy[i] -= py * g * dt;
        // El polvo sigue los trazos de la propia imagen (campo de flujo en su punto de origen).
        const c = coh[i] * 0.22 * dt;
        let fx = Math.cos(ang[i]), fy = Math.sin(ang[i]);
        if (fx * vx[i] + fy * vy[i] < 0) { fx = -fx; fy = -fy; }
        vx[i] += fx * c; vy[i] += fy * c;
        free[i] -= dt;
        if (r > 0.98) free[i] = 0;
      } else {
        vx[i] += (-26 * ox[i] - 7.5 * vx[i]) * dt; vy[i] += (-26 * oy[i] - 7.5 * vy[i]) * dt;
      }
      ox[i] += vx[i] * dt; oy[i] += vy[i] * dt;
      if (free[i] <= 0 && Math.abs(ox[i]) + Math.abs(oy[i]) < 0.0015 && Math.abs(vx[i]) + Math.abs(vy[i]) < 0.01) { awake[i] = 0; ox[i] = oy[i] = vx[i] = vy[i] = free[i] = 0; }
    }
    stats.awake = count;
  }
  function ensureDisc() {
    const s = Math.round(box.s * dpr), key = `${s}|${field?.version}`;
    if (key === discKey) return disc;
    discKey = key;
    disc = document.createElement('canvas'); disc.width = disc.height = Math.max(2, s);
    const d = disc.getContext('2d');
    d.drawImage(field.image, 0, 0, s, s);
    // Misma forma que la portada en todos los ambientes, con el borde que se deshace en polvo.
    d.globalCompositeOperation = 'destination-in';
    for (const horizontal of [true, false]) {
      const g = horizontal ? d.createLinearGradient(0, 0, s, 0) : d.createLinearGradient(0, 0, 0, s);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.05, 'rgba(0,0,0,1)'); g.addColorStop(0.95, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      d.fillStyle = g; d.fillRect(0, 0, s, s);
    }
    return disc;
  }
  function drawOrbit(sig) {
    const { x: bx, y: by, s } = box, cell = s / n;
    // Halo: el color dominante de la foto, no un color de tema.
    const top = prog.regions[0]?.rgb || [120, 90, 200];
    const glow = ctx.createRadialGradient(bx + s / 2, by + s / 2, s * 0.3, bx + s / 2, by + s / 2, s * (0.72 + (sig?.bass || 0) * 0.08));
    glow.addColorStop(0, `rgba(${top[0]},${top[1]},${top[2]},0.28)`); glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
    ctx.drawImage(ensureDisc(), bx, by, s, s);
    // Huecos donde la materia se fue: se ve el espacio de detrás.
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    let holes = 0;
    for (let i = 0; i < A; i++) {
      if (!awake[i] || !inDisc[i] || Math.abs(ox[i]) + Math.abs(oy[i]) < 0.6 / n) continue;
      ctx.rect(bx + (prog.atoms.x[i] * s) - cell / 2, by + (prog.atoms.y[i] * s) - cell / 2, cell, cell); holes++;
    }
    if (holes) { ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fill(); }
    ctx.globalCompositeOperation = 'source-over';
    // La materia en movimiento: primero la que vuelve (es la foto), luego la que orbita (brilla, aditiva).
    for (let pass = 0; pass < 2; pass++) {
      ctx.globalCompositeOperation = pass ? 'lighter' : 'source-over';
      const sz = cell * (pass ? 0.5 : 1.05);
      for (let i = 0; i < A; i++) {
        if (!awake[i] || !inDisc[i] || (free[i] > 0) !== (pass === 1)) continue;
        ctx.fillStyle = pass ? colB[i] : colA[i];
        ctx.fillRect(bx + (prog.atoms.x[i] + ox[i]) * s - sz / 2, by + (prog.atoms.y[i] + oy[i]) * s - sz / 2, sz, sz);
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // ---------------- malla: líneas elásticas que graban la foto ----------------
  let ML = 0, MC = 0, disp = null, dvel = null, paper = null, paperKey = '', hi = null;
  const U0 = -0.16, U1 = 1.16, V0 = -0.1, V1 = 1.1;
  function ensureMesh() {
    const L = getQuality() === 'immersive' ? 72 : 60, C = 96;
    if (L === ML && C === MC) return;
    ML = L; MC = C; disp = new Float32Array(L * C); dvel = new Float32Array(L * C);
  }
  function kickMesh(u, v, s, radius = 0.14) {
    ensureMesh();
    for (let l = 0; l < ML; l++) {
      const lv = V0 + (V1 - V0) * (l / (ML - 1));
      for (let c = 0; c < MC; c++) {
        const lu = U0 + (U1 - U0) * (c / (MC - 1)), d2 = ((lu - u) ** 2 + (lv - v) ** 2) / (radius * radius);
        if (d2 < 6) dvel[c + l * MC] += s * 9 * Math.exp(-d2);
      }
    }
  }
  function stepMesh(dt) {
    const sub = 2, h = dt / sub, L = ML, C = MC;
    for (let s = 0; s < sub; s++) {
      for (let l = 0; l < L; l++) for (let c = 0; c < C; c++) {
        const i = c + l * C;
        const lap = ((c > 0 ? disp[i - 1] : 0) + (c < C - 1 ? disp[i + 1] : 0) - 2 * disp[i]) + 0.45 * ((l > 0 ? disp[i - C] : 0) + (l < L - 1 ? disp[i + C] : 0) - 2 * disp[i]);
        dvel[i] += (lap * 260 - 30 * disp[i] - 2.4 * dvel[i]) * h;
      }
      for (let i = 0; i < L * C; i++) disp[i] += dvel[i] * h;
    }
  }
  function ensurePaper() {
    const key = `${Math.round(W)}x${Math.round(H)}|${field?.version}`;
    if (key === paperKey) return paper;
    paperKey = key;
    paper = document.createElement('canvas'); paper.width = Math.max(2, Math.round(W)); paper.height = Math.max(2, Math.round(H));
    const p = paper.getContext('2d');
    // Papel oscuro teñido con la región más grande de la foto; bordes que se funden con el fondo.
    const base = prog.regions[0]?.rgb || [20, 20, 30];
    p.fillStyle = `rgb(${Math.round(base[0] * 0.12 + 8)},${Math.round(base[1] * 0.12 + 8)},${Math.round(base[2] * 0.14 + 10)})`;
    p.fillRect(0, 0, W, H);
    p.globalCompositeOperation = 'destination-in';
    const fade = (x0, x1, horizontal) => {
      const g = horizontal ? p.createLinearGradient(x0, 0, x1, 0) : p.createLinearGradient(0, x0, 0, x1);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.18, 'rgba(0,0,0,1)'); g.addColorStop(0.82, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      p.fillStyle = g; p.fillRect(0, 0, W, H);
    };
    fade(box.x - box.s * 0.14, box.x + box.s * 1.14, true);
    fade(box.y - box.s * 0.1, box.y + box.s * 1.1, false);
    return paper;
  }
  const tmp = [0, 0, 0];
  function drawLitho(dt, sig, beat, still) {
    ensureMesh();
    if (beat > 0) kickMesh(0.5, 0.5, 0.12 * beat, 0.2);
    if (!still) stepMesh(Math.min(0.033, dt));
    const { x: bx, y: by, s } = box, L = ML, C = MC;
    ctx.drawImage(ensurePaper(), 0, 0, W, H);
    const sp = (s * (V1 - V0)) / (L - 1);
    const bass = sig?.bass || 0, mid = sig?.mid || 0, phase = performance.now() / 1000;
    const top = new Float32Array(C), bot = new Float32Array(C), xs = new Float32Array(C);
    for (let l = 0; l < L; l++) {
      const v = V0 + (V1 - V0) * (l / (L - 1));
      const fv = clamp01(Math.min(v - V0, V1 - v) / 0.1);
      for (let c = 0; c < C; c++) {
        const u = U0 + (U1 - U0) * (c / (C - 1));
        const fade = Math.min(fv, clamp01(Math.min(u - U0, U1 - u) / 0.16));
        const lum = lumAt(hi, clamp01(u), clamp01(v));
        // Fuera de la portada las líneas se adelgazan hasta desaparecer: sin marco rectangular.
        const out = Math.hypot(Math.max(0, -u, u - 1), Math.max(0, -v, v - 1));
        const inside = Math.exp(-out / 0.045);
        const thick = sp * (0.1 + 0.78 * Math.pow(lum, 0.85)) * fade * inside * (1 + bass * 0.25);
        const relief = (lum - 0.35) * sp * 1.3 * fade * inside;
        const breath = still ? 0 : Math.sin(phase * 2.1 + l * 0.42 + c * 0.17) * sp * 0.18 * mid * fade;
        const y = by + v * s - relief - disp[c + l * C] * sp - breath;
        xs[c] = bx + u * s; top[c] = y - thick / 2; bot[c] = y + thick / 2 + 0.35 * inside * fade;
      }
      // Color de la foto a lo largo de la línea (no un color por línea).
      const g = ctx.createLinearGradient(xs[0], 0, xs[C - 1], 0);
      for (let k = 0; k <= 28; k++) {
        const u = U0 + (U1 - U0) * (k / 28), c = vivid(rgbAt(hi, clamp01(u), clamp01(v), tmp), 0.1, 1.2);
        g.addColorStop(k / 28, `rgb(${c[0]},${c[1]},${c[2]})`);
      }
      ctx.beginPath();
      ctx.moveTo(xs[0], top[0]);
      for (let c = 1; c < C; c++) ctx.lineTo(xs[c], top[c]);
      for (let c = C - 1; c >= 0; c--) ctx.lineTo(xs[c], bot[c]);
      ctx.closePath();
      ctx.fillStyle = g; ctx.fill();
    }
  }

  // ---------------- bucle ----------------
  function measure() {
    const r = canvas.getBoundingClientRect(), c = cover.getBoundingClientRect();
    if (!r.width || !c.width) return false;
    dpr = Math.min(2, devicePixelRatio || 1);
    const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
    if (w !== canvas.width || h !== canvas.height) { canvas.width = w; canvas.height = h; discKey = paperKey = ''; }
    W = r.width; H = r.height;
    box = { x: c.left - r.left, y: c.top - r.top, s: Math.min(c.width, c.height) };
    return true;
  }
  function frame(now) {
    raf = 0;
    if (!mode || !prog || !open || !visible) return;
    const maxFps = getMaxFps();
    if (last && now - last < 1000 / Math.max(1, maxFps) - 2) { raf = requestAnimationFrame(frame); return; }
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60; last = now;
    if (!measure()) { raf = requestAnimationFrame(frame); return; }
    const still = reducedQ.matches || maxFps <= 0;
    const sig = getSignal();
    const beat = still ? 0 : follow(sig);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (mode === 'orbit') { if (!still) stepOrbit(dt, sig, beat); drawOrbit(sig); }
    else drawLitho(dt, sig, beat, still);
    stats.frames++;
    if (!still) raf = requestAnimationFrame(frame); else last = 0;
  }
  function sync() {
    const next = prog && field?.image ? fxModeFor(env, getQuality()) : null;
    if (next !== mode) {
      mode = next; stats.mode = mode;
      if (awake) { awake.fill(0); ox.fill(0); oy.fill(0); vx.fill(0); vy.fill(0); free.fill(0); }
      if (disp) { disp.fill(0); dvel.fill(0); }
    }
    art.classList.toggle('fx-on', !!mode);
    art.dataset.fx = mode || '';
    if (!mode) { ctx.clearRect(0, 0, canvas.width, canvas.height); return; }
    last = 0;
    if (!raf && open && visible) raf = requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', () => { visible = !document.hidden; sync(); });
  reducedQ.addEventListener?.('change', sync);

  return {
    setEnvironment(id) { env = id; sync(); },
    setQuality() { sync(); },
    setField(f) {
      field = f || null; prog = field?.program || null; discKey = paperKey = ''; hi = prog;
      if (prog) {
        buildAtoms();
        try { hi = gridFrom(field.image, 128) || prog; } catch { hi = prog; }
      }
      sync();
    },
    setOpen(o) { open = !!o; sync(); },
    /** Toque en pantalla (px de cliente). Devuelve true si cayó sobre la materia de la portada. */
    impulse(clientX, clientY, s = 1) {
      if (!mode || !prog || !measure()) return false;
      const r = canvas.getBoundingClientRect();
      const u = (clientX - r.left - box.x) / box.s, v = (clientY - r.top - box.y) / box.s;
      if (u < -MARGIN || u > 1 + MARGIN || v < -MARGIN || v > 1 + MARGIN) return false;
      stats.touches++;
      if (mode === 'orbit') {
        const R = 0.17;
        for (let i = 0; i < A; i++) {
          if (!inDisc[i]) continue;
          const dx = prog.atoms.x[i] + ox[i] - u, dy = prog.atoms.y[i] + oy[i] - v, d = Math.hypot(dx, dy);
          if (d > R) continue;
          const f = (1 - d / R) ** 1.5 * s, k = 1 / Math.max(0.02, d);
          wake(i, 0.25 + f * 0.6, (dx * k * 0.8 - dy * k * 0.45) * f, (dy * k * 0.8 + dx * k * 0.45) * f);
        }
      } else kickMesh(u, v, 2.6 * s, 0.15);
      sync();
      if (!raf) raf = requestAnimationFrame(frame);
      return u >= 0 && u <= 1 && v >= 0 && v <= 1;
    },
    get mode() { return mode; },
    stats() { return { ...stats, summary: prog?.summary || null }; },
  };
}
