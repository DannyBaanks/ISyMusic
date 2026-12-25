// Cuerda de la canción: sustituye la barra de progreso plana del reproductor.
//
// - La forma es la onda real de la canción (los mismos picos de wave.js), en cinta simétrica.
// - Lo ya sonado se rellena con los colores de la portada; lo que falta queda como silueta.
// - Es una cuerda física (ecuación de onda 1D amortiguada): cada golpe del pulso real la pulsa
//   en la aguja, y tocarla con el dedo la pulsa donde tocas.
// - Secciones: se detectan cambios de energía (intro, estribillo, puente...). Al arrastrar, la
//   aguja se pega a su inicio («imán») y la sección más fuerte lleva marca de clímax.
// - Arrastre fino: subir el dedo mientras arrastras ralentiza el avance (hasta ×1/8).
// - Doble toque: salta al inicio de la siguiente sección.
// El <input type=range> se queda (oculto a la vista) para teclado y lectores de pantalla.
// Las funciones puras se prueban en Node.

import { createHitFollower } from './choreo.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Remuestrea picos a n puntos con Catmull-Rom (curva suave, sin escalones). */
export function resamplePeaks(peaks, n) {
  const m = peaks?.length || 0;
  if (!m) return new Float32Array(n);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = n === 1 ? 0 : (i / (n - 1)) * (m - 1), k = Math.floor(x), t = x - k;
    const p0 = peaks[Math.max(0, k - 1)], p1 = peaks[k], p2 = peaks[Math.min(m - 1, k + 1)], p3 = peaks[Math.min(m - 1, k + 2)];
    const v = 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
    out[i] = clamp(v, 0, 1);
  }
  return out;
}

/**
 * Secciones por cambio de energía: compara la media de una ventana antes y después de cada punto
 * y corta donde el salto es claro. Devuelve [{ start, end, mean }] en fracción 0..1 y el índice
 * de la sección más fuerte (clímax).
 */
export function findSections(peaks, { win = 5, minGap = 6, minJump = 0.12 } = {}) {
  const n = peaks?.length || 0;
  if (n < win * 2 + 2) return { sections: n ? [{ start: 0, end: 1, mean: avg(peaks, 0, n) }] : [], climax: n ? 0 : -1 };
  const score = new Float32Array(n);
  for (let i = win; i <= n - win; i++) score[i] = Math.abs(avg(peaks, i, i + win) - avg(peaks, i - win, i));
  const cuts = [];
  // Máximos locales por encima del umbral, de mayor a menor, respetando la distancia mínima.
  const cand = [];
  for (let i = win; i <= n - win; i++) if (score[i] >= minJump && score[i] >= (score[i - 1] || 0) && score[i] >= (score[i + 1] || 0)) cand.push(i);
  cand.sort((a, b) => score[b] - score[a]);
  for (const i of cand) if (cuts.every((c) => Math.abs(c - i) >= minGap)) cuts.push(i);
  cuts.sort((a, b) => a - b);
  const edges = [0, ...cuts, n];
  const sections = [];
  for (let s = 0; s < edges.length - 1; s++) sections.push({ start: edges[s] / n, end: edges[s + 1] / n, mean: +avg(peaks, edges[s], edges[s + 1]).toFixed(3) });
  let climax = 0;
  sections.forEach((s, i) => { if (s.mean > sections[climax].mean) climax = i; });
  return { sections, climax: sections.length > 1 ? climax : -1 };
}
function avg(a, s, e) { let t = 0; for (let i = s; i < e; i++) t += a[i]; return e > s ? t / (e - s) : 0; }

/** Imán: si f cae a menos de `radius` del inicio de una sección (no la primera), se pega a él. */
export function snapToSection(f, sections, radius = 0.012) {
  let best = f, bd = radius;
  for (let i = 1; i < sections.length; i++) { const d = Math.abs(sections[i].start - f); if (d < bd) { bd = d; best = sections[i].start; } }
  return best;
}

/** Inicio de la siguiente sección después de f (con margen para no repetir la actual). */
export function nextSectionStart(f, sections) {
  for (const s of sections) if (s.start > f + 0.004) return s.start;
  return null;
}

/**
 * Arrastre fino: el avance horizontal se escala según cuánto subió el dedo sobre la cinta.
 * 0–40 px: ×1 · 40–100: ×1/2 · 100–160: ×1/4 · más: ×1/8.
 */
export function scrubRate(liftPx) {
  const l = Math.max(0, liftPx);
  return l < 40 ? 1 : l < 100 ? 0.5 : l < 160 ? 0.25 : 0.125;
}

/**
 * Un paso de la cuerda (ecuación de onda con amortiguación y extremos fijos), in situ.
 * y = desplazamiento, v = velocidad; c2 = rigidez (estable si c2 <= 0.5), damp por segundo,
 * spring = resorte que devuelve cada punto al eje (sin él los modos lentos se quedan doblados).
 * Devuelve la energía (para dormir el bucle cuando la cuerda se calma).
 */
export function stringStep(y, v, dt, { c2 = 0.45, damp = 4, spring = 60, sub = 2 } = {}) {
  const n = y.length; let e = 0;
  const h = Math.min(dt, 1 / 30) / sub, k = Math.exp(-damp * h);
  for (let s = 0; s < sub; s++) {
    for (let i = 1; i < n - 1; i++) v[i] = (v[i] + (c2 * (y[i - 1] + y[i + 1] - 2 * y[i]) * 3600 - spring * y[i]) * h) * k;
    for (let i = 1; i < n - 1; i++) y[i] += v[i] * h;
  }
  y[0] = y[n - 1] = v[0] = v[n - 1] = 0;
  for (let i = 0; i < n; i++) e += y[i] * y[i] + v[i] * v[i] * 0.001;
  return e;
}

/** Pulsa la cuerda en la fracción f con forma de campana (anchura en puntos). */
export function pluck(y, v, f, strength, width = 3) {
  const n = y.length, c = f * (n - 1);
  const a = Math.max(1, Math.floor(c - width * 3)), b = Math.min(n - 2, Math.ceil(c + width * 3));
  for (let i = a; i <= b; i++) { const d = (i - c) / width; v[i] += strength * Math.exp(-d * d) * 90; }
}

// ---------------------------------------------------------------- navegador
const N = 160;           // puntos de la cuerda
const MIN_AMP = 0.10;    // grosor mínimo de la cinta (fracción de media altura)

/**
 * Vigilante del reloj del reproductor (iPhone, 2026-12-03: la canción sonaba a la mitad y el reloj
 * seguía clavado en 5:16 y luego en 0:00). Se llama una vez por segundo con lo observado y dice qué
 * hacer; `s` guarda su memoria ({ lastT, still }).
 * - releaseSeeking: el reloj quedó en modo «arrastrando» sin nadie arrastrando (> graceMs).
 * - stalled: suena y la posición no se mueve en `stallTicks` lecturas seguidas con datos de sobra
 *   (readyState >= 3); se avisa una sola vez por atasco.
 */
export function clockWatchStep(s, { now, playing, open, uiSeeking, dragging, lastScrubAt, t, readyState }, { graceMs = 2500, stallTicks = 3 } = {}) {
  const out = { releaseSeeking: false, stalled: false };
  if (!playing) { s.lastT = t; s.still = 0; return out; }
  if (open && uiSeeking && !dragging && now - lastScrubAt > graceMs) out.releaseSeeking = true;
  s.still = Math.abs(t - (s.lastT ?? -1)) < 0.01 && readyState >= 3 ? (s.still || 0) + 1 : 0;
  s.lastT = t;
  if (s.still === stallTicks) out.stalled = true;
  return out;
}

// En iOS el audio puede seguir sonando aunque currentTime devuelva durante segundos
// el mismo valor. Solo estimamos la presentación. Nunca movemos el audio ni guardamos
// esa estimación en la biblioteca. La siguiente lectura distinta siempre tiene prioridad.
export function createDisplayClock(media, now = () => performance.now()) {
  let running = false, anchor = 0, since = 0, estimated = false;
  function reset() {
    anchor = media.currentTime || 0;
    since = now();
    estimated = false;
  }
  media.addEventListener('playing', () => { running = true; reset(); });
  for (const type of ['loadstart', 'emptied', 'waiting', 'pause', 'ended', 'error']) {
    media.addEventListener(type, () => { running = false; reset(); });
  }
  for (const type of ['seeking', 'seeked', 'ratechange']) media.addEventListener(type, reset);
  function read() {
    const t = media.currentTime || 0;
    if (t !== anchor || !running || media.paused || media.ended || media.seeking ||
        media.readyState < 3 || !(media.playbackRate > 0) || !Number.isFinite(media.duration)) {
      reset();
      return t;
    }
    const elapsed = (now() - since) / 1000;
    estimated = elapsed >= 1.5;
    return estimated ? Math.min(media.duration, t + elapsed * media.playbackRate) : t;
  }
  return { read, get estimated() { return estimated; } };
}

export function createSeekRibbon({ root, input, getPeaks, getProgress, getDuration, getSignal, getPulse, isPlaying = () => false, onScrub, onCommit, reducedMotion = false }) {
  const canvas = document.createElement('canvas');
  canvas.className = 'ribbon-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  const bubble = document.createElement('div');
  bubble.className = 'ribbon-bubble';
  bubble.setAttribute('aria-hidden', 'true');
  root.prepend(canvas);
  root.append(bubble);
  root.classList.add('ribbon');
  const ctx = canvas.getContext('2d');

  const y = new Float32Array(N), v = new Float32Array(N);
  let shape = new Float32Array(N), shapeKey = null, sectionsInfo = { sections: [], climax: -1 };
  let W = 0, H = 0, dpr = 1, raf = 0, last = 0, open = false, energy = 0, swell = 0;
  let colors = { c1: '#ff5e3a', c2: '#9c4dff', tx: '#ffffff' }, colorsAt = 0;
  let drag = null, lastTap = 0, lastSnap = -1;
  const stats = { frames: 0, plucks: 0, snaps: 0 }, followHits = createHitFollower();

  function readColors() {
    const cs = getComputedStyle(root);
    const g = (k, d) => cs.getPropertyValue(k).trim() || d;
    colors = { c1: g('--vis-c1', '#ff5e3a'), c2: g('--vis-c2', '#9c4dff'), tx: g('--tx', '#ffffff') };
  }
  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
    if (w && h && (w !== canvas.width || h !== canvas.height)) { canvas.width = w; canvas.height = h; }
    W = r.width; H = r.height;
  }
  function refreshShape() {
    const p = getPeaks() || [];
    const key = p.length + ':' + (p[0] ?? '') + ':' + (p[p.length >> 1] ?? '') + ':' + (p[p.length - 1] ?? '');
    if (key === shapeKey) return;
    shapeKey = key;
    shape = resamplePeaks(p, N);
    sectionsInfo = findSections(p);
  }

  const frac = (clientX) => { const r = canvas.getBoundingClientRect(); return clamp((clientX - r.left) / (r.width || 1), 0, 1); };
  const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

  function draw(progress) {
    if (!W || !H) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const mid = H / 2, amp = mid - 3, pad = 2;
    const X = (i) => pad + (i / (N - 1)) * (W - pad * 2);
    const head = drag ? drag.f : progress;
    const hx = pad + head * (W - pad * 2);
    // Amplitud de cada punto: forma real + respiración del pulso alrededor de la aguja + lupa al arrastrar.
    const A = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const f = i / (N - 1), d = (f - head) * 14;
      const near = Math.exp(-d * d);
      const lens = drag ? Math.exp(-(((f - head) * 9) ** 2)) * 0.35 : 0;
      const tip = Math.sin(Math.min(1, (Math.min(i, N - 1 - i) + 0.5) / 7) * Math.PI / 2); // puntas redondeadas
      A[i] = Math.min(1.15, (MIN_AMP + (1 - MIN_AMP) * shape[i]) * (1 + swell * 0.35 * near + lens)) * tip;
    }
    const top = (i) => mid + y[i] - A[i] * amp, bot = (i) => mid + y[i] + A[i] * amp;
    const ribbon = () => {
      ctx.beginPath();
      ctx.moveTo(X(0), mid + y[0]);
      for (let i = 0; i < N; i++) ctx.lineTo(X(i), top(i));
      for (let i = N - 1; i >= 0; i--) ctx.lineTo(X(i), bot(i));
      ctx.closePath();
    };
    // Silueta de lo que falta.
    ribbon();
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fill();
    // Línea central de la cuerda (se ve vibrar aunque la cinta sea fina).
    ctx.beginPath();
    for (let i = 0; i < N; i++) (i ? ctx.lineTo : ctx.moveTo).call(ctx, X(i), mid + y[i]);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1; ctx.stroke();
    // Lo sonado, con los colores de la portada.
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, hx, H); ctx.clip();
    ribbon();
    const g = ctx.createLinearGradient(0, 0, Math.max(1, hx), 0);
    g.addColorStop(0, colors.c2); g.addColorStop(1, colors.c1);
    ctx.fillStyle = g;
    ctx.shadowColor = colors.c1; ctx.shadowBlur = 8 + swell * 14;
    ctx.fill();
    ctx.restore();
    // Golpes que vienen: puntitos sobre el eje, solo los fuertes y por delante de la aguja.
    const pulse = getPulse?.(), dur = getDuration() || 0;
    if (pulse && dur > 0 && pulse.onsetT?.length) {
      ctx.fillStyle = colors.tx;
      const t0 = head * dur, horizon = Math.min(dur, t0 + Math.max(12, dur * 0.25));
      for (let k = 0; k < pulse.onsetT.length; k++) {
        const t = pulse.onsetT[k]; if (t <= t0) continue; if (t > horizon) break;
        const s = pulse.onsetS[k] / 255; if (s < 0.55) continue;
        const fx = t / dur, i = Math.round(fx * (N - 1));
        ctx.globalAlpha = 0.18 + 0.5 * s * (1 - (t - t0) / (horizon - t0 || 1));
        ctx.fillRect(pad + fx * (W - pad * 2) - 0.75, mid + (y[i] || 0) - 0.75, 1.5, 1.5);
      }
      ctx.globalAlpha = 1;
    }
    // Secciones: muescas finas; el clímax lleva un rombo.
    const { sections, climax } = sectionsInfo;
    for (let s = 1; s < sections.length; s++) {
      const sx = pad + sections[s].start * (W - pad * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(sx - 0.75, 0, 1.5, H);
    }
    if (climax >= 0) {
      const sx = pad + ((sections[climax].start + sections[climax].end) / 2) * (W - pad * 2);
      ctx.save(); ctx.translate(sx, 3.5); ctx.rotate(Math.PI / 4);
      ctx.fillStyle = head >= sections[climax].start ? colors.c1 : 'rgba(255,255,255,0.5)';
      ctx.fillRect(-2.2, -2.2, 4.4, 4.4); ctx.restore();
    }
    // Aguja.
    ctx.fillStyle = colors.tx;
    ctx.shadowColor = colors.c1; ctx.shadowBlur = 10 + swell * 10;
    const hh = (drag ? 1 : 0.86) * H;
    ctx.fillRect(hx - 1, (H - hh) / 2, 2, hh);
    ctx.shadowBlur = 0;
  }

  function frame(now) {
    raf = 0;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60; last = now;
    if (now - colorsAt > 700) { readColors(); colorsAt = now; }
    refreshShape();
    const progress = clamp(getProgress() || 0, 0, 1);
    const sig = getSignal?.();
    if (sig && !reducedMotion) {
      if (sig.beat > 0) { pluck(y, v, progress, -0.9 * sig.beat, 2.5); stats.plucks++; }
      const { snare, hat } = followHits(sig);
      if (snare) pluck(y, v, progress, 0.4 * snare, 2);
      if (hat) pluck(y, v, progress, -0.12 * hat, 1.5);
      swell += ((sig.bass || 0) + (sig.transient || 0) * 0.8 - swell) * Math.min(1, dt * 10);
    } else swell *= Math.exp(-dt * 4);
    energy = reducedMotion ? 0 : stringStep(y, v, dt);
    draw(progress);
    stats.frames++;
    if (open && (isPlaying() || energy > 0.02 || drag || swell > 0.01)) raf = requestAnimationFrame(frame);
    else last = 0;
  }
  function kick() { if (!raf && open) raf = requestAnimationFrame(frame); }

  // ---- gestos
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    e.preventDefault();
    canvas.setPointerCapture?.(e.pointerId);
    const f = frac(e.clientX), now = performance.now();
    // Doble toque: siguiente sección.
    if (now - lastTap < 320 && sectionsInfo.sections.length > 1) {
      lastTap = 0;
      const nx = nextSectionStart(clamp(getProgress() || 0, 0, 1), sectionsInfo.sections);
      if (nx != null) { pluck(y, v, nx, 1.4, 4); stats.plucks++; onCommit(nx); kick(); }
      return;
    }
    lastTap = now;
    drag = { id: e.pointerId, f, raw: f, y0: e.clientY, lastX: e.clientX };
    root.classList.add('scrubbing');
    if (!reducedMotion) { pluck(y, v, f, 0.8, 3); stats.plucks++; }
    showBubble(f, 1);
    onScrub(f);
    kick();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const W0 = canvas.getBoundingClientRect().width || 1;
    const rate = scrubRate(drag.y0 - e.clientY);
    // La base del arrastre es la posición sin imán: el imán atrae pero nunca atrapa.
    const f = clamp(drag.raw + ((e.clientX - drag.lastX) / W0) * rate, 0, 1);
    drag.lastX = e.clientX; drag.raw = f;
    const snapped = rate === 1 ? snapToSection(f, sectionsInfo.sections) : f;
    if (snapped !== f && lastSnap !== snapped) { lastSnap = snapped; stats.snaps++; if (!reducedMotion) pluck(y, v, snapped, 0.6, 2); navigator.vibrate?.(8); }
    if (snapped === f) lastSnap = -1;
    drag.f = snapped;
    showBubble(drag.f, rate);
    onScrub(drag.f);
    kick();
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const f = drag.f; drag = null; lastSnap = -1;
    root.classList.remove('scrubbing');
    bubble.classList.remove('show');
    onCommit(f);
    kick();
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  function showBubble(f, rate) {
    const d = getDuration() || 0;
    bubble.textContent = fmt(f * d) + (rate < 1 ? ` · ×${rate === 0.5 ? '½' : rate === 0.25 ? '¼' : '⅛'}` : '');
    bubble.style.left = `${f * 100}%`;
    bubble.classList.add('show');
  }

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { resize(); kick(); }) : null;
  ro?.observe(canvas);
  // Teclado / lector de pantalla siguen yendo por el range: también pulsan la cuerda.
  input.addEventListener('change', () => { if (!reducedMotion) pluck(y, v, input.value / 1000, 0.7, 3); kick(); });

  return {
    setOpen(o) { open = !!o; if (open) { resize(); readColors(); kick(); } },
    poke() { kick(); },
    get sections() { return sectionsInfo; },
    stats() { return { ...stats, running: !!raf, sections: sectionsInfo.sections.length, climax: sectionsInfo.climax }; },
  };
}
