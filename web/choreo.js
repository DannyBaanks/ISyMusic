// Coreografía: qué suena en cada instante, para que cada sonido mueva algo distinto.
//
//   bombo (kick)  → el golpe fuerte de ondas y físicas, y la vibración si está activada
//   caja o palmas → golpe mediano · platillos → chispas pequeñas
//   voces y coros → ondulación suave y continua · bajo → empuje lento
//
// Se calcula UNA vez por canción, antes de sonar, con el archivo original (22 kHz estéreo): no pasa por
// el ecualizador, no añade retraso y no gasta nada con la pantalla bloqueada. Se guarda en kv
// `pulseC1|<id>` (el prefijo `pulse` hace que se borre con la biblioteca). El instante exacto que se oye
// lo da el reproductor. Es una estimación a partir de la mezcla, no pistas separadas: con mucha
// distorsión, un bajo muy percusivo o voces y guitarras a la par, puede confundirse.
// Todo lo que no toca el navegador es puro y se prueba en Node.

export const CHOREO_VERSION = 1;
export const CHOREO_KEY = (id) => `pulseC${CHOREO_VERSION}|${id}`;
export const CHOREO_RATE = 22050;
export const CHOREO_MAX_SECONDS = 15 * 60; // más largo: memoria del iPhone; se queda el pulso de siempre
export const ENV_FPS = 25; // voz y bajo cambian despacio
export const HITS = ['kick', 'snare', 'hat', 'voice'];
const N = 1024, HOP_S = 0.01;
const clamp01 = (v) => (v > 1 ? 1 : v > 0 ? v : 0);

/** FFT compleja en el sitio (radix 2). */
function createFFT(n) {
  const cos = new Float32Array(n / 2), sin = new Float32Array(n / 2), rev = new Uint16Array(n), bits = Math.log2(n);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
  return (re, im) => {
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) for (let j = i, k = 0; j < i + half; j++, k += step) {
        const l = j + half, tr = re[l] * cos[k] + im[l] * sin[k], ti = im[l] * cos[k] - re[l] * sin[k];
        re[l] = re[j] - tr; im[l] = im[j] - ti; re[j] += tr; im[j] += ti;
      }
    }
  };
}

const sortedOf = (a) => Float32Array.from(a).sort();
const pct = (s, q) => (s.length ? s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))] : 0);

/** Máximos locales sobre un umbral que se adapta a los ±0.6 s de alrededor. */
function peaksOf(x, { fps, gap, k = 1.3, min }) {
  const n = x.length, w = Math.round(fps * 0.6), g = Math.max(1, Math.round(fps * gap));
  const p1 = new Float64Array(n + 1), p2 = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) { p1[i + 1] = p1[i] + x[i]; p2[i + 1] = p2[i] + x[i] * x[i]; }
  const out = [];
  for (let i = 1; i < n - 1; i++) {
    const v = x[i];
    if (v < min || v < x[i - 1] || v <= x[i + 1]) continue;
    const a = Math.max(0, i - w), b = Math.min(n, i + w + 1), c = b - a, m = (p1[b] - p1[a]) / c;
    if (v < m + k * Math.sqrt(Math.max(0, (p2[b] - p2[a]) / c - m * m))) continue;
    if (out.length && i - out[out.length - 1] < g) { if (v > x[out[out.length - 1]]) out[out.length - 1] = i; continue; }
    out.push(i);
  }
  return out;
}
const around = (x, i, back, fwd) => { let m = 0; for (let j = Math.max(0, i - back); j <= Math.min(x.length - 1, i + fwd); j++) if (x[j] > m) m = x[j]; return m; };

/** Mínimo en una ventana de ±w: quita golpes cortos y deja lo que se sostiene. */
function sustain(x, w) {
  const n = x.length, lo = new Float32Array(n), q = new Int32Array(n); let h = 0, t = 0;
  for (let i = 0; i < n + w; i++) {
    if (i < n) { while (t > h && x[q[t - 1]] >= x[i]) t--; q[t++] = i; }
    const c = i - w; if (c < 0) continue;
    while (q[h] < c - w) h++;
    lo[c] = x[q[h]];
  }
  return lo;
}
/** Nivel 0..255 con contraste por canción, a ENV_FPS. */
function envelope(x, fps, { floor, gate = null }) {
  const m = Math.floor(x.length * ENV_FPS / fps), out = new Float32Array(m), r = fps / ENV_FPS;
  for (let i = 0; i < m; i++) { let s = 0, c = 0; for (let j = Math.floor(i * r); j < (i + 1) * r && j < x.length; j++) { s += x[j]; c++; } out[i] = c ? s / c : 0; }
  const s = sortedOf(out), hi = pct(s, 0.97), lo = Math.min(pct(s, 0.1), hi * 0.35);
  const u = new Uint8Array(m); if (hi < floor) return u;
  for (let i = 0; i < m; i++) u[i] = Math.round(255 * clamp01((out[i] - lo) / (hi - lo)) ** 0.8 * (gate ? clamp01(gate(i)) : 1));
  return u;
}
function pack(frames, force, fps, shift) {
  const t = new Float32Array(frames.length), s = new Uint8Array(frames.length);
  frames.forEach((f, i) => { t[i] = Math.max(0, f / fps + shift); s[i] = Math.max(1, Math.round(255 * clamp01(force[i]))); });
  return { t, s };
}

/**
 * Análisis en rebanadas: es un generador para que la pantalla no se trabe (ver analyzeChoreo).
 * `channels`: Float32Array por canal.
 */
export function* choreoSteps(channels, sampleRate) {
  const len = channels?.[0]?.length || 0;
  if (!(sampleRate >= 16000) || len < sampleRate) return null;
  const hop = Math.max(1, Math.round(sampleRate * HOP_S)), fps = sampleRate / hop, n = Math.floor((len - N) / hop) + 1;
  if (n < 50) return null;
  const L = channels[0], R = channels[1] || null, fft = createFFT(N), win = new Float32Array(N), re = new Float32Array(N), im = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
  // Mismo nivel de partida para todas: una grabación baja no debe quedarse sin golpes.
  const rms = []; for (let s = 0; s + 4096 <= len; s += 4096) { let e = 0; for (let i = 0; i < 4096; i += 2) e += L[s + i] * L[s + i]; rms.push(Math.sqrt(e / 2048)); }
  const gain = 6 * Math.min(8, Math.max(0.25, 0.2 / (pct(sortedOf(rms), 0.9) || 1)));
  const bin = (hz) => Math.max(1, Math.min(N / 2 - 1, Math.round(hz * N / sampleRate)));
  const K = bin(10500) + 2, b = { sub0: bin(35), sub1: bin(115), bass1: bin(260), body0: bin(150), body1: bin(420), v0: bin(300), v1: bin(3400), c0: bin(1500), c1: bin(6500), h0: bin(7000), h1: bin(10500) };
  const prev = [new Float32Array(K), new Float32Array(K), new Float32Array(K)]; // tres cuadros atrás: ~30 ms
  const fSub = new Float32Array(n), fBody = new Float32Array(n), fClick = new Float32Array(n), fHigh = new Float32Array(n), fVoice = new Float32Array(n);
  const eSub = new Float32Array(n), eBass = new Float32Array(n), eHigh = new Float32Array(n), harm = new Float32Array(n), loud = new Float32Array(n);
  // Voz: lo que en cada frecuencia se mantiene ~70 ms y está en el centro del estéreo.
  const HK = b.v1 - b.v0 + 1, HW = 7, ring = Array.from({ length: HW }, () => new Float32Array(HK));
  let silent = true;
  for (let f = 0; f < n; f++) {
    const s = f * hop;
    for (let i = 0; i < N; i++) { const l = L[s + i], r = R ? R[s + i] : l; re[i] = (l + r) * 0.5 * win[i]; im[i] = (l - r) * 0.5 * win[i]; }
    fft(re, im);
    const old = prev[f % 3], now = prev[f % 3]; let body = 0, click = 0, high = 0, voice = 0, es = 0, eb = 0, eh = 0, hh = 0, tot = 0;
    const slot = ring[f % HW];
    let left = old[0]; // máximo con los vecinos: un vibrato no cuenta como ataque
    for (let k = 1; k < K - 1; k++) {
      const j = N - k, mr = (re[k] + re[j]) * 0.5, mi = (im[k] - im[j]) * 0.5, sr = (im[k] + im[j]) * 0.5, si = (re[j] - re[k]) * 0.5;
      const mid = Math.hypot(mr, mi), side = R ? Math.hypot(sr, si) : 0, a = Math.log1p(mid * gain);
      const here = old[k], ref = Math.max(left, here, old[k + 1]); left = here; now[k] = a;
      const d = a - ref > 0 ? a - ref : 0;
      if (k >= b.sub0 && k <= b.sub1) es += mid * mid;
      if (k >= b.sub0 && k <= b.bass1) eb += mid;
      if (k >= b.body0 && k <= b.body1) body += d;
      if (k >= b.v0 && k <= b.v1) { voice += d; slot[k - b.v0] = Math.max(0, mid - side); }
      if (k >= b.c0 && k <= b.c1) click += d;
      if (k >= b.h0 && k <= b.h1) { high += d; eh += a; }
      tot += mid;
    }
    if (f >= 3) {
      fBody[f] = body / (b.body1 - b.body0 + 1); fClick[f] = click / (b.c1 - b.c0 + 1);
      fHigh[f] = high / (b.h1 - b.h0 + 1); fVoice[f] = voice / HK;
    }
    eSub[f] = es ** 0.25; eBass[f] = eb; eHigh[f] = eh / (b.h1 - b.h0 + 1); loud[f] = tot;
    if (tot > 0.5) silent = false;
    if (f >= 3) fSub[f] = Math.max(0, eSub[f] - eSub[f - 3]);
    if (f >= HW - 1) {
      for (let k = 0; k < HK; k++) { let m = Infinity; for (let r = 0; r < HW; r++) if (ring[r][k] < m) m = ring[r][k]; hh += m; }
      harm[f - (HW >> 1)] = hh / HK;
    }
    if (f % 64 === 63) yield f / n;
  }
  if (silent) return null;
  const shift = N / 2 / sampleRate - 0.012; // el ataque se nota cuando entra a la ventana, un poco antes de su centro

  // Bombo: salto en los graves más profundos. El clic que trae en medios lo distingue de una nota de bajo.
  const sLevel = pct(sortedOf(eSub), 0.97) || 1, subPeaks = peaksOf(fSub, { fps, gap: 0.09, k: 0.8, min: 0.1 * sLevel });
  const sFlux = pct(sortedOf(subPeaks.map((i) => fSub[i])), 0.75) || 1, tail = Math.round(fps * 0.18);
  const cRef = pct(sortedOf(subPeaks.map((i) => around(fClick, i, 3, 3))), 0.85) || 0;
  const kicks = [], kForce = [];
  for (const i of subPeaks) {
    const jump = Math.min(1, fSub[i] / sFlux), level = Math.min(1, around(eSub, i, 0, 5) / sLevel), clickRaw = around(fClick, i, 3, 3);
    const click = cRef > 0.03 ? Math.min(1, clickRaw / cRef) : 0.6;
    // Una nota de bajo entra sin clic y se queda; el bombo trae clic o se apaga enseguida.
    const decay = around(eSub, Math.min(n - 1, i + tail), 1, 1) / (around(eSub, i, 0, 5) || 1);
    if (clickRaw < 0.3 && decay > 0.72) continue;
    const score = jump * (0.45 + 0.55 * level) * (0.35 + 0.65 * click);
    if (score < 0.25 || level < 0.45) continue;
    kicks.push(i); kForce.push(0.35 + 0.65 * score);
  }
  const nearKick = new Uint8Array(n); for (const i of kicks) nearKick.fill(1, Math.max(0, i - 3), Math.min(n, i + 4));

  // Caja o palmas: golpe ancho en medios-altos con cuerpo. Sobre un bombo solo cuenta si suena bastante más que su clic.
  const kClick = pct(sortedOf(kicks.map((i) => around(fClick, i, 2, 2))), 0.35);
  const wide = Float32Array.from(fClick, (v, i) => v + 0.6 * fBody[i]);
  const cand = peaksOf(wide, { fps, gap: 0.11, min: 0.12 }), wRef = pct(sortedOf(cand.map((i) => wide[i])), 0.92) || 1;
  const snares = [], sForce = [];
  for (const i of cand) {
    const v = wide[i] / wRef;
    if (v < 0.5 || fClick[i] < 0.35) continue;
    if (nearKick[i] && fClick[i] < 1.45 * kClick) continue;
    // Un acorde o una sílaba suben en pocas frecuencias; la caja, en casi todas y también arriba.
    if (around(fHigh, i, 2, 2) < 0.35 * fClick[i]) continue;
    snares.push(i); sForce.push(v);
  }
  const nearSnare = new Uint8Array(n); for (const i of snares) nearSnare.fill(1, Math.max(0, i - 3), Math.min(n, i + 4));

  // Platillos: casi todo arriba de 7 kHz.
  const hatPeaks = peaksOf(fHigh, { fps, gap: 0.06, k: 0.9, min: 0.08 }).filter((i) => !nearSnare[i]);
  const hRef = pct(sortedOf(hatPeaks.map((i) => fHigh[i])), 0.9) || 1, hats = [], hForce = [];
  for (const i of hatPeaks) {
    const v = fHigh[i] / hRef;
    if (v < 0.28 || fHigh[i] < 1.15 * around(fVoice, i, 1, 1) || (nearKick[i] && v < 0.6)) continue;
    hats.push(i); hForce.push(v);
  }
  yield 1;

  // Voz y coros: lo armónico y centrado. Bajo: lo grave que se sostiene entre golpes.
  const voiceEnv = envelope(harm, fps, { floor: 0.02 });
  const bassEnv = envelope(sustain(eBass, Math.round(fps * 0.04)), fps, { floor: 0.05 });
  // Entradas de la voz: sílabas y frases, de menos fuerza que cualquier percusión.
  const vf = Float32Array.from(voiceEnv, (v, i) => Math.max(0, v - (voiceEnv[i - 3] ?? v)) / 255), vPeaks = peaksOf(vf, { fps: ENV_FPS, gap: 0.24, k: 0.6, min: 0.1 })
    .filter((i) => voiceEnv[i + 3] > 0.5 * around(voiceEnv, i, 0, 3)); // un golpe se apaga; una sílaba se queda
  return {
    v: CHOREO_VERSION, seconds: len / sampleRate,
    kick: pack(kicks, kForce, fps, shift), snare: pack(snares, sForce, fps, shift), hat: pack(hats, hForce, fps, shift),
    voice: pack(vPeaks, vPeaks.map((i) => 0.4 + vf[i]), ENV_FPS, -0.055),
    voiceEnv, bassEnv,
  };
}

/** Corre el análisis cediendo el turno cada pocos milisegundos. `stop()` true lo cancela. */
export async function analyzeChoreo(channels, sampleRate, { budgetMs = 10, now = () => performance.now(), rest = () => new Promise((r) => setTimeout(r, 4)), stop = () => false } = {}) {
  const steps = choreoSteps(channels, sampleRate); let until = now() + budgetMs;
  for (;;) {
    const s = steps.next();
    if (s.done) return s.value;
    if (now() > until) { await rest(); if (stop()) return null; until = now() + budgetMs; }
  }
}

/** Decodifica con más detalle que la onda: hacen falta los agudos y el estéreo. */
export async function decodeForChoreo(blob, seconds, { Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext } = {}) {
  if (!blob || !Offline || blob.size > 80 * 1024 * 1024 || !(seconds > 0 && seconds <= CHOREO_MAX_SECONDS)) return null;
  const ctx = new Offline(2, CHOREO_RATE, CHOREO_RATE), data = await blob.arrayBuffer();
  const audio = await new Promise((res, rej) => { const p = ctx.decodeAudioData(data, res, rej); p?.then?.(res, rej); });
  return { channels: Array.from({ length: Math.min(2, audio.numberOfChannels) }, (_, c) => audio.getChannelData(c)), sampleRate: audio.sampleRate };
}

/** Valida lo guardado: algo corrupto o de otra versión se vuelve a calcular. */
export function isChoreo(c) {
  if (!c || c.v !== CHOREO_VERSION || !(c.voiceEnv instanceof Uint8Array) || !(c.bassEnv instanceof Uint8Array)) return false;
  return HITS.every((k) => c[k]?.t instanceof Float32Array && c[k].s instanceof Uint8Array && c[k].t.length === c[k].s.length);
}

/** Bombos en el formato de la vibración: [[segundo, fuerza 0..1], …]. */
export const kickList = (c) => (isChoreo(c) ? Array.from(c.kick.t, (t, i) => [+t.toFixed(3), +(c.kick.s[i] / 255).toFixed(2)]) : []);

function upper(a, t) { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= t) lo = m + 1; else hi = m; } return lo; }
const DECAY = { kick: 0.16, snare: 0.12, hat: 0.06, voice: 0.25 };

/**
 * Lector por cuadro. Se aplica sobre la muestra del pulso: el golpe principal (beat, transient) pasa a ser
 * el bombo; donde la canción no tiene bombo (intro, balada) quedan los ataques del pulso, más suaves.
 * `out.hits[k] = { seq, s, level }` lleva cada sonido por separado.
 */
export function createChoreoReader() {
  let c = null, lastT = -1, epoch = 0; const at = {}, base = { seq: 0, soft: 0 };
  const hits = Object.fromEntries(HITS.map((k) => [k, { seq: 0, s: 0, level: 0 }]));
  const env = (a, t) => { const p = t * ENV_FPS, i = Math.floor(p), f = p - i; return i >= a.length ? 0 : (a[i] * (1 - f) + (a[i + 1] ?? a[i]) * f) / 255; };
  return {
    get choreo() { return c; },
    set(next) { c = isChoreo(next) ? next : null; lastT = -1; epoch++; },
    apply(t, out) {
      if (!c || !out.active) { out.hits = null; lastT = -1; return out; }
      const jumped = lastT < 0 || t < lastT || t - lastT > 0.5; if (jumped) epoch++;
      lastT = t;
      for (const k of HITS) {
        const { t: ts, s } = c[k], i = at[k] = upper(ts, t), h = hits[k], age = i ? t - ts[i - 1] : 9;
        h.seq = i; h.s = i ? s[i - 1] / 255 : 0; h.level = h.s * Math.exp(-age / DECAY[k]);
      }
      const quiet = !at.kick || t - c.kick.t[at.kick - 1] > 3 ? (at.kick < c.kick.t.length && c.kick.t[at.kick] - t < 1 ? 0 : 1) : 0;
      // Un solo contador para el golpe principal: bombos siempre, y ataques del pulso (a menos de la mitad) solo sin bombo.
      if (jumped) { base.seq++; base.k = at.kick; base.p = out.seq; }
      let s = 0;
      if (at.kick > base.k) s = hits.kick.s; else if (quiet && out.seq > base.p) s = 0.42 * out.lastS;
      base.k = at.kick; base.p = out.seq;
      if (s) { base.seq++; base.s = s; base.t = t; }
      out.epoch = epoch + out.epoch * 4096; out.seq = base.seq; out.lastS = base.s || 0; out.beat = s;
      out.transient = Math.max(hits.kick.level, quiet ? 0.42 * out.transient : 0, 0.35 * hits.snare.level);
      out.bass = Math.max(0.75 * hits.kick.level, 0.62 * env(c.bassEnv, t));
      out.mid = Math.max(0.75 * env(c.voiceEnv, t), 0.5 * hits.snare.level);
      out.high = Math.max(0.9 * hits.hat.level, 0.5 * hits.snare.level, 0.15 * out.high);
      out.voice = env(c.voiceEnv, t); out.low = env(c.bassEnv, t);
      out.hits = hits;
      return out;
    },
  };
}

/** Cada motor lleva el suyo y ve cada golpe exactamente una vez. Devuelve la fuerza de cada sonido en este cuadro. */
export function createHitFollower() {
  const seq = {}; let ep = -1; const out = { snare: 0, hat: 0, voice: 0 };
  return (sig) => {
    const h = sig?.active ? sig.hits : null;
    for (const k in out) { out[k] = h && ep === sig.epoch && h[k].seq > seq[k] ? h[k].s : 0; seq[k] = h ? h[k].seq : 0; }
    ep = h ? sig.epoch : -1;
    return out;
  };
}
