// ISyMusic — Radical Visual Identity Engine (COMPOSE · Gemini 4 Argon)
//
// Principios de integridad:
// - 100 % desacoplado de la ruta de audio (<audio> y dsp-route.js). Jamás crea AudioContext en tiempo real
//   ni llama a createMediaElementSource, preservando la reproducción en segundo plano en iOS/Safari.
// - Usa únicamente señales reales:
//   1) Paleta cromática real extraída de la portada (paletteFromImage / paletteFromPixels) o firma armónica determinista de los metadatos.
//   2) Pulso real del archivo local (pulse.js: bandas, golpes y tempo precalculados con OfflineAudioContext),
//      leído en cada frame con audio.currentTime. Sin pulso aún, la onda gruesa de WAVES (72 puntos).
//   3) Toques en pantalla (impulse): ondas y golpes en el punto tocado; no se presentan como audio.
//   4) Si el audio está en pausa o es un proveedor sin stream local accesible, reporta signalSource = 'idle' | 'chromatic' (nunca simula FFT falso).
// - Se detiene por completo (0 rAF pendientes) cuando el documento está oculto, el reproductor está cerrado (salvo aura mínima),
//   el modo de calidad es 'minimal' o el usuario activa prefers-reduced-motion.

import { DEFAULT_PALETTE } from './orb-fluid.js';
import { createSmokeSimulation } from './smoke-sim.js';
import { createBeatFollower } from './pulse.js';

export const VISUAL_DIRECTIONS = Object.freeze({
  kinetica: Object.freeze({
    id: 'kinetica',
    name: 'Atelier Cinético',
    tagline: 'Instrumento acústico de titanio cálido, luz incandescente y escultura sonora táctil',
    bg: '#09080d',
    bg2: '#13111a',
    bg3: '#1d1a27',
    line: 'rgba(244, 239, 230, 0.11)',
    tx: '#f5f0e8',
    tx2: '#aba4b5',
    tx3: '#6e677a',
    accent: '#ff5e3a',
    accent2: '#f5b841',
  }),
  editorial: Object.freeze({
    id: 'editorial',
    name: 'Archivo Editorial',
    tagline: 'Catálogo suizo de alta tipografía, litografía de ondas y composición asimétrica de galería',
    bg: '#11100e',
    bg2: '#1a1815',
    bg3: '#25221d',
    line: 'rgba(242, 234, 219, 0.14)',
    tx: '#f4efe4',
    tx2: '#b8b0a0',
    tx3: '#7d7567',
    accent: '#e84a27',
    accent2: '#d9c398',
  }),
  cosmos: Object.freeze({
    id: 'cosmos',
    name: 'Observatorio Lumínico',
    tagline: 'Cristal dicroico profundo, refracción espectral y cartografía orbital',
    bg: '#05070e',
    bg2: '#0c1020',
    bg3: '#151c33',
    line: 'rgba(180, 210, 255, 0.12)',
    tx: '#eef4ff',
    tx2: '#94a7c8',
    tx3: '#5a6d8e',
    accent: '#ff7a45',
    accent2: '#4de1ff',
  }),
});

export const PLAYER_ENVIRONMENTS = Object.freeze([
  Object.freeze({
    id: 'liquid_crystal',
    name: 'Cristal líquido',
    short: 'Cristal',
    description: 'Cáusticas nemáticas y refracción cromática moduladas por la energía real de la onda.',
  }),
  Object.freeze({
    id: 'obsidian',
    name: 'Obsidiana',
    short: 'Obsidiana',
    description: 'Monolito de vidrio volcánico con facetas especulares y fisuras incandescentes en graves.',
  }),
  Object.freeze({
    id: 'plasma',
    name: 'Plasma',
    short: 'Plasma',
    description: 'Campo ionizado de metaballs y franjas de interferencia armónica.',
  }),
  Object.freeze({
    id: 'procedural_smoke',
    name: 'Humo procedural',
    short: 'Humo',
    description: 'Fluido euleriano 2D con advección turbulenta impulsada por transitorios reales.',
  }),
  Object.freeze({
    id: 'deep_space',
    name: 'Espacio profundo',
    short: 'Espacio',
    description: 'Campo estelar con paralaje 3D, lente gravitacional y polvo orbital reactivo.',
  }),
  Object.freeze({
    id: 'chrome',
    name: 'Cromo',
    short: 'Cromo',
    description: 'Superficie de mercurio líquido con reflejos anisotrópicos y ondas acústicas.',
  }),
  Object.freeze({
    id: 'sound_spectrum',
    name: 'Espectro sonoro',
    short: 'Espectro',
    description: 'Arquitectura armónica polar y contorno de fase construido con la onda real de la pista.',
  }),
  Object.freeze({
    id: 'editorial_minimal',
    name: 'Minimalismo editorial',
    short: 'Editorial',
    description: 'Lámina de exhibición tipográfica con litografía de onda de alta precisión.',
  }),
]);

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
    description: 'Animaciones fluidas a 30 FPS y físicas moderadas adaptadas a batería.',
    maxFps: 30,
    useWebGL: false,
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
  Object.freeze({ id: 'compact', name: 'Compacto', description: 'Alta densidad con ondas interactivas y carril A–Z para miles de pistas' }),
  Object.freeze({ id: 'vinyl', name: 'Vinilos', description: 'Fundas físicas asimétricas con disco expuesto y numeración de archivo' }),
  Object.freeze({ id: 'mosaic', name: 'Mosaico', description: 'Galería cromática donde las portadas y la frecuencia de escucha son protagonistas' }),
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
  let environment = 'liquid_crystal';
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
    hslToHex(h1, 78, 60),
    hslToHex(h2, 72, 46),
    hslToHex(h3, 64, 34),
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
export function buildDiscoveryConstellation({ tracks = [], recommendations = [], width = 760, height = 420 } = {}) {
  const nodes = [];
  const edges = [];
  const cx = width / 2;
  const cy = height / 2;

  // Agrupar pistas reales por artista y género
  const artistMap = new Map();
  const genreMap = new Map();

  for (const t of tracks) {
    if (!t || typeof t !== 'object') continue;
    const artist = String(t.albumArtist || t.artist || '').trim() || 'Artista local';
    const genre = String(t.genre || '').trim();
    if (!artistMap.has(artist)) {
      artistMap.set(artist, { artist, tracks: [], plays: 0, favs: 0, genres: new Set(), sampleTrack: t });
    }
    const entry = artistMap.get(artist);
    entry.tracks.push(t);
    entry.plays += Number(t.plays || 0);
    if (t.fav) entry.favs++;
    if (genre) {
      entry.genres.add(genre);
      if (!genreMap.has(genre)) genreMap.set(genre, new Set());
      genreMap.get(genre).add(artist);
    }
  }

  // 1. Nodos de Género reales (anillo interior)
  const genres = [...genreMap.entries()].sort((a, b) => b[1].size - a[1].size).slice(0, 6);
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
  const topArtists = [...artistMap.values()]
    .sort((a, b) => (b.plays * 2 + b.favs * 3 + b.tracks.length) - (a.plays * 2 + a.favs * 3 + a.tracks.length))
    .slice(0, 14);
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
    stats: Object.freeze({
      libraryArtists: topArtists.length,
      libraryGenres: genres.length,
      recommendations: validRecs.length,
      verifiedConnections: edges.length,
    }),
  });
}

// ---------------- WebGL Shader & Canvas 2D Stage Visualizer ----------------

const VERTEX_SHADER_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `
precision mediump float;
varying vec2 v_uv;
uniform float u_time;
uniform vec2 u_res;
uniform vec3 u_c1;
uniform vec3 u_c2;
uniform vec3 u_c3;
uniform vec4 u_audio; // x=bass, y=mid, z=high, w=transient
uniform int u_mode;   // 0=liquid_crystal, 1=obsidian, 2=plasma, 4=deep_space, 5=chrome
uniform vec4 u_tap;   // xy=toque (0..1, y hacia abajo), z=edad en s, w=fuerza

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  vec2 uv = v_uv;
  vec2 p = (uv - 0.5) * 2.0;
  p.x *= u_res.x / max(1.0, u_res.y);
  float r = length(p);
  float a = atan(p.y, p.x);
  float bass = u_audio.x;
  float mid = u_audio.y;
  float high = u_audio.z;
  float pulse = u_audio.w;
  float t = u_time;

  // Toque: la onda de choque deforma el patrón (se nota más que un simple brillo).
  float tapRing = 0.0, tapCore = 0.0;
  if (u_tap.w > 0.001) {
    vec2 tp = (vec2(u_tap.x, 1.0 - u_tap.y) - 0.5) * 2.0;
    tp.x *= u_res.x / max(1.0, u_res.y);
    vec2 dv = p - tp;
    float d = length(dv), front = u_tap.z * 1.35, fade = exp(-u_tap.z * 2.4) * u_tap.w;
    tapRing = smoothstep(0.12, 0.0, abs(d - front)) * fade;
    tapCore = exp(-d * d * 9.0) * exp(-u_tap.z * 5.0) * u_tap.w;
    p += (dv / max(d, 0.001)) * tapRing * 0.12;
    r = length(p);
    a = atan(p.y, p.x);
  }

  vec3 col = mix(u_c3 * 0.25, u_c2 * 0.45, uv.y);

  if (u_mode == 0) {
    // Cristal líquido: cáusticas nemáticas birrefringentes
    vec2 q = p * (2.1 - bass * 0.45);
    q += vec2(sin(t * 0.7 + q.y * 2.4), cos(t * 0.6 + q.x * 2.4)) * (0.35 + mid * 0.4);
    float f = sin(q.x * 3.5 + t) * cos(q.y * 3.5 - t * 0.8) + noise(q * 2.5 + t * 0.3);
    float band = smoothstep(-0.4, 0.6, sin(f * 3.14159 + bass * 2.2));
    col = mix(u_c3 * 0.28, u_c2, band);
    col = mix(col, u_c1, pow(max(0.0, sin(f * 4.5 + high * 3.0)), 2.2) * (0.65 + pulse * 0.35));
    col += u_c1 * smoothstep(0.55, 0.0, abs(r - 0.52 - bass * 0.12)) * 0.28;
  } else if (u_mode == 1) {
    // Obsidiana: vidrio volcánico facetado con fisuras incandescentes
    vec2 cell = floor(p * 4.5);
    vec2 f = fract(p * 4.5) - 0.5;
    float facet = abs(f.x) + abs(f.y) + noise(p * 3.0 + t * 0.15) * 0.35;
    float crack = smoothstep(0.14 + bass * 0.08, 0.0, abs(sin(facet * 6.0 - t * 0.6)));
    vec3 baseGlass = vec3(0.04, 0.04, 0.06) + u_c3 * 0.14 * (1.0 - r * 0.5);
    float spec = pow(max(0.0, cos(a * 3.0 + t * 0.4 + noise(cell) * 3.14)), 6.0) * 0.35;
    col = baseGlass + spec * u_c2 + crack * mix(u_c1, vec3(1.0, 0.45, 0.18), 0.5) * (0.55 + bass * 0.65);
  } else if (u_mode == 2) {
    // Plasma: campo de metaballs e interferencia armónica
    vec2 cA = vec2(sin(t * 0.9) * 0.45, cos(t * 0.7) * 0.45);
    vec2 cB = vec2(cos(t * 0.65) * 0.5, sin(t * 1.1) * 0.4);
    vec2 cC = vec2(sin(t * 0.5 + 2.0) * 0.35, cos(t * 0.85 + 1.0) * 0.5);
    float m = (0.18 + bass * 0.08) / (length(p - cA) + 0.08)
            + (0.16 + mid * 0.07) / (length(p - cB) + 0.08)
            + (0.15 + high * 0.07) / (length(p - cC) + 0.08);
    col = mix(u_c3 * 0.2, u_c2, smoothstep(0.7, 1.4, m));
    col = mix(col, u_c1, smoothstep(1.35, 2.2, m));
    col += vec3(0.98, 0.94, 0.9) * smoothstep(2.1, 2.9, m) * (0.4 + pulse * 0.4);
  } else if (u_mode == 4) {
    // Espacio profundo: horizonte gravitacional y nebulosa espectral
    float neb = noise(p * 2.2 + vec2(t * 0.08, -t * 0.06)) * noise(p * 4.5 - t * 0.05);
    float ringR = 0.48 + bass * 0.1;
    float lens = 0.035 / (abs(r - ringR) + 0.018);
    float stars = pow(hash(floor((p + vec2(t * 0.015, 0.0)) * 90.0)), 26.0) * (0.6 + high * 0.8);
    col = u_c3 * 0.16 + neb * u_c2 * 0.75 + lens * u_c1 * (0.35 + mid * 0.45) + vec3(stars);
  } else {
    // Cromo: mercurio líquido anisotrópico
    float wave = sin(r * 10.0 - t * 2.2 + bass * 4.0) * 0.5 + 0.5;
    float aniso = sin(a * 4.0 + r * 6.0 - t * 0.9 + mid * 3.0) * 0.5 + 0.5;
    float metal = mix(wave, aniso, 0.55);
    vec3 chromeBase = mix(vec3(0.12, 0.13, 0.16), vec3(0.88, 0.9, 0.95), pow(metal, 1.8));
    col = mix(chromeBase, u_c1, 0.28) + u_c2 * pow(aniso, 4.0) * (0.35 + high * 0.4);
  }

  // Brillo de la onda del toque (el anillo nítido lo pinta la capa CSS sobre la viñeta).
  col += mix(u_c1, vec3(1.0), 0.35) * (tapRing * 0.45 + tapCore * 0.6);

  // Viñeta suave para proteger legibilidad de controles y metadatos
  col *= smoothstep(1.65, 0.35, r);
  gl_FragColor = vec4(col, 1.0);
}
`;

function initShaderProgram(gl) {
  const compile = (type, src) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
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

/**
 * Crea el motor visual multicapa para los 8 ambientes del reproductor.
 * - Soporta WebGL (shaders GLSL) y Canvas 2D (humo euleriano, espectro armónico, litografía editorial y fallback universal).
 * - Se pausa automáticamente cuando no es visible o cuando el modo es Minimalista.
 */
export function createStageVisualizer({
  canvas,
  canvas2d = null,
  getSignal = () => ({ active: false, energy: 0, bass: 0, mid: 0, high: 0, transient: 0 }),
  getPeaks = () => [],
  getProgress = () => 0,
  onFrame = null,
} = {}) {
  let envId = 'liquid_crystal';
  let qualityId = 'dynamic';
  let atmosphere = extractTrackAtmosphere(null);
  let open = false;
  let visible = typeof document !== 'undefined' ? !document.hidden : true;
  let reducedMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  let rafId = 0;
  let lastFrameMs = -1e9;
  let phase = 0;
  let sBass = 0, sMid = 0, sHigh = 0, sTrans = 0;
  const followBeat = createBeatFollower();
  // Toques: el último marca la onda del shader; los 2D dibujan hasta 4 anillos a la vez.
  const taps = [];
  let tapEnergy = 0;
  let pendingBeat = 0;
  const stats = { frames: 0, beats: 0, taps: 0, workMs: 0, maxWorkMs: 0 };

  // Simulación de humo euleriano para 'procedural_smoke'
  const smokeSim = createSmokeSimulation({ size: 68 });
  // El humo se pinta en un lienzo N×N y se escala con suavizado: 1 putImageData por frame
  // en vez de ~1.100 fillRect con un color en texto cada uno (lo que ahogaba al iPhone).
  let smokeCanvas = null, smokeCtx = null, smokeImage = null;
  // Desvanecido radial: sin él, el borde circular de la simulación (68 celdas) se ve escalonado al escalar.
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
  let glState = null;
  const motionQuery = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : null;
  const onMotion = () => { reducedMotion = !!motionQuery?.matches; sync(); };
  if (motionQuery?.addEventListener) motionQuery.addEventListener('change', onMotion);
  else motionQuery?.addListener?.(onMotion);

  function ensureWebGL(targetCanvas) {
    if (glState !== null || !targetCanvas?.getContext) return glState;
    try {
      const gl = targetCanvas.getContext('webgl', { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: false });
      if (!gl) { glState = false; return false; }
      const prog = initShaderProgram(gl);
      if (!prog) { glState = false; return false; }
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
      const aPos = gl.getAttribLocation(prog, 'a_pos');
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      glState = {
        gl,
        prog,
        uTime: gl.getUniformLocation(prog, 'u_time'),
        uRes: gl.getUniformLocation(prog, 'u_res'),
        uC1: gl.getUniformLocation(prog, 'u_c1'),
        uC2: gl.getUniformLocation(prog, 'u_c2'),
        uC3: gl.getUniformLocation(prog, 'u_c3'),
        uAudio: gl.getUniformLocation(prog, 'u_audio'),
        uMode: gl.getUniformLocation(prog, 'u_mode'),
        uTap: gl.getUniformLocation(prog, 'u_tap'),
      };
      return glState;
    } catch {
      glState = false;
      return false;
    }
  }

  function render2D(ctx, w, h, dt) {
    const [r1, g1, b1] = atmosphere.rgb1;
    const [r2, g2, b2] = atmosphere.rgb2;
    const [r3, g3, b3] = atmosphere.rgb3;
    ctx.clearRect(0, 0, w, h);

    // Fondo atmosférico base
    const bgGrad = ctx.createRadialGradient(w * 0.5, h * (0.42 - sBass * 0.08), w * 0.05, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    bgGrad.addColorStop(0, `rgba(${r1}, ${g1}, ${b1}, ${0.32 + sBass * 0.25})`);
    bgGrad.addColorStop(0.52, `rgba(${r2}, ${g2}, ${b2}, ${0.22 + sMid * 0.18})`);
    bgGrad.addColorStop(1, `rgba(${Math.round(r3 * 0.25)}, ${Math.round(g3 * 0.25)}, ${Math.round(b3 * 0.3)}, 0.96)`);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    if (envId === 'procedural_smoke') {
      const N = smokeSim.size;
      smokeSim.setAmount(0.45 + sBass * 0.55);
      if (pendingBeat) smokeSim.kick(0.5 + pendingBeat * 0.6);
      smokeSim.step(Math.min(0.05, dt));
      const [da, db, dc] = smokeSim.dyes;
      const off = ensureSmokeSurface();
      if (off) {
        const px = smokeImage.data;
        for (let i = 0, k = 0; i < da.length; i++, k += 4) {
          const total = da[i] + db[i] + dc[i];
          if (total < 0.02) { px[k + 3] = 0; continue; }
          // Las zonas densas tiran a blanco (luz dentro del humo); si no, con portadas oscuras no se ve.
          const inv = 1 / total, lift = Math.min(0.42, total * 0.3) * 255, keep = 1 - lift / 255;
          px[k] = (r1 * da[i] + r2 * db[i] + r3 * dc[i]) * inv * keep + lift;
          px[k + 1] = (g1 * da[i] + g2 * db[i] + g3 * dc[i]) * inv * keep + lift;
          px[k + 2] = (b1 * da[i] + b2 * db[i] + b3 * dc[i]) * inv * keep + lift;
          px[k + 3] = Math.min(0.86, total * 0.6) * 255 * smokeFade[i];
        }
        off.putImageData(smokeImage, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(smokeCanvas, 0, 0, w, h);
      } else {
        const cellW = w / N, cellH = h / N;
        for (let y = 0; y < N; y += 2) for (let x = 0; x < N; x += 2) {
          const idx = x + y * N, total = da[idx] + db[idx] + dc[idx];
          if (total < 0.04) continue;
          ctx.fillStyle = `rgba(${Math.round((r1 * da[idx] + r2 * db[idx] + r3 * dc[idx]) / total)},${Math.round((g1 * da[idx] + g2 * db[idx] + g3 * dc[idx]) / total)},${Math.round((b1 * da[idx] + b2 * db[idx] + b3 * dc[idx]) / total)},${Math.min(0.68, total * 0.42).toFixed(3)})`;
          ctx.fillRect(x * cellW, y * cellH, cellW * 2.2, cellH * 2.2);
        }
      }
      drawTaps(ctx, w, h);
      return;
    }

    if (envId === 'sound_spectrum') {
      const peaks = getPeaks() || [];
      const prog = getProgress() || 0;
      const cx = w / 2, cy = h / 2;
      const baseR = Math.min(w, h) * (0.24 + sBass * 0.05);
      const count = peaks.length ? Math.min(72, peaks.length) : 48;
      ctx.save();
      ctx.translate(cx, cy);
      for (let i = 0; i < count; i++) {
        const ratio = i / count;
        const ang = ratio * Math.PI * 2 - Math.PI / 2;
        const peakVal = peaks.length ? (peaks[Math.min(peaks.length - 1, Math.floor(ratio * peaks.length))] || 0.15) : 0.2;
        const activeBoost = Math.abs(ratio - prog) < 0.06 ? (1 + sBass * 0.65) : 1;
        const len = Math.min(w, h) * 0.18 * peakVal * activeBoost;
        const x1 = Math.cos(ang) * baseR;
        const y1 = Math.sin(ang) * baseR;
        const x2 = Math.cos(ang) * (baseR + len);
        const y2 = Math.sin(ang) * (baseR + len);
        ctx.strokeStyle = ratio <= prog ? `rgba(${r1},${g1},${b1},0.88)` : `rgba(${r2},${g2},${b2},0.34)`;
        ctx.lineWidth = ratio <= prog ? 2.6 : 1.5;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
      ctx.restore();
      drawTaps(ctx, w, h);
      return;
    }

    if (envId === 'editorial_minimal') {
      const peaks = getPeaks() || [];
      const prog = getProgress() || 0;
      const lines = 7;
      ctx.save();
      for (let l = 0; l < lines; l++) {
        const yBase = h * (0.22 + (l / (lines - 1)) * 0.56);
        ctx.beginPath();
        const steps = 48;
        for (let s = 0; s <= steps; s++) {
          const u = s / steps;
          const pIdx = peaks.length ? Math.min(peaks.length - 1, Math.floor(u * peaks.length)) : 0;
          const amp = (peaks[pIdx] || 0.2) * (12 + sBass * 22) * (1 - Math.abs(l - 3) * 0.18);
          const waveY = yBase - Math.sin(u * Math.PI) * amp * Math.cos((u - prog) * 10 + phase * 0.6);
          if (s === 0) ctx.moveTo(w * 0.08 + u * w * 0.84, waveY);
          else ctx.lineTo(w * 0.08 + u * w * 0.84, waveY);
        }
        ctx.strokeStyle = l === 3 ? `rgba(${r1},${g1},${b1},0.72)` : `rgba(${r2},${g2},${b2},0.22)`;
        ctx.lineWidth = l === 3 ? 1.8 : 1;
        ctx.stroke();
      }
      ctx.restore();
      drawTaps(ctx, w, h);
      return;
    }

    if (envId === 'deep_space') {
      const cx = w / 2, cy = h / 2;
      const stars = qualityId === 'immersive' ? 56 : 28;
      for (let i = 0; i < stars; i++) {
        const seed = (i * 97.31) % 1;
        const z = ((seed + phase * 0.04) % 1) || 0.01;
        const ang = i * 2.39996 + phase * 0.05;
        const dist = (1 - z) * Math.min(w, h) * 0.55;
        const sx = cx + Math.cos(ang) * dist;
        const sy = cy + Math.sin(ang) * dist;
        const rad = (1 - z) * (2.4 + sHigh * 2.2);
        ctx.fillStyle = i % 3 === 0 ? `rgba(${r1},${g1},${b1},${(1 - z) * 0.85})` : `rgba(245,242,238,${(1 - z) * 0.7})`;
        ctx.beginPath();
        ctx.arc(sx, sy, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = `rgba(${r1},${g1},${b1},${0.28 + sBass * 0.35})`;
      ctx.lineWidth = 1.6 + sBass * 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.min(w, h) * (0.28 + sBass * 0.05), 0, Math.PI * 2);
      ctx.stroke();
      drawTaps(ctx, w, h);
      return;
    }

    // Fallback Canvas 2D para liquid_crystal, obsidian, plasma y chrome
    const rings = envId === 'obsidian' ? 4 : 6;
    const cx = w / 2, cy = h / 2;
    for (let i = 0; i < rings; i++) {
      const rad = Math.min(w, h) * (0.14 + i * 0.065 + sBass * 0.04);
      ctx.beginPath();
      const segs = envId === 'obsidian' ? 8 : 36;
      for (let s = 0; s <= segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        const wob = Math.sin(a * (envId === 'plasma' ? 3 : 5) + phase * (1.2 + i * 0.2)) * (6 + sMid * 16);
        const px = cx + Math.cos(a) * (rad + wob);
        const py = cy + Math.sin(a) * (rad + wob);
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = i % 2 === 0
        ? `rgba(${r1},${g1},${b1},${0.34 - i * 0.04 + sHigh * 0.18})`
        : `rgba(${r2},${g2},${b2},${0.26 - i * 0.03 + sBass * 0.15})`;
      ctx.lineWidth = envId === 'chrome' ? 2.4 : 1.5;
      ctx.stroke();
    }
    drawTaps(ctx, w, h);
  }

  /** Anillos de los toques recientes (modos 2D). La edad avanza en drawFrame. */
  function drawTaps(ctx, w, h) {
    if (!taps.length) return;
    const [r1, g1, b1] = atmosphere.rgb1;
    const m = Math.min(w, h);
    for (const t of taps) {
      const life = 1 - t.age / 1.2;
      if (life <= 0) continue;
      ctx.beginPath();
      ctx.arc(t.x * w, t.y * h, m * (0.03 + t.age * 0.62), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${r1},${g1},${b1},${(life * life * 0.75 * t.s).toFixed(3)})`;
      ctx.lineWidth = 1.5 + life * 5;
      ctx.stroke();
    }
  }

  function drawFrame(nowMs, force = false) {
    if (!canvas) return;
    const tier = QUALITY_TIERS[qualityId] || QUALITY_TIERS.dynamic;
    const minInterval = tier.maxFps > 0 ? (1000 / tier.maxFps) : Infinity;
    if (!force && nowMs - lastFrameMs < minInterval - 1) return;
    const dt = lastFrameMs < 0 ? 0.016 : Math.max(0, Math.min(0.06, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;

    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const sig = getSignal() || { active: false, bass: 0, mid: 0, high: 0, transient: 0 };
    // Suavizado independiente de los FPS (calibrado a 30 fps): igual a 20, 30 o 60 Hz.
    const k = (a) => 1 - Math.pow(1 - a, dt * 30);
    const ease = (cur, next, up, down) => cur + (next - cur) * k(next > cur ? up : down);
    sBass = ease(sBass, sig.bass || 0, 0.5, 0.1);
    sMid = ease(sMid, sig.mid || 0, 0.4, 0.1);
    sHigh = ease(sHigh, sig.high || 0, 0.6, 0.15);
    const beat = followBeat(sig);
    if (beat) stats.beats++;
    pendingBeat = beat;
    // Golpe: sube al instante; luego decae con el transitorio real o el del toque.
    tapEnergy *= Math.exp(-dt / 0.45);
    for (const t of taps) t.age += dt;
    while (taps.length && taps[0].age > 1.2) taps.shift();
    const target = Math.max(sig.transient || 0, beat, tapEnergy);
    sTrans = target > sTrans ? target : sTrans + (target - sTrans) * k(0.18);
    // El tiempo del shader acelera con la energía y da un empujón en cada golpe.
    phase += dt * (sig.active ? (0.7 + sBass * 1.3 + sMid * 0.6) : 0.18) + beat * 0.06 + tapEnergy * dt * 0.8;
    if (typeof onFrame === 'function') onFrame(sBass, sMid, sHigh, sTrans);

    const c2dTarget = canvas2d || canvas;
    const w = (canvas?.width || c2dTarget?.width || 320);
    const h = (canvas?.height || c2dTarget?.height || 320);
    const shaderModes = { liquid_crystal: 0, obsidian: 1, plasma: 2, deep_space: 4, chrome: 5 };
    const wantShader = tier.useWebGL && (envId in shaderModes) && (canvas2d ? !!canvas : canvas?.dataset?.ctxMode !== '2d');

    if (wantShader && canvas) {
      const st = ensureWebGL(canvas);
      if (st) {
        if (canvas.style) canvas.style.opacity = '1';
        if (canvas2d?.style) canvas2d.style.opacity = '0';
        const { gl, prog, uTime, uRes, uC1, uC2, uC3, uAudio, uMode } = st;
        gl.viewport(0, 0, w, h);
        gl.useProgram(prog);
        gl.uniform1f(uTime, phase);
        gl.uniform2f(uRes, w, h);
        gl.uniform3f(uC1, atmosphere.rgb1[0] / 255, atmosphere.rgb1[1] / 255, atmosphere.rgb1[2] / 255);
        gl.uniform3f(uC2, atmosphere.rgb2[0] / 255, atmosphere.rgb2[1] / 255, atmosphere.rgb2[2] / 255);
        gl.uniform3f(uC3, atmosphere.rgb3[0] / 255, atmosphere.rgb3[1] / 255, atmosphere.rgb3[2] / 255);
        gl.uniform4f(uAudio, sBass, sMid, sHigh, sTrans);
        gl.uniform1i(uMode, shaderModes[envId]);
        const last = taps[taps.length - 1];
        if (st.uTap) gl.uniform4f(st.uTap, last ? last.x : 0.5, last ? last.y : 0.5, last ? last.age : 9, last ? last.s : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        pendingBeat = 0;
        account(t0);
        return;
      }
    }

    if (canvas2d && canvas?.style) {
      canvas.style.opacity = '0';
      if (canvas2d.style) canvas2d.style.opacity = '1';
    }
    const ctx2d = c2dTarget?.getContext?.('2d');
    if (ctx2d) {
      if (!canvas2d && c2dTarget?.dataset) c2dTarget.dataset.ctxMode = '2d';
      render2D(ctx2d, c2dTarget.width || w, c2dTarget.height || h, dt);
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
    if (reducedMotion || !visible || !open || tier.maxFps <= 0) return false;
    return true;
  }

  function loop(nowMs) {
    rafId = 0;
    if (!canRun()) return;
    drawFrame(nowMs);
    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(loop);
    }
  }

  function sync() {
    if (!canRun()) {
      if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
      rafId = 0;
      return;
    }
    if (!rafId && typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(loop);
    }
  }

  return {
    get running() { return rafId !== 0; },
    get environment() { return envId; },
    get quality() { return qualityId; },
    get atmosphere() { return atmosphere; },
    setEnvironment(id) {
      if (PLAYER_ENVIRONMENTS.some((x) => x.id === id)) {
        envId = id;
        lastFrameMs = -1e9;
        if (canRun()) drawFrame(typeof performance !== 'undefined' ? performance.now() : Date.now());
      }
    },
    setQuality(id) {
      if (QUALITY_TIERS[id]) {
        qualityId = id;
        sync();
      }
    },
    setAtmosphere(nextAtm) {
      if (nextAtm && nextAtm.c1) {
        atmosphere = nextAtm;
        if (canRun()) drawFrame(typeof performance !== 'undefined' ? performance.now() : Date.now());
      }
    },
    setOpen(isOpen) {
      open = !!isOpen;
      sync();
    },
    setVisible(isVisible) {
      visible = !!isVisible;
      sync();
    },
    setReducedMotion(isReduced) {
      reducedMotion = !!isReduced;
      sync();
    },
    renderOnce() {
      drawFrame(typeof performance !== 'undefined' ? performance.now() : Date.now(), true);
    },
    /**
     * Toque en pantalla. x,y normalizados 0..1 sobre el escenario; strength 0..1.
     * Anillo + destello en todos los ambientes; en humo además empuja e inyecta tinta ahí.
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
      if (envId === 'procedural_smoke') {
        const N = smokeSim.size;
        smokeSim.splat(cx * (N - 1), cy * (N - 1), 1.3 * s, N * 0.09);
        smokeSim.kick(0.8 * s, { x: cx * (N - 1), y: cy * (N - 1) });
      }
      sync();
      return true;
    },
    stats() { const n = stats.frames || 1; return { frames: stats.frames, beats: stats.beats, taps: stats.taps, avgWorkMs: +(stats.workMs / n).toFixed(3), maxWorkMs: +stats.maxWorkMs.toFixed(3) }; },
    resetStats() { stats.frames = stats.beats = stats.taps = 0; stats.workMs = stats.maxWorkMs = 0; },
    stop() {
      open = false;
      sync();
    },
  };
}
