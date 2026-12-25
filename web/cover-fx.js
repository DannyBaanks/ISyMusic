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
//   water · Líquido    la foto bajo una lámina de agua: ondas reales (ecuación de onda) que la
//                      refractan; el dedo y el bombo dejan caer gotas.
//   mercury · Mercurio la foto reflejada en metal líquido: abolladuras viscosas que se rellenan despacio
//                      y ondas estacionarias con los graves.
//   shards · Cristal   la foto como vitral de facetas: el toque la fractura, los trozos saltan y giran,
//                      y las grietas brillan con el color más vivo de la portada antes de soldarse.
//   charge · Plasma    la foto cargada: los canales de color se separan con la energía y los bordes
//                      fuertes de la imagen lanzan rayos hacia tu dedo y hacia fuera con cada golpe.
//   smoke · Humo       la foto entera es humo (photo-smoke.js): ondula con la música, se evapora por
//                      arriba y cada voluta lleva el color exacto de su trozo de foto; donde tocas se
//                      deshace en una nube y vuelve a formarse.
//   spectrum · Vector  la foto cortada en columnas que son un ecualizador: graves a la izquierda,
//                      agudos a la derecha, y el dedo las lanza hacia arriba.
//
// En calidad Minimalista, en el ambiente Portada (fondo a pantalla completa) o sin programa no hace
// nada y la portada DOM se ve como siempre.

import { createRelief } from './cover-relief.js';
import { createBeatFollower } from './pulse.js';
import { createHitFollower } from './choreo.js';
import { createPhotoSmoke, smokeLayout, SMOKE_FADE } from './photo-smoke.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const MODES = {
  deep_space: 'orbit', editorial_minimal: 'litho', liquid_crystal: 'water', chrome: 'mercury',
  obsidian: 'shards', plasma: 'charge', procedural_smoke: 'smoke', sound_spectrum: 'spectrum',
};
export const FX_MODES = Object.freeze({ ...MODES });
const MARGIN = 0.22; // alcance de interacción fuera del material

export const SPECTRUM_MAX_LIFT = 0.06;

/**
 * Altura objetivo de una columna del campo espectral (fracción del lado), con margen:
 * una canción fuerte y pareja se queda a media altura; solo lo que sube por encima de su
 * propio promedio reciente llega al tope. Antes cualquier canción fuerte las pegaba arriba.
 */
export function spectrumTarget(level, average) {
  const lev = Math.max(0, level || 0), avg = Math.max(0, average || 0);
  const body = lev / (lev + 0.7);
  const rise = Math.max(0, Math.min(1, (lev - avg) / 0.35));
  return SPECTRUM_MAX_LIFT * Math.min(1, 0.6 * body + 0.55 * rise);
}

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

/** Versión n×n promediada por cajas de una rejilla {size, rgb} (la foto difusa de las volutas). */
function downsample(g, n) {
  const m = g.size, rgb = new Uint8Array(n * n * 3), acc = new Float32Array(n * n * 4);
  for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) {
    const j = (((x * n) / m) | 0) + (((y * n) / m) | 0) * n, i = (x + y * m) * 3;
    acc[j * 4] += g.rgb[i]; acc[j * 4 + 1] += g.rgb[i + 1]; acc[j * 4 + 2] += g.rgb[i + 2]; acc[j * 4 + 3]++;
  }
  for (let j = 0; j < n * n; j++) { const c = acc[j * 4 + 3] || 1; for (let k = 0; k < 3; k++) rgb[j * 3 + k] = acc[j * 4 + k] / c; }
  return { size: n, rgb };
}

/** Rejilla n×n {size, rgb, lum} de una imagen (para muestrear con más detalle que el programa). */
function gridFrom(img, n) {
  const c = document.createElement('canvas'); c.width = c.height = n;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, n, n);
  const d = x.getImageData(0, 0, n, n).data, rgb = new Uint8Array(n * n * 3), lum = new Float32Array(n * n);
  for (let i = 0, k = 0; i < n * n; i++, k += 4) { rgb[i * 3] = d[k]; rgb[i * 3 + 1] = d[k + 1]; rgb[i * 3 + 2] = d[k + 2]; lum[i] = (0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2]) / 255; }
  return { size: n, rgb, lum };
}

// La materia usa el ancho completo sin recortar los lados de la imagen ni deformarla.
// La carátula DOM aporta únicamente el centro vertical; sus transformaciones no definen el tamaño.
export function coverSurface(width, height, centerY = height / 2) {
  if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) return null;
  const side = width;
  const pixelRatio = Math.min(2, 960 / Math.max(width, height));
  const y = height >= side ? Math.max(0, Math.min(height - side, centerY - side / 2)) : (height - side) / 2;
  return { x: 0, y, side, pixelRatio,
    bufferWidth: Math.max(1, Math.round(width * pixelRatio)),
    bufferHeight: Math.max(1, Math.round(height * pixelRatio)) };
}

export function createCoverFx({ art, cover, surface, getSignal = () => null, getQuality = () => 'dynamic', getMaxFps = () => 30, onLayout = () => {} }) {
  const canvas = document.createElement('canvas');
  canvas.className = 'p-cover-fx';
  canvas.setAttribute('aria-hidden', 'true');
  surface.insertBefore(canvas, surface.querySelector('.p-stage-vignette'));
  const ctx = canvas.getContext('2d');
  const follow = createBeatFollower(), followHits = createHitFollower();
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
    const key = `${Math.round(W * dpr)}x${Math.round(H * dpr)}|${field?.version}`;
    if (key === paperKey) return paper;
    paperKey = key;
    paper = document.createElement('canvas'); paper.width = Math.max(2, Math.round(W * dpr)); paper.height = Math.max(2, Math.round(H * dpr));
    const p = paper.getContext('2d');
    p.setTransform(dpr, 0, 0, dpr, 0, 0);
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

  // ---------------- común: la portada nítida con la forma de la tarjeta ----------------
  let tile = null, tileKey = '', radius = 18;
  function ensureTile() {
    const s = Math.max(2, Math.round(box.s * dpr)), key = `${s}|${field?.version}|${radius}`;
    if (key === tileKey) return tile;
    tileKey = key; chanKey = metalKey = '';
    tile = document.createElement('canvas'); tile.width = tile.height = s;
    const t = tile.getContext('2d');
    t.drawImage(field.image, 0, 0, s, s);
    t.globalCompositeOperation = 'destination-in';
    roundRect(t, 0, 0, s, s, radius * dpr); t.fill();
    return tile;
  }
  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    if (c.roundRect) { c.roundRect(x, y, w, h, r); return; }
    c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  function hotColor() {
    // El color más vivo de la portada (región con más saturación), aclarado: es la «incandescencia».
    let best = prog.regions[0]?.rgb || [255, 160, 90], bs = -1;
    for (const r of prog.regions) {
      const [a, b, c] = r.rgb, mx = Math.max(a, b, c), mn = Math.min(a, b, c), sat = mx ? (mx - mn) / mx : 0;
      const score = sat * (0.4 + r.share) * (mx / 255 + 0.3);
      if (score > bs) { bs = score; best = r.rgb; }
    }
    return vivid(best, 0.3, 1.5);
  }
  function halo(sig, alpha = 0.22) {
    const { x: bx, y: by, s } = box, top = prog.regions[0]?.rgb || [120, 90, 200];
    const g = ctx.createRadialGradient(bx + s / 2, by + s / 2, s * 0.35, bx + s / 2, by + s / 2, s * (0.7 + (sig?.bass || 0) * 0.08));
    g.addColorStop(0, `rgba(${top[0]},${top[1]},${top[2]},${alpha})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }

  // ---------------- agua y mercurio: un campo de alturas sobre la foto ----------------
  const HG = 56;
  const hh = new Float32Array(HG * HG), hv = new Float32Array(HG * HG);
  function drop(u, v, amp, r = 2.4) {
    const cx = u * (HG - 1), cy = v * (HG - 1), R = Math.ceil(r * 2.5);
    for (let y = Math.max(1, (cy - R) | 0); y <= Math.min(HG - 2, (cy + R) | 0); y++)
      for (let x = Math.max(1, (cx - R) | 0); x <= Math.min(HG - 2, (cx + R) | 0); x++) {
        const d2 = ((x - cx) ** 2 + (y - cy) ** 2) / (r * r);
        if (d2 < 6) hh[x + y * HG] += amp * Math.exp(-d2);
      }
  }
  function stepWater(dt) {
    const sub = 3, h = dt / sub;
    for (let s = 0; s < sub; s++) {
      for (let y = 1; y < HG - 1; y++) for (let x = 1; x < HG - 1; x++) {
        const i = x + y * HG, lap = hh[i - 1] + hh[i + 1] + hh[i - HG] + hh[i + HG] - 4 * hh[i];
        hv[i] += (lap * 700 - 1.6 * hv[i]) * h;
      }
      for (let i = 0; i < HG * HG; i++) hh[i] += hv[i] * h;
    }
  }
  function stepMercury(dt) {
    // Viscoso: sin inercia, la abolladura se rellena por difusión y se relaja despacio.
    const sub = 2, h = dt / sub;
    for (let s = 0; s < sub; s++) {
      for (let y = 1; y < HG - 1; y++) for (let x = 1; x < HG - 1; x++) {
        const i = x + y * HG, lap = hh[i - 1] + hh[i + 1] + hh[i - HG] + hh[i + HG] - 4 * hh[i];
        hv[i] = lap * 9 - 0.55 * hh[i];
      }
      for (let i = 0; i < HG * HG; i++) hh[i] += hv[i] * h;
    }
  }
  let metal = null, metalKey = '';
  function ensureMetal() {
    const t = ensureTile();
    if (metalKey === tileKey) return metal;
    metalKey = tileKey;
    const s = t.width;
    metal = document.createElement('canvas'); metal.width = metal.height = s;
    const m = metal.getContext('2d');
    m.drawImage(t, 0, 0);
    // Medio desaturada y con brillo de metal: la foto reflejada en mercurio.
    m.globalCompositeOperation = 'saturation'; m.fillStyle = 'rgba(128,128,128,0.55)'; m.fillRect(0, 0, s, s);
    m.globalCompositeOperation = 'soft-light';
    const g = m.createLinearGradient(0, 0, s, s);
    g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.35, 'rgba(90,95,110,0.7)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.85)'); g.addColorStop(1, 'rgba(60,64,80,0.8)');
    m.fillStyle = g; m.fillRect(0, 0, s, s);
    m.globalCompositeOperation = 'destination-in'; m.drawImage(t, 0, 0);
    return metal;
  }
  // La simulación no depende del renderer. Una sola malla interpola la
  // refracción entre las muestras, sin los cortes de los mosaicos originales.
  const sin = new Float32Array(HG), cos = new Float32Array(HG);
  const freq = 3 * Math.PI / (HG - 1);
  for (let i = 0; i < HG; i++) { sin[i] = Math.sin(i * freq); cos[i] = Math.cos(i * freq); }
  let relief, fallbackSlopes, shadeCan, shadeCtx, shadeImg;
  function drawHeight(src, sig, metalMode) {
    if (relief === undefined) {
      try { relief = createRelief(canvas, HG); } catch { relief = null; }
    }
    const slopes = relief?.slopes || (fallbackSlopes ??= new Float32Array(2 * HG * HG));
    const bass = sig?.bass || 0;
    const a = metalMode && bass > 0.02 ? bass * 0.05 * Math.sin(performance.now() * 0.0052) * freq : 0;
    for (let y = 0; y < HG; y++) for (let x = 0; x < HG; x++) {
      const i = x + y * HG;
      slopes[2*i] = (hh[x < HG-1 ? i+1 : i] - hh[x ? i-1 : i]) * 0.5 + a * cos[x] * sin[y];
      slopes[2*i+1] = (hh[y < HG-1 ? i+HG : i] - hh[y ? i-HG : i]) * 0.5 + a * sin[x] * cos[y];
    }
    if (relief) {
      try {
        if (relief.draw(src, box, radius, metalMode)) { stats.relief = 'gl'; return; }
      } catch { /* El lienzo 2D sigue disponible si WebKit rechaza la textura. */ }
      relief.canvas.remove();
      relief = null;
    }
    stats.relief = '2d';
    drawHeight2D(src, slopes, metalMode);
  }
  function drawHeight2D(src, slopes, metalMode) {
    const { x: bx, y: by, s } = box, cell = s / (HG - 1), sc = src.width / s;
    if (!shadeCan) { shadeCan = document.createElement('canvas'); shadeCan.width = shadeCan.height = HG; shadeCtx = shadeCan.getContext('2d'); shadeImg = shadeCtx.createImageData(HG, HG); }
    const px = shadeImg.data;
    ctx.save();
    roundRect(ctx, bx, by, s, s, radius); ctx.clip();
    ctx.drawImage(src, bx, by, s, s);
    const refr = s * (metalMode ? 0.07 : 0.045);
    let any = false;
    for (let y = 0; y < HG; y++) for (let x = 0; x < HG; x++) {
      const i = x + y * HG, p = i * 4;
      const gx = slopes[i * 2], gy = slopes[i * 2 + 1];
      const shade = -(gx * 0.55 + gy * 0.83) * (metalMode ? 6 : 4);
      if (shade > 0) { px[p] = px[p + 1] = px[p + 2] = 255; px[p + 3] = Math.min(255, (metalMode ? shade * shade * 2.2 : shade) * 150); }
      else { px[p] = px[p + 1] = px[p + 2] = metalMode ? 0 : 10; px[p + 3] = Math.min(200, -shade * 110); }
      if (Math.abs(gx) + Math.abs(gy) < 0.004 || x === HG - 1 || y === HG - 1) continue;
      any = true;
      // Refracción: cada celda muestra la foto desplazada por la pendiente del agua/metal.
      const dx = x * cell, dy = y * cell;
      const sx = Math.min(src.width - cell * sc, Math.max(0, (dx + gx * refr) * sc)), sy = Math.min(src.height - cell * sc, Math.max(0, (dy + gy * refr) * sc));
      ctx.drawImage(src, sx, sy, cell * sc, cell * sc, bx + dx, by + dy, cell + 0.6, cell + 0.6);
    }
    if (any || metalMode) {
      shadeCtx.putImageData(shadeImg, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(shadeCan, 0.5, 0.5, HG - 1, HG - 1, bx, by, s, s);
    }
    ctx.restore();
  }
  let rainAcc = 0;
  function frameWater(dt, sig, beat, still) {
    if (!still) {
      if (beat > 0) drop(0.5, 0.5, 0.9 * beat + 0.3, 3.2);
      rainAcc += dt * (sig?.active ? 0.6 + 4 * (sig.high || 0) : 0.15);
      while (rainAcc >= 1) { rainAcc -= 1; drop(0.1 + Math.random() * 0.8, 0.1 + Math.random() * 0.8, 0.25 + Math.random() * 0.25, 1.5); }
      stepWater(dt);
    }
    halo(sig, 0.16);
    drawHeight(ensureTile(), sig, false);
  }
  function frameMercury(dt, sig, beat, still) {
    if (!still) { if (beat > 0) drop(0.5, 0.5, -0.5 * beat, 6); stepMercury(dt); }
    drawHeight(ensureMetal(), still ? null : sig, true);
  }

  // ---------------- obsidiana: vitral de facetas que se fractura ----------------
  let tris = null;
  function buildShards() {
    const P = 5, pts = [];
    for (let y = 0; y <= P; y++) for (let x = 0; x <= P; x++) {
      const edge = x === 0 || y === 0 || x === P || y === P;
      // Jitter estable por portada (de la luz de la propia imagen): mismas facetas para el mismo disco.
      const j1 = edge ? 0 : (lumAt(prog, x / P, y / P) - 0.5) * 0.9, j2 = edge ? 0 : (lumAt(prog, y / P, x / P) - 0.5) * 0.9;
      pts.push([(x + (x === 0 || x === P ? 0 : j1 * 0.8)) / P, (y + (y === 0 || y === P ? 0 : j2 * 0.8)) / P]);
    }
    tris = [];
    for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) {
      const a = pts[x + y * (P + 1)], b = pts[x + 1 + y * (P + 1)], c = pts[x + (y + 1) * (P + 1)], d = pts[x + 1 + (y + 1) * (P + 1)];
      const pairs = (x + y) % 2 ? [[a, b, d], [a, d, c]] : [[a, b, c], [b, d, c]];
      for (const p of pairs) tris.push({ p, cx: (p[0][0] + p[1][0] + p[2][0]) / 3, cy: (p[0][1] + p[1][1] + p[2][1]) / 3, dx: 0, dy: 0, r: 0, vx: 0, vy: 0, vr: 0, heat: 0 });
    }
  }
  // Juntas interiores (sin el contorno: la portada conserva su forma redondeada).
  let seams = null;
  function buildSeams() {
    const seen = new Map();
    for (const t of tris) for (let k = 0; k < 3; k++) {
      const a = t.p[k], b = t.p[(k + 1) % 3], key = [a, b].map((q) => q.join(',')).sort().join('|');
      seen.set(key, (seen.get(key) || 0) + 1);
    }
    seams = [];
    for (const [key, cnt] of seen) if (cnt === 2) { const [a, b] = key.split('|').map((q) => q.split(',').map(Number)); seams.push([a, b]); }
  }
  function kickShards(u, v, s) {
    for (const t of tris) {
      const ex = t.cx - u, ey = t.cy - v, d = Math.hypot(ex, ey), R = 0.5;
      if (d > R) continue;
      const f = (1 - d / R) ** 1.4 * s, k = 1 / Math.max(0.04, d);
      t.vx += ex * k * f * 0.9; t.vy += ey * k * f * 0.9; t.vr += (Math.random() - 0.5) * f * 9; t.heat = Math.max(t.heat, f);
    }
  }
  function frameShards(dt, sig, beat, still) {
    if (!tris) { buildShards(); buildSeams(); }
    let moving = 0;
    if (!still) {
      if (beat > 0) {
        for (let k = 0; k < 3; k++) { const t = tris[(Math.random() * tris.length) | 0]; t.heat = Math.min(1, t.heat + beat * 0.7); }
        if (sig?.hits) kickShards(0.5, 0.5, 0.3 * beat); // el bombo abre el vitral desde el centro
      }
      for (const t of tris) {
        t.vx += (-40 * t.dx - 7 * t.vx) * dt; t.vy += (-40 * t.dy - 7 * t.vy) * dt; t.vr += (-40 * t.r - 7 * t.vr) * dt;
        t.dx += t.vx * dt; t.dy += t.vy * dt; t.r += t.vr * dt; t.heat = Math.max(0, t.heat - dt * 1.3);
        moving += Math.abs(t.dx) + Math.abs(t.dy) + Math.abs(t.r) * 0.2;
      }
    }
    const { x: bx, y: by, s } = box, T = ensureTile(), hot = hotColor(), glow = Math.min(1, moving * 3);
    halo(sig, 0.14);
    const path = (t) => { ctx.beginPath(); ctx.moveTo(bx + t.p[0][0] * s, by + t.p[0][1] * s); ctx.lineTo(bx + t.p[1][0] * s, by + t.p[1][1] * s); ctx.lineTo(bx + t.p[2][0] * s, by + t.p[2][1] * s); ctx.closePath(); };
    if (glow > 0.002) {
      // Debajo de los trozos: el hueco oscuro y las grietas incandescentes.
      ctx.save(); roundRect(ctx, bx, by, s, s, radius); ctx.fillStyle = 'rgba(6,5,10,0.92)'; ctx.fill(); ctx.restore();
      ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
      ctx.strokeStyle = `rgba(${hot[0]},${hot[1]},${hot[2]},${(0.3 + 0.5 * glow).toFixed(3)})`; ctx.lineWidth = 1 + 2.5 * glow;
      ctx.beginPath();
      for (const [a, b] of seams) { ctx.moveTo(bx + a[0] * s, by + a[1] * s); ctx.lineTo(bx + b[0] * s, by + b[1] * s); }
      ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
      for (const t of tris) {
        ctx.save();
        const px = bx + t.cx * s, py = by + t.cy * s;
        ctx.translate(px + t.dx * s, py + t.dy * s); ctx.rotate(t.r); ctx.translate(-px, -py);
        path(t); ctx.clip(); ctx.drawImage(T, bx, by, s, s);
        ctx.restore();
      }
    } else ctx.drawImage(T, bx, by, s, s);
    // Facetas que se encienden con los golpes (el brillo se recorta a la propia faceta).
    ctx.globalCompositeOperation = 'lighter';
    for (const t of tris) {
      if (t.heat < 0.02) continue;
      ctx.save();
      const px = bx + t.cx * s, py = by + t.cy * s;
      ctx.translate(px + t.dx * s, py + t.dy * s); ctx.rotate(t.r); ctx.translate(-px, -py);
      path(t); ctx.clip();
      ctx.fillStyle = `rgba(${hot[0]},${hot[1]},${hot[2]},${(t.heat * 0.2).toFixed(3)})`; ctx.fill();
      ctx.strokeStyle = `rgba(${hot[0]},${hot[1]},${hot[2]},${(t.heat * 0.6).toFixed(3)})`; ctx.lineWidth = 2; ctx.stroke();
      ctx.restore();
    }
    // Las juntas del vitral en reposo: finas, apenas visibles.
    if (glow <= 0.002) {
      ctx.strokeStyle = `rgba(${hot[0]},${hot[1]},${hot[2]},0.1)`; ctx.lineWidth = 1;
      ctx.beginPath();
      for (const [a, b] of seams) { ctx.moveTo(bx + a[0] * s, by + a[1] * s); ctx.lineTo(bx + b[0] * s, by + b[1] * s); }
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // ---------------- plasma: la foto cargada, canales que se separan y rayos ----------------
  let chans = null, chanKey = '';
  function ensureChannels() {
    const T = ensureTile();
    if (chanKey === tileKey) return chans;
    chanKey = tileKey;
    chans = ['#f00', '#0f0', '#00f'].map((col) => {
      const c = document.createElement('canvas'); c.width = c.height = T.width;
      const x = c.getContext('2d');
      x.drawImage(T, 0, 0); x.globalCompositeOperation = 'multiply'; x.fillStyle = col; x.fillRect(0, 0, c.width, c.height);
      x.globalCompositeOperation = 'destination-in'; x.drawImage(T, 0, 0);
      return c;
    });
    return chans;
  }
  const arcs = [];
  let charge = 0, chargeX = 0, chargeY = 0, crackAcc = 0;
  function bolt(x0, y0, x1, y1, col, life) {
    let pts = [[x0, y0], [x1, y1]], rough = Math.hypot(x1 - x0, y1 - y0) * 0.28;
    for (let l = 0; l < 5; l++) {
      const nx = [pts[0]];
      for (let k = 1; k < pts.length; k++) {
        const [ax, ay] = pts[k - 1], [cx, cy] = pts[k], len = Math.hypot(cx - ax, cy - ay) || 1;
        const off = (Math.random() - 0.5) * rough;
        nx.push([(ax + cx) / 2 + (-(cy - ay) / len) * off, (ay + cy) / 2 + ((cx - ax) / len) * off], pts[k]);
      }
      pts = nx; rough *= 0.52;
    }
    arcs.push({ pts, col, life, max: life });
    if (arcs.length > 26) arcs.shift();
  }
  function edgePoint() {
    const i = edgeList.length ? edgeList[(Math.random() * edgeList.length) | 0] : (Math.random() * A) | 0;
    return [prog.atoms.x[i], prog.atoms.y[i], i];
  }
  function strike(u, v, n) {
    const { x: bx, y: by, s } = box;
    for (let k = 0; k < n; k++) {
      const [eu, ev, i] = edgePoint(), c = vivid([prog.rgb[i * 3], prog.rgb[i * 3 + 1], prog.rgb[i * 3 + 2]], 0.45, 1.5);
      bolt(bx + eu * s, by + ev * s, bx + u * s + (Math.random() - 0.5) * 6, by + v * s + (Math.random() - 0.5) * 6, c, 0.22 + Math.random() * 0.2);
    }
  }
  function frameCharge(dt, sig, beat, still) {
    const { x: bx, y: by, s } = box;
    if (!still) {
      if (beat > 0) {
        for (let k = 0; k < 2 + Math.round(beat * 3); k++) {
          const [eu, ev, i] = edgePoint(), ang = Math.atan2(ev - 0.5, eu - 0.5), L = 0.62 + Math.random() * 0.25;
          const c = vivid([prog.rgb[i * 3], prog.rgb[i * 3 + 1], prog.rgb[i * 3 + 2]], 0.45, 1.5);
          bolt(bx + eu * s, by + ev * s, bx + (0.5 + Math.cos(ang) * L) * s, by + (0.5 + Math.sin(ang) * L) * s, c, 0.2 + beat * 0.15);
        }
        charge = Math.max(charge, beat * 0.6);
      }
      crackAcc += dt * (sig?.active ? 1 + 10 * (sig.high || 0) : 0.4);
      while (crackAcc >= 1) {
        crackAcc -= 1;
        const side = Math.random() * 4, t = Math.random(), u = side < 1 ? t : side < 2 ? 1 : side < 3 ? t : 0, v = side < 1 ? 0 : side < 2 ? t : side < 3 ? 1 : t;
        const i = Math.min(A - 1, ((Math.min(0.999, u) * n) | 0) + ((Math.min(0.999, v) * n) | 0) * n);
        const c = vivid([prog.rgb[i * 3], prog.rgb[i * 3 + 1], prog.rgb[i * 3 + 2]], 0.45, 1.5);
        bolt(bx + u * s, by + v * s, bx + (u + (u - 0.5) * 0.25 + (Math.random() - 0.5) * 0.15) * s, by + (v + (v - 0.5) * 0.25 + (Math.random() - 0.5) * 0.15) * s, c, 0.12);
      }
      charge = Math.max(0, charge - dt * 1.8);
      for (const a of arcs) a.life -= dt;
      while (arcs.length && arcs[0].life <= 0) arcs.shift();
    }
    halo(sig, 0.2 + charge * 0.25);
    const split = still ? 0 : ((sig?.bass || 0) * 2.5 + (sig?.transient || 0) * 5 + charge * 12);
    const jx = charge * chargeX * s * 0.04, jy = charge * chargeY * s * 0.04;
    if (split < 0.4) ctx.drawImage(ensureTile(), bx + jx, by + jy, s, s);
    else {
      const [R, G, B] = ensureChannels();
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(R, bx + jx - split, by + jy, s, s);
      ctx.drawImage(G, bx + jx, by + jy + split * 0.3, s, s);
      ctx.drawImage(B, bx + jx + split, by + jy, s, s);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalCompositeOperation = 'lighter'; ctx.lineJoin = 'round';
    for (const a of arcs) {
      const f = Math.max(0, a.life / a.max);
      for (const [w, al] of [[7, 0.16], [2.6, 0.5], [1.1, 0.95]]) {
        ctx.beginPath(); ctx.moveTo(a.pts[0][0], a.pts[0][1]);
        for (let k = 1; k < a.pts.length; k++) ctx.lineTo(a.pts[k][0], a.pts[k][1]);
        const c = w < 2 ? [255, 255, 255].map((x, j) => (x + a.col[j]) >> 1) : a.col;
        ctx.strokeStyle = `rgba(${c[0]},${c[1]},${c[2]},${(al * f).toFixed(3)})`; ctx.lineWidth = w; ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // ---------------- humo: la foto entera hecha de humo ----------------
  // photo-smoke.js: el fluido transporta materia + «de qué punto de la foto viene», así que toda la
  // foto es humo (ondula con la música, se evapora por arriba, el dedo la dispersa y se vuelve a
  // formar) y cada voluta conserva el color exacto del trozo de foto del que salió.
  let smoke = null, smokeCan = null, smokeCtx = null, smokeImg = null, smokeSoft = null, smokeSrc = null;
  function ensureSmoke() {
    if (!smoke || smoke.top * box.s < box.y + box.s * SMOKE_FADE) {
      const layout = smokeLayout(box.y / box.s);
      smoke = createPhotoSmoke(layout);
      smokeCan = document.createElement('canvas');
      smokeCan.width = layout.width; smokeCan.height = layout.height;
      smokeCtx = smokeCan.getContext('2d'); smokeImg = smokeCtx.createImageData(layout.width, layout.height);
    }
    if (smokeSrc !== hi) { smokeSrc = hi; smokeSoft = downsample(hi, 20); smoke.reset(); }
    smoke.setRadius(radius / Math.max(1, box.s));
    return smoke;
  }
  function frameSmoke(dt, sig, beat, still) {
    const { x: bx, y: by, s } = box, S = ensureSmoke();
    if (!still) S.step(dt, { energy: sig?.active ? sig.energy || 0 : 0, bass: sig?.active ? sig.bass || 0 : 0, beat });
    S.render(smokeImg.data, smokeCan.width, hi, smokeSoft);
    smokeCtx.putImageData(smokeImg, 0, 0);
    const L = s * S.span;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(smokeCan, bx - s * S.margin, by - s * S.top, L, L * smokeCan.height / smokeCan.width);
  }
  function kickSmoke(u, v, s) { ensureSmoke().touch(u, v, s); }

  // ---------------- campo espectral: la foto como ecualizador ----------------
  // Tope de subida (fracción del lado): con golpes seguidos las columnas se acumulaban y salían
  // del marco hasta tocar el selector de ambiente (iPhone, 2026-12-03).
  const K = 28, amp = new Float32Array(K), avel = new Float32Array(K), lavg = new Float32Array(K);
  function frameSpectrum(dt, sig, beat, still) {
    const { x: bx, y: by, s } = box, T = ensureTile(), sc = T.width / s, cw = s / K, t = performance.now() / 1000;
    if (!still) {
      const bass = sig?.bass || 0, mid = sig?.mid || 0, high = sig?.high || 0;
      for (let k = 0; k < K; k++) {
        const f = k / (K - 1);
        let lev = bass * Math.max(0, 1 - 1.8 * f) + mid * Math.max(0, 1 - Math.abs(f - 0.5) * 2.2) + high * Math.max(0, 1.8 * f - 0.8);
        lev *= 0.55 + 0.45 * Math.sin(t * (5 + f * 6) + k * 1.7) ** 2;
        if (!sig?.active) lev = 0;
        // Promedio de los últimos ~2.5 s de esta columna: la referencia para saber si la canción "sube".
        lavg[k] += (lev - lavg[k]) * Math.min(1, dt * 0.4);
        // El bombo sube las columnas graves; con los sonidos separados deja a las demás su turno.
        if (beat > 0) avel[k] += beat * (0.25 + Math.random() * 0.2) * (sig?.hits ? Math.max(0, 1.25 - 2.6 * f) : Math.max(0.2, 1 - f));
        avel[k] += (spectrumTarget(lev, lavg[k]) - amp[k]) * 140 * dt - avel[k] * 11 * dt;
        amp[k] += avel[k] * dt;
        if (amp[k] > SPECTRUM_MAX_LIFT) { amp[k] = SPECTRUM_MAX_LIFT; if (avel[k] > 0) avel[k] *= -0.3; }
      }
    }
    halo(sig, 0.14);
    for (let k = 0; k < K; k++) {
      const a = Math.max(-0.02, Math.min(SPECTRUM_MAX_LIFT, amp[k])), lift = a * s, gap = Math.min(2, Math.max(0, a * 40)), x = bx + k * cw;
      const w = cw - gap;
      ctx.drawImage(T, k * cw * sc, 0, w * sc, T.height, x, by - lift, w, s);
      if (lift > 1) {
        // Debajo de la columna, su última fila de píxeles estirada como estela.
        ctx.globalAlpha = 0.45;
        ctx.drawImage(T, k * cw * sc, T.height - 2 * sc - radius * dpr * (k === 0 || k === K - 1 ? 1 : 0), w * sc, 2 * sc, x, by + s - lift, w, lift);
        ctx.globalAlpha = 1;
        const c = vivid(rgbAt(hi, (k + 0.5) / K, 0.02, tmp), 0.35, 1.4);
        ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${Math.min(0.9, a * 6).toFixed(3)})`;
        ctx.fillRect(x, by - lift - 5, w, 2);
      }
    }
  }
  function kickSpectrum(u, s) {
    for (let k = 0; k < K; k++) { const d = Math.abs((k + 0.5) / K - u); if (d < 0.22) avel[k] += (1 - d / 0.22) * 1.9 * s; }
  }

  // ---------------- cada sonido, su toque ----------------
  // El bombo entra como `beat` en cada modo. Aquí van los demás: la caja da un golpe mediano a un lado,
  // los platillos chispas pequeñas y la voz una caricia continua que recorre la portada.
  let side = 1, voiceAng = 0;
  const near = (x, r) => Math.min(0.94, Math.max(0.06, x + (Math.random() - 0.5) * r));
  function accents(dt, sig, { snare, hat, voice }) {
    if (snare) side = -side;
    voiceAng += dt * 0.9;
    const su = 0.5 + side * 0.27, vu = 0.5 + Math.cos(voiceAng) * 0.3, vv = 0.5 + Math.sin(voiceAng * 1.31) * 0.28;
    if (mode === 'water') {
      if (snare) { drop(su, 0.34, 0.5 * snare, 2.4); drop(1 - su, 0.68, 0.32 * snare, 2.2); }
      if (hat) drop(near(0.5, 0.86), near(0.5, 0.86), 0.2 * hat, 1.3);
      if (voice) drop(vu, vv, 0.22 * voice, 2.6);
      if (sig.voice > 0.12) drop(vu, vv, 1.1 * sig.voice * dt, 3);
    } else if (mode === 'mercury') {
      if (snare) drop(su, 0.36, -0.28 * snare, 4.2);
      if (hat) drop(near(0.5, 0.8), near(0.5, 0.8), -0.09 * hat, 2);
      if (sig.voice > 0.12) drop(vu, vv, -0.7 * sig.voice * dt, 5);
    } else if (mode === 'litho' && disp) {
      if (snare) kickMesh(su, 0.4, 0.075 * snare, 0.14);
      if (hat) kickMesh(near(0.5, 0.9), near(0.5, 0.9), 0.022 * hat, 0.06);
      if (voice) kickMesh(vu, vv, 0.03 * voice, 0.12);
    } else if (mode === 'orbit') {
      if (snare && edgeList.length) for (let k = 0; k < 5 * snare; k++) {
        const i = edgeList[(Math.random() * edgeList.length) | 0], hx = prog.atoms.x[i] - 0.5;
        if (hx * side > 0) wake(i, 0.4 * snare, 0.2 * side * snare, (prog.atoms.y[i] - 0.5) * 0.3);
      }
      if (hat && rimList.length) { const i = rimList[(Math.random() * rimList.length) | 0]; if (!free[i]) emit(i, 0.9 + 0.3 * hat); }
    } else if (mode === 'shards' && tris) {
      if (snare) kickShards(su, near(0.5, 0.5), 0.26 * snare);
      if (hat) { const t = tris[(Math.random() * tris.length) | 0]; t.heat = Math.max(t.heat, 0.4 * hat); }
      if (voice) kickShards(vu, vv, 0.07 * voice);
    } else if (mode === 'charge') {
      if (snare) { charge = Math.max(charge, 0.3 * snare); strike(su, 0.4, 1); }
    } else if (mode === 'smoke') {
      if (snare) kickSmoke(su, 0.45, 0.22 * snare);
      if (voice) kickSmoke(vu, vv, 0.07 * voice);
    } else if (mode === 'spectrum') {
      for (let k = 0; k < K; k++) {
        const f = k / (K - 1);
        if (snare) avel[k] += snare * 0.36 * Math.max(0, 1 - Math.abs(f - 0.55) * 4);
        if (hat) avel[k] += hat * (0.1 + Math.random() * 0.16) * Math.max(0, 1 - (1 - f) * 4);
      }
    }
  }

  // ---------------- bucle ----------------
  let placed = null; // última caja avisada con onLayout
  function measure() {
    const r = canvas.getBoundingClientRect(), c = cover.getBoundingClientRect();
    const layout = coverSurface(r.width, r.height, c.top + c.height / 2 - r.top);
    if (!layout) return false;
    // El buffer no crece con DPR o anchura de pantalla: también limita las texturas auxiliares.
    dpr = Math.min(devicePixelRatio || 1, layout.pixelRatio);
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (w !== canvas.width || h !== canvas.height) { canvas.width = w; canvas.height = h; discKey = paperKey = tileKey = ''; }
    radius = parseFloat(getComputedStyle(cover).borderTopLeftRadius) || 18;
    W = r.width; H = r.height;
    box = { x: layout.x, y: layout.y, s: layout.side };
    if (!placed || placed.W !== W || placed.H !== H || Math.abs(placed.y - box.y) + Math.abs(placed.s - box.s) > 0.5) {
      placed = { W, H, y: box.y, s: box.s };
      // Los rayos guardan píxeles de la posición anterior: al girar o pasar a pantalla completa sobran.
      arcs.length = 0; onLayout();
    }
    return true;
  }
  const running = () => mode && prog && open && visible;
  const isStill = () => reducedQ.matches || getMaxFps() <= 0;
  function frame(now) {
    raf = 0;
    if (!running()) return;
    const maxFps = getMaxFps();
    if (last && now - last < 1000 / Math.max(1, maxFps) - 2) { raf = requestAnimationFrame(frame); return; }
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60; last = now;
    if (!measure()) { raf = requestAnimationFrame(frame); return; }
    const still = isStill();
    const sig = getSignal();
    const hits = followHits(sig);
    // Con cada sonido por separado el golpe principal es el bombo: se nota más que los demás.
    if (!still && sig?.hits) accents(dt, sig, hits);
    paint(dt, sig, still ? 0 : follow(sig) * (sig?.hits ? 1.3 : 1), still);
    if (!still) raf = requestAnimationFrame(frame); else last = 0;
  }
  /** Mismo instante, otra caja: repinta sin avanzar la física. Sin esto, al voltear el teléfono se
      ve uno o dos cuadros del lienzo anterior estirado (y con movimiento reducido se queda así). */
  function repaint() { if (running() && measure()) paint(0, getSignal(), 0, isStill()); }
  function paint(dt, sig, beat, still) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (mode === 'orbit') { if (!still) stepOrbit(dt, sig, beat); drawOrbit(sig); }
    else if (mode === 'litho') drawLitho(dt, sig, beat, still);
    else if (mode === 'water') frameWater(dt, sig, beat, still);
    else if (mode === 'mercury') frameMercury(dt, sig, beat, still);
    else if (mode === 'shards') frameShards(dt, sig, beat, still);
    else if (mode === 'charge') frameCharge(dt, sig, beat, still);
    else if (mode === 'smoke') frameSmoke(dt, sig, beat, still);
    else if (mode === 'spectrum') frameSpectrum(dt, sig, beat, still);
    stats.frames++;
  }
  // Avisa después del layout y antes de pintar: el cuadro del giro ya sale con el tamaño nuevo.
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (Math.abs(canvas.clientWidth - W) >= 1 || Math.abs(canvas.clientHeight - H) >= 1) repaint(); }).observe(canvas);
  // En píxeles del lienzo: con la escala puesta (pantallas de más de 960 px) quedaba una franja sin borrar.
  function wipe() { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); }
  function sync() {
    const next = prog && field?.image ? fxModeFor(env, getQuality()) : null;
    if (next !== mode) {
      mode = next; stats.mode = mode; placed = null;
      stats.relief = null;
      if (relief) relief.canvas.hidden = true;
      if (awake) { awake.fill(0); ox.fill(0); oy.fill(0); vx.fill(0); vy.fill(0); free.fill(0); }
      if (disp) { disp.fill(0); dvel.fill(0); }
      hh.fill(0); hv.fill(0); amp.fill(0); avel.fill(0); lavg.fill(0); arcs.length = 0; charge = 0;
      if (smoke) smoke.reset();
      if (tris) for (const t of tris) t.dx = t.dy = t.r = t.vx = t.vy = t.vr = t.heat = 0;
    }
    art.classList.toggle('fx-on', !!mode);
    art.dataset.fx = mode || '';
    if (!mode) { wipe(); return; }
    last = 0;
    if (!raf && open && visible) raf = requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', () => { visible = !document.hidden; sync(); if (visible) repaint(); });
  reducedQ.addEventListener?.('change', sync);

  return {
    setEnvironment(id) { env = id; sync(); },
    setQuality() { sync(); },
    setField(f) {
      field = f || null; prog = field?.program || null; discKey = paperKey = tileKey = ''; hi = prog; tris = null; arcs.length = 0; smokeSrc = null;
      if (prog) {
        buildAtoms();
        try { hi = gridFrom(field.image, 192) || prog; } catch { hi = prog; }
      }
      sync();
    },
    // Al abrir se pinta ya: el lienzo conserva el último cuadro, quizá de otra canción o de otra orientación.
    setOpen(o) { open = !!o; sync(); if (open) repaint(); },
    /** Repinta si la caja cambió de sitio sin cambiar de tamaño (pantalla completa). */
    relayout: repaint,
    /** Centro de la portada dibujada, en px del escenario; null si este motor no la está dibujando. */
    center() { return mode && prog && placed ? [box.x + box.s / 2, box.y + box.s / 2] : null; },
    /** Toque en pantalla (px de cliente). Devuelve true si cayó sobre la materia de la portada. */
    impulse(clientX, clientY, s = 1) {
      if (!mode || !prog || !measure()) return false;
      const r = canvas.getBoundingClientRect();
      const u = (clientX - r.left - box.x) / box.s, v = (clientY - r.top - box.y) / box.s;
      if (u < -MARGIN || u > 1 + MARGIN || (mode !== 'smoke' && v < -MARGIN) || v > 1 + MARGIN) return false;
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
      } else if (mode === 'litho') kickMesh(u, v, 2.6 * s, 0.15);
      else if (mode === 'water') drop(u, v, 1.4 * s, 2.6);
      else if (mode === 'mercury') drop(u, v, -1.5 * s, 3.4);
      else if (mode === 'shards') { if (!tris) { buildShards(); buildSeams(); } kickShards(u, v, s); }
      else if (mode === 'charge') { strike(u, v, 4); charge = Math.min(1, charge + 0.7 * s); chargeX = u - 0.5; chargeY = v - 0.5; }
      else if (mode === 'smoke') kickSmoke(u, v, s);
      else if (mode === 'spectrum') kickSpectrum(u, s);
      sync();
      if (!raf) raf = requestAnimationFrame(frame);
      return u >= 0 && u <= 1 && v >= 0 && v <= 1;
    },
    get mode() { return mode; },
    stats() { return { ...stats, surface: { width: W, height: H, side: box.s, x: box.x, y: box.y, bufferWidth: canvas.width, bufferHeight: canvas.height }, summary: prog?.summary || null }; },
  };
}
