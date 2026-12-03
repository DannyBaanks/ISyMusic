// Onda de la canción que suena (fila de la biblioteca): una cinta suave y simétrica, no barras.
// La forma sale del audio real (energía RMS por tramo, decodificada a 8 kHz mono para no gastar
// memoria en el iPhone) y se guarda en kv `wave|<id>`. Mientras no exista se dibuja una forma
// provisional estable derivada del id, más tenue.
// Todo lo que no toca el navegador es puro y se prueba en Node.

export const WAVE_POINTS = 72;
export const WAVE_MAX_BYTES = 60 * 1024 * 1024; // archivos enormes: se queda la forma provisional
const W = 100, H = 24;

function hash32(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Suaviza, da forma de "cinta" (bordes que se afinan) y deja un mínimo visible. */
export function shapePeaks(raw, n = WAVE_POINTS) {
  const a = Array.from({ length: n }, (_, i) => Math.max(0, raw[i] ?? 0));
  // Contraste: el tramo más suave abajo y el más fuerte arriba (la música comprimida si no se ve plana).
  const sorted = a.slice().sort((x, y) => x - y);
  const lo = sorted[Math.floor(n * 0.05)], hi = sorted[Math.ceil(n * 0.97) - 1] || sorted[n - 1];
  const span = hi - lo > 1e-9 ? hi - lo : 1;
  const norm = a.map((v) => 0.16 + 0.84 * Math.min(1, Math.max(0, (v - lo) / span)) ** 0.85);
  const sm = norm.map((v, i) => 0.25 * (norm[i - 1] ?? v) + 0.5 * v + 0.25 * (norm[i + 1] ?? v));
  return sm.map((v, i) => {
    const edge = Math.min(1, (Math.min(i, n - 1 - i) + 1) / 4); // los extremos se afinan
    return +(v * (0.45 + 0.55 * edge)).toFixed(3);
  });
}

/** Forma provisional: determinista por id, con algo de "canción" (sube y baja suave). */
export function placeholderPeaks(id, n = WAVE_POINTS) {
  let x = hash32(String(id)) || 1;
  const rnd = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
  const p1 = rnd() * 6.28, p2 = rnd() * 6.28;
  const raw = Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    return 0.55 + 0.25 * Math.sin(t * 7 + p1) + 0.12 * Math.sin(t * 19 + p2) + 0.18 * rnd();
  });
  return shapePeaks(raw, n);
}

/** Energía RMS por tramo a partir de las muestras (Float32Array por canal). */
export function peaksFromChannels(channels, n = WAVE_POINTS) {
  const len = channels[0]?.length || 0;
  if (!len) return null;
  const out = new Array(n).fill(0);
  for (let b = 0; b < n; b++) {
    const s = Math.floor((b * len) / n), e = Math.max(s + 1, Math.floor(((b + 1) * len) / n));
    let acc = 0, cnt = 0;
    for (const ch of channels) for (let i = s; i < e && i < len; i++) { acc += ch[i] * ch[i]; cnt++; }
    out[b] = cnt ? Math.sqrt(acc / cnt) : 0;
  }
  return out.every((v) => v === 0) ? null : shapePeaks(out, n);
}

const f = (v) => +v.toFixed(2);
/** Contorno cerrado y simétrico (curvas Catmull-Rom → Bézier) en un lienzo de 100×24. */
export function wavePath(peaks) {
  // Puntas redondeadas: la cinta empieza y termina en el eje, sin cortes rectos.
  const amps = [0, ...peaks, 0], n = amps.length, mid = H / 2, amp = mid - 1;
  const x = (i) => i === 0 ? 0 : i === n - 1 ? W : 1.5 + ((i - 1) / (n - 3)) * (W - 3);
  const top = amps.map((a, i) => [x(i), mid - Math.min(1, a) * amp]);
  const bot = amps.map((a, i) => [x(i), mid + Math.min(1, a) * amp]).reverse();
  const curve = (pts) => {
    let d = '';
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      d += `C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
    }
    return d;
  };
  return `M0 ${f(top[0][1])}${curve(top)}L${W} ${f(bot[0][1])}${curve(bot)}Z`;
}

/** Máscara CSS (data URI) con la forma: la usan la capa base y la capa de progreso. */
export function waveMask(peaks) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><path d="${wavePath(peaks)}"/></svg>`;
  return `url('data:image/svg+xml,${encodeURIComponent(svg)}')`;
}

export const DECODE_RATE = 8000;

/** Decodifica a 8 kHz (OfflineAudioContext: no suena ni toca la ruta de audio). null si no se puede. */
export async function decodeLowRate(blob, { Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext } = {}) {
  if (!blob || !Offline || blob.size > WAVE_MAX_BYTES) return null;
  const buf = await blob.arrayBuffer();
  const ctx = new Offline(1, DECODE_RATE, DECODE_RATE);
  const audio = await new Promise((res, rej) => {
    const p = ctx.decodeAudioData(buf, res, rej);
    if (p && typeof p.then === 'function') p.then(res, rej);
  });
  const chans = [];
  for (let c = 0; c < Math.min(2, audio.numberOfChannels); c++) chans.push(audio.getChannelData(c));
  return { channels: chans, sampleRate: audio.sampleRate || DECODE_RATE };
}

/** Decodifica a 8 kHz mono y devuelve los picos, o null si el navegador no puede. */
export async function computePeaks(blob, { n = WAVE_POINTS, Offline } = {}) {
  const d = await decodeLowRate(blob, Offline ? { Offline } : undefined);
  return d ? peaksFromChannels(d.channels, n) : null;
}
