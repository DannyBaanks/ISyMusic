// ISyMusic — La foto hecha de humo.
//
// En vez de teñir el humo con dos o tres colores sacados de la portada, el humo ES la foto: el fluido
// transporta, en cada celda, cuánta materia hay (densidad) y DE QUÉ PUNTO DE LA FOTO viene esa materia
// (coordenadas premultiplicadas por la densidad, para que al mezclarse dos volutas el resultado sea el
// promedio físico, no un salto). Al dibujar, cada píxel mira la foto en esas coordenadas: una voluta
// que se escapa por arriba lleva el color exacto del trozo de foto del que salió.
//
// Física (Euler incompresible en una rejilla abierta, unidades de portada):
//   - turbulencia: ruido de rizo analítico (sin divergencia) que se mueve en el tiempo; con la música
//     sube, así la foto entera ondula como humo aunque nadie la toque;
//   - flotación: el calor empuja la materia hacia arriba (fuerza = calor · densidad); el calor nace en
//     el borde de arriba (la foto se evapora), en los golpes y donde tocas, y se enfría;
//   - confinamiento de vorticidad: mantiene los rizos finos que la advección suaviza;
//   - proyección de presión (Jacobi) y advección semi-lagrangiana de velocidad, calor y materia;
//   - recondensación: la materia vuelve despacio a su sitio (la foto se rehace) y lo que queda fuera
//     de la portada se disipa. Un toque «agita» el humo y retrasa un poco la recondensación.
//
// Módulo puro (sin DOM): se prueba en Node. cover-fx.js lo dibuja.

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Densidad en reposo: cuadrado redondeado [0,1]² con radio `r` (fracción del lado) y borde suave `e`. */
export function restDensity(x, y, r = 0.06, e = 0.012) {
  const qx = Math.abs(x - 0.5) - (0.5 - r), qy = Math.abs(y - 0.5) - (0.5 - r);
  const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  const t = clamp01((e - d) / (2 * e));
  return t * t * (3 - 2 * t);
}

// Ruido de rizo: ψ = Σ a·sin(kx·x + φ + w·t)·sin(ky·y + χ − w'·t); u = ∂ψ/∂y, v = −∂ψ/∂x.
const MODES = [
  [1.0, 7.1, 6.3, 0.3, 1.1, 0.61, 0.43],
  [0.62, 11.7, 13.4, 2.1, 0.4, -0.83, 0.71],
  [0.38, 19.3, 17.9, 4.2, 2.7, 1.13, -0.97],
  [0.22, 29.1, 31.7, 1.4, 5.3, -1.41, 1.29],
];
const TURB_NORM = 1 / MODES.reduce((s, [a, kx, ky]) => s + a * Math.max(kx, ky), 0);
export function curlNoise(x, y, t, out = [0, 0]) {
  let u = 0, v = 0;
  for (const [a, kx, ky, p, q, w, w2] of MODES) {
    const sx = Math.sin(kx * x + p + w * t), cx = Math.cos(kx * x + p + w * t);
    const sy = Math.sin(ky * y + q - w2 * t), cy = Math.cos(ky * y + q - w2 * t);
    u += a * ky * sx * cy;
    v -= a * kx * cx * sy;
  }
  out[0] = u * TURB_NORM; out[1] = v * TURB_NORM;
  return out;
}

export const SMOKE_FADE = 0.10;

// La portada sigue en [0,1]². Pasamos parte del margen lateral oculto a la
// columna de aire superior, con celdas cuadradas y sin estirar la textura.
// Bloques de 8 filas mantienen la correspondencia entre las tres rejillas.
export function smokeLayout(above) {
  const grid = 40, dye = 95, margin = 0.10, bottom = 0.16, width = 240;
  const cell = (1 + 2 * margin) / grid;
  const rows = Math.max(64, Math.ceil((1 + bottom + above + SMOKE_FADE + 0.02) / (8 * cell)) * 8);
  return { grid, dye, margin, rows, top: rows * cell - 1 - bottom, width, height: width * rows / grid };
}

export function createPhotoSmoke({ grid = 48, dye = 112, margin = 0.22, radius = 0.06, rows = grid, top = margin } = {}) {
  const N = grid, D = dye, span = 1 + 2 * margin, h = span / N, hd = span / D;
  const NR = rows, DR = Math.round(D * NR / N), LN = N * NR, LD = D * DR;
  // Velocidad (unidades de portada por segundo), presión, calor, vorticidad: rejilla N.
  const u = new Float32Array(LN), v = new Float32Array(LN), u0 = new Float32Array(LN), v0 = new Float32Array(LN);
  const p = new Float32Array(LN), div = new Float32Array(LN), curl = new Float32Array(LN);
  const T = new Float32Array(LN), T0 = new Float32Array(LN), rhoN = new Float32Array(LN);
  // Materia: densidad R y coordenadas de origen premultiplicadas PX = X·R, PY = Y·R: rejilla D.
  const R = new Float32Array(LD), PX = new Float32Array(LD), PY = new Float32Array(LD);
  const R1 = new Float32Array(LD), PX1 = new Float32Array(LD), PY1 = new Float32Array(LD);
  const R0 = new Float32Array(LD), X0 = new Float32Array(LD), Y0 = new Float32Array(LD), topBand = new Float32Array(LN);
  let time = 0, stir = 0, rad = radius;
  const stats = { steps: 0, touches: 0, maxSpeed: 0 };

  const yD = (i) => -top + (i + 0.5) * hd;
  const yN = (i) => -top + (i + 0.5) * h;
  const posD = (i) => -margin + (i + 0.5) * hd;       // centro de la celda i (rejilla D) en unidades de portada
  const posN = (i) => -margin + (i + 0.5) * h;
  function buildRest() {
    for (let y = 0; y < DR; y++) for (let x = 0; x < D; x++) {
      const i = x + y * D, cx = posD(x), cy = yD(y);
      X0[i] = cx; Y0[i] = cy; R0[i] = restDensity(cx, cy, rad, hd * 0.9);
    }
    // Franja de evaporación: justo bajo el borde de arriba de la foto.
    for (let y = 0; y < NR; y++) for (let x = 0; x < N; x++) {
      const cx = posN(x), cy = yN(y);
      topBand[x + y * N] = cx > 0.02 && cx < 0.98 ? Math.exp(-(((cy - 0.04) / 0.045) ** 2)) : 0;
    }
  }
  function reset() {
    u.fill(0); v.fill(0); T.fill(0); p.fill(0); stir = 0;
    for (let i = 0; i < LD; i++) { R[i] = R0[i]; PX[i] = X0[i] * R0[i]; PY[i] = Y0[i] * R0[i]; }
  }
  buildRest(); reset();

  // Muestreo bilineal en coordenadas de celda (fx, fy) de una rejilla de ancho n; fuera se pega al borde.
  function bilerp(a, n, fx, fy) {
    const rows = n === N ? NR : DR;
    fx = fx < 0 ? 0 : fx > n - 1.001 ? n - 1.001 : fx; fy = fy < 0 ? 0 : fy > rows - 1.001 ? rows - 1.001 : fy;
    const x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0, i = x0 + y0 * n;
    return (a[i] * (1 - tx) + a[i + 1] * tx) * (1 - ty) + (a[i + n] * (1 - tx) + a[i + n + 1] * tx) * ty;
  }
  // Igual, pero fuera del dominio vale 0 (para la materia: lo que entra de fuera es aire limpio).
  function bilerp0(a, fx, fy) {
    if (fx < -0.5 || fy < -0.5 || fx > D - 0.5 || fy > DR - 0.5) return 0;
    return bilerp(a, D, fx, fy);
  }

  function project() {
    const k = 0.5 / h;
    for (let y = 1; y < NR - 1; y++) for (let x = 1; x < N - 1; x++) {
      const i = x + y * N;
      div[i] = (u[i + 1] - u[i - 1] + v[i + N] - v[i - N]) * k;
    }
    p.fill(0);
    const h2 = h * h;
    for (let it = 0; it < 18; it++) for (let y = 1; y < NR - 1; y++) for (let x = 1; x < N - 1; x++) {
      const i = x + y * N;
      p[i] = (p[i - 1] + p[i + 1] + p[i - N] + p[i + N] - h2 * div[i]) * 0.25;
    }
    for (let y = 1; y < NR - 1; y++) for (let x = 1; x < N - 1; x++) {
      const i = x + y * N;
      u[i] -= (p[i + 1] - p[i - 1]) * k; v[i] -= (p[i + N] - p[i - N]) * k;
    }
  }

  /**
   * Un paso. `sig` = { energy, bass, high, beat } en 0..1 (beat > 0 en el golpe).
   * Devuelve la velocidad máxima (unidades de portada/s), útil para pruebas.
   */
  function step(dt, sig = {}) {
    dt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 1 / 20)) : 0;
    if (!dt) return 0;
    time += dt; stats.steps++;
    const energy = clamp01(sig.energy || 0), bass = clamp01(sig.bass || 0), beat = clamp01(sig.beat || 0);
    stir = Math.max(0, stir - dt * 0.4);
    // Densidad media en cada celda de velocidad (para la flotación).
    const f = D / N;
    for (let y = 0; y < NR; y++) for (let x = 0; x < N; x++) rhoN[x + y * N] = bilerp(R, D, (x + 0.5) * f - 0.5, (y + 0.5) * f - 0.5);
    // Fuerzas: turbulencia + flotación + fuente de calor en el borde de arriba.
    const turb = 0.22 + 0.55 * energy + 0.35 * bass, buoy = 2.2, evap = 0.6 + 1.1 * energy + 1.4 * beat;
    const tn = [0, 0];
    for (let y = 1; y < NR - 1; y++) for (let x = 1; x < N - 1; x++) {
      const i = x + y * N, cx = posN(x), cy = yN(y);
      curlNoise(cx, cy, time, tn);
      u[i] += dt * turb * tn[0];
      v[i] += dt * turb * tn[1];
      T[i] += dt * evap * topBand[i] * (0.6 + 0.4 * Math.sin(cx * 17 + time * 1.3) ** 2);
      v[i] -= dt * buoy * T[i] * (0.25 + rhoN[i]);
    }
    if (beat > 0) {
      // El golpe calienta una franja ancha de la foto: sube en bloque y se deshilacha.
      const at = 0.15 + Math.random() * 0.7;
      for (let y = 1; y < NR - 1; y++) for (let x = 1; x < N - 1; x++) {
        const i = x + y * N, cx = posN(x), cy = yN(y);
        T[i] += beat * 0.3 * Math.exp(-(((cx - at) / 0.22) ** 2) - (((cy - 0.3) / 0.25) ** 2)) * rhoN[i];
      }
    }
    // Confinamiento de vorticidad.
    for (let y = 1; y < NR - 1; y++) for (let x = 1; x < N - 1; x++) {
      const i = x + y * N;
      curl[i] = (v[i + 1] - v[i - 1] - (u[i + N] - u[i - N])) / (2 * h);
    }
    const eps = 0.3 + 0.3 * energy;
    for (let y = 2; y < NR - 2; y++) for (let x = 2; x < N - 2; x++) {
      const i = x + y * N;
      const gx = Math.abs(curl[i + 1]) - Math.abs(curl[i - 1]), gy = Math.abs(curl[i + N]) - Math.abs(curl[i - N]);
      const len = Math.hypot(gx, gy) + 1e-6, w = curl[i];
      u[i] += dt * eps * h * (gy / len) * w; v[i] -= dt * eps * h * (gx / len) * w;
    }
    project();
    // Advección de velocidad y calor.
    u0.set(u); v0.set(v); T0.set(T);
    const drag = Math.exp(-dt * 1.4), cool = Math.exp(-dt * 1.1);
    let vmax = 0;
    for (let y = 1; y < NR - 1; y++) for (let x = 1; x < N - 1; x++) {
      const i = x + y * N, bx = x - (dt * u0[i]) / h, by = y - (dt * v0[i]) / h;
      u[i] = bilerp(u0, N, bx, by) * drag; v[i] = bilerp(v0, N, bx, by) * drag; T[i] = bilerp(T0, N, bx, by) * cool;
      const sp = Math.abs(u[i]) + Math.abs(v[i]); if (sp > vmax) vmax = sp;
    }
    project();
    // Advección de la materia (densidad + coordenadas de origen premultiplicadas).
    for (let y = 0; y < DR; y++) for (let x = 0; x < D; x++) {
      const i = x + y * D, gx = (x + 0.5) / f - 0.5, gy = (y + 0.5) / f - 0.5;
      const bx = x - (dt * bilerp(u, N, gx, gy)) / hd, by = y - (dt * bilerp(v, N, gx, gy)) / hd;
      R1[i] = bilerp0(R, bx, by); PX1[i] = bilerp0(PX, bx, by); PY1[i] = bilerp0(PY, bx, by);
    }
    // Recondensación: la foto vuelve a su sitio; fuera de ella el humo se disipa.
    const calm = Math.max(0.06, 1 - 0.92 * stir - 0.1 * energy);
    const kIn = 1 - Math.exp(-dt * 2.4 * calm), kOut = 1 - Math.exp(-dt * 0.85), kXY = 1 - Math.exp(-dt * 2.8 * calm);
    for (let i = 0; i < LD; i++) {
      const r0 = R0[i], k = r0 > 0.02 ? kIn : kOut;
      let r = R1[i] + (r0 - R1[i]) * k;
      let px = PX1[i], py = PY1[i];
      // Las coordenadas se relajan hacia «aquí» (la materia vuelve a ser el trozo de foto de este sitio).
      if (R1[i] > 1e-4) {
        const X = px / R1[i], Y = py / R1[i];
        const nx = X + (X0[i] - X) * kXY * r0, ny = Y + (Y0[i] - Y) * kXY * r0;
        px = nx * r; py = ny * r;
      } else { px = X0[i] * r; py = Y0[i] * r; }
      if (r < 1e-5) r = px = py = 0;
      R[i] = r; PX[i] = px; PY[i] = py;
    }
    stats.maxSpeed = vmax;
    return vmax;
  }

  /**
   * Toque en (tu, tv) unidades de portada con fuerza s. Un soplido radial es pura divergencia y la
   * proyección de presión lo borraría, así que el toque hace tres cosas que sí sobreviven:
   *   1. bocanada: abre un hueco donde tocas y empuja la materia a un anillo alrededor;
   *   2. par de vórtices a los lados del dedo: un chorro que sube y se enrosca (hongo de humo);
   *   3. calor: lo que se abrió sigue subiendo un rato antes de recondensarse.
   */
  function touch(tu, tv, s = 1) {
    stats.touches++;
    s = Math.max(0, Math.min(2, Number.isFinite(s) ? s : 1));
    stir = Math.min(1, stir + 0.85 * s);
    const rr = 0.22, push = 0.16 * s;
    for (let y = 0; y < DR; y++) for (let x = 0; x < D; x++) {
      const i = x + y * D, dx = posD(x) - tu, dy = yD(y) - tv, d = Math.hypot(dx, dy);
      let bx = x, by = y;
      if (d < rr * 2.5 && d > 1e-6) {
        // Inversa del mapa r → r + push·g(r): de dónde viene la materia que acaba aquí.
        const g = push * Math.exp(-(d * d) / (rr * rr)) * Math.min(1, d / (rr * 0.35));
        bx = x - ((dx / d) * g) / hd; by = y - ((dy / d) * g) / hd;
      }
      // Al estirarse, la materia se adelgaza (2D: densidad ∝ 1/área): en el centro queda un hueco
      // por el que se ve el fondo y la materia se amontona en un anillo.
      const thin = 1 - 0.9 * Math.min(1, s) * Math.exp(-(d * d) / ((rr * 0.55) ** 2));
      R1[i] = bilerp0(R, bx, by) * thin; PX1[i] = bilerp0(PX, bx, by) * thin; PY1[i] = bilerp0(PY, bx, by) * thin;
    }
    R.set(R1); PX.set(PX1); PY.set(PY1);
    const off = 0.1, w = 0.95 * s, rv = 0.1;
    for (let y = 1; y < NR - 1; y++) for (let x = 1; x < N - 1; x++) {
      const i = x + y * N, cx = posN(x), cy = yN(y);
      for (const side of [-1, 1]) {
        const dx = cx - (tu + side * off), dy = cy - tv, g = Math.exp(-(dx * dx + dy * dy) / (rv * rv)) * w / rv;
        // Izquierdo horario y derecho antihorario: entre los dos el aire sube.
        u[i] += side * -dy * g; v[i] += side * dx * g;
      }
      const d2 = (cx - tu) ** 2 + (cy - tv) ** 2;
      T[i] += 1.6 * s * Math.exp(-d2 / (rr * rr));
    }
  }

  /**
   * Pinta la materia en `px` (RGBA, ancho w) para el dominio completo. `sharp` y `soft` son fotos
   * {size, rgb}: la nítida para la foto en su sitio, la difusa para las volutas finas y desplazadas.
   */
  function render(px, w, sharp, soft, { lift = 0.08 } = {}) {
    const f = D / w, ns = sharp.size, nb = soft.size, A = sharp.rgb, B = soft.rgb;
    const height = px.length / (4 * w);
    for (let y = 0; y < height; y++) {
      const gy = (y + 0.5) * f - 0.5, hy = -top + ((y + 0.5) / w) * span;
      // Desvanecer solo las últimas filas de aire, nunca la foto.
      const edge = clamp01(Math.min(y, height - 1 - y) * span / (w * SMOKE_FADE));
      const fade = edge * edge * (3 - 2 * edge);
      for (let x = 0; x < w; x++) {
        const o = (x + y * w) * 4, gx = (x + 0.5) * f - 0.5;
        const r = bilerp0(R, gx, gy);
        if (r < 0.004) { px[o + 3] = 0; continue; }
        const X = bilerp0(PX, gx, gy) / r, Y = bilerp0(PY, gx, gy) / r;
        const hx = -margin + ((x + 0.5) / w) * span, disp = Math.abs(X - hx) + Math.abs(Y - hy);
        const m = clamp01(disp * 9 + (1 - r) * 1.3);
        // Foto nítida y difusa en (X, Y), bilineal.
        const sx = Math.min(ns - 1.001, Math.max(0, X * ns - 0.5)), sy = Math.min(ns - 1.001, Math.max(0, Y * ns - 0.5));
        const ax = sx | 0, ay = sy | 0, tx = sx - ax, ty = sy - ay, a = (ax + ay * ns) * 3, an = a + ns * 3;
        const bxf = Math.min(nb - 1.001, Math.max(0, X * nb - 0.5)), byf = Math.min(nb - 1.001, Math.max(0, Y * nb - 0.5));
        const bx = bxf | 0, by = byf | 0, ux = bxf - bx, uy = byf - by, b = (bx + by * nb) * 3, bn = b + nb * 3;
        const thin = (1 - Math.min(1, r)) * lift;
        for (let c = 0; c < 3; c++) {
          const s0 = (A[a + c] * (1 - tx) + A[a + 3 + c] * tx) * (1 - ty) + (A[an + c] * (1 - tx) + A[an + 3 + c] * tx) * ty;
          const s1 = (B[b + c] * (1 - ux) + B[b + 3 + c] * ux) * (1 - uy) + (B[bn + c] * (1 - ux) + B[bn + 3 + c] * ux) * uy;
          const col = s0 + (s1 - s0) * m;
          px[o + c] = col + (255 - col) * thin;
        }
        const al = r >= 1 ? 1 : 1 - (1 - r) * (1 - r);
        px[o + 3] = al * fade * 255;
      }
    }
  }

  return {
    grid: N, dye: D, margin, span, top, rows,
    R, PX, PY, R0, u, v, T,
    step, touch, render, reset,
    setRadius(r) { if (Number.isFinite(r) && Math.abs(r - rad) > 1e-3) { rad = Math.max(0, Math.min(0.5, r)); buildRest(); } },
    /** Materia total (para pruebas). */
    mass() { let s = 0; for (let i = 0; i < LD; i++) s += R[i]; return s * hd * hd; },
    stats() { return { ...stats, stir, time }; },
  };
}
