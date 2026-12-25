// ISyMusic — Radical Visual Identity Engine (COMPOSE · Gemini 4 Argon)
//
// Principios de integridad:
// - 100 % desacoplado de la ruta de audio (<audio> y dsp-route.js). Jamás crea AudioContext en tiempo real
//   ni llama a createMediaElementSource, preservando la reproducción en segundo plano en iOS/Safari.
// - Usa únicamente señales reales:
//   1) Paleta cromática real extraída de la portada (paletteFromImage / paletteFromPixels) o firma armónica determinista de los metadatos.
//   2) Pulso real del archivo local (pulse.js: bandas, golpes y tempo precalculados con OfflineAudioContext),
//      leído en cada frame con audio.currentTime. Sin pulso aún, la onda gruesa de WAVES (72 puntos).
//   3) Toques en pantalla (impulse): cada ambiente les da su propia física; no se presentan como audio.
//   4) La portada: su textura y su composición (cover-field.js) son la materia del fondo.
//   4) Si el audio está en pausa o es un proveedor sin stream local accesible, reporta signalSource = 'idle' | 'chromatic' (nunca simula FFT falso).
// - Se detiene por completo (0 rAF pendientes) cuando el documento está oculto, el reproductor está cerrado (salvo aura mínima),
//   el modo de calidad es 'minimal' o el usuario activa prefers-reduced-motion.

import { DEFAULT_PALETTE } from './cover-palette.js';
import { genreKey, genreNames } from './meta.js';
import { createBeatFollower } from './pulse.js';
import { createHitFollower } from './choreo.js';
import { PLAYER_ENVIRONMENTS, ENV_BY_ID, DEFAULT_ENVIRONMENT } from './stage-modes.js';
import { VERTEX_SHADER_SRC, FRAGMENT_SHADER_SRC } from './stage-shader.js';
import { createStage2D } from './stage-2d.js';
import { neutralStats } from './cover-field.js';

export { PLAYER_ENVIRONMENTS, ENV_BY_ID, cycleEnvironment, envGlyphSVG } from './stage-modes.js';

export const VISUAL_DIRECTIONS = Object.freeze({
  kinetica: Object.freeze({
    id: 'kinetica',
    name: 'Grafito',
    tagline: 'Instrumento acústico de titanio cálido, luz incandescente y escultura sonora táctil',
    bg: '#000000',
    bg2: '#141416',
    bg3: '#1f1f22',
    line: 'rgba(255, 255, 255, 0.08)',
    tx: '#f2efe9',
    tx2: '#a8a5a0',
    tx3: '#8a8782',
    accent: '#e07a4f',
    accent2: '#7fb894',
  }),
  editorial: Object.freeze({
    id: 'editorial',
    name: 'Tierra',
    tagline: 'Catálogo suizo de alta tipografía, litografía de ondas y composición asimétrica de galería',
    bg: '#000000',
    bg2: '#171513',
    bg3: '#23201c',
    line: 'rgba(242, 234, 219, 0.14)',
    tx: '#f4efe4',
    tx2: '#b8b0a0',
    tx3: '#7d7567',
    accent: '#d4744c',
    accent2: '#8fb89a',
  }),
  cosmos: Object.freeze({
    id: 'cosmos',
    name: 'Gris frío',
    tagline: 'Cristal dicroico profundo, refracción espectral y cartografía orbital',
    bg: '#000000',
    bg2: '#131416',
    bg3: '#1d1e22',
    line: 'rgba(210, 225, 240, 0.09)',
    tx: '#eef1f5',
    tx2: '#a3aab5',
    tx3: '#868d98',
    accent: '#e38257',
    accent2: '#7fbfa6',
  }),
});

export const QUALITY_TIERS = Object.freeze({
  minimal: Object.freeze({
    id: 'minimal',
    name: 'Minimalista',
    description: 'Consumo reducido. Atmósfera cromática CSS sin bucles WebGL ni partículas.',
    maxFps: 0,
    useWebGL: false,
    particles: 0,
  }),
  dynamic: Object.freeze({
    id: 'dynamic',
    name: 'Dinámico',
    description: 'Shaders a 30 FPS y físicas moderadas adaptadas a batería.',
    maxFps: 30,
    useWebGL: true,
    particles: 28,
  }),
  immersive: Object.freeze({
    id: 'immersive',
    name: 'Inmersivo',
    description: 'Shaders WebGL GLSL, sistemas de partículas y ambientes tridimensionales a 60 FPS.',
    maxFps: 60,
    useWebGL: true,
    particles: 64,
  }),
});

export const LIBRARY_VIEW_MODES = Object.freeze([
  Object.freeze({ id: 'compact', name: 'Compacto', description: 'Lista compacta' }),
  Object.freeze({ id: 'vinyl', name: 'Vinilos', description: 'Portadas con el disco asomado' }),
  Object.freeze({ id: 'mosaic', name: 'Mosaico', description: 'Cuadrícula de portadas' }),
]);

const STORAGE_KEYS = Object.freeze({
  direction: 'isy.vis.direction.v1',
  environment: 'isy.vis.env.v1',
  quality: 'isy.vis.quality.v1',
  libView: 'isy.vis.libView.v1',
});

/** Detecta el nivel de calidad óptimo según capacidades reales del dispositivo sin bloquear selección manual. */
export function detectDeviceQuality({
  reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches,
  cores = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency || 4) : 4,
  memoryGb = typeof navigator !== 'undefined' ? (navigator.deviceMemory || 4) : 4,
  hasWebGL = undefined,
} = {}) {
  if (reducedMotion) return 'minimal';
  let webgl = hasWebGL;
  if (webgl === undefined) {
    try {
      if (typeof document !== 'undefined') {
        const c = document.createElement('canvas');
        webgl = !!(c.getContext?.('webgl2') || c.getContext?.('webgl'));
      } else {
        webgl = false;
      }
    } catch {
      webgl = false;
    }
  }
  if (cores <= 2 || memoryGb <= 2) return 'minimal';
  if (!webgl || cores <= 4) return 'dynamic';
  return 'immersive';
}

export function loadVisualPrefs(storage = typeof localStorage !== 'undefined' ? localStorage : null, envOpts = {}) {
  const detected = detectDeviceQuality(envOpts);
  let direction = 'kinetica';
  let environment = DEFAULT_ENVIRONMENT;
  let quality = detected;
  let qualityAuto = true;
  let libView = 'compact';
  try {
    const d = storage?.getItem(STORAGE_KEYS.direction);
    if (d && VISUAL_DIRECTIONS[d]) direction = d;
    const e = storage?.getItem(STORAGE_KEYS.environment);
    if (e && PLAYER_ENVIRONMENTS.some((x) => x.id === e)) environment = e;
    const q = storage?.getItem(STORAGE_KEYS.quality);
    if (q && QUALITY_TIERS[q]) { quality = q; qualityAuto = false; }
    const lv = storage?.getItem(STORAGE_KEYS.libView);
    if (lv && LIBRARY_VIEW_MODES.some((x) => x.id === lv)) libView = lv;
  } catch {}
  return { direction, environment, quality, qualityAuto, detectedQuality: detected, libView };
}

export function saveVisualPref(key, value, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  const storageKey = STORAGE_KEYS[key];
  if (!storageKey || !storage) return;
  try {
    if (value === null || value === 'auto') storage.removeItem(storageKey);
    else storage.setItem(storageKey, String(value));
  } catch {}
}

/** Tamaño de la portada en el modo Portada: el pellizco con dos dedos lo cambia y se recuerda. */
export const WALL_ZOOM = Object.freeze({ min: 0.3, max: 3, def: 1 });
export function pinchWallZoom(startZoom, startDist, dist) {
  if (!(startDist > 0) || !(dist > 0) || !Number.isFinite(startZoom)) return startZoom;
  const z = Math.max(WALL_ZOOM.min, Math.min(WALL_ZOOM.max, startZoom * dist / startDist));
  // Cerca del tamaño original se queda justo en él, para poder volver sin pelear con el gesto.
  return Math.abs(z - 1) < 0.04 ? 1 : Math.round(z * 1000) / 1000;
}

/** Encuadre del modo Portada: zoom (z) y desplazamiento (x, y, fracción del tamaño de la pantalla). */
export const WALL_FRAME_DEFAULT = Object.freeze({ z: 1, x: 0, y: 0 });
const WALL_PAN = 0.75;
export function clampWallFrame(f) {
  const z = Number.isFinite(f?.z) ? Math.max(WALL_ZOOM.min, Math.min(WALL_ZOOM.max, f.z)) : 1;
  // Se puede mover más mientras más grande está, pero la portada nunca se va del todo de la pantalla.
  const lim = WALL_PAN * Math.max(1, z);
  const c = (v) => (Number.isFinite(v) ? Math.round(Math.max(-lim, Math.min(lim, v)) * 1000) / 1000 : 0);
  return { z, x: c(f?.x), y: c(f?.y) };
}
export const isDefaultWallFrame = (f) => !f || (f.z === 1 && Math.abs(f.x) < 0.01 && Math.abs(f.y) < 0.01);
/** Todas las canciones de un álbum comparten encuadre; una canción sin álbum tiene el suyo. */
export function wallFrameKey(t) {
  if (!t) return '';
  const n = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  return t.album ? `a:${n(t.album)}|${n(t.albumArtist || t.artist)}` : `t:${t.id}`;
}

/** Convierte '#rrggbb' a componentes RGB [0..255] seguros. */
export function hexToRgb(hex, fallback = [255, 94, 58]) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || '').trim());
  if (!m) return fallback;
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

export function rgbToHex([r, g, b]) {
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n || 0)));
  return '#' + [clamp(r), clamp(g), clamp(b)].map((v) => v.toString(16).padStart(2, '0')).join('');
}

/** Genera una tríada cromática determinista y expresiva a partir de los metadatos de una canción cuando no hay portada. */
export function metadataPalette(track) {
  const seedStr = `${track?.title || ''}|${track?.artist || ''}|${track?.album || ''}`;
  let h = 2166136261 >>> 0;
  for (const ch of seedStr) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const h1 = h % 360;
  const h2 = (h1 + 38 + ((h >> 8) % 55)) % 360;
  const h3 = (h1 + 195 + ((h >> 16) % 60)) % 360;
  const hslToHex = (hue, s, l) => {
    s /= 100; l /= 100;
    const k = (n) => (n + hue / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return rgbToHex([f(0) * 255, f(8) * 255, f(4) * 255]);
  };
  return [
    hslToHex(h1, 34, 58),
    hslToHex(h2, 26, 40),
    hslToHex(h3, 20, 24),
  ];
}

/**
 * Calcula la atmósfera cromática completa a partir de una pista y su paleta de portada real.
 * Asegura contraste legible para acentos y genera tokens CSS seguros.
 */
export function extractTrackAtmosphere(track, rawPalette = null) {
  const validHex = (c) => /^#[0-9a-f]{6}$/i.test(String(c || ''));
  const basePalette = Array.isArray(rawPalette) && rawPalette.length >= 3 && rawPalette.every(validHex)
    ? rawPalette.slice(0, 3)
    : (track ? metadataPalette(track) : [...DEFAULT_PALETTE]);

  const [rgb1, rgb2, rgb3] = basePalette.map((c) => hexToRgb(c));
  // Asegurar que el color de acento tenga suficiente luminancia para destacar sobre fondo oscuro
  const lum = (0.2126 * rgb1[0] + 0.7152 * rgb1[1] + 0.0722 * rgb1[2]) / 255;
  const boost = lum < 0.38 ? 0.42 : (lum < 0.52 ? 0.2 : 0);
  const accentRgb = rgb1.map((v) => Math.round(v + (255 - v) * boost));
  const accentHex = rgbToHex(accentRgb);

  const warmth = (rgb1[0] - rgb1[2]) / 255; // > 0 cálido, < 0 frío
  return Object.freeze({
    palette: Object.freeze(basePalette),
    c1: basePalette[0],
    c2: basePalette[1],
    c3: basePalette[2],
    accent: accentHex,
    rgb1: Object.freeze(rgb1),
    rgb2: Object.freeze(rgb2),
    rgb3: Object.freeze(rgb3),
    warmth: Number(warmth.toFixed(3)),
    source: Array.isArray(rawPalette) && rawPalette.every(validHex) ? 'cover-pixels' : (track ? 'track-signature' : 'default'),
  });
}

/** Mezcla dos atmósferas (k de 0 a 1) para pasar suavemente de los colores de una canción a la siguiente. */
export function blendAtmosphere(a, b, k) {
  if (!a || !b || k >= 1) return b;
  if (k <= 0) return a;
  const mix = (p, q) => p.map((v, i) => Math.round(v + (q[i] - v) * k));
  const rgb1 = mix(a.rgb1, b.rgb1), rgb2 = mix(a.rgb2, b.rgb2), rgb3 = mix(a.rgb3, b.rgb3);
  const palette = [rgb1, rgb2, rgb3].map(rgbToHex);
  return Object.freeze({
    ...b,
    palette: Object.freeze(palette),
    c1: palette[0], c2: palette[1], c3: palette[2],
    accent: rgbToHex(mix(hexToRgb(a.accent), hexToRgb(b.accent))),
    rgb1: Object.freeze(rgb1), rgb2: Object.freeze(rgb2), rgb3: Object.freeze(rgb3),
    warmth: Number(((a.warmth || 0) + ((b.warmth || 0) - (a.warmth || 0)) * k).toFixed(3)),
  });
}

/**
 * Extrae una señal acústica real a partir de los picos decodificados del archivo (WAVES / computePeaks)
 * en el instante actual de reproducción (progress 0..1).
 *
 * IMPORTANTE: Si `playing` es false o no hay picos reales, devuelve energía 0 y `source: 'idle'`.
 * Nunca inventa ni simula análisis de audio presentándolo como real.
 */
export function computeRealWaveformSignal(peaks, progress = 0, playing = false) {
  if (!playing || !Array.isArray(peaks) || peaks.length < 4) {
    return Object.freeze({
      active: false,
      source: Array.isArray(peaks) && peaks.length >= 4 ? 'waveform-paused' : 'no-signal',
      energy: 0,
      bass: 0,
      mid: 0,
      high: 0,
      transient: 0,
    });
  }
  const p = Math.max(0, Math.min(0.9999, Number.isFinite(progress) ? progress : 0));
  const n = peaks.length;
  const pos = p * (n - 1);
  const idx = Math.floor(pos);
  const frac = pos - idx;
  const at = (i) => {
    const clamped = Math.max(0, Math.min(n - 1, i));
    const v = Number(peaks[clamped]);
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
  };

  // Valor interpolado instantáneo
  const cur = at(idx) * (1 - frac) + at(idx + 1) * frac;
  // Ventana ancha (energía grave / cuerpo sostenido)
  const body = (at(idx - 2) + at(idx - 1) + cur + at(idx + 1) + at(idx + 2)) / 5;
  // Derivada primera y segunda local (articulación media y micro-transitorios agudos)
  const prev = at(idx - 1);
  const next = at(idx + 1);
  const slope = Math.abs(next - prev);
  const curvature = Math.abs(next - 2 * cur + prev);
  const attack = Math.max(0, cur - prev);

  const bass = Math.min(1, body * 0.95 + Math.max(0, cur - 0.5) * 0.35);
  const mid = Math.min(1, cur * 0.7 + slope * 0.85);
  const high = Math.min(1, curvature * 1.45 + slope * 0.5);
  const transient = Math.min(1, attack * 2.2);
  const energy = Math.min(1, cur);

  return Object.freeze({
    active: true,
    source: 'real-waveform',
    energy: Number(energy.toFixed(4)),
    bass: Number(bass.toFixed(4)),
    mid: Number(mid.toFixed(4)),
    high: Number(high.toFixed(4)),
    transient: Number(transient.toFixed(4)),
  });
}

/**
 * Construye una constelación interactiva de Discovery a partir de:
 * 1) Relaciones reales verificadas en la biblioteca del usuario (artistas, géneros, álbumes, afinidad de escucha).
 * 2) Recomendaciones reales devueltas por el motor NVIDIA Discovery (DS.recs), conectadas por su sección o artista semilla.
 * Nunca inventa conexiones musicales ficticias.
 */
export function buildDiscoveryConstellation({ tracks = [], recommendations = [], width = 760, height = 420, current = null, filterGenre = '' } = {}) {
  const nodes = [];
  const edges = [];
  const cx = width / 2;
  const cy = height / 2;

  // Agrupar pistas reales por artista y género
  const artistMap = new Map();
  const genreMap = new Map();
  const labels = new Map();
  const artistOf = (t) => String(t.albumArtist || t.artist || '').trim() || 'Artista desconocido';
  const currentArtist = current && artistOf(current);
  const currentGenres = new Set(genreNames(current?.genre).map(genreKey));

  for (const t of tracks) {
    if (!t || typeof t !== 'object') continue;
    const artist = artistOf(t);
    if (!artistMap.has(artist)) {
      artistMap.set(artist, { artist, tracks: [], plays: 0, favs: 0, genres: new Set(), sampleTrack: t });
    }
    const entry = artistMap.get(artist);
    entry.tracks.push(t);
    entry.plays += Number(t.plays || 0);
    if (t.fav) entry.favs++;
    for (const name of genreNames(t.genre)) {
      const key = genreKey(name);
      if (filterGenre && key !== genreKey(filterGenre)) continue;
      if (!labels.has(key)) labels.set(key, filterGenre || name);
      const genre = labels.get(key);
      entry.genres.add(genre);
      if (!genreMap.has(genre)) genreMap.set(genre, new Set());
      genreMap.get(genre).add(artist);
    }
  }

  // Seleccionar los dos anillos juntos. Antes podían quedar seis géneros sin
  // ninguna arista si sus artistas no entraban en los catorce más escuchados.
  const score = (a) => a.plays * 2 + a.favs * 3 + a.tracks.length;
  const ranked = [...artistMap.values()].sort((a, b) => score(b) - score(a));
  const priority = (name) => Number(currentGenres.has(genreKey(name)));
  const genres = [...genreMap.entries()]
    .sort((a, b) => priority(b[0]) - priority(a[0]) || b[1].size - a[1].size).slice(0, 6);
  const selected = new Set();
  if (artistMap.has(currentArtist)) selected.add(artistMap.get(currentArtist));
  for (const [, members] of genres) selected.add(ranked.find((a) => members.has(a.artist)));
  for (const a of ranked) {
    if (selected.size >= 14) break;
    selected.add(a);
  }
  const topArtists = ranked.filter((a) => selected.has(a));
  const genreNodeIds = new Map();
  genres.forEach(([genre, artistSet], i) => {
    const angle = (i / Math.max(1, genres.length)) * Math.PI * 2 - Math.PI / 2;
    const r = Math.min(width, height) * 0.19;
    const id = `genre:${genre}`;
    genreNodeIds.set(genre, id);
    nodes.push({
      id,
      kind: 'genre',
      label: genre,
      sub: `${artistSet.size} ${artistSet.size === 1 ? 'artista' : 'artistas'}`,
      x: Math.round(cx + Math.cos(angle) * r),
      y: Math.round(cy + Math.sin(angle) * r),
      radius: 17,
      verifiedOrigin: 'library_genre',
    });
  });

  // 2. Nodos de Artistas reales de la biblioteca (anillo medio)
  const artistNodeIds = new Map();

  topArtists.forEach((a, i) => {
    const angle = (i / Math.max(1, topArtists.length)) * Math.PI * 2 - Math.PI / 3;
    const r = Math.min(width, height) * (genres.length ? 0.34 : 0.27);
    const id = `artist:${a.artist}`;
    artistNodeIds.set(a.artist.toLowerCase(), id);
    nodes.push({
      id,
      kind: 'library_artist',
      label: a.artist,
      sub: `${a.tracks.length} ${a.tracks.length === 1 ? 'pista' : 'pistas'}${a.plays ? ` · ${a.plays} esc.` : ''}`,
      artistKey: a.artist,
      trackId: a.sampleTrack?.id || null,
      x: Math.round(cx + Math.cos(angle) * r),
      y: Math.round(cy + Math.sin(angle) * r),
      radius: Math.min(22, 12 + Math.round(Math.log2(a.tracks.length + a.plays + 1) * 2.5)),
      verifiedOrigin: 'library_catalog',
    });

    // Conectar artista con sus géneros reales declarados en los metadatos del archivo
    for (const g of a.genres) {
      const gid = genreNodeIds.get(g);
      if (gid) {
        edges.push({
          from: gid,
          to: id,
          relation: 'genre_membership',
          label: `Género en biblioteca: ${g}`,
        });
      }
    }
  });

  // Si no hay géneros pero hay múltiples artistas en la misma carpeta/álbum compartido, conectar solo relaciones reales de álbum/carpeta
  if (!genres.length && topArtists.length > 1) {
    for (let i = 0; i < topArtists.length; i++) {
      for (let j = i + 1; j < topArtists.length; j++) {
        const a1 = topArtists[i], a2 = topArtists[j];
        const sharedAlbum = a1.tracks.some((t1) => t1.album && a2.tracks.some((t2) => t2.album === t1.album));
        if (sharedAlbum) {
          edges.push({
            from: `artist:${a1.artist}`,
            to: `artist:${a2.artist}`,
            relation: 'shared_album',
            label: 'Mismo álbum en biblioteca',
          });
        }
      }
    }
  }

  // 3. Nodos de Recomendaciones reales de Discovery (anillo exterior)
  const validRecs = (recommendations || []).filter((r) => r && (r.title || r.artist)).slice(0, 12);
  validRecs.forEach((r, i) => {
    const angle = (i / Math.max(1, validRecs.length)) * Math.PI * 2 + 0.22;
    const radDist = Math.min(width, height) * 0.43;
    const id = `rec:${r.key || i}`;
    const label = r.kind === 'artist' ? r.artist : `${r.title}`;
    nodes.push({
      id,
      kind: 'recommendation',
      label,
      sub: `${r.artist || ''} · ${r.section || 'Recomendación'}`,
      reason: r.reason || '',
      recKey: r.key || '',
      mbid: r.mbid || '',
      recKind: r.kind || 'recording',
      artistName: r.artist || '',
      x: Math.round(cx + Math.cos(angle) * radDist),
      y: Math.round(cy + Math.sin(angle) * radDist),
      radius: 14,
      verifiedOrigin: 'discovery_engine',
    });

    // Conectar con un artista de la biblioteca SOLO si el motivo real o el nombre del artista coincide
    const reasonLower = String(r.reason || '').toLowerCase();
    const artistLower = String(r.artist || '').toLowerCase();
    for (const [libArtistLower, libNodeId] of artistNodeIds.entries()) {
      if (libArtistLower && (artistLower === libArtistLower || reasonLower.includes(libArtistLower))) {
        edges.push({
          from: libNodeId,
          to: id,
          relation: 'recommendation_seed',
          label: r.section || 'Afinidad Discovery',
        });
        break;
      }
    }
  });

  return Object.freeze({
    width,
    height,
    nodes: Object.freeze(nodes),
    edges: Object.freeze(edges),
    currentLinks: current ? [`artist:${currentArtist}`, ...genres.filter(([name]) => priority(name)).map(([name]) => genreNodeIds.get(name))] : null,
    stats: Object.freeze({
      libraryArtists: artistMap.size,
      libraryGenres: genreMap.size,
      visibleArtists: topArtists.length,
      visibleGenres: genres.length,
      recommendations: validRecs.length,
      verifiedConnections: edges.length,
    }),
  });
}

// ---------------- Escenario: WebGL (stage-shader.js) + motores 2D (stage-2d.js) ----------------

function initShaderProgram(gl) {
  const compile = (type, src) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      if (typeof console !== 'undefined') console.warn('[stage] shader:', gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  };
  const vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
  const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  return prog;
}

const MAX_TAP_AGE = 3.6;

/**
 * Motor visual multicapa para los 8 ambientes del reproductor.
 * - Ambientes 'gl': un shader por material que refracta/refleja/fragmenta la portada (textura).
 * - Ambientes '2d': humo euleriano, campo vectorial y malla litográfica con física propia.
 * - La portada es el origen: su centro (setOrigin) emite las ondas/cargas/órbitas y su textura
 *   (setCoverField) es la materia del fondo.
 * - Se pausa (0 rAF) si no es visible, el reproductor está cerrado o la calidad es Minimalista.
 *   Con movimiento reducido pinta un único fotograma estático (sin bucle).
 */
export function createStageVisualizer({
  canvas,
  canvas2d = null,
  getSignal = () => ({ active: false, energy: 0, bass: 0, mid: 0, high: 0, transient: 0 }),
  getPeaks = () => [],
  getProgress = () => 0,
  onFrame = null,
} = {}) {
  let envId = DEFAULT_ENVIRONMENT;
  let qualityId = 'dynamic';
  let atmosphere = extractTrackAtmosphere(null);
  let field = null;          // campo de portada (cover-field.js)
  let fieldDirty = true;     // textura pendiente de subir a la GPU
  let origin = [0.5, 0.36];  // centro de la portada en el lienzo (0..1, y hacia abajo)
  let open = false;
  let visible = typeof document !== 'undefined' ? !document.hidden : true;
  let reducedMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  let rafId = 0;
  let lastFrameMs = -1e9;
  let phase = 0;
  let sBass = 0, sMid = 0, sHigh = 0, sTrans = 0;
  const followBeat = createBeatFollower(), followHits = createHitFollower();
  let tapSide = 1;
  const taps = [];      // toques del usuario
  const beatTaps = [];  // toques virtuales que lanza el bombo desde la portada
  let tapEnergy = 0;
  let pendingBeat = 0;
  const stats = { frames: 0, beats: 0, taps: 0, workMs: 0, maxWorkMs: 0, renderer: 'none' };
  const engine2d = createStage2D({ quality: () => qualityId });
  const tapBuf = new Float32Array(16);

  let glState = null;
  const motionQuery = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : null;
  const onMotion = () => { reducedMotion = !!motionQuery?.matches; sync(); };
  if (motionQuery?.addEventListener) motionQuery.addEventListener('change', onMotion);
  else motionQuery?.addListener?.(onMotion);

  const mode = () => ENV_BY_ID[envId] || PLAYER_ENVIRONMENTS[0];

  // iOS puede quitar el contexto WebGL con la app en segundo plano. Mientras falta pinta el motor 2D;
  // al volver se crean de nuevo el programa y la textura. Sin esto el fondo quedaba negro hasta reabrir.
  let contextWatched = false;
  function watchContext(target) {
    if (contextWatched || !target.addEventListener) return;
    contextWatched = true;
    target.addEventListener('webglcontextlost', (e) => { e.preventDefault(); glState = false; });
    target.addEventListener('webglcontextrestored', () => { glState = null; if (canRun()) drawFrame(now(), true); else still(); });
  }

  function ensureWebGL(targetCanvas) {
    if (glState !== null || !targetCanvas?.getContext) return glState;
    try {
      const gl = targetCanvas.getContext('webgl', { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: false });
      if (!gl) { glState = false; return false; }
      watchContext(targetCanvas);
      const prog = initShaderProgram(gl);
      if (!prog) { glState = false; return false; }
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
      const aPos = gl.getAttribLocation(prog, 'a_pos');
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([60, 40, 80, 255]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      const U = (n) => gl.getUniformLocation(prog, n);
      glState = {
        gl, prog, tex,
        uTime: U('u_time'), uRes: U('u_res'), uC1: U('u_c1'), uC2: U('u_c2'), uC3: U('u_c3'),
        uAudio: U('u_audio'), uMode: U('u_mode'), uTaps: U('u_taps[0]') || U('u_taps'), uOrigin: U('u_origin'),
        uCstats: U('u_cstats'), uLight: U('u_light'), uDecay: U('u_decay'), uCover: U('u_cover'),
      };
      fieldDirty = true;
      return glState;
    } catch {
      glState = false;
      return false;
    }
  }

  function uploadCover(st) {
    if (!fieldDirty || !field?.surface) return;
    const { gl, tex } = st;
    try {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, field.surface);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    } catch {}
    fieldDirty = false;
  }

  function frameState(dt) {
    return {
      env: envId, atm: atmosphere, field, origin, quality: qualityId,
      bass: sBass, mid: sMid, high: sHigh, trans: sTrans, beat: pendingBeat, phase,
      peaks: getPeaks() || [], progress: getProgress() || 0, taps, dt,
    };
  }

  function drawFrame(nowMs, force = false) {
    if (!canvas && !canvas2d) return;
    const tier = QUALITY_TIERS[qualityId] || QUALITY_TIERS.dynamic;
    const minInterval = tier.maxFps > 0 ? (1000 / tier.maxFps) : Infinity;
    if (!force && nowMs - lastFrameMs < minInterval - 1) return;
    const dt = lastFrameMs < 0 ? 0.016 : Math.max(0, Math.min(0.06, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;

    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const sig = getSignal() || { active: false, bass: 0, mid: 0, high: 0, transient: 0 };
    // Suavizado independiente de los FPS (calibrado a 30 fps).
    const k = (a) => 1 - Math.pow(1 - a, dt * 30);
    const ease = (cur, next, up, down) => cur + (next - cur) * k(next > cur ? up : down);
    // Con cada sonido por separado los golpes bajan más rápido: entre uno y otro se ve el aire.
    const fall = sig.hits ? 0.24 : 0.1;
    sBass = ease(sBass, sig.bass || 0, sig.hits ? 0.8 : 0.5, fall);
    sMid = ease(sMid, sig.mid || 0, 0.4, 0.1);
    sHigh = ease(sHigh, sig.high || 0, 0.6, 0.15);
    const beat = followBeat(sig);
    if (beat) {
      stats.beats++;
      const bt = mode().beatTap || 0;
      if (bt > 0) {
        beatTaps.push({ x: origin[0], y: origin[1], age: 0, s: bt * Math.min(1, 0.5 + beat) });
        if (beatTaps.length > 3) beatTaps.shift();
      }
    }
    const { snare } = followHits(sig);
    if (snare > 0.2 && mode().beatTap) {
      tapSide = -tapSide;
      beatTaps.push({ x: Math.min(0.95, Math.max(0.05, origin[0] + tapSide * 0.24)), y: origin[1], age: 0, s: mode().beatTap * 0.4 * snare });
      if (beatTaps.length > 3) beatTaps.shift();
    }
    pendingBeat = beat;
    tapEnergy *= Math.exp(-dt / 0.45);
    for (const t of taps) t.age += dt;
    for (const t of beatTaps) t.age += dt;
    while (taps.length && taps[0].age > MAX_TAP_AGE) taps.shift();
    while (beatTaps.length && beatTaps[0].age > MAX_TAP_AGE) beatTaps.shift();
    const target = Math.max(sig.transient || 0, beat, tapEnergy);
    sTrans = target > sTrans ? target : sTrans + (target - sTrans) * k(0.18);
    phase += dt * (sig.active ? (0.7 + sBass * 1.3 + sMid * 0.6) : 0.18) + beat * 0.06 + tapEnergy * dt * 0.8;
    if (typeof onFrame === 'function') onFrame(sBass, sMid, sHigh, sTrans);

    const m = mode();
    if (m.render === 'none') {
      // Portada a pantalla completa: no hay escenario que pintar (el pulso ya llegó por onFrame).
      if (canvas?.style) canvas.style.opacity = '0';
      if (canvas2d?.style) canvas2d.style.opacity = '0';
      stats.renderer = 'none'; pendingBeat = 0; account(t0);
      return;
    }
    const w = canvas?.width || canvas2d?.width || 320;
    const h = canvas?.height || canvas2d?.height || 320;
    const wantShader = tier.useWebGL && m.render === 'gl' && !!canvas && (canvas2d ? true : canvas.dataset?.ctxMode !== '2d');

    if (wantShader) {
      const st = ensureWebGL(canvas);
      if (st) {
        if (canvas.style) canvas.style.opacity = '1';
        if (canvas2d?.style) canvas2d.style.opacity = '0';
        uploadCover(st);
        const { gl, prog } = st;
        gl.viewport(0, 0, w, h);
        gl.useProgram(prog);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, st.tex);
        gl.uniform1i(st.uCover, 0);
        gl.uniform1f(st.uTime, phase);
        gl.uniform2f(st.uRes, w, h);
        gl.uniform3f(st.uC1, atmosphere.rgb1[0] / 255, atmosphere.rgb1[1] / 255, atmosphere.rgb1[2] / 255);
        gl.uniform3f(st.uC2, atmosphere.rgb2[0] / 255, atmosphere.rgb2[1] / 255, atmosphere.rgb2[2] / 255);
        gl.uniform3f(st.uC3, atmosphere.rgb3[0] / 255, atmosphere.rgb3[1] / 255, atmosphere.rgb3[2] / 255);
        gl.uniform4f(st.uAudio, sBass, sMid, sHigh, sTrans);
        gl.uniform1i(st.uMode, m.shader);
        gl.uniform2f(st.uOrigin, origin[0], origin[1]);
        const cs = field?.stats || neutralStats();
        gl.uniform4f(st.uCstats, cs.lum, cs.contrast, cs.saturation, cs.edge);
        // Luz desde donde la portada concentra su peso visual.
        const lx = (cs.centroid[0] - 0.5) * 2 - 0.35, ly = -((cs.centroid[1] - 0.5) * 2) + 0.55;
        const ln = Math.hypot(lx, ly) || 1;
        gl.uniform2f(st.uLight, lx / ln, ly / ln);
        gl.uniform1f(st.uDecay, m.decay || 2);
        // Toques del usuario primero (más recientes), el resto de huecos para los golpes.
        tapBuf.fill(0);
        const pick = [...taps.slice(-4).reverse(), ...beatTaps.slice().reverse()].slice(0, 4);
        pick.forEach((t, i) => { tapBuf[i * 4] = t.x; tapBuf[i * 4 + 1] = t.y; tapBuf[i * 4 + 2] = t.age; tapBuf[i * 4 + 3] = t.s; });
        gl.uniform4fv(st.uTaps, tapBuf);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        stats.renderer = 'gl';
        pendingBeat = 0;
        account(t0);
        return;
      }
    }

    if (canvas2d && canvas?.style) {
      canvas.style.opacity = '0';
      if (canvas2d.style) canvas2d.style.opacity = '1';
    }
    const target2d = canvas2d || canvas;
    const ctx2d = target2d?.getContext?.('2d');
    if (ctx2d) {
      if (!canvas2d && target2d?.dataset) target2d.dataset.ctxMode = '2d';
      engine2d.render(ctx2d, target2d.width || w, target2d.height || h, dt, frameState(dt));
      stats.renderer = '2d';
    }
    pendingBeat = 0;
    account(t0);
  }

  function account(t0) {
    if (typeof performance === 'undefined') return;
    const ms = performance.now() - t0;
    stats.frames++; stats.workMs += ms; if (ms > stats.maxWorkMs) stats.maxWorkMs = ms;
  }

  function canRun() {
    const tier = QUALITY_TIERS[qualityId] || QUALITY_TIERS.dynamic;
    return !(reducedMotion || !visible || !open || tier.maxFps <= 0);
  }
  // Movimiento reducido o calidad Minimalista: un único fotograma fijo (el ambiente se ve, pero no se
  // mueve ni deja bucle). En Minimalista sale del motor 2D, sin compilar shaders.
  function still() {
    const tier = QUALITY_TIERS[qualityId] || QUALITY_TIERS.dynamic;
    if ((reducedMotion || tier.maxFps <= 0) && open && visible) drawFrame(typeof performance !== 'undefined' ? performance.now() : Date.now(), true);
  }

  function loop(nowMs) {
    rafId = 0;
    if (!canRun()) return;
    drawFrame(nowMs);
    if (typeof requestAnimationFrame === 'function') rafId = requestAnimationFrame(loop);
  }

  function sync() {
    if (!canRun()) {
      if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
      rafId = 0;
      still();
      return;
    }
    if (!rafId && typeof requestAnimationFrame === 'function') rafId = requestAnimationFrame(loop);
  }
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  return {
    get running() { return rafId !== 0; },
    get environment() { return envId; },
    get quality() { return qualityId; },
    get atmosphere() { return atmosphere; },
    get origin() { return [...origin]; },
    get coverStats() { return field?.stats || null; },
    setEnvironment(id) {
      if (!ENV_BY_ID[id]) return;
      if (id !== envId) { engine2d.reset(); taps.length = 0; beatTaps.length = 0; }
      envId = id;
      lastFrameMs = -1e9;
      if (canRun()) drawFrame(now()); else still();
    },
    setQuality(id) {
      if (QUALITY_TIERS[id]) { qualityId = id; sync(); }
    },
    setAtmosphere(nextAtm) {
      if (nextAtm && nextAtm.c1) {
        atmosphere = nextAtm;
        if (canRun()) drawFrame(now()); else still();
      }
    },
    /** Campo de portada (cover-field.js): textura para los shaders y rejilla para los motores 2D. */
    setCoverField(next) {
      field = next || null;
      fieldDirty = true;
      if (canRun()) drawFrame(now(), true); else still();
    },
    /**
     * Centro de la portada sobre el lienzo, normalizado 0..1 (y hacia abajo). Si salta (giro, pantalla
     * completa), lo dibujado alrededor del centro anterior sobra: se borran toques, golpes y rastros.
     */
    setOrigin(x, y) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const next = [Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y))];
      const jump = Math.hypot(next[0] - origin[0], next[1] - origin[1]);
      origin = next;
      if (jump < 0.012) return;
      taps.length = 0; beatTaps.length = 0; engine2d.reset();
      if (canRun()) drawFrame(now(), true); else still();
    },
    setOpen(isOpen) { open = !!isOpen; sync(); },
    setVisible(isVisible) { visible = !!isVisible; sync(); },
    setReducedMotion(isReduced) { reducedMotion = !!isReduced; sync(); },
    renderOnce() { drawFrame(now(), true); },
    /**
     * Toque en pantalla. x,y normalizados 0..1 sobre el escenario; strength 0..1.
     * Cada material le da su física (ondas, fractura, carga, órbita, abolladura, tinta, pulso, malla).
     */
    impulse(x, y, strength = 1) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
      const s = Math.max(0, Math.min(1, Number.isFinite(strength) ? strength : 0));
      if (!s) return false;
      const cx = Math.max(0, Math.min(1, x)), cy = Math.max(0, Math.min(1, y));
      taps.push({ x: cx, y: cy, age: 0, s });
      if (taps.length > 4) taps.shift();
      tapEnergy = Math.max(tapEnergy, 0.75 * s);
      stats.taps++;
      engine2d.impulse(envId, cx, cy, s, frameState(0));
      sync();
      if (!canRun()) still();
      return true;
    },
    stats() { const n = stats.frames || 1; return { frames: stats.frames, beats: stats.beats, taps: stats.taps, renderer: stats.renderer, avgWorkMs: +(stats.workMs / n).toFixed(3), maxWorkMs: +stats.maxWorkMs.toFixed(3) }; },
    resetStats() { stats.frames = stats.beats = stats.taps = 0; stats.workMs = stats.maxWorkMs = 0; },
    stop() { open = false; sync(); },
  };
}
