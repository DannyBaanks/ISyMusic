// Pulso de la canción: el motor que mueve el fondo y la bola sin Web Audio en vivo.
//
// Se calcula UNA vez por canción con el mismo audio decodificado a 8 kHz mono que ya usa la
// onda (wave.js), y se guarda en kv `pulse1|<id>` (~4 bytes por frame: ~38 KB para 4 minutos).
// Durante la reproducción solo se lee: pulseAt(audio.currentTime) en cada frame. No hay
// AudioContext, analizador ni ecualizador, así que no toca la ruta de audio del iPhone.
//
// Qué contiene (todo medido del audio, nada inventado):
//   low  < 180 Hz (bombo, bajo) · mid 180-1500 Hz (voz, caja) · high > 1500 Hz (platos, brillo)
//   energy: nivel total · onsets: instantes de ataque (picos de la novedad espectral) con fuerza
//   bpm: tempo estimado por autocorrelación de la novedad (0 si no hay pulso claro)
// Todo lo que no toca el navegador es puro y se prueba en Node.

export const PULSE_VERSION = 1;
export const PULSE_FPS = 40; // 25 ms por frame: más fino que un golpe de batería
export const PULSE_KEY = (id) => `pulse${PULSE_VERSION}|${id}`;
const LOW_HZ = 180, MID_HZ = 1500;
const MIN_ONSET_GAP = 0.11; // s; dos golpes más juntos que esto son el mismo
const clamp01 = (v) => (v > 1 ? 1 : v > 0 ? v : 0);

function onePoleCoef(hz, sr) { return 1 - Math.exp((-2 * Math.PI * hz) / sr); }

/** Percentil de un arreglo (copia ordenada; solo se usa al analizar, no por frame). */
function percentile(sorted, q) { return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))]; }

/** dB por frame -> 0..255 con contraste por canción (p10 abajo, p99 arriba). */
function normalizeDb(db, floorDb = -70) {
  const s = Float32Array.from(db).sort();
  const lo = Math.max(floorDb, percentile(s, 0.1)), hi = percentile(s, 0.99);
  const span = hi - lo > 3 ? hi - lo : 3;
  const out = new Uint8Array(db.length);
  for (let i = 0; i < db.length; i++) out[i] = Math.round(255 * clamp01((db[i] - lo) / span));
  return out;
}

/**
 * Analiza el audio (Float32Array por canal) y devuelve el pulso compacto.
 * `sampleRate` suele ser 8000 (decodificación de wave.js); funciona con cualquiera >= 4000.
 */
export function pulseFromChannels(channels, sampleRate, { fps = PULSE_FPS } = {}) {
  const len = channels?.[0]?.length || 0;
  if (!len || !(sampleRate >= 4000)) return null;
  const hop = Math.max(1, Math.round(sampleRate / fps));
  const n = Math.floor(len / hop);
  if (n < 8) return null;
  const aLow = onePoleCoef(LOW_HZ, sampleRate), aMid = onePoleCoef(MID_HZ, sampleRate);
  const dbE = new Float32Array(n), dbL = new Float32Array(n), dbM = new Float32Array(n), dbH = new Float32Array(n);
  let lp1 = 0, lp1b = 0, lp2 = 0, lp2b = 0; // dos polos por corte: pendiente de 12 dB/oct
  const nc = channels.length;
  let silent = true;
  for (let f = 0; f < n; f++) {
    let sE = 0, sL = 0, sM = 0, sH = 0;
    const end = (f + 1) * hop;
    for (let i = f * hop; i < end; i++) {
      let x = 0; for (let c = 0; c < nc; c++) x += channels[c][i];
      x /= nc;
      lp1 += aLow * (x - lp1); lp1b += aLow * (lp1 - lp1b);
      lp2 += aMid * (x - lp2); lp2b += aMid * (lp2 - lp2b);
      const low = lp1b, mid = lp2b - lp1b, high = x - lp2b;
      sE += x * x; sL += low * low; sM += mid * mid; sH += high * high;
    }
    const db = (s) => 10 * Math.log10(s / hop + 1e-10);
    dbE[f] = db(sE); dbL[f] = db(sL); dbM[f] = db(sM); dbH[f] = db(sH);
    if (sE > 1e-8 * hop) silent = false;
  }
  if (silent) return null;
  const energy = normalizeDb(dbE), low = normalizeDb(dbL), mid = normalizeDb(dbM), high = normalizeDb(dbH);

  // Novedad: subidas de nivel por banda (rectificadas), con más peso en graves (golpe) que en agudos.
  const nov = new Float32Array(n);
  for (let f = 1; f < n; f++) {
    nov[f] = 1.0 * Math.max(0, dbL[f] - dbL[f - 1]) + 0.6 * Math.max(0, dbM[f] - dbM[f - 1]) + 0.45 * Math.max(0, dbH[f] - dbH[f - 1]);
    // Un ataque en silencio casi absoluto no es un golpe.
    if (energy[f] < 20) nov[f] = 0;
  }
  const onsets = pickOnsets(nov, fps);
  return { v: PULSE_VERSION, fps, n, energy, low, mid, high, onsetT: onsets.t, onsetS: onsets.s, bpm: estimateBpm(nov, fps) };
}

/** Picos de la novedad sobre un umbral local adaptativo (media + k·desviación en ±0.5 s). */
export function pickOnsets(nov, fps) {
  const n = nov.length, w = Math.max(2, Math.round(fps * 0.5)), gap = Math.max(1, Math.round(fps * MIN_ONSET_GAP));
  // Sumas prefijas para media y varianza locales en O(n).
  const p1 = new Float64Array(n + 1), p2 = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) { p1[i + 1] = p1[i] + nov[i]; p2[i + 1] = p2[i] + nov[i] * nov[i]; }
  const ts = [], ss = [];
  let last = -Infinity;
  for (let i = 1; i < n - 1; i++) {
    const v = nov[i];
    if (v <= 0 || v < nov[i - 1] || v < nov[i + 1]) continue;
    const a = Math.max(0, i - w), b = Math.min(n, i + w + 1), k = b - a;
    const m = (p1[b] - p1[a]) / k, sd = Math.sqrt(Math.max(0, (p2[b] - p2[a]) / k - m * m));
    if (v < m + 1.2 * sd || v < 1.5) continue; // 1.5 dB: por debajo es ruido de la envolvente
    if (i - last < gap) {
      // Dentro de la ventana mínima: conserva el más fuerte.
      if (v > ss[ss.length - 1]) { ts[ts.length - 1] = i / fps; ss[ss.length - 1] = v; last = i; }
      continue;
    }
    ts.push(i / fps); ss.push(v); last = i;
  }
  const sorted = Float32Array.from(ss).sort();
  const ref = sorted.length ? percentile(sorted, 0.9) : 1;
  const s = new Uint8Array(ss.length);
  for (let i = 0; i < ss.length; i++) s[i] = Math.max(1, Math.round(255 * clamp01(ss[i] / (ref || 1))));
  return { t: Float32Array.from(ts), s };
}

/** Tempo por autocorrelación de la novedad entre 60 y 200 BPM; 0 si no hay periodicidad clara. */
export function estimateBpm(nov, fps) {
  const n = nov.length;
  if (n < fps * 6) return 0;
  let mean = 0; for (let i = 0; i < n; i++) mean += nov[i]; mean /= n;
  const x = new Float32Array(n); let e0 = 0;
  for (let i = 0; i < n; i++) { x[i] = nov[i] - mean; e0 += x[i] * x[i]; }
  if (e0 <= 0) return 0;
  const minLag = Math.floor((fps * 60) / 200), maxLag = Math.ceil((fps * 60) / 60);
  let best = 0, bestLag = 0;
  const ac = new Float32Array(maxLag + 2);
  for (let lag = minLag; lag <= maxLag + 1 && lag < n; lag++) {
    let s = 0; for (let i = lag; i < n; i++) s += x[i] * x[i - lag];
    ac[lag] = s / e0;
  }
  for (let lag = minLag; lag <= maxLag; lag++) {
    // Preferencia suave por 90-140 BPM (donde vive casi toda la música bailable).
    const bpm = (60 * fps) / lag, w = Math.exp(-((Math.log2(bpm / 118)) ** 2) / 0.5);
    const v = ac[lag] * (0.75 + 0.25 * w);
    if (v > best && ac[lag] >= ac[lag - 1] && ac[lag] >= ac[lag + 1]) { best = v; bestLag = lag; }
  }
  if (!bestLag || best < 0.08) return 0;
  // Interpolación parabólica para afinar el lag.
  const y0 = ac[bestLag - 1], y1 = ac[bestLag], y2 = ac[bestLag + 1], den = y0 - 2 * y1 + y2;
  const lag = den ? bestLag + 0.5 * (y0 - y2) / den : bestLag;
  return +((60 * fps) / lag).toFixed(1);
}

/** Valida lo que viene de IndexedDB: un pulso corrupto o de otra versión se descarta. */
export function isPulse(p) {
  if (!p || p.v !== PULSE_VERSION || !(p.fps > 0) || !(p.n > 0)) return false;
  for (const k of ['energy', 'low', 'mid', 'high']) if (!(p[k] instanceof Uint8Array) || p[k].length !== p.n) return false;
  return p.onsetT instanceof Float32Array && p.onsetS instanceof Uint8Array && p.onsetT.length === p.onsetS.length;
}

/** Primer índice con onsetT[i] > t (búsqueda binaria). */
function upper(arr, t) { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] <= t) lo = m + 1; else hi = m; } return lo; }

/**
 * Lector por frame. sample(t, out) rellena `out` sin asignar memoria:
 *   active, energy, bass, mid, high (0..1, interpolados), transient (golpe que decae ~120 ms),
 *   beat (fuerza 0..1 si un ataque cruzó desde la lectura anterior; 0 si no), phase (0..1 del pulso)
 * Saltos (seek) o retrocesos resincronizan sin disparar golpes falsos.
 */
export function createPulseReader() {
  let p = null, lastT = -1, next = 0, epoch = 0;
  const zero = (out) => { out.active = false; out.energy = out.bass = out.mid = out.high = out.transient = out.beat = out.phase = out.lastS = 0; out.seq = -1; out.epoch = epoch; return out; };
  return {
    get pulse() { return p; },
    set(pulse) { p = isPulse(pulse) ? pulse : null; lastT = -1; next = 0; epoch++; },
    reset() { lastT = -1; },
    sample(t, out = {}) {
      if (!p || !Number.isFinite(t) || t < 0) return zero(out);
      const pos = t * p.fps, i = Math.floor(pos), fr = pos - i;
      if (i >= p.n) return zero(out);
      const j = Math.min(p.n - 1, i + 1), lerp = (a) => (a[i] * (1 - fr) + a[j] * fr) / 255;
      out.active = true;
      out.energy = lerp(p.energy); out.bass = lerp(p.low); out.mid = lerp(p.mid); out.high = lerp(p.high);
      // Golpes cruzados desde la última lectura (solo avance normal: <0.5 s y hacia delante).
      out.beat = 0;
      if (lastT < 0 || t < lastT || t - lastT > 0.5) { next = upper(p.onsetT, t); epoch++; }
      else while (next < p.onsetT.length && p.onsetT[next] <= t) { out.beat = Math.max(out.beat, p.onsetS[next] / 255); next++; }
      lastT = t;
      const prev = next - 1;
      out.seq = next; out.epoch = epoch; out.lastS = prev >= 0 ? p.onsetS[prev] / 255 : 0;
      if (prev >= 0) { const age = t - p.onsetT[prev]; out.transient = age >= 0 && age < 0.6 ? out.lastS * Math.exp(-age / 0.12) : 0; }
      else out.transient = 0;
      out.phase = p.bpm > 0 ? (t * p.bpm / 60) % 1 : 0;
      return out;
    },
  };
}

/**
 * Varios consumidores (fondo a 60 Hz, bola a 30 Hz) leen la misma muestra en frames distintos:
 * cada uno lleva su propio seguidor y ve cada golpe exactamente una vez. Tras un seek (epoch
 * nuevo) o sin pulso no dispara. Devuelve la fuerza 0..1 del golpe o 0.
 */
export function createBeatFollower() {
  let seq = -1, ep = -1;
  return (o) => {
    if (!o?.active || !Number.isFinite(o.seq)) { seq = -1; ep = -1; return 0; }
    const fire = o.epoch === ep && o.seq > seq ? o.lastS : 0;
    seq = o.seq; ep = o.epoch;
    return fire;
  };
}
