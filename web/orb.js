import { createSmokeRenderer } from './smoke-renderer.js';
import { applyOrbPalette, paletteFromImage, createBeatDetector, createRipples, DEFAULT_PALETTE } from './orb-fluid.js';
import { createBeatFollower } from './pulse.js';

// ISyMusic — Bola bailarina V3. Dos fuentes, ambas solo-visuales:
//  · getPulse(): el pulso precalculado de la canción (pulse.js) leído con audio.currentTime. Es la
//    fuente normal de la PWA: no necesita Web Audio en vivo, así que funciona con FEATURES.dsp=false.
//  · attach(analyser): FFT del grafo DSP si algún día vuelve (o en la app nativa). Si está, manda.
// No crea AudioContext, no toca la ruta de audio, no conecta nada a destination.
// Toques: impulse(clientX, clientY) empuja el humo y suelta tinta donde cae el dedo; despierta la
// bola ~1.5 s aunque la música esté en pausa.
// Presupuesto: muestreo FFT y pintura limitados a MAX_HZ, cero asignaciones por frame,
// parada total cuando el reproductor está cerrado, en pausa, oculto o con movimiento reducido.

export const MAX_HZ = 30;
const BANDS = { bass: [30, 160], mid: [160, 2000], high: [2000, 8000] };

export function frequencyBands(data, sampleRate, fftSize) {
  const out = { bass: 0, mid: 0, high: 0 };
  createBandReader(sampleRate, fftSize, data.length).read(data, out);
  return out;
}

/** Rangos de bins precalculados; read() escribe en `out` sin asignar memoria. */
export function createBandReader(sampleRate, fftSize, binCount) {
  const step = sampleRate / fftSize;
  const r = {};
  for (const [k, [lo, hi]] of Object.entries(BANDS)) {
    const ok = step > 0;
    const start = ok ? Math.max(1, Math.ceil(lo / step)) : 0, stop = ok ? Math.min(binCount, Math.ceil(hi / step)) : 0;
    r[k] = [start, stop];
  }
  const [b0, b1] = r.bass, [m0, m1] = r.mid, [h0, h1] = r.high;
  const rms = (d, a, z) => { if (z <= a) return 0; let s = 0; for (let i = a; i < z; i++) { const v = d[i] / 255; s += v * v; } return Math.sqrt(s / (z - a)); };
  return { ranges: r, read(d, out) { out.bass = rms(d, b0, Math.min(b1, d.length)); out.mid = rms(d, m0, Math.min(m1, d.length)); out.high = rms(d, h0, Math.min(h1, d.length)); return out; } };
}

/** Suavizado asimétrico: sube rápido (golpes), baja lento (sin parpadeo). */
export function smooth(prev, next, attack = 0.55, release = 0.14) {
  return prev + (next - prev) * (next > prev ? attack : release);
}

export function orbCanAnimate({ enabled, visible, playing, open, reduced, running, awake = false }) {
  return enabled && visible && (playing || awake) && open && !reduced && running;
}
export const TAP_AWAKE_MS = 1500;

/** ¿Toca muestrear en este frame? Limita a maxHz independientemente de la tasa de rAF. */
export function dueFrame(now, last, maxHz = MAX_HZ) { return now - last >= 1000 / maxHz - 1; }

const ICON_ORB = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>';
const ICON_COVER = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><circle cx="12" cy="12" r="3"/></svg>';
const PREF = 'isymusic.orb';
const readPref = () => { try { return localStorage.getItem(PREF) === '1'; } catch { return false; } };
const writePref = (v) => { try { localStorage.setItem(PREF, v ? '1' : '0'); } catch {} };

export function createOrbVisualizer({ player, audio, onNeedDSP = () => {}, clock = () => performance.now(), live = () => true, getPulse = null }) {
  const button = player.querySelector('.orb-toggle');
  const panel = player.querySelector('.p-orb');
  const ball = panel.querySelector('.orb-ball');
  const halo = panel.querySelector('.orb-halo');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let analyser = null, context = null, bins = null, reader = null, frame = null, enabled = readPref(), last = 0;
  const raw = { bass: 0, mid: 0, high: 0 }, energy = { bass: 0, mid: 0, high: 0 };
  const beats = createBeatDetector(), ripples = createRipples(ball), followBeat = createBeatFollower();
  let awakeUntil = -Infinity;
  const hasSource = () => !!analyser || typeof getPulse === 'function';
  let paletteEpoch = 0, currentPalette = DEFAULT_PALETTE, fluid = null, fluidUnavailable = false;
  const stats = { samples: 0, workMs: 0, maxWorkMs: 0, since: 0 };

  function ensureFluid() {
    if (fluid || fluidUnavailable) return;
    const canvas = ball.querySelector?.('.orb-fluid-canvas');
    if (!canvas) { fluidUnavailable = true; return; }
    try { fluid = createSmokeRenderer(canvas); fluid.setPalette(currentPalette); fluid.render(); ball.classList.add('fluid-ready'); }
    catch (e) { fluidUnavailable = true; console.warn('Visualizador de humo no disponible', e); }
  }
  function paint() {
    ball.style.setProperty('--orb-bass', energy.bass.toFixed(3));
    ball.style.setProperty('--orb-mid', energy.mid.toFixed(3));
    ball.style.setProperty('--orb-high', energy.high.toFixed(3));
    if (halo) halo.style.setProperty('--orb-high', energy.high.toFixed(3));
  }
  function allowed() {
    return orbCanAnimate({ enabled: enabled && hasSource(), visible: !document.hidden,
      playing: !audio.paused && !audio.ended && !audio.seeking,
      open: player.classList.contains('open'), reduced: motion.matches,
      awake: clock() < awakeUntil,
      // Con analizador: el audio audible debe pasar por el grafo. Con pulso: siempre hay datos.
      running: analyser ? context?.state === 'running' && live() : true });
  }
  function stop() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    energy.bass = energy.mid = energy.high = 0;
    beats.reset(); ripples.stop();
    paint();
    panel.classList.remove('live');
  }
  function draw(ts) {
    frame = null;
    if (!allowed()) return stop();
    const now = ts ?? clock();
    if (dueFrame(now, last)) {
      last = now;
      const t0 = clock();
      if (analyser) {
        analyser.getByteFrequencyData(bins);
        reader.read(bins, raw);
        if (beats.update(raw.bass, now)) { if (fluid) fluid.kick(); else ripples.hit(); }
      } else {
        const o = audio.paused ? null : getPulse();
        if (o?.active) { raw.bass = o.bass; raw.mid = o.mid; raw.high = o.high; }
        else raw.bass = raw.mid = raw.high = 0;
        const hit = followBeat(o);
        if (hit) { if (fluid) fluid.kick(0.45 + hit * 0.75); else ripples.hit(); }
      }
      if (fluid) { fluid.step(1 / MAX_HZ); fluid.render(); }
      energy.bass = smooth(energy.bass, raw.bass); energy.mid = smooth(energy.mid, raw.mid); energy.high = smooth(energy.high, raw.high);
      paint();
      const w = clock() - t0; stats.samples++; stats.workMs += w; if (w > stats.maxWorkMs) stats.maxWorkMs = w;
    }
    frame = requestAnimationFrame(draw);
  }
  function sync() {
    const source = hasSource();
    const showing = enabled && source;
    // Solo se repinta el botón si cambia: reescribir su innerHTML entre pointerdown y click (un
    // toque llama a sync) quita del DOM el nodo pulsado y el navegador pierde el click.
    const look = `${showing}|${source}`;
    if (button.dataset.look !== look) {
      button.dataset.look = look;
      button.disabled = false;
      button.innerHTML = showing ? `${ICON_COVER}<span>Portada</span>` : `${ICON_ORB}<span>Visualizador</span>`;
      button.setAttribute('aria-pressed', String(showing));
      button.setAttribute('aria-label', showing ? 'Mostrar portada' : (source ? 'Mostrar visualizador' : 'Visualizador: requiere Modo DSP'));
      button.classList.toggle('needs-dsp', !source);
    }
    panel.hidden = !showing;
    player.classList.toggle('orb-on', showing);
    if (allowed()) { if (frame === null) { ensureFluid(); panel.classList.add('live'); frame = requestAnimationFrame(draw); } }
    else stop();
  }
  button.addEventListener('click', () => {
    if (!hasSource()) return onNeedDSP();
    enabled = !enabled; writePref(enabled); sync();
  });
  for (const event of ['play', 'playing', 'pause', 'ended', 'seeking', 'seeked', 'emptied']) audio.addEventListener(event, sync);
  document.addEventListener('visibilitychange', sync);
  if (motion.addEventListener) motion.addEventListener('change', sync);
  else motion.addListener?.(sync);
  sync();
  return {
    sync,
    async setCover(url) {
      const epoch = ++paletteEpoch;
      currentPalette = DEFAULT_PALETTE; applyOrbPalette(panel, currentPalette);
      if (fluid) { fluid.setPalette(currentPalette); fluid.render(); }
      let palette;
      try { palette = await paletteFromImage(url); } catch { palette = DEFAULT_PALETTE; }
      if (epoch === paletteEpoch) { currentPalette = palette; applyOrbPalette(panel, palette); if (fluid) { fluid.setPalette(palette); fluid.render(); } }
    },
    get attached() { return !!analyser; },
    get source() { return analyser ? 'fft' : (typeof getPulse === 'function' ? 'pulse' : 'none'); },
    get showing() { return enabled && hasSource(); },
    /** Toque en pantalla (coordenadas de cliente). Solo actúa si la bola está a la vista. */
    impulse(clientX, clientY, strength = 1) {
      if (!(enabled && hasSource()) || panel.hidden || motion.matches) return false;
      const rect = ball.getBoundingClientRect?.();
      if (!rect?.width || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return false;
      const s = Math.max(0, Math.min(1, strength));
      // Fuera de la bola el golpe llega desde el borde más cercano (acotado al interior).
      let x = (clientX - rect.left) / rect.width - 0.5, y = (clientY - rect.top) / rect.height - 0.5;
      const d = Math.hypot(x, y), lim = 0.42;
      if (d > lim) { x *= lim / d; y *= lim / d; }
      awakeUntil = clock() + TAP_AWAKE_MS;
      ensureFluid();
      if (fluid) {
        const N = fluid.simulation.size - 1, gx = (x + 0.5) * N, gy = (y + 0.5) * N;
        fluid.splat(gx, gy, 0.9 * s, N * 0.09);
        fluid.kick(0.9 * s, { x: gx, y: gy });
      } else ripples.hit();
      sync();
      return true;
    },
    get enabled() { return enabled; },
    setEnabled(v) { enabled = !!v; writePref(enabled); sync(); },
    get running() { return frame !== null; },
    stats() { const n = stats.samples || 1; return { samples: stats.samples, avgWorkMs: +(stats.workMs / n).toFixed(4), maxWorkMs: +stats.maxWorkMs.toFixed(4), seconds: +((clock() - stats.since) / 1000).toFixed(2) }; },
    resetStats() { stats.samples = 0; stats.workMs = 0; stats.maxWorkMs = 0; stats.since = clock(); },
    attach(node, ctx) {
      if (analyser) return;
      analyser = node; context = ctx; bins = new Uint8Array(node.frequencyBinCount);
      reader = createBandReader(ctx.sampleRate, node.fftSize, node.frequencyBinCount);
      context.addEventListener('statechange', sync);
      sync();
    },
    detach() {
      if (!analyser) return;
      context.removeEventListener('statechange', sync);
      analyser = context = bins = reader = null;
      sync();
    },
  };
}
