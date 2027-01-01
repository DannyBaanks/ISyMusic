import { createChatPage } from './chat.js';
import { openChat } from './isychat.js';
import { createModelChat, createPhoneMemory } from './model-chat.js';
import { prefHeader, prefIndex, filterPrefs } from './settings.js';
import { thumbnail } from './catalog-sync.js';
import { createMusicSync, metadata as syncMetadata } from './private-sync.js';
import { db, saveAudio, loadAudio, deleteAudio, removeAudio, audioBackend, wipeLibraryData, setDbBlockedHandler } from './db.js';
import { readMeta, readMetaInWorker, genreIndex, genreKey, genreNames, albumGroups, albumOf } from './meta.js';
import { mergeMatch, isFetchedCover } from './enrich.js';
import { createIdentifier, createCoverFetcher, acceptCached } from './sources.js';
import { runDiscovery, testConnection, normalizeRelay, validMbid, POLICY } from './discovery.js';
import { createDspRoute } from './dsp-route.js';
import { FEATURES } from './features.js';
import { attachLongPress, describeItem, PRESSABLE } from './longpress.js';
import { fisherYates, queueInsert, queueMove, queueDrop, queueShuffleToggle, queueRemoveTrack, restoreQueueState } from './queue-ops.js';
import { pickKeeper, transferRefs } from './dupes.js';
import { BUILD } from './build-info.js';
import { createNative, withMusicSelection, readMusicItem } from './native.js';
import { NativeAudio } from './native-audio.js';
import { MediaRouter, createStage } from './media-router.js';
import { isYouTube, remoteURL, toSavedReference, refreshed, REFRESH_MS } from './youtube-library.js';
import { createLoader, sniffContainer, classify, explain, buildDiagnostic, formatDiagnostic, pushBounded } from './playback.js';
import { createUpdater, describeUpdate, busyReason, BUSY_TEXT } from './update.js';
import { createMbCache, cachedIdentify } from './mb-cache.js';
import { createExclusive, commitTrack, hasSpace, repairAudio } from './importer.js';
import { assertMediaFile, sha256File } from './sha256.js';
import { installViewportFix } from './viewport.js';
import { placeholderPeaks, waveMask, decodeLowRate, peaksFromChannels } from './wave.js';
import { createSeekRibbon, clockWatchStep, createDisplayClock } from './seek-ribbon.js';
import { playerFps } from './player-fps.js';
import { createCoverFx } from './cover-fx.js';
import { pulseFromChannels, createPulseReader, isPulse, PULSE_KEY } from './pulse.js';
import { CHOREO_KEY, analyzeChoreo, decodeForChoreo, isChoreo, createChoreoReader, kickList } from './choreo.js';
import { writeTags, applyLibraryEdit, remapIds, rehashTrack, resumeRehash } from './tag-write.js';
import { readCatalogBackup, validateCatalogBackup } from './backup.js';
import { officialUrl } from './youtube-official.js';
import { createYoutubeUI, loadIframeApi, YT_LOGO } from './youtube-ui.js';
import { createCompanionM0b, COMPANION_SCHEME_HELLO } from './companion-m0b.js';
import { createLifecycleDiag } from './lifecycle-diag.js';
import { paletteFromImage, paletteForSelection, carryManualChoice, pixelsFromBlob, analyzeCoverPixels, artworkHash, PALETTE_VERSION } from './cover-palette.js';
import {
  VISUAL_DIRECTIONS, PLAYER_ENVIRONMENTS, QUALITY_TIERS, LIBRARY_VIEW_MODES,
  loadVisualPrefs, saveVisualPref, extractTrackAtmosphere,
  computeRealWaveformSignal, buildDiscoveryConstellation, createStageVisualizer,
  ENV_BY_ID, cycleEnvironment, envGlyphSVG, pinchWallZoom,
  WALL_FRAME_DEFAULT, clampWallFrame, isDefaultWallFrame, wallFrameKey, blendAtmosphere,
} from './visual-identity.js';
import { analyzeCover } from './cover-field.js';
import { createConstellation3D, layoutConstellation3D } from './constellation3d.js';

installViewportFix(); // alto real de la PWA en iPhone (ver viewport.js)
setDbBlockedHandler((msg) => toast(msg));
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const countLabel = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many);
const songCount = (n) => countLabel(n, 'canción', 'canciones');
const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const bytes = (n) => n > 1e9 ? (n / 1e9).toFixed(2) + ' GB' : (n / 1e6).toFixed(1) + ' MB';

const I = {
  play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" stroke="none"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M18 5v14M5 5l10 7-10 7z" fill="currentColor"/></svg>',
  heart: '<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24"><path d="M3 7h3c5 0 7 10 12 10h3M3 17h3c2 0 3-1.5 4-3.5M14 9.5C15 8 16 7 18 7h3M18 4l3 3-3 3M18 14l3 3-3 3"/></svg>',
  rep: '<svg viewBox="0 0 24 24"><path d="M4 11V9a3 3 0 0 1 3-3h13M17 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H4M7 21l-3-3 3-3"/></svg>',
  rep1: '<svg viewBox="0 0 24 24"><path d="M4 11V9a3 3 0 0 1 3-3h13M17 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H4M7 21l-3-3 3-3"/><path d="M11 10.5 12.5 9.5V15" stroke-width="1.6"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  queue: '<svg viewBox="0 0 24 24"><path d="M4 6h12M4 12h12M4 18h7M17 15v6l4-3z"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="m6 15 6-6 6 6"/></svg>',
  list: '<svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  user: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>',
  disc: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/></svg>',
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
  importI: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
};
const EQ = (on) => `<span class="eq ${on ? 'anim' : ''}"><i></i><i></i><i></i><i></i><i></i></span>`;

// ---------------- estado ----------------
const S = {
  tracks: new Map(), playlists: [],
  queue: [], qi: -1, shuffle: false, repeat: 'off', // off | all | one
  history: [], tab: 'home', libSeg: 'songs', sort: loadSort(), q: '',
  importing: null, sub: null,
  vis: loadVisualPrefs(),
};
// En la app instalada el sonido sale del iPhone, no de la página (native-audio.js); en Safari y la PWA, del <audio>.
const native = createNative();
const nativeAudio = native && new NativeAudio({ native, web: $('#audio'), read: loadAudio, cover: (t) => (t.hasCover ? db.get('covers', t.id) : null) });
// Un solo reproductor para todo: lo guardado y, con su video a la vista, lo de YouTube (media-router.js).
const ytStage = createStage({
  root: $('#yt-stage'), art: () => ($('.p-sheet').hidden ? $('.p-art').getBoundingClientRect() : null), isOpen: () => $('#player').classList.contains('open'),
  bottom: () => { // encima de lo que haya abajo: el mini, las pestañas o, en el chat, la caja de escribir
    if ($('#player').classList.contains('open')) return 0;
    const base = document.body.classList.contains('in-chat') ? $('#music-chat footer') : $('#mini').hidden ? null : $('#mini');
    return innerHeight - (base || $('#tabs')).getBoundingClientRect().top;
  },
  cover: () => player.classList.contains('yt-cover'), notify: (m) => toast(m),
});
const audio = new MediaRouter({ inner: nativeAudio || $('#audio'), loadApi: loadIframeApi, stage: ytStage });
const displayClock = createDisplayClock(audio);
const coverURL = new Map();

async function persistState(extra = {}) {
  // La posición solo se guarda si pertenece a la pista vigente (no a una carga anterior).
  const c = cur(), owned = c && loader.loadedId === c.id;
  const prev = owned ? null : await db.get('kv', 'state').catch(() => null);
  const pos = owned ? audio.currentTime || 0 : (prev && prev.queue?.[prev.qi] === c?.id ? prev.pos || 0 : 0);
  syncWindow();
  await db.put('kv', { queue: S.queue, qi: S.qi, origQueue: S.shuffle ? S.origQueue || [] : [], shuffle: S.shuffle, repeat: S.repeat, pos, trackId: c?.id || null, history: S.history.slice(0, 200), ...extra }, 'state');
}
let saveT; const saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(persistState, 600); syncWindow(); };
// La app recibe el tramo de la cola que viene: con la pantalla bloqueada iOS congela esta página y ella sigue sola.
let windowT = 0;
const sendWindow = () => nativeAudio.setWindow({ queue: S.queue, qi: S.qi, repeat: S.repeat, track: (id) => S.tracks.get(id), external: isYouTube });
function syncWindow() { if (native && !windowT) windowT = setTimeout(() => { windowT = 0; if (cur()) sendWindow(); }, 60); }

// ---------------- portadas ----------------
function hue(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.codePointAt(0)) >>> 0; return h % 360; }
function initials(t) {
  const w = (t.artist || t.title || '?').replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(Boolean);
  return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || '?').slice(0, 2)).toUpperCase();
}
function coverHTML(t, cls = '') {
  if (t && t.hasCover) return `<div class="cover ${cls}" data-cover="${esc(t.id)}"><img alt="" loading="lazy" decoding="async"></div>`;
  const key = t ? (t.album || t.artist || t.title) : '';
  return `<div class="cover gen ${cls}" style="--h:${hue(key)}"><span>${esc(t ? initials(t) : '')}</span></div>`;
}
const coverInflight = new Map();
const MAX_COVER_URLS = 250;
// Un solo Object URL por portada aunque varias vistas la pidan a la vez; acotado LRU y se revoca al reemplazarla.
function getCoverURL(id) {
  if (coverURL.has(id)) {
    const existing = coverURL.get(id);
    coverURL.delete(id); coverURL.set(id, existing); // refrescar posición LRU
    return Promise.resolve(existing);
  }
  const away = S.tracks.get(id); if (isYouTube(away)) return Promise.resolve(away.artworkUrl || ''); // miniatura de YouTube: se muestra, no se guarda
  let p = coverInflight.get(id); if (p) return p;
  p = db.get('covers', id).then((b) => {
    if (coverInflight.get(id) !== p) return getCoverURL(id); // invalidada mientras se leía: releer
    coverInflight.delete(id);
    const u = b ? URL.createObjectURL(b) : '';
    // Una portada que aún no está guardada no se recuerda como vacía: la próxima vez se vuelve a leer.
    if (!u) return u;
    coverURL.set(id, u);
    if (coverURL.size > MAX_COVER_URLS) {
      const activeId = cur()?.id;
      for (const oldest of coverURL.keys()) {
        if (oldest !== id && oldest !== activeId) { dropCover(oldest); break; }
      }
    }
    return u;
  }, (e) => { if (coverInflight.get(id) === p) coverInflight.delete(id); throw e; });
  coverInflight.set(id, p);
  return p;
}
function dropCover(id) {
  coverInflight.delete(id);
  const u = coverURL.get(id); coverURL.delete(id);
  if (u) setTimeout(() => URL.revokeObjectURL(u), 4000); // margen para <img> que aún la decodifican
  const q = $('.q-next'); if (q) q._html = ''; // la cola abierta vuelve a pedir la portada nueva
}
const io = new IntersectionObserver((ents) => {
  for (const e of ents) if (e.isIntersecting) {
    io.unobserve(e.target);
    fillCover(e.target);
  }
}, { rootMargin: '300px' });
// Leer una portada puede fallar un momento (el sistema cortó la base de datos en segundo plano, la
// dirección de la imagen caducó…). Se reintenta con estas pausas en vez de dejar el hueco.
const COVER_RETRY = [250, 1000, 3000];
function forgetCover(id, u) { if (coverURL.get(id) === u) dropCover(id); }
function fillCover(el, attempt = 0) {
  const id = el.dataset.cover, img = el.querySelector('img');
  const again = () => {
    if (attempt >= COVER_RETRY.length) return el.classList.add('gen');
    setTimeout(() => { if (el.isConnected) fillCover(el, attempt + 1); }, COVER_RETRY[attempt]);
  };
  getCoverURL(id).then((u) => {
    if (!u) return el.classList.add('gen');
    img.onerror = () => { img.onerror = null; img.removeAttribute('src'); forgetCover(id, u); again(); };
    img.src = u;
  }, again);
}
function hydrate(root = document) {
  root.querySelectorAll('[data-cover]').forEach((el) => { if (!el.querySelector('img').src) io.observe(el); });
  root.querySelectorAll('[data-more]').forEach((el) => moreIO.observe(el));
}

// Orden de Canciones: alfabético por defecto, y se recuerda la elección.
function loadSort() { try { const v = localStorage.getItem('isy.sort'); return ['added', 'title', 'artist', 'duration'].includes(v) ? v : 'title'; } catch { return 'title'; } }
function saveSort(v) { try { localStorage.setItem('isy.sort', v); } catch {} }

// ---------------- datos derivados ----------------
const list = () => [...S.tracks.values()];
const savedOnly = () => list().filter((t) => !isYouTube(t)); // con su archivo aquí: lo que se puede leer, completar o sincronizar
const cur = () => S.tracks.get(S.queue[S.qi]);
// Lo que encuentra Buscar: título, artista, álbum y género (el grafo busca por género).
const searchKey = (t) => norm(`${t.title} ${t.artist} ${t.album} ${t.genre || ''}`);
// Orden natural en español: «Canción 2» antes que «Canción 10», sin distinguir mayúsculas ni acentos.
const COLL = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
function sorted(arr, by = S.sort) {
  const f = { title: (a, b) => COLL.compare(a.title, b.title), artist: (a, b) => COLL.compare(a.artist || '', b.artist || '') || COLL.compare(a.title, b.title), added: (a, b) => b.addedAt - a.addedAt, duration: (a, b) => b.duration - a.duration }[by];
  return arr.slice().sort(f);
}
// Índice A–Z: letra de cada elemento (sin acentos; dígitos y símbolos van a '#', que ordena primero).
const AZ = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
function azLetter(s) {
  const c = String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().charAt(0).toUpperCase();
  return c >= 'A' && c <= 'Z' ? c : '#';
}
function azFirst(names) { const m = new Map(); names.forEach((n, i) => { const l = azLetter(n); if (!m.has(l)) m.set(l, i); }); return m; }
let azMap = null; // Map letra → índice del primer elemento en la lista marcada con data-azlist
function groupBy(key) {
  const m = new Map();
  for (const t of list()) {
    const k = key === 'artist' ? (t.albumArtist || t.artist || 'Artista desconocido') : (t.folder || 'Importadas');
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(t);
  }
  return [...m.entries()].sort((a, b) => COLL.compare(a[0], b[0]));
}

// ---------------- render ----------------
const view = $('#view');
const prefBar = $('#pref-header');
function rowModeClass(ctx) {
  if (ctx !== 'lib') return '';
  return S.vis.libView === 'vinyl' ? ' vinyl-card' : S.vis.libView === 'mosaic' ? ' mosaic-card' : '';
}
function rowExtraHTML(t, ctx) {
  if (ctx !== 'lib') return '';
  if (S.vis.libView === 'vinyl') {
    const cat = (t.format || 'AUDIO').toUpperCase() + (t.year ? ` · ${t.year}` : '');
    return `<div class="vinyl-disc" aria-hidden="true"><i></i></div><span class="vinyl-cat">${esc(cat)}</span>`;
  }
  if (S.vis.libView === 'mosaic') {
    const badge = t.plays ? `${t.plays} esc.` : (t.album || t.format || '').toUpperCase();
    const current = cur()?.id === t.id;
    return `<div class="mosaic-meta">${badge ? `<span class="mosaic-badge" title="${esc(badge)}">${esc(badge)}</span>` : ''}<span class="dur${current ? ' live' : ''}">${current ? fmt(displayClock.read()) : (t.duration ? fmt(t.duration) : '')}</span></div>`;
  }
  return '';
}
function row(t, ctx) {
  const c = cur(), isCur = c && c.id === t.id;
  if (isCur) return nowRow(t, ctx);
  const modeCls = rowModeClass(ctx);
  const weight = ctx === 'lib' && S.vis.libView === 'mosaic' && (t.fav || (t.plays || 0) >= 3) ? ' data-featured="1"' : '';
  const yt = isYouTube(t);
  return `<div class="row${modeCls}${yt && navigator.onLine === false ? ' off' : ''}"${weight} data-play="${esc(t.id)}" data-ctx="${esc(ctx)}">
    <button type="button" class="rowhit" aria-label="Reproducir ${esc(t.title)}${t.artist ? ' de ' + esc(t.artist) : ''}${yt ? ', de YouTube' : ''}">${coverHTML(t)}${rowExtraHTML(t, ctx)}
    <div class="tx"><b>${esc(t.title)}</b><span>${t.fav ? '<span class="fav-dot" style="display:inline">&#9829;</span> ' : ''}${yt ? YT_LOGO + ' ' : ''}${esc(t.artist || 'Artista desconocido')}${ctx === 'lib' && S.vis.libView === 'vinyl' && t.album ? ` · <em>${esc(t.album)}</em>` : ''}</span></div>
    ${modeCls === ' mosaic-card' ? '' : `<span class="dur">${t.duration ? fmt(t.duration) : ''}</span>`}</button>
    <button type="button" class="ic more" data-menu="${esc(t.id)}" aria-label="Más opciones de ${esc(t.title)}">${I.more}</button>
  </div>`;
}
// La fila que suena: portada, la onda de la canción (se llena al avanzar; tocarla salta ahí) y el tiempo.
const WAVES = new Map(); // id -> picos reales | 'none'
const PULSES = new Map(); // id -> pulso (pulse.js) | 'none'
const pulseReader = createPulseReader(), choreoReader = createChoreoReader();
const CHOREOS = new Map(); // id -> qué suena y cuándo (choreo.js) | 'none'
function progressNow() { const d = audio.duration || cur()?.duration || 0; return d ? Math.min(100, (displayClock.read() / d) * 100) : 0; }
function nowRow(t, ctx) {
  const w = WAVES.get(t.id), real = Array.isArray(w);
  const modeCls = rowModeClass(ctx);
  return `<div class="row cur ${audio.paused ? 'paused' : ''}${modeCls}" data-play="${esc(t.id)}" data-ctx="${esc(ctx)}">
    <button type="button" class="rowhit" aria-label="${audio.paused ? 'Reanudar' : 'Pausar'} ${esc(t.title)}${t.artist ? ' de ' + esc(t.artist) : ''}">${coverHTML(t)}${rowExtraHTML(t, ctx)}<span class="sr">Sonando: ${esc(t.title)} — ${esc(t.artist || 'Artista desconocido')}</span>
    ${isYouTube(t) ? `<div class="tx" aria-hidden="true"><b>${esc(t.title)}</b><span>${YT_LOGO} ${esc(t.artist)}</span></div>` // su sonido no pasa por aquí: no hay onda que enseñar
    : `<div class="wave ${real ? 'real' : ''}" data-wave="${esc(t.id)}" style="--p:${progressNow().toFixed(2)}%;--wm:${waveMask(real ? w : placeholderPeaks(t.id))}"><i class="w-base"></i><i class="w-fill"></i><i class="w-head"></i></div>`}
    ${modeCls === ' mosaic-card' ? '' : `<span class="dur live">${fmt(displayClock.read())}</span>`}</button>
    <button type="button" class="ic more" data-menu="${esc(t.id)}" aria-label="Más opciones de ${esc(t.title)}">${I.more}</button>
  </div>`;
}
let waveJob = null;
// Onda y pulso salen de UNA decodificación a 8 kHz (OfflineAudioContext: no suena ni toca la ruta
// de audio). Se guardan en kv; una canción ya analizada no se vuelve a decodificar.
async function ensureWave(t) {
  if (!t || isYouTube(t) || (WAVES.has(t.id) && PULSES.has(t.id)) || waveJob === t.id) return;
  waveJob = t.id;
  try {
    let peaks = WAVES.has(t.id) ? WAVES.get(t.id) : await db.get('kv', 'wave|' + t.id).catch(() => null);
    let pulse = PULSES.has(t.id) ? PULSES.get(t.id) : await db.get('kv', PULSE_KEY(t.id)).catch(() => null);
    if (!Array.isArray(peaks)) peaks = null;
    if (!isPulse(pulse)) pulse = null;
    const known = (WAVES.get(t.id) === 'none') || (PULSES.get(t.id) === 'none'); // ya falló: no reintentar
    if ((!peaks || !pulse) && !known) {
      await new Promise((r) => setTimeout(r, 1500)); // que el arranque de la canción vaya primero
      if (cur()?.id !== t.id) return;
      const dec = await decodeLowRate(await loadAudio(t)).catch(() => null);
      if (dec) {
        if (!peaks && (peaks = peaksFromChannels(dec.channels))) db.put('kv', peaks, 'wave|' + t.id).catch(() => {});
        if (!pulse && (pulse = pulseFromChannels(dec.channels, dec.sampleRate))) db.put('kv', pulse, PULSE_KEY(t.id)).catch(() => {});
      }
    }
    WAVES.set(t.id, peaks || 'none');
    PULSES.set(t.id, pulse || 'none');
    if (cur()?.id === t.id) pulseReader.set(pulse);
    if (peaks) {
      document.querySelectorAll(`.wave[data-wave="${CSS.escape(t.id)}"]`).forEach((el) => { el.style.setProperty('--wm', waveMask(peaks)); el.classList.add('real'); });
      tick();
    }
  } finally { if (waveJob === t.id) waveJob = null; }
}
// Bombo, caja, platillos, voz y bajo: se analiza una vez, cuando hace falta (reproductor abierto o
// vibración activada) y con la pantalla encendida. Después, la que sigue, para que empiece ya separada.
let choreoJob = null;
const wantsChoreo = (id) => S.tracks.has(id) && !isYouTube(S.tracks.get(id)) && !document.hidden && (id === cur()?.id || id === S.queue[S.qi + 1]) && (HAPTICS.on || (player.classList.contains('open') && S.vis.quality !== 'minimal'));
async function ensureChoreo(t = cur()) {
  if (!t || choreoJob || !wantsChoreo(t.id)) return;
  if (!CHOREOS.has(t.id)) {
    choreoJob = t.id;
    try {
      let c = await db.get('kv', CHOREO_KEY(t.id)).catch(() => null);
      if (!isChoreo(c)) {
        await ensureWave(t); // primero lo ligero: la onda y el pulso de siempre
        while (waveJob === t.id) await new Promise((r) => setTimeout(r, 300)); // una decodificación a la vez
        const stop = () => !wantsChoreo(t.id), dec = stop() ? null : await decodeForChoreo(await loadAudio(t), t.duration).catch(() => null);
        c = dec && await analyzeChoreo(dec.channels, dec.sampleRate, { stop });
        if (!c && stop()) return; // se cambió de canción a medias: se hará cuando vuelva
        if (c) db.put('kv', c, CHOREO_KEY(t.id)).catch(() => {});
      }
      if (CHOREOS.size > 12) CHOREOS.delete(CHOREOS.keys().next().value);
      CHOREOS.set(t.id, c || 'none');
    } catch (e) { console.warn('[ISyMusic] coreografía', e); CHOREOS.set(t.id, 'none'); }
    finally { choreoJob = null; if (cur() && cur().id !== t.id) setTimeout(() => ensureChoreo(), 50); }
  }
  if (cur()?.id !== t.id) return;
  useChoreo(t);
  const after = S.tracks.get(S.queue[S.qi + 1]); if (after && !CHOREOS.has(after.id)) setTimeout(() => ensureChoreo(after), 3000);
}
let kicksFor = null;
function useChoreo(t) {
  const c = CHOREOS.get(t.id);
  if (choreoReader.choreo !== c) choreoReader.set(c);
  if (native && HAPTICS.on && c && kicksFor !== t.id) { kicksFor = t.id; native.call('haptics.kicks', { id: t.id, kicks: kickList(c) }).catch(() => {}); }
}
let ctxLists = {};
// Renderizado incremental: listas largas pintan por bloques al acercarse al final (sin dependencias).
const ROW_CHUNK = 120;
const pendingRows = new Map(); let rowSeq = 0, rowsKeep = 0;
const moreIO = new IntersectionObserver((ents) => {
  for (const e of ents) if (e.isIntersecting) appendRows(e.target);
}, { rootMargin: '900px' });
function appendRows(sentinel) {
  const p = pendingRows.get(sentinel.dataset.more); if (!p) return sentinel.remove();
  const next = p.arr.slice(p.i, p.i + ROW_CHUNK); p.i += next.length;
  sentinel.insertAdjacentHTML('beforebegin', next.map((t) => row(t, p.ctx)).join(''));
  hydrate(sentinel.parentElement);
  if (p.i >= p.arr.length) { moreIO.unobserve(sentinel); pendingRows.delete(sentinel.dataset.more); sentinel.remove(); }
}
function rows(arr, ctx, az = false) {
  ctxLists[ctx] = arr.map((t) => t.id);
  const first = Math.max(ROW_CHUNK * 2, rowsKeep);
  const cls = ctx === 'lib' ? `rows lib-${S.vis.libView}` : 'rows';
  const azAttr = az ? ' data-azlist' : '';
  if (arr.length <= first) return `<div class="${cls}"${azAttr}>${arr.map((t) => row(t, ctx)).join('')}</div>`;
  const key = 'r' + (++rowSeq); pendingRows.set(key, { arr, ctx, i: first });
  return `<div class="${cls}"${azAttr}>${arr.slice(0, first).map((t) => row(t, ctx)).join('')}<div class="rows-more" data-more="${key}" aria-hidden="true"></div></div>`;
}
// Barra A–Z a la derecha: tocar o arrastrar salta a la letra; mantener pulsado la agranda
// (más fácil llegar a la Z con el dedo). Sigue el dedo con captura de puntero, sin hacer scroll.
const azRail = (() => {
  const el = document.createElement('div'); el.id = 'azrail'; el.hidden = true; el.setAttribute('aria-label', 'Índice alfabético');
  el.innerHTML = AZ.map((l) => `<span data-l="${l}">${l}</span>`).join('');
  const bubble = document.createElement('div'); bubble.id = 'azbubble'; bubble.hidden = true;
  document.body.append(el, bubble);
  let pid = null, holdT = 0, last = '';
  function jump(L) {
    const listEl = view.querySelector('[data-azlist]'); if (!listEl || !azMap) return;
    const i = AZ.indexOf(L); let idx;
    for (let k = i; k < AZ.length && idx == null; k++) idx = azMap.get(AZ[k]);
    for (let k = i - 1; k >= 0 && idx == null; k--) idx = azMap.get(AZ[k]);
    if (idx == null) return;
    let it;
    while (!(it = listEl.children[idx]) || it.matches('.rows-more')) { // filas aún sin pintar: pintarlas hasta el destino
      const s = listEl.querySelector(':scope > .rows-more'); if (!s) break; appendRows(s);
    }
    if (!it) return;
    view.scrollTop += it.getBoundingClientRect().top - view.getBoundingClientRect().top - parseFloat(getComputedStyle(view).paddingTop);
  }
  function pick(y) {
    const spans = [...el.children]; let best = spans[0], bd = Infinity;
    for (const sp of spans) { const r = sp.getBoundingClientRect(); const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0; if (d < bd) { bd = d; best = sp; } }
    const L = best.dataset.l; if (L === last) return; last = L;
    spans.forEach((sp) => sp.classList.toggle('hit', sp === best));
    const r = best.getBoundingClientRect();
    bubble.textContent = L; bubble.hidden = false; bubble.style.top = (r.top + r.height / 2) + 'px';
    jump(L);
  }
  function end() {
    if (pid == null) return; pid = null; last = ''; clearTimeout(holdT);
    el.classList.remove('big'); bubble.hidden = true; [...el.children].forEach((sp) => sp.classList.remove('hit'));
  }
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation(); pid = e.pointerId;
    try { el.setPointerCapture(pid); } catch {}
    clearTimeout(holdT); holdT = setTimeout(() => { if (pid != null) { el.classList.add('big'); last = ''; pick(e.clientY); } }, 260);
    pick(e.clientY);
  });
  el.addEventListener('pointermove', (e) => { if (e.pointerId === pid) { e.preventDefault(); pick(e.clientY); } });
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); el.addEventListener('lostpointercapture', end);
  return {
    update() {
      const on = !!azMap && !!view.querySelector('[data-azlist]');
      el.hidden = !on; document.body.classList.toggle('has-az', on); if (!on) end();
      if (on) [...el.children].forEach((sp) => sp.classList.toggle('off', !azMap.has(sp.dataset.l)));
    },
    jump,
  };
})();
// Respaldo del CSS: Safari a veces inicia una selección con el toque largo aunque user-select sea none.
document.addEventListener('selectstart', (e) => {
  const t = e.target instanceof Element ? e.target : e.target.parentElement;
  if (!t || !t.closest('input,textarea,select,[contenteditable],details pre,.selectable')) e.preventDefault();
});
const tile = (title, sub, t, attrs, round) => `<button class="tile ${round ? 'round' : ''}" ${attrs}>${coverHTML(t)}<b>${esc(title)}</b><span>${esc(sub)}</span></button>`;

const EMPTY_ART = `  ┌────────────┐
  │ ▁▃▅▂▇▁▄▆▂▅ │
  │  ♪      ♪  │
  └────────────┘`;
function emptyLib() {
  return `<div class="empty empty-monolith">
    <div class="empty-sculpture" aria-hidden="true">
      <svg viewBox="0 0 160 120" class="empty-svg">
        <defs>
          <radialGradient id="empGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="var(--ac)" stop-opacity="0.45"/>
            <stop offset="100%" stop-color="var(--ac)" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <circle cx="80" cy="60" r="52" fill="url(#empGlow)" />
        <circle cx="80" cy="60" r="36" stroke="currentColor" stroke-opacity="0.24" stroke-width="1.2"/>
        <circle cx="80" cy="60" r="22" stroke="var(--ac)" stroke-opacity="0.6" stroke-width="1.5"/>
        <path d="M32 60 Q56 26 80 60 T128 60" stroke="var(--ac2)" stroke-width="1.8" fill="none"/>
        <circle cx="80" cy="60" r="4.5" fill="var(--ac)"/>
      </svg>
    </div>
    <pre class="sr">${EMPTY_ART}</pre>
    <b>Todavía no hay música</b>
    Importa tus canciones desde Archivos (por ejemplo, las que iLoader Music dejó en tu iPhone).<br>Se copian dentro de la app; tus archivos originales no se tocan.
    <p class="empty-tip">Consejo: pon toda tu música en <b>una sola carpeta</b> y selecciónala completa. ISyMusic la ordena por artista y álbum.</p>
    <button class="btn" data-act="import">${I.importI} Importar música</button></div>`;
}
function importBanner() {
  if (!S.importing) return '';
  const { done, total, dup, bad } = S.importing;
  return `<div class="importing"><span class="spin" id="spin">⠋</span><div>Importando ${done}/${total}${dup ? ` · ${dup} ya estaban` : ''}${bad ? ` · ${bad} no compatibles` : ''}</div></div>`;
}

function homeStatus(active) {
  return !active ? 'PARA EMPEZAR' : audio.paused ? 'EN PAUSA' : 'SONANDO AHORA';
}
function homeHero(lead) {
  const active = cur()?.id === lead.id;
  const playing = active && !audio.paused;
  return `<button type="button" class="atelier-hero" data-play="${esc(lead.id)}" data-ctx="added" aria-label="${playing ? 'Pausar' : 'Escuchar'} ${esc(lead.title)}">
      <div class="atelier-hero-glow" aria-hidden="true"></div>
      ${coverHTML(lead, 'atelier-hero-cover')}
      <div class="atelier-hero-body">
        <span class="atelier-kicker">${homeStatus(active)}</span>
        <h2>${esc(lead.title)}</h2>
        <p>${esc(lead.artist || 'Artista desconocido')}${lead.album ? ` · ${esc(lead.album)}` : ''}</p>
        <div class="atelier-hero-badges">
          <span>${songCount(S.tracks.size)}</span>
        </div>
      </div>
    </button>`;
}
function renderHome() {
  const all = list();
  const hour = new Date().getHours();
  const hi = hour < 6 ? 'Buenas noches' : hour < 13 ? 'Buenos días' : hour < 20 ? 'Buenas tardes' : 'Buenas noches';
  const envObj = PLAYER_ENVIRONMENTS.find((x) => x.id === S.vis.environment) || PLAYER_ENVIRONMENTS[0];
  let h = `<div class="top"><div class="brand">${EQ(!audio.paused && !!cur())} ISyMusic</div><button class="chip-pill" data-pref="look" aria-label="Cambiar ambiente visual">${esc(envObj.name)}</button></div><h1>${hi}</h1>${importBanner()}`;
  if (!all.length) return h + emptyLib();
  const lead = cur() || S.tracks.get(S.history[0]) || sorted(all, 'added')[0];
  if (lead) h += homeHero(lead);
  h += `<div class="quick"><button data-act="shuffleAll">${I.shuffle} Aleatorio</button><button data-act="favs">${I.heart} Favoritos</button></div>`;
  const hist = S.history.map((id) => S.tracks.get(id)).filter(Boolean);
  const seen = new Set(), recentPlayed = hist.filter((t) => !seen.has(t.id) && seen.add(t.id)).slice(0, 12);
  if (recentPlayed.length) h += `<h3>Continuar escuchando</h3><div class="rail">${recentPlayed.map((t) => tile(t.title, t.artist, t, `data-play="${esc(t.id)}" data-ctx="recent"`)).join('')}</div>`, ctxLists.recent = recentPlayed.map((t) => t.id);
  const added = sorted(all, 'added').slice(0, 12);
  ctxLists.added = added.map((t) => t.id);
  h += `<h3>Añadidas recientemente</h3><div class="rail">${added.map((t) => tile(t.title, t.artist, t, `data-play="${esc(t.id)}" data-ctx="added"`)).join('')}</div>`;
  const favs = all.filter((t) => t.fav);
  if (favs.length) h += `<h3>Favoritos <button data-act="favs">Ver todo</button></h3>${rows(favs.slice(0, 5), 'favs5')}`;
  const plays = new Map(); for (const t of all) if (t.plays) { const a = t.artist || '—'; plays.set(a, (plays.get(a) || 0) + t.plays); }
  const topA = [...plays.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  if (topA.length) h += `<h3>Artistas frecuentes</h3><div class="rail">${topA.map(([a]) => tile(a, 'Artista', all.find((t) => t.artist === a), `data-open="artist" data-key="${esc(a)}"`, true)).join('')}</div>`;
  if (hist.length) h += `<h3>Historial</h3>${rows(hist.slice(0, 8), 'hist')}`;
  return h;
}

function renderLibrary() {
  if (S.sub) return renderSub();
  const segs = [['songs', 'Canciones'], ['artists', 'Artistas'], ['albums', 'Álbumes'], ['playlists', 'Playlists'], ['folders', 'Carpetas'], ['favs', 'Favoritos']];
  let h = `<div class="top"><div class="brand">${EQ(false)} ISyMusic</div><button class="ic" data-act="import" aria-label="Importar">${I.plus}</button></div><h1>Biblioteca</h1>${importBanner()}`;
  h += `<div class="chips">${segs.map(([k, l]) => `<button class="chip ${S.libSeg === k ? 'on' : ''}" aria-pressed="${S.libSeg === k}" data-seg="${k}">${l}</button>`).join('')}</div>`;
  if (!S.tracks.size) return h + emptyLib();
  const seg = S.libSeg;
  if (seg === 'songs' || seg === 'favs') {
    const arr = sorted(seg === 'favs' ? list().filter((t) => t.fav) : list());
    h += `<div class="tools lib-tools">
      <span>${songCount(arr.length)}</span>
      <div class="lib-view-modes" role="group" aria-label="Modo visual de biblioteca">
        ${LIBRARY_VIEW_MODES.map((m) => `<button type="button" class="lib-mode-btn ${S.vis.libView === m.id ? 'on' : ''}" aria-pressed="${S.vis.libView === m.id}" data-lib-view="${m.id}" title="${esc(m.description)}">${esc(m.name)}</button>`).join('')}
      </div>
      <select data-sort aria-label="Ordenar canciones">${[['added', 'Recientes'], ['title', 'Título'], ['artist', 'Artista'], ['duration', 'Duración']].map(([k, l]) => `<option value="${k}" ${S.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
    </div>`;
    if (!arr.length) return h + `<div class="empty"><b>Sin favoritos todavía</b>Toca el corazón en el reproductor para guardar canciones aquí.</div>`;
    h += `<div class="quick" style="margin-bottom:10px"><button data-act="playCtx" data-ctx="lib">${I.play} Reproducir</button><button data-act="shuffleCtx" data-ctx="lib">${I.shuffle} Aleatorio</button></div>`;
    if (S.sort === 'title' || S.sort === 'artist') azMap = azFirst(arr.map((t) => S.sort === 'title' ? t.title : t.artist || 'Artista desconocido'));
    return h + rows(arr, 'lib', !!azMap);
  }
  if (seg === 'artists') { const g = groupBy('artist'); azMap = azFirst(g.map(([a]) => a)); return h + `<div class="grid artist-constellation-grid" data-azlist>${g.map(([a, ts]) => tile(a, `${songCount(ts.length)}`, ts.find((t) => t.hasCover) || ts[0], `data-open="artist" data-key="${esc(a)}"`, true)).join('')}</div>`; }
  if (seg === 'albums') {
    const g = albumGroups(list());
    if (!g.length) return h + `<div class="empty"><b>Sin álbumes</b>Tus archivos no traen etiqueta de álbum. Aparecerán aquí cuando la tengan.</div>`;
    azMap = azFirst(g.map((a) => a.name));
    return h + `<div class="grid album-sleeve-grid" data-azlist>${g.map(albumTile).join('')}</div>`;
  }
  if (seg === 'folders') return h + `<div class="rows">${groupBy('folder').map(([f, ts]) => `<button class="row" data-open="folder" data-key="${esc(f)}"><div class="cover gen" style="--h:${hue(f)}"><span>/</span></div><div class="tx"><b>${esc(f)}</b><span>${songCount(ts.length)}</span></div></button>`).join('')}</div>`;
  if (seg === 'playlists') {
    h += `<button class="row" data-act="newPl"><div class="cover gen" style="--h:140"><span>+</span></div><div class="tx"><b>Nueva playlist</b><span>Crea una lista con tus canciones</span></div></button>`;
    return h + S.playlists.map((p) => `<button class="row" data-open="playlist" data-key="${esc(p.id)}">${coverHTML(S.tracks.get(p.trackIds[0]))}<div class="tx"><b>${esc(p.name)}</b><span>${songCount(p.trackIds.length)}</span></div></button>`).join('');
  }
  return h;
}

const albumTile = (a) => tile(a.name, a.artist, a.tracks.find((t) => t.hasCover) || a.tracks[0], `data-open="album" data-key="${esc(a.key)}"`);
function openAlbum(t) { const a = albumOf(list(), t); if (a) openGroup('album', a.key); }
function subTracks() { return groupTracks(S.sub.kind, S.sub.key); }
function groupTracks(kind, key) {
  if (kind === 'playlist') { const p = S.playlists.find((x) => x.id === key); return { name: p ? p.name : 'Playlist', ts: p ? p.trackIds.map((i) => S.tracks.get(i)).filter(Boolean) : [] }; }
  if (kind === 'album') {
    // Editing a track can change the credit of an open album; fall back to its title.
    const all = albumGroups(list()), name = JSON.parse(key)[0];
    const album = all.find((a) => a.key === key) || all.find((a) => a.name === name);
    return { name, artist: album?.artist || '', ts: album?.tracks || [] };
  }
  const ts = list().filter((t) => kind === 'artist' ? (t.albumArtist || t.artist || 'Artista desconocido') === key || t.artist === key : (t.folder || 'Importadas') === key);
  return { name: key, ts: sorted(ts, 'title') };
}
function renderSub() {
  const { kind, key } = S.sub; const { name, ts } = subTracks();
  const lead = ts.find((t) => t.hasCover) || ts[0];
  const label = { artist: 'Artista', album: 'Álbum', folder: 'Carpeta', playlist: 'Playlist' }[kind];
  let h = `<div class="top"><button class="ic" data-act="back" aria-label="Volver"><svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg></button>${kind === 'playlist' ? `<button class="ic" data-act="delPl" data-key="${esc(key)}" aria-label="Borrar playlist">${I.trash}</button>` : ''}</div>`;
  h += `<div style="display:flex;gap:16px;align-items:flex-end;margin:6px 0 18px">${lead ? coverHTML(lead, kind === 'artist' ? 'sub-cover round' : 'sub-cover') : ''}<div style="min-width:0"><div class="sub">${label}</div><h1 style="margin:2px 0 4px;font-size:24px;overflow-wrap:anywhere">${esc(name)}</h1><div class="sub">${songCount(ts.length)} · ${fmt(ts.reduce((a, t) => a + (t.duration || 0), 0))}</div></div></div>`;
  if (!ts.length) return h + `<div class="empty"><b>Lista vacía</b>Añade canciones desde el menú ··· de cualquier canción.</div>`;
  h += `<div class="quick" style="margin-bottom:10px"><button data-act="playCtx" data-ctx="sub">${I.play} Reproducir</button><button data-act="shuffleCtx" data-ctx="sub">${I.shuffle} Aleatorio</button></div>`;
  return h + rows(ts, 'sub');
}

function renderSearch() {
  const isYt = YT.state.mode === 'youtube';
  const ph = isYt ? 'Buscar o pegar URL' : 'Buscar en tu biblioteca';
  const val = isYt ? YT.state.query : S.q;
  let h = `<h1>Buscar</h1><div class="chips" role="tablist" aria-label="Origen de búsqueda"><button type="button" class="chip${!isYt ? ' on' : ''}" role="tab" aria-selected="${!isYt}" data-search-src="local">Local</button><button type="button" class="chip${isYt ? ' on' : ''}" role="tab" aria-selected="${isYt}" data-search-src="youtube">YouTube</button></div><div class="searchbox"><form id="qform"><label>${'<svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg>'}<input id="q" type="search" aria-label="${isYt ? 'Buscar en YouTube' : 'Buscar en tu biblioteca'}" placeholder="${ph}" value="${esc(val)}" autocomplete="off" autocorrect="off" spellcheck="false">${isYt ? `<button type="submit" class="yt-go">Ir</button>` : ''}</label></form></div><div id="results"></div>`;
  return h;
}
function renderResults() {
  const box = $('#results'); if (!box) return;
  if (YT.state.mode === 'youtube') { box.innerHTML = YT.renderPanel(); return; }
  const q = norm(S.q);
  if (!q) {
    const g = groupBy('artist').slice(0, 30);
    box.innerHTML = g.length ? `<h3>Explorar artistas</h3><div class="grid">${g.map(([a, ts]) => tile(a, `${songCount(ts.length)}`, ts.find((t) => t.hasCover) || ts[0], `data-open="artist" data-key="${esc(a)}"`, true)).join('')}</div>` : emptyLib();
    return hydrate(box);
  }
  const terms = q.split(' ');
  const hit = (s) => terms.every((w) => s.includes(w));
  const songs = list().filter((t) => hit(t._n));
  const artists = groupBy('artist').filter(([a]) => hit(norm(a))).slice(0, 10);
  const albums = albumGroups(list()).filter((a) => hit(norm(a.name))).slice(0, 10);
  const pls = S.playlists.filter((p) => hit(norm(p.name)));
  let h = '';
  if (artists.length) h += `<h3>Artistas</h3><div class="rail">${artists.map(([a, ts]) => tile(a, 'Artista', ts.find((t) => t.hasCover) || ts[0], `data-open="artist" data-key="${esc(a)}"`, true)).join('')}</div>`;
  if (albums.length) h += `<h3>Álbumes</h3><div class="rail">${albums.map(albumTile).join('')}</div>`;
  if (pls.length) h += `<h3>Playlists</h3>${pls.map((p) => `<button class="row" data-open="playlist" data-key="${esc(p.id)}">${coverHTML(S.tracks.get(p.trackIds[0]))}<div class="tx"><b>${esc(p.name)}</b><span>${songCount(p.trackIds.length)}</span></div></button>`).join('')}`;
  if (songs.length) h += `<h3>Canciones</h3>${rows(sorted(songs, 'title').slice(0, 200), 'search')}`;
  box.innerHTML = h || `<div class="empty"><pre>  ( · _ · )\n   &lt;)   )&gt;\n    /   \\</pre><b>Sin resultados para "${esc(S.q)}"</b>Prueba con otra palabra o revisa la ortografía.</div>`;
  hydrate(box);
}

const settingLinks = { control:'assistant', extended:'assistant', write:'assistant', imports:'downloads', devices:'sync', updates:'updates' };
function readSettingLink() {
  const target = location.hash.match(/^#ajustes\/(control|extended|write|imports|devices|updates)$/)?.[1];
  if (!target) return false;
  S.tab = 'settings';
  S.sub = { pref:settingLinks[target], target };
  history.replaceState(history.state, '', location.pathname + location.search);
  return true;
}
window.addEventListener('hashchange', () => { if (readSettingLink()) render(); });
function openPref(pref) {
  S.sub = { pref, prev:S.tab === 'settings' ? S.sub : null, top:S.tab === 'settings' ? view.scrollTop : 0,
    query:view.querySelector('[data-pref-search]')?.value || '' };
  S.tab = 'settings';
  return render().then(() => prefBar.querySelector('h1')?.focus({preventScroll:true}));
}
async function backPref() {
  const { prev, top, query, pref } = S.sub;
  S.sub = prev || null;
  await render();
  const input = view.querySelector('[data-pref-search]');
  if (input && query) { input.value = query; filterPrefs(view, norm); }
  view.scrollTop = top || 0;
  view.querySelector('[data-pref="'+pref+'"]')?.focus({preventScroll:true});
}
view.addEventListener('input', e => {
  if (e.target.matches('[data-pref-search]')) filterPrefs(view, norm);
});
async function renderSettings() {
  const key = S.sub?.pref;
  const update = describeUpdate(updater.st, BUILD);
  if (!key) return `<div class="prefs">${importBanner()}${prefIndex({linked:musicSync.linked(), update:update.canApply, pending:E.review.length})}</div>`;
  const page = content => `<div class="prefs pref-detail" data-pref-page="${key}">${importBanner()}${content}</div>`;
  switch (key) {
    case 'sync':
    case 'downloads': return page(musicSync.section(key));
    case 'assistant': return page(`${musicSync.section(key)}
      <div class="gtitle">Recomendaciones</div><div class="group">
      <button class="it" data-tab-jump="discovery"><b>Abrir Discovery</b><span>${DS.key && DS.relay ? 'Ver sugerencias' : 'Configurar'} ›</span></button></div>
      <p>Discovery recomienda música con los datos que decidas compartir. Se configura por separado de ChatGPT.</p>`);
    case 'privacy': return page(`<div class="group">
      <button class="it pref-switch" role="switch" aria-checked="${!DS.statsOff}" data-act="dsStats"><div><b>Registrar mis escuchas</b><small>Guarda lo que escuchas para tus estadísticas. Si vinculas tu PC, también recibe las nuevas escuchas.</small></div><i></i></button>
      </div>${musicSync.section(key)}
      <div class="gtitle">Discovery</div><div class="group"><button class="it" data-tab-jump="discovery"><b>Revisar historial y acceso</b><span>Discovery ›</span></button></div>`);
    case 'playback': return page(`<div class="group">
      <button class="it pref-switch" role="switch" aria-checked="${S.shuffle}" data-order><div><b>Orden aleatorio</b><small>Mezcla el orden de la cola actual.</small></div><i></i></button></div>
      <div class="gtitle">Repetir</div><div class="group">
      ${Object.entries({off:'No repetir',all:'Toda la cola',one:'La canción actual'}).map(([id,text]) => `<button class="it" data-repeat="${id}" aria-pressed="${S.repeat===id}">${text}<span>${S.repeat===id?'✓':''}</span></button>`).join('')}
      </div><p>Usa los botones de volumen de tu dispositivo para ajustar el sonido.</p>${HAS_EQ ? eqHTML() : ''}${hapticsHTML()}`);
    case 'youtube': return page(YT.renderSettingsGroup());
    case 'look': {
      const curEnv = PLAYER_ENVIRONMENTS.find(x => x.id === S.vis.environment) || PLAYER_ENVIRONMENTS[0];
      const curQual = QUALITY_TIERS[S.vis.quality] || QUALITY_TIERS.dynamic;
      return page(`
  <div class="group vis-settings">
    <div class="it" style="display:block">
      <div class="vis-sec-head"><b>Colores de la app</b><span>${esc(VISUAL_DIRECTIONS[S.vis.direction]?.name || 'Grafito')}</span></div>
      <div class="vis-dir-grid" role="group" aria-label="Colores de la app">
        ${Object.values(VISUAL_DIRECTIONS).map((d) => `<button type="button" class="vis-dir-card ${S.vis.direction === d.id ? 'on' : ''}" aria-pressed="${S.vis.direction === d.id}" data-vis-dir="${d.id}">
          <span class="vis-swatches"><i style="background:${d.bg}"></i><i style="background:${d.accent}"></i><i style="background:${d.accent2}"></i></span>
          <b>${esc(d.name)}</b>
          <small>${{kinetica:'Con naranja cálido',editorial:'Con esquinas rectas',cosmos:'Con bordes redondeados'}[d.id]}</small>
        </button>`).join('')}
      </div>
    </div>
    <div class="it" style="display:block">
      <div class="vis-sec-head"><b>Fondo al reproducir</b><span>${esc(curEnv.name)}</span></div>
      <div class="chips" style="margin:8px 0 6px;padding:0">
        ${PLAYER_ENVIRONMENTS.map((e) => `<button type="button" class="chip env-chip ${S.vis.environment === e.id ? 'on' : ''}" aria-pressed="${S.vis.environment === e.id}" data-vis-env="${e.id}">${envGlyphSVG(e.id)}${esc(e.name)}</button>`).join('')}
      </div>
      <div class="sub">${{
        cover_wall:'La portada se mueve suavemente al ritmo de la música.',
        liquid_crystal:'Toca la portada para crear ondas de agua.',
        obsidian:'Toca el vitral para abrir grietas de luz.',
        plasma:'Las líneas de luz se curvan hacia tu dedo.',
        procedural_smoke:'Toca el fondo para soltar tinta y chispas del color de la portada.',
        deep_space:'Toca el fondo para poner planetas en órbita.',
        chrome:'Cada toque deja una huella en el metal líquido.',
        sound_spectrum:'Desliza el dedo para cambiar el rumbo de los trazos.',
        editorial_minimal:'La portada se convierte en un relieve de líneas elásticas.',
      }[curEnv.id] || esc(curEnv.description)}</div>
    </div>
    <div class="it" style="display:block">
      <div class="vis-sec-head"><b>Efectos y batería</b><span>${esc(curQual.name)}${S.vis.qualityAuto ? ' · Auto' : ''}</span></div>
      <div class="chips" style="margin:8px 0 6px;padding:0">
        ${Object.values(QUALITY_TIERS).map((q) => `<button type="button" class="chip ${S.vis.quality === q.id ? 'on' : ''}" aria-pressed="${S.vis.quality === q.id}" data-vis-qual="${q.id}">${esc(q.name)}</button>`).join('')}
      </div>
      <div class="sub">${{minimal:'Ahorra batería con un fondo sencillo.',dynamic:'Equilibra movimiento y consumo de batería.',immersive:'Movimientos más fluidos con mayor consumo de batería.'}[curQual.id]} Los efectos se pausan al bloquear la pantalla.</div>
    </div>
  </div>
      `);
    }
    case 'library': {
      const all = list(), used = all.reduce((a,t) => a + (t.size || 0), 0), dups = findDupes();
      let est = {}, persisted = false;
      try { est = await navigator.storage.estimate(); persisted = await navigator.storage.persisted?.(); } catch {}
      const pct = est.quota ? Math.min(100, (est.usage / est.quota) * 100) : 0;
      return page(`
  <div class="gtitle">En este dispositivo</div>
  <div class="group">
    <button class="it" data-act="import"><b>Importar música</b><span>${I.importI}</span></button>
    <div class="it"><b>Canciones</b><span>${all.length}</span></div>
    <div class="it"><b>Espacio de la biblioteca</b><span>${bytes(used)}</span></div>
    <button class="it" data-act="dupes"><b>Posibles duplicados</b><span>${dups.length ? countLabel(dups.length, 'grupo') : 'Ninguno'}</span></button>
  </div>
  <div class="gtitle">Portadas y datos</div>
  <div class="group">
    ${enrichStatus()}
    <button class="it" data-act="enrichMissing"><b>Buscar datos que faltan</b><span>Sin álbum o portada</span></button>
    <button class="it" data-act="enrichAll"><b>Buscar en toda la biblioteca</b><span>${all.length}</span></button>
    ${E.review.length ? `<button class="it" data-act="review"><b>Revisar pendientes</b><span>${E.review.length}</span></button>` : ''}
    <button class="it pref-switch" role="switch" aria-checked="${useItunes()}" data-act="enrichItunes"><b>Buscar también en iTunes</b><i></i></button>
    <div class="it" style="display:block;color:var(--tx2);font-size:13px">Consulta MusicBrainz y Cover Art Archive${useItunes() ? ' y, si no encuentra la canción o la portada, iTunes' : ''}, enviando solo título, artista y duración. El audio se queda aquí. Puedes restaurar los datos originales.</div>
  </div>
  <div class="gtitle">Copia de seguridad</div>
  <div class="group">
    <button class="it" data-act="export"><b>Guardar catálogo</b><span>Favoritos, playlists, historial</span></button>
    <button class="it" data-act="restore"><b>Restaurar catálogo</b><span>.json</span></button>
  </div>
  <p>La copia guarda favoritos, listas e historial. Conserva tus archivos de audio por separado.</p>
  <div class="gtitle">Espacio disponible</div>
  <div class="group">
    <div class="it"><b>Usado por la app</b><span>${est.usage ? bytes(est.usage) : '—'} de ${est.quota ? bytes(est.quota) : '—'}</span></div>
    <div class="bar"><i style="width:${pct}%"></i></div>
    <div class="it"><b>Protección contra borrado automático</b><span>${persisted ? 'Activa' : navigator.storage?.persist ? 'Sin activar' : 'No disponible'}</span></div>
    ${persisted || !navigator.storage?.persist ? '' : `<button class="it" data-act="persist"><b>Pedir protección</b><span>Al navegador</span></button>`}
  </div>
  <div class="group"><button class="it danger" data-act="wipe"><b>Borrar biblioteca de la app</b><span>Conserva los originales</span></button></div>`);
    }
    case 'updates': {
      const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
      const state = { unsupported:'No disponible en este navegador', error:'No se pudo comprobar', ready:'Lista para instalar',
        downloading:'Descargando…', published:'Preparando descarga…', checking:'Buscando…', current:'Al día', idle:'Sin comprobar' };
      return page(`<div class="group"><div class="it"><b>ISyMusic</b><span>Versión ${esc(BUILD.version)}</span></div>
      <div class="it"><b>Actualización</b><span>${state[update.status]}</span></div>
    <div class="btnrow"><button class="btn ghost" data-act="updCheck">${updater.st.checking ? '<span class="spin" id="uspin">⠋</span>' : ''}Buscar actualizaciones</button>${describeUpdate(updater.st, BUILD).canApply ? '<button class="btn" data-act="updApply">Aplicar actualización</button>' : ''}</div></div>
      <p>${installed ? 'ISyMusic está instalada en tu pantalla de inicio.' : 'En Safari, toca Compartir y elige «Añadir a pantalla de inicio» para abrir ISyMusic como una app.'}</p>`);
    }
    case 'advanced': {
      const backend = await audioBackend();
      const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
      return page(`<div class="group"><button class="it" data-pref="sync"><b>Servidor y sincronización</b><span>ISyMCP ›</span></button></div>
  <div class="gtitle">Diagnóstico</div>
  <div class="group diag">
    <div class="it"><b>Versión</b><span class="m">${esc(BUILD.version)}</span></div>
    <div class="it"><b>Build</b><span class="m">${esc(shortOf(BUILD))}</span></div>
    <div class="it"><b>Fecha del build</b><span>${BUILD.builtAt ? esc(new Date(BUILD.builtAt).toLocaleString()) : 'desarrollo'}</span></div>
    <div class="it"><b>Caché activa</b><span class="m">${esc(BUILD.cache)}</span></div>
    <div class="it"><b>Service Worker</b><span class="m">${esc(swText())}</span></div>
    <div class="it"><b>Actualización</b><span class="pill ${updPill()}">${esc(describeUpdate(updater.st, BUILD).text)}</span></div>
    ${updater.st.serverBuild && updater.st.serverBuild.sha !== BUILD.sha ? `<div class="it"><b>Build publicado</b><span class="m">${esc(shortOf(updater.st.serverBuild))}</span></div>` : ''}
    <div class="it"><b>Instalada en inicio</b><span>${standalone ? 'Sí' : 'No'}</span></div>
    ${standalone ? '' : `<div class="it" style="display:block;color:var(--tx2);font-size:13px">En Safari: botón Compartir → «Añadir a pantalla de inicio». Así se abre a pantalla completa y conserva tu biblioteca.</div>`}
    <div class="it"><b>Almacenamiento</b><span>${backend === 'opfs' ? 'OPFS' : 'IndexedDB'}</span></div>
    <div class="it"><b>Motor de audio</b><span class="m">${esc(engineText())}</span></div>
    <div class="btnrow"><button class="btn ghost" data-act="copyDiag">Copiar diagnóstico</button></div>
    ${ERRLOG.length ? `<button class="it" data-act="errLog"><b>Errores de reproducción recientes</b><span>${ERRLOG.length}</span></button>` : ''}
    <div class="it"><b>Bitácora de ciclo de vida (opt-in)</b><span>${LIFE.enabled ? `Activa (${LIFE.count})` : 'Desactivada'}</span></div>
    <div class="btnrow"><button class="btn ghost" data-act="lifeToggle">${LIFE.enabled ? 'Desactivar bitácora' : 'Activar bitácora'}</button><button class="btn ghost" data-act="lifeExport">Exportar JSON ciclo de vida</button>${LIFE.count ? '<button class="btn ghost" data-act="lifeClear">Limpiar</button>' : ''}</div>
  </div>
  <div class="gtitle">Conexión con AppLoader</div>
  <div class="group">
    <div class="it"><b>Túnel Companion M0b (AppLoader)</b><span>${M0B.state.nativeHost ? 'Host nativo (Plan B)' : (M0B.state.paired ? 'Emparejado' : 'Sin emparejar')}</span></div>
    ${M0B.state.lastResult ? `<div class="it"><b>Resultado</b><span>${esc(M0B.state.lastResult)}</span></div>` : ''}
    ${M0B.state.lastError ? `<div class="it danger"><b>Error</b><span>${esc(M0B.state.lastError)}</span></div>` : ''}
    <div class="btnrow">
      ${M0B.state.nativeHost ? `<button type="button" class="btn" data-m0b="nativePing">Probar conexión nativa</button>` : `<button type="button" class="btn ghost" data-m0b="pair">${M0B.state.paired ? 'Reemparejar' : 'Emparejar con AppLoader'}</button>`}
      ${!M0B.state.nativeHost && M0B.state.paired ? `<button type="button" class="btn ghost" data-m0b="ping">Probar conexión</button><button type="button" class="btn ghost" data-m0b="revoke">Revocar</button>` : ''}
      ${!M0B.state.nativeHost ? `<a class="btn ghost" href="${COMPANION_SCHEME_HELLO}">Abrir AppLoader</a>` : ''}
    </div>
    <div class="it" style="display:block;color:var(--tx2);font-size:.8125rem">Prueba la comunicación entre apps con datos de ejemplo. Safari puede bloquear la conexión local.</div>
  </div>
      `);
    }
  }
}

let renderSeq = 0;
let chatPage;
// Volver a la lista original, incluso si se abrió desde una búsqueda o un carrusel.
function openGroup(kind, key) {
  const origin = S.sub?.origin || {
    tab: S.tab, top: S.sub ? 0 : view.scrollTop,
    rails: Array.from(view.querySelectorAll('.rail'), el => el.scrollLeft),
    rows: view.querySelectorAll('.row[data-play]').length,
  };
  go('library', { kind, key, origin });
}
function backToList() {
  const origin = S.sub?.origin;
  S.tab = origin?.tab || 'library';
  S.sub = null;
  return render(false, origin);
}
async function render(keepScroll, origin) {
  const my = ++renderSeq;
  // Salir de Buscar quita de la pantalla el reproductor oficial de YouTube: se cierra también su estado.
  // Si no, al volver aparecía un recuadro vacío y el botón de la pantalla bloqueada no respondía.
  if (S.tab !== 'search' && YT.state.playing) YT.destroyPlayer();
  const y = view.scrollTop;
  rowsKeep = origin?.rows ?? (keepScroll ? view.querySelectorAll('.row[data-play]').length : 0);
  pendingRows.clear(); moreIO.disconnect();
  ctxLists = Object.fromEntries(Object.entries(ctxLists).filter(([k]) => k === 'queueSrc'));
  azMap = null;
  const r = { home: renderHome, library: renderLibrary, search: renderSearch, settings: renderSettings, discovery: renderDiscovery, chat: () => '' }[S.tab];
  const html = await r();
  if (my !== renderSeq) return; // un render más reciente ya tomó el control
  const search = keepScroll && view.querySelector('[data-pref-search]');
  const secret = keepScroll && view.querySelector('[data-sync-key]');
  const youtubeDetails = keepScroll && view.querySelector('[data-pref-page="youtube"] details[open]');
  const focused = document.activeElement;
  const restoreFocus = keepScroll && focused?.closest('.prefs') &&
    ['sync','vis-dir','vis-env','vis-qual','repeat','order','act'].find(k => focused.hasAttribute('data-'+k));
  // Keep the header out of the scrollport, including during iOS rubber-banding.
  const page = S.tab === 'settings' && S.sub?.pref;
  prefBar.hidden = !page;
  $('#screen').classList.toggle('with-pref-header', !!page);
  if (!page) prefBar.replaceChildren();
  else if (!keepScroll || !prefBar.firstChild) prefBar.innerHTML = prefHeader(page, S.sub.prev?.pref);
  const chatting = S.tab === 'chat';
  document.body.classList.toggle('in-chat', chatting);
  if (chatting) {
    chatPage ??= createChatPage(chatPlayer());
    if (!chatPage.root.isConnected) view.replaceChildren(chatPage.root);
    chatPage.enter();
  } else {
    chatPage?.leave();
    view.innerHTML = html;
  }
  if (youtubeDetails) view.querySelector('[data-pref-page="youtube"] details')?.setAttribute('open','');
  for (const [field,old] of [['pref-search',search],['sync-key',secret]]) {
    const input = old && view.querySelector('[data-'+field+']');
    if (input) {
      input.replaceWith(old);
      if (field === 'pref-search') filterPrefs(view, norm);
      if (old === focused) old.focus({preventScroll:true});
    }
  }
  if (restoreFocus) view.querySelector('[data-'+restoreFocus+'="'+CSS.escape(focused.getAttribute('data-'+restoreFocus))+'"]')?.focus({preventScroll:true});
  document.body.classList.remove('c3d-lock');
  if (S.tab === 'search') { renderResults(); }
  hydrate(view);
  mountConstellation();
  azRail.update();
  document.querySelectorAll('#tabs button').forEach((b) => { const on = b.dataset.tab === S.tab; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  for (const chip of view.querySelectorAll('.chips .chip.on')) {
    const strip = chip.parentElement;
    strip.scrollLeft = chip.offsetLeft - (strip.clientWidth - chip.offsetWidth) / 2;
  }
  if (origin) view.querySelectorAll('.rail').forEach((el, i) => { el.scrollLeft = origin.rails[i] || 0; });
  view.scrollTop = origin?.top ?? (keepScroll ? y : 0);
  if (S.tab === 'settings' && S.sub?.target) {
    const target = view.querySelector('[data-sync="'+S.sub.target+'"]') ||
      (S.sub.target === 'write' && view.querySelector('[data-sync="extended"]')) ||
      view.querySelector('[data-pref="sync"]');
    if (target) {
      target.classList.add('pref-target');
      target.focus({preventScroll:true});
      target.scrollIntoView({block:'nearest'});
    } else prefBar.querySelector('h1')?.focus({preventScroll:true});
    delete S.sub.target;
  }
}
// refresco ligero: sólo marcas de "sonando" en filas
function refreshRows() {
  const c = cur();
  const hero = view.querySelector('.atelier-hero');
  if (hero && c) {
    if (hero.dataset.play !== c.id) hero.outerHTML = homeHero(c);
    else {
      hero.querySelector('.atelier-kicker').textContent = homeStatus(true);
      hero.setAttribute('aria-label', (audio.paused ? 'Escuchar ' : 'Pausar ') + c.title);
    }
  }
  view.querySelectorAll('.row[data-play]').forEach((el) => {
    const is = c && el.dataset.play === c.id;
    if (is !== el.classList.contains('cur')) {
      const t = S.tracks.get(el.dataset.play); if (!t) return; // fila de un id ya migrado: la repinta render()
      el.outerHTML = row(t, el.dataset.ctx);
    } else if (is) el.classList.toggle('paused', audio.paused);
  });
  hydrate(view);
  view.querySelector('.brand .eq')?.classList.toggle('anim', !audio.paused && S.tab === 'home');
}

// ---------------- importación ----------------
const SPIN = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';
const importLock = createExclusive();
let canPickMusic = false;
function chooseImport() {
  if (!canPickMusic) return $('#picker').click();
  if (importLock.busy) return toast('Espera a que termine la importación');
  const m = document.createElement('div');
  m.className = 'menu';
  m.innerHTML = `<div role="dialog" aria-label="Importar música">
    <div class="mh"><b>Importar música</b></div>
    <button class="mi" data-from="music">${I.disc} Desde Música o iTunes</button>
    <button class="mi" data-from="files">${I.importI} Desde Archivos</button>
    <button class="mi" data-from="cancel">Cancelar</button></div>`;
  document.body.append(m); focusMenu(m);
  m.addEventListener('click', async e => {
    const from = e.target.closest('button')?.dataset.from;
    if (!from && e.target !== m) return;
    closeMenus();
    if (from === 'files') return $('#picker').click();
    if (from !== 'music') return;
    try {
      await importLock.run(() => withMusicSelection(native, items => importBatch(items, true)));
    } catch (error) { alert((error.code || 'MUSIC') + ' · ' + error.message); }
  });
}
async function importFiles(files) {
  files = [...files];
  if (!files.length) return;
  if (importLock.busy) return toast('Ya hay una importación en curso; espera a que termine');
  return importLock.run(() => importBatch(files));
}
async function importBatch(files, fromMusic = false) {
  try { await navigator.storage?.persist?.(); } catch {}
  S.importing = { done: 0, total: files.length, dup: 0, fixed: 0, bad: 0, errors: [] };
  let f = 0; const spinT = setInterval(() => { const el = $('#spin'); if (el) el.textContent = SPIN[f++ % SPIN.length]; }, 90);
  render(true);
  // SHA de versiones anteriores de pistas editadas: reimportar el archivo original no la duplica.
  const aliases = new Set(list().flatMap((t) => t.prevIds || []));
  // iOS puede generar bytes distintos al volver a exportar la misma pista.
  const byMusicID = new Map(fromMusic ? list().filter(t => t.musicID).map(t => [t.musicID, t]) : []);
  for (const entry of files) {
    try {
      const known = fromMusic && entry.id && byMusicID.get(entry.id);
      if (known && (await loadAudio(known).catch(() => null))?.size === known.size) { S.importing.dup++; continue; }
      const { file, meta } = fromMusic ? await readMusicItem(native, entry) : { file: entry };
      if (!/^audio\/|^video\/mp4/.test(file.type) && !/\.(m4a|mp3|mp4|aac|wav|flac|ogg|opus|alac|m4b)$/i.test(file.name)) { S.importing.bad++; S.importing.errors.push(`${file.name}: formato no reconocido`); continue; }
      assertMediaFile(file);
      const id = await sha256File(file);
      if (S.tracks.has(id) || aliases.has(id)) {
        const st = await repairAudio(S.tracks.get(id), file, { loadAudio, removeAudio, saveAudio, room: () => hasSpace(navigator.storage, file.size) });
        if (st) { const t = S.tracks.get(id); t.storage = st; await db.replaceTrack(strip(t)); if (playErr?.trackId === id) { clearPlayError(); loader.invalidate(); } S.importing.fixed++; }
        else S.importing.dup++;
        continue;
      }
      if (!await hasSpace(navigator.storage, file.size)) throw new Error('Almacenamiento insuficiente');
      const m = Object.assign(await readMetaInWorker(file), meta);
      const dir = (file.webkitRelativePath || '').split('/').slice(0, -1).join('/');
      const container = sniffContainer(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
      // Audio -> portada -> catálogo; si falla un paso se revierte lo escrito por ESTA importación.
      const t = await commitTrack({ id, file, meta: m, deps: {
        saveAudio, removeAudio, putCover: (k, b) => db.put('covers', b, k), delCover: (k) => db.del('covers', k), putTrack: (x) => db.put('tracks', strip(x)),
        canReclaimOrphan: async (oid) => {
          if (await db.get('tracks', oid)) return false;
          const pend = await db.get('kv', 'rehash').catch(() => null);
          if (pend && (pend.newId === oid || pend.oldId === oid)) return false;
          return true;
        },
      }, build: (storage) => ({
        ...(fromMusic && entry.id ? { musicID: entry.id } : {}),
        id, title: m.title, artist: m.artist, album: m.album, albumArtist: m.albumArtist, genre: m.genre, year: m.year, trackNo: m.trackNo, discNo: m.discNo,
        duration: m.duration, format: (file.name.split('.').pop() || '').toLowerCase(), mime: file.type, container, size: file.size,
        fileName: file.name, filenameFallback: m.filenameFallback, folder: dir || '', hasCover: !!m.cover, addedAt: Date.now(), storage,
        fav: false, plays: 0, lastPlayed: 0, sourceId: (file.name.match(/\[([A-Za-z0-9_-]{6,})\]/) || [])[1] || '',
      }) });
      t._n = searchKey(t);
      S.tracks.set(id, t);
      if (t.musicID) byMusicID.set(t.musicID, t);
    } catch (e) {
      S.importing.errors.push(`${entry.name}: ${e.code ? e.code + " · " : ""}${e.message || e}`);
      if (/insuficiente/.test(e.message)) { toast('Almacenamiento insuficiente: importación detenida'); break; }
    } finally {
      S.importing.done++;
      const el = view.querySelector('.importing div');
      if (el) el.textContent = `Importando ${S.importing.done}/${S.importing.total}${S.importing.dup ? ` · ${S.importing.dup} ya estaban` : ''}${S.importing.bad ? ` · ${S.importing.bad} no compatibles` : ''}`;
    }
  }
  clearInterval(spinT);
  scanPalettes();
  const r = S.importing; S.importing = null;
  const added = r.done - r.dup - r.fixed - r.errors.length;
  if (added > 0) musicSync.dirty();
  toast(`${countLabel(Math.max(0, added), 'añadida')}${r.fixed ? ` · ${countLabel(r.fixed, 'recuperada')}` : ''}${r.dup ? ` · ${countLabel(r.dup, 'duplicada omitida', 'duplicadas omitidas')}` : ''}${r.errors.length ? ` · ${r.errors.length} con error` : ''}`);
  if (r.errors.length) console.warn('import errors', r.errors), (S.lastErrors = r.errors);
  render(true);
  if (fromMusic && r.errors.length) alert(r.errors.slice(0, 3).join('\n') + (r.errors.length > 3 ? '\nMás errores en esta importación' : ''));
}
const strip = (t) => { const { _n, ...rest } = t; return rest; };

function findDupes() {
  // Mismo título+artista normalizado pero distinto archivo. NO se tratan como iguales
  // si el título indica versión distinta (remix, live, remaster…): esas ya difieren en el título.
  const m = new Map();
  for (const t of savedOnly()) { const k = norm(t.title) + '|' + norm(t.artist); if (!m.has(k)) m.set(k, []); m.get(k).push(t); }
  return [...m.values()].filter((g) => g.length > 1);
}

// ---------------- reproductor ----------------
// app.js es el único propietario del <audio>. `loader` aplica "la última intención válida gana".
const loader = createLoader({
  media: audio, readFile: loadAudio, remote: remoteURL,
  createURL: (b, t) => (native ? nativeAudio.createURL(b, t) : URL.createObjectURL(b)), revokeURL: (u) => (native ? nativeAudio.revokeURL(u) : URL.revokeObjectURL(u)),
  sniff: async (f) => sniffContainer(new Uint8Array(await f.slice(0, 16).arrayBuffer())),
});
let ERRLOG = [];
let playErr = null; // { trackId, gen, code, diag }
// Si una canción no se puede leer al avanzar (o se corta a media canción), sigue la próxima. Cuando
// tú la eliges se queda en ella y explica el fallo. Tras varias seguidas se detiene: ya no es un archivo suelto.
const SKIP_CODES = new Set(['FILE_MISSING', 'STORAGE_ERROR', 'MEDIA_ERR_NETWORK', 'MEDIA_ERR_DECODE', 'MEDIA_ERR_SRC_NOT_SUPPORTED', 'OFFLINE', 'YOUTUBE']);
const MAX_SKIPS = 5;
let loadDir = 0, soundedGen = -1, skipRun = 0;
function skipBroken(t, code) {
  const dir = loadDir || (soundedGen === loader.gen ? 1 : 0);
  if (!dir || !SKIP_CODES.has(code) || cur()?.id !== t.id) return;
  let to = S.qi + dir;
  if (to >= S.queue.length && S.repeat === 'all') to = 0;
  if (to < 0 || to >= S.queue.length || to === S.qi) return;
  if (++skipRun > MAX_SKIPS) { toast('Varias canciones seguidas no se pudieron leer. Me detuve aquí.'); return; }
  S.qi = to; saveSoon();
  loadTrack(cur(), true, 0, dir);
  toast(`No pude leer «${t.title}». Sigue «${cur().title}».`);
}
async function loadTrack(t, autoplay = true, at = 0, dir = 0) {
  if (!t) return;
  clearPlayError();
  loadDir = dir; if (!dir) skipRun = 0;
  const prevURL = loader.state().url;
  const r = await loader.load(t, { autoplay, at });
  if (loader.state().url !== prevURL) gcAudio();
  if (r.status === 'stale' || cur()?.id !== t.id) return; // una selección más reciente manda
  if (r.status === 'error') reportPlayError(t, { code: r.code, error: r.error });
  updateUI(); setMediaSession(t);
}
function engineText() { if (audio.source === 'youtube') return 'Reproductor oficial de YouTube'; if (native) return audio.engine === 'native' ? `App de iPhone${EQS.on ? ' · ecualizador' : ''}` : 'HTMLAudioElement en la app (formato sin ecualizador)'; return dsp.enabled ? `Web Audio DSP (${dsp.context.state}) · ruta ${dsp.route === 'dsp' ? 'ecualizada' : 'directa'}` : 'HTMLAudioElement directo'; }
function shortOf(b) { return !b ? '' : b.sha === 'dev' ? 'dev (sin estampar)' : (b.short || String(b.sha).slice(0, 7)); }
function reportPlayError(t, { code, error, mediaError }) {
  if (code === 'SUPERSEDED' || code === 'AUTOPLAY_BLOCKED') return;
  const mine = loader.loadedId === t.id && loader.owns(t.id);
  // El MediaError nativo es la evidencia más fiable: si existe para esta fuente, manda.
  if (!mediaError && mine && audio.error) { mediaError = audio.error; code = classify({ mediaError }); }
  // play() rechazado y evento 'error' describen el MISMO fallo: un solo registro por carga.
  const dup = playErr && playErr.trackId === t.id && playErr.gen === loader.gen;
  if (dup && (playErr.diag.nativeCode || !mediaError)) return;
  const diag = buildDiagnostic({ code, mediaError, error, track: t, media: audio, dsp: dsp.enabled, context: dsp.context?.state, route: dsp.enabled ? dsp.route : '', build: BUILD,
    container: mine && loader.state().container !== 'unknown' ? loader.state().container : t.container, mime: mine ? loader.state().mime : '' });
  playErr = { trackId: t.id, gen: loader.gen, code, diag };
  ERRLOG = dup ? [diag, ...ERRLOG.slice(1)] : pushBounded(ERRLOG, diag, 30); db.put('kv', ERRLOG, 'errlog').catch(() => {});
  console.warn('[ISyMusic] playback', diag);
  paintPlayError();
  if (!dup) skipBroken(t, code);
}
function clearPlayError() { playErr = null; player.classList.remove('has-err'); const el = $('.p-err'); if (el) { el.hidden = true; el.innerHTML = ''; } }
function paintPlayError() {
  const el = $('.p-err'), t = cur();
  // Nunca mostrar el error de una pista que ya no es la seleccionada.
  if (!playErr || !t || playErr.trackId !== t.id) return clearPlayError();
  const x = explain(playErr.code, { dsp: dsp.enabled });
  el.hidden = false; player.classList.add('has-err');
  el.innerHTML = `<b>${esc(x.title)}</b><p>${esc(x.detail)}</p>
    <div class="acts">${x.actions.map((a) => ({ retry: '<button data-act="errRetry">Reintentar</button>', direct: '<button data-act="errDirect">Probar en modo directo</button>', copy: '<button data-act="errCopy">Copiar diagnóstico</button>', youtube: `<a class="btn ghost" href="${esc(officialUrl(t.videoId) || '')}" target="_blank" rel="noopener">Abrir en YouTube</a>` }[a])).join('')}</div>
    <details><summary>Detalles técnicos</summary><pre>${esc(formatDiagnostic(playErr.diag))}</pre></details>`;
  if (!player.classList.contains('open')) toast(`${x.title}: «${t.title}»`);
}
function playList(ids, start = 0, shuffle = false) {
  if (!ids.length) return;
  S.shuffle = shuffle;
  S.origQueue = ids.slice();
  if (shuffle) { const rest = ids.slice(); const first = rest.splice(start, 1)[0]; for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; } S.queue = [first, ...rest]; S.qi = 0; }
  else { S.queue = ids.slice(); S.qi = start; }
  const loaded = loadTrack(cur());
  saveSoon();
  return loaded;
}
// Reproduce una canción dentro de la lista donde se tocó. Si no está en esa lista, suena sola:
// nunca otra en su lugar. Desde la hoja de la cola se salta a ella sin rehacer la cola.
function playFrom(ctx, id) {
  if (ctx === 'queueView' || ctx === 'queueNow') {
    const at = ctx === 'queueNow' ? S.qi : S.queue.indexOf(id, S.qi + 1);
    if (S.queue[at] === id) { S.qi = at; saveSoon(); return loadTrack(cur()); }
  }
  const ids = ctxLists[ctx]?.includes(id) ? ctxLists[ctx] : [id];
  return playList(ids, ids.indexOf(id), false);
}
async function playLibraryTrack(id) {
  if (!S.tracks.has(id)) return false;
  if (cur()?.id === id && loader.owns(id)) {
    if (audio.paused) await audio.play();
  } else if (S.queue.includes(id)) {
    S.qi = S.queue.indexOf(id);
    saveSoon();
    await loadTrack(cur());
  } else {
    // Se añade tras la que suena, sin tocar el modo aleatorio ni el orden original.
    const r = queueInsert(S.queue, S.qi, [id], 'next');
    S.queue = r.queue; S.qi = r.qi + 1;
    if (!S.shuffle) S.origQueue = S.queue.slice();
    saveSoon();
    await loadTrack(cur());
  }
  return loader.owns(id) && !audio.paused;
}
// Lo de YouTube no puede sonar sin internet ni con la pantalla bloqueada: ahí se pasa a la siguiente guardada.
const cannotPlayNow = (id) => { const t = S.tracks.get(id); return isYouTube(t) && (document.hidden || navigator.onLine === false); };
function next(auto) {
  if (!S.queue.length) return;
  if (auto && S.repeat === 'one') { audio.currentTime = 0; audio.play().catch(() => updateUI()); return; }
  let to = S.qi, left = S.queue.length;
  do to = to < S.queue.length - 1 ? to + 1 : S.repeat === 'all' || !auto ? 0 : -1; while (to >= 0 && --left > 0 && cannotPlayNow(S.queue[to]));
  if (to >= 0) S.qi = to;
  else { audio.pause(); audio.currentTime = 0; updateUI(); return; }
  skipRun = 0; loadTrack(cur(), true, 0, 1); saveSoon();
}
function prev() {
  if (audio.currentTime > 3 || S.qi <= 0) { audio.currentTime = 0; return; }
  let to = S.qi - 1; while (to > 0 && cannotPlayNow(S.queue[to])) to--;
  skipRun = 0; S.qi = to; loadTrack(cur(), true, 0, -1); saveSoon();
}
function toggle() { if (!cur()) return; if (loader.loadedId !== cur().id || playErr) { if (playErr) loader.invalidate(); return loadTrack(cur()); } audio.paused ? audio.play().catch((e) => { const c = classify({ error: e }); if (c !== 'AUTOPLAY_BLOCKED' && c !== 'SUPERSEDED') reportPlayError(cur(), { code: c, error: e }); }) : audio.pause(); }
function toggleShuffle() {
  const r = queueShuffleToggle({ queue: S.queue, qi: S.qi, origQueue: S.origQueue, shuffle: S.shuffle });
  S.queue = r.queue; S.qi = r.qi; S.origQueue = r.origQueue; S.shuffle = r.shuffle;
  updateUI(); saveSoon(); toast(S.shuffle ? 'Aleatorio activado' : 'Aleatorio desactivado');
}
function cycleRepeat() { S.repeat = { off: 'all', all: 'one', one: 'off' }[S.repeat]; updateUI(); saveSoon(); toast({ off: 'Repetir: no', all: 'Repetir cola', one: 'Repetir canción' }[S.repeat]); }
async function toggleFav(id) { const t = S.tracks.get(id); if (!t) return; t.fav = !t.fav; await db.replaceTrack(strip(t)); updateUI(); if (S.tab !== 'search') render(true); else refreshRows(); }

function setMediaSession(t) {
  if (!('mediaSession' in navigator) || !t || cur()?.id !== t.id) return;
  if (isYouTube(t)) { navigator.mediaSession.metadata = null; return; } // manda el reproductor de YouTube
  const art = coverURL.get(t.id);
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.title, artist: t.artist || '', album: t.album || '',
    artwork: art ? [{ src: art, sizes: '512x512', type: 'image/jpeg' }] : [{ src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }],
  });
  if (t.hasCover && !coverURL.has(t.id)) getCoverURL(t.id).then((u) => { if (u && cur()?.id === t.id) setMediaSession(t); }).catch(console.warn);
}
function setupMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  const h = {
    play: () => {
      if (audio.source === 'youtube') return; // con la pantalla bloqueada YouTube no suena desde aquí
      if (YT.state.playing && YT.state.playerState === 'playing') {
        LIFE.record('media_session', { command: 'play', source: 'youtube_official', fallbackReason: 'yt_active_no_local_hijack' });
        return;
      }
      LIFE.record('media_session', { command: 'play', source: 'local', positionSec: audio.currentTime || 0 });
      audio.play().catch((e) => LIFE.record('media_session', { command: 'play', source: 'local', errorCode: e?.name || 'PLAY_ERR' }));
    },
    pause: () => {
      LIFE.record('media_session', { command: 'pause', source: YT.state.playing ? 'youtube_official' : 'local', positionSec: audio.currentTime || 0 });
      audio.pause();
    },
    previoustrack: () => { LIFE.record('media_session', { command: 'previoustrack', source: 'local' }); prev(); },
    nexttrack: () => { LIFE.record('media_session', { command: 'nexttrack', source: 'local' }); next(false); },
    stop: () => { LIFE.record('media_session', { command: 'stop', source: 'local' }); audio.pause(); },
    seekto: (d) => { if (Number.isFinite(d?.seekTime)) { audio.currentTime = d.seekTime; positionState(); } },
    seekbackward: (d) => { audio.currentTime -= d.seekOffset || 10; },
    seekforward: (d) => { audio.currentTime += d.seekOffset || 10; },
  };
  for (const [k, f] of Object.entries(h)) { try { ms.setActionHandler(k, f); } catch {} }
  // iOS muestra saltos ±10s en vez de anterior/siguiente si existen esos handlers: priorizamos pistas.
  try { ms.setActionHandler('seekbackward', null); ms.setActionHandler('seekforward', null); } catch {}
}
function positionState() {
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState || !isFinite(audio.duration)) return;
  try { navigator.mediaSession.setPositionState({ duration: audio.duration, position: Math.min(audio.currentTime, audio.duration), playbackRate: audio.playbackRate || 1 }); } catch {}
}

// ---------------- UI del reproductor ----------------
const mini = $('#mini'), player = $('#player');
// Encuadre del modo Portada. Se activa con el botón Encuadrar: con dos dedos se acerca o aleja la
// portada completa, con un dedo se mueve, y doble toque (o Restaurar) vuelve al original. Cada
// álbum recuerda el suyo. Fuera del encuadre los gestos del reproductor funcionan como siempre.
const wallFrame = (() => {
  const KEY = 'isy.vis.wallFrames', MAX = 400;
  let frames = {};
  try { frames = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; localStorage.removeItem('isy.vis.wallZoom'); } catch { frames = {}; }
  let key = '', frame = { ...WALL_FRAME_DEFAULT }, aspect = 1;
  let editing = false, pinch = null, drag = null, tap = null, lastTap = null, lastEnd = 0;
  const bg = () => $('.p-bg', player);
  // Tamaño y posición en píxeles de la portada completa: con zoom 1 llena la pantalla (como antes),
  // al alejar se ve entera y más chica, al acercar se agranda; nunca se escala lo ya recortado.
  const apply = () => {
    const el = bg(), W = el?.clientWidth || player.clientWidth || 1, H = el?.clientHeight || player.clientHeight || 1;
    const iw = aspect >= 1 ? 1 : aspect, ih = aspect >= 1 ? 1 / aspect : 1;
    const fit = Math.max(W / iw, H / ih) * frame.z;
    const sw = iw * fit, sh = ih * fit;
    const px = (W - sw) / 2 + frame.x * W, py = (H - sh) * 0.3 + frame.y * H;
    player.style.setProperty('--wall-size', `${sw.toFixed(1)}px ${sh.toFixed(1)}px`);
    player.style.setProperty('--wall-pos', `${px.toFixed(1)}px ${py.toFixed(1)}px`);
  };
  const save = () => {
    if (!key) return;
    delete frames[key];
    if (!isDefaultWallFrame(frame)) frames[key] = { ...frame };
    const keys = Object.keys(frames);
    for (let i = 0; i < keys.length - MAX; i++) delete frames[keys[i]];
    try { localStorage.setItem(KEY, JSON.stringify(frames)); } catch {}
  };
  const reset = () => { frame = { ...WALL_FRAME_DEFAULT }; apply(); save(); };
  const on = () => editing && player.classList.contains('open') && S.vis.environment === 'cover_wall';
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const mid = (t) => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 });
  const blocked = (el) => !!el?.closest?.('button,input,a,.p-sheet,.p-env-dock,.p-frame-bar,.p-menu,.p-swatches');
  const size = () => { const el = bg(); return { w: el?.clientWidth || player.clientWidth || 1, h: el?.clientHeight || player.clientHeight || 1 }; };
  function setEditing(v) {
    v = !!v && S.vis.environment === 'cover_wall';
    if (v === editing) return;
    editing = v; pinch = drag = tap = lastTap = null;
    player.classList.toggle('framing', v);
    const bar = $('.p-frame-bar', player); if (bar) bar.hidden = !v;
    if (v) { setImmersive(false); setEnvDock(false); } else { save(); lastEnd = performance.now(); }
  }
  apply();
  player.addEventListener('touchstart', (e) => {
    if (!on() || blocked(e.target)) return;
    if (e.touches.length === 2) {
      pinch = { d: dist(e.touches), m: mid(e.touches), f: { ...frame }, ...size() }; drag = tap = null;
    } else if (e.touches.length === 1) {
      const p = e.touches[0];
      drag = { x: p.clientX, y: p.clientY, f: { ...frame }, ...size() };
      tap = { x: p.clientX, y: p.clientY, t: performance.now() };
    }
  }, { passive: true });
  player.addEventListener('touchmove', (e) => {
    if (!on() || (!pinch && !drag)) return;
    e.preventDefault();
    if (pinch && e.touches.length >= 2) {
      const m = mid(e.touches);
      frame = clampWallFrame({ z: pinchWallZoom(pinch.f.z, pinch.d, dist(e.touches)), x: pinch.f.x + (m.x - pinch.m.x) / pinch.w, y: pinch.f.y + (m.y - pinch.m.y) / pinch.h });
    } else if (drag && e.touches.length === 1) {
      const p = e.touches[0];
      if (tap && Math.hypot(p.clientX - tap.x, p.clientY - tap.y) > 10) tap = null;
      frame = clampWallFrame({ z: frame.z, x: drag.f.x + (p.clientX - drag.x) / drag.w, y: drag.f.y + (p.clientY - drag.y) / drag.h });
    } else return;
    apply();
  }, { passive: false });
  const end = (e) => {
    if (!editing) return;
    if (pinch && e.touches.length < 2) {
      pinch = null;
      // Si queda un dedo, sigue moviendo desde donde está.
      if (e.touches.length === 1) { const p = e.touches[0]; drag = { x: p.clientX, y: p.clientY, f: { ...frame }, ...size() }; }
      save(); return;
    }
    if (e.touches.length) return;
    drag = null; save();
    if (!tap) return;
    const now = performance.now(), t = tap; tap = null;
    if (now - t.t > 260) { lastTap = null; return; }
    if (lastTap && now - lastTap.t < 340 && Math.hypot(t.x - lastTap.x, t.y - lastTap.y) < 40) { lastTap = null; reset(); }
    else lastTap = { ...t, t: now };
  };
  player.addEventListener('touchend', end, { passive: true });
  player.addEventListener('touchcancel', () => { if (editing) { pinch = drag = tap = null; save(); } }, { passive: true });
  // Safari: que el pellizco no agrande toda la página.
  player.addEventListener('gesturestart', (e) => { if (on()) e.preventDefault(); });
  return {
    // Canción, imagen y proporción real (las de YouTube no son cuadradas) entran juntas: antes el encuadre
    // cambiaba con la portada anterior puesta y la proporción llegaba después, con la nueva ya deformada.
    show(t, url, ratio, fallback) {
      const el = bg(), size = player.style.getPropertyValue('--wall-size'), pos = player.style.getPropertyValue('--wall-pos'), k = wallFrameKey(t);
      if (k !== key) { if (editing) save(); key = k; frame = clampWallFrame(frames[k] || WALL_FRAME_DEFAULT); }
      aspect = ratio > 0 ? ratio : 1; apply();
      const same = size === player.style.getPropertyValue('--wall-size') && pos === player.style.getPropertyValue('--wall-pos');
      el.classList.toggle('cut', !same);
      el.style.backgroundImage = url ? `url("${url}")` : fallback;
    },
    setEditing, reset, apply,
    get editing() { return editing; },
    get frame() { return { ...frame }; },
    // Mientras se encuadra (y un instante después) no cuentan los deslizamientos del reproductor.
    busy: () => editing || performance.now() - lastEnd < 400,
  };
})();
// Modo inmersivo: título y controles se juntan en un menú compacto abajo para que luzca el ambiente.
// La V del reproductor o Escape devuelven los controles.
function setImmersive(on) {
  player.classList.toggle('immersive', on);
  player.querySelectorAll('header [data-act=immersive]').forEach((b) => b.setAttribute('aria-pressed', String(on)));
  const item = $('[data-p-imm] span', player); if (item) item.textContent = on ? 'Volver al modo normal' : 'Pantalla completa';
  if (on) { setEnvDock(false); setSwatchBar(false); if (wallFrame.editing) wallFrame.setEditing(false); }
  relayoutStage();
}
// La V de la esquina abre las opciones del reproductor (para cerrarlo basta deslizar hacia abajo).
const pMenu = $('.p-menu', player), swatchBar = $('.p-swatches', player);
$('[data-p-eq]', pMenu).hidden = !native;
function setPlayerMenu(openIt) {
  const btn = $('.p-menu-btn', player), hadFocus = pMenu.contains(document.activeElement);
  if (openIt) {
    setEnvDock(false);
    const fr = $('[data-p-frame]', pMenu); if (fr) fr.hidden = player.dataset.env !== 'cover_wall';
  }
  pMenu.hidden = !openIt;
  btn.setAttribute('aria-expanded', String(openIt));
  if (openIt) pMenu.querySelector('button:not([hidden])')?.focus({ preventScroll: true });
  else if (hadFocus) btn.focus({ preventScroll: true });
}
pMenu.addEventListener('keydown', (e) => {
  if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
  e.preventDefault();
  const items = [...pMenu.querySelectorAll('button:not([hidden])')], i = items.indexOf(document.activeElement);
  items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
});
// Barra de colores: círculos con los tonos de la portada de la canción que suena.
function setSwatchBar(openIt) {
  const t = cur();
  if (openIt && t?.hasCover) {
    if (wallFrame.editing) wallFrame.setEditing(false);
    const box = $('.swatches', swatchBar); box.dataset.swatches = t.id; box.innerHTML = '<i class="sw-wait"></i>';
    swatchBar.hidden = false; fillSwatches(swatchBar, t);
  } else {
    swatchBar.hidden = true;
    if (openIt) toast('Esta canción no tiene portada propia');
  }
}
let currentSignal = computeRealWaveformSignal(null, 0, false);
// Señal por frame: el pulso real de la canción en el reloj visual (fondo y bola comparten la
// misma muestra; cada uno sigue los golpes con su propio seguidor). Sin pulso todavía: la onda
// gruesa que calcula tick(). Nunca se inventa señal en pausa.
const pulseSample = { source: 'real-pulse' };
let pulseSampleAt = -1;
function livePulse() {
  if (audio.paused || audio.ended || !pulseReader.pulse) return null;
  // Lo que se oye va un poco atrás del reloj (con Bluetooth, hasta tres décimas).
  const t = Math.max(0, displayClock.read() - (audio.latency || 0));
  if (t !== pulseSampleAt) { pulseReader.sample(t, pulseSample); choreoReader.apply(t, pulseSample); pulseSampleAt = t; }
  return pulseSample.active ? pulseSample : null;
}
// Las variables CSS (portada, halo, botón) siguen al fondo, como mucho a 30 Hz y solo si cambian.
let cssVarsAt = 0; const cssLast = [0, 0, 0, 0];
function paintVisVars(bass, mid, high, trans) {
  const now = performance.now();
  if (now - cssVarsAt < 33) return;
  const v = [bass, mid, high, trans];
  if (v.every((x, i) => Math.abs(x - cssLast[i]) < 0.012)) return;
  cssVarsAt = now;
  for (let i = 0; i < 4; i++) cssLast[i] = v[i];
  player.style.setProperty('--vis-bass', bass.toFixed(3));
  player.style.setProperty('--vis-mid', mid.toFixed(3));
  player.style.setProperty('--vis-high', high.toFixed(3));
  player.style.setProperty('--vis-energy', Math.max(bass, mid).toFixed(3));
  player.style.setProperty('--vis-pulse', trans.toFixed(3));
}
const stageVis = createStageVisualizer({
  canvas: $('.p-stage-gl', player),
  canvas2d: $('.p-stage-2d', player),
  getSignal: () => livePulse() || currentSignal,
  onFrame: paintVisVars,
  getPeaks: () => {
    const t = cur();
    const w = t && WAVES.get(t.id);
    return Array.isArray(w) ? w : (t ? placeholderPeaks(t.id) : []);
  },
  getProgress: () => progressNow() / 100,
});
// La portada hecha del sistema en Órbita y Malla (cover-fx.js): la foto como materia y como grabado.
const coverFx = createCoverFx({
  art: $('.p-art', player),
  surface: $('.p-stage', player),
  cover: $('.p-cover', player),
  getSignal: () => livePulse() || currentSignal,
  getQuality: () => S.vis.quality,
  getMaxFps: () => QUALITY_TIERS[S.vis.quality]?.maxFps ?? 30,
  onLayout: () => syncStageOrigin(), // la portada cambió de sitio: el fondo nace de su nuevo centro
});
const fps = playerFps(player, coverFx, stageVis);
function applyVisualIdentity() {
  const root = document.documentElement;
  root.dataset.direction = S.vis.direction;
  root.dataset.quality = S.vis.quality;
  player.dataset.env = S.vis.environment;
  player.querySelectorAll('[data-vis-env]').forEach((b) => {
    const on = b.dataset.visEnv === S.vis.environment;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  });
  stageVis.setEnvironment(S.vis.environment);
  stageVis.setQuality(S.vis.quality);
  coverFx.setEnvironment(S.vis.environment);
  relayoutStage();
  fps.sync();
  const envObj = ENV_BY_ID[S.vis.environment];
  const modeBtn = $('.p-mode', player);
  if (modeBtn && envObj) {
    modeBtn.setAttribute('aria-label', `Ambientes. Actual: ${envObj.name}`);
  }
}
// ---------- Selector de ambientes: botón en la cabecera + panel flotante + deslizar el fondo ----------
const envDock = $('.p-env-dock', player);
envDock.innerHTML = PLAYER_ENVIRONMENTS.map((e) => `<button type="button" class="p-env-chip" role="menuitemradio" tabindex="-1" data-vis-env="${e.id}" aria-checked="false">
  <span class="p-env-swatch" aria-hidden="true">${envGlyphSVG(e.id)}</span><span>${esc(e.name)}</span><svg class="p-env-check" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4 10-10"/></svg></button>`).join('');
function setEnvDock(openIt) {
  const btn = $('.p-mode', player), hadFocus = envDock.contains(document.activeElement);
  if (openIt) setPlayerMenu(false);
  envDock.hidden = !openIt;
  btn.setAttribute('aria-expanded', String(openIt));
  player.classList.toggle('dock-open', openIt);
  if (openIt) {
    const selected = envDock.querySelector('[aria-checked="true"]') || envDock.querySelector('button');
    selected?.focus({ preventScroll: true });
  } else if (hadFocus) btn.focus({ preventScroll: true });
}
envDock.addEventListener('keydown', (e) => {
  const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
  if (!keys.includes(e.key)) return;
  e.preventDefault();
  const items = [...envDock.querySelectorAll('button')], i = items.indexOf(document.activeElement);
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
  items[next].focus();
});
envDock.addEventListener('focusout', (e) => {
  if (e.relatedTarget && !envDock.contains(e.relatedTarget)) setEnvDock(false);
});
const toggleEnvDock = () => setEnvDock(envDock.hidden);
const modeFlash = $('.p-mode-flash', player);
function flashMode(id) {
  const e = ENV_BY_ID[id];
  if (e && player.classList.contains('open')) modeFlash.textContent = `Ambiente: ${e.name}`;
}
function selectEnvironment(id, { flash = true } = {}) {
  if (!ENV_BY_ID[id]) return;
  if (id !== 'cover_wall' && wallFrame.editing) wallFrame.setEditing(false);
  const changed = id !== S.vis.environment;
  S.vis.environment = id;
  saveVisualPref('environment', id);
  applyVisualIdentity();
  setEnvDock(false);
  if (changed && flash) flashMode(id);
  try { localStorage.setItem('isy.vis.dockSeen', '1'); } catch {}
  player.classList.remove('mode-hint');
}
// Transición cromática: al cambiar de canción los colores pasan de una paleta a otra en vez de saltar.
let atmNow = null, atmAnim = 0;
function paintAtmosphere(atm) {
  const root = document.documentElement;
  root.style.setProperty('--vis-c1', atm.c1);
  root.style.setProperty('--vis-c2', atm.c2);
  root.style.setProperty('--vis-c3', atm.c3);
  root.style.setProperty('--vis-accent', atm.accent);
  stageVis.setAtmosphere(atm);
}
function transitionAtmosphere(target) {
  cancelAnimationFrame(atmAnim);
  const from = atmNow;
  if (!from || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) { atmNow = target; paintAtmosphere(target); return; }
  const t0 = performance.now(), DURATION = 900;
  const step = (now) => {
    const k = Math.min(1, (now - t0) / DURATION), e = k * k * (3 - 2 * k);
    atmNow = e >= 1 ? target : blendAtmosphere(from, target, e);
    paintAtmosphere(atmNow);
    if (k < 1) atmAnim = requestAnimationFrame(step);
  };
  atmAnim = requestAnimationFrame(step);
}
// ---------------- paleta guardada por canción ----------------
// La paleta de cada portada se analiza una vez y se guarda en la biblioteca local junto a la canción
// (t.palette). Canciones con la misma imagen (misma huella SHA-256) comparten el análisis; la elección
// manual es de cada canción y se respeta siempre. Si la portada cambia, se recalcula. Si la imagen no
// se pudo leer no se guarda nada: nunca un color de respaldo como si fuera de la portada.
const PAL_SHARED = new Map(); // huella -> { colors, roles }
const palInflight = new Map();
const validPalette = (p) => p && p.version === PALETTE_VERSION && Array.isArray(p.roles) && p.roles.length >= 3 && Array.isArray(p.colors);
function trackPalette(t) {
  if (!t?.hasCover || isYouTube(t)) return Promise.resolve(null);
  let job = palInflight.get(t.id); if (job) return job;
  job = (async () => {
    const blob = await db.get('covers', t.id).catch(() => null);
    if (!blob) return null;
    const hash = await artworkHash(blob).catch(() => null);
    if (!hash) return null;
    const prev = t.palette;
    if (validPalette(prev) && prev.artworkHash === hash) { if (!PAL_SHARED.has(hash)) PAL_SHARED.set(hash, prev); return prev; }
    let base = PAL_SHARED.get(hash);
    if (!base) {
      const twin = list().find((x) => x !== t && validPalette(x.palette) && x.palette.artworkHash === hash);
      if (twin) base = twin.palette;
      else {
        const px = await pixelsFromBlob(blob).catch(() => null);
        base = px && analyzeCoverPixels(px);
        if (!base) return null; // no se pudo leer: se reintenta la próxima vez
      }
      PAL_SHARED.set(hash, base);
    }
    const fresh = { colors: base.colors, roles: base.roles, selected: base.roles[0], manual: false, artworkHash: hash, version: PALETTE_VERSION };
    const pal = carryManualChoice(prev, fresh);
    if (S.tracks.get(t.id) === t) await savePalette(t, pal);
    return pal;
  })().finally(() => palInflight.delete(t.id));
  palInflight.set(t.id, job);
  return job;
}
async function savePalette(t, pal) {
  t.palette = pal;
  await db.changeTrack(t.id, (latest) => { latest.palette = pal; return latest; }).catch((e) => console.warn('paleta', e));
}
// Analiza en segundo plano las portadas que aún no tienen paleta guardada (al importar y al abrir).
let palScanQueue = [], palScanRunning = false;
function scanPalettes(ids = null) {
  const want = (ids || list().map((t) => t.id)).filter((id) => { const t = S.tracks.get(id); return t?.hasCover && !isYouTube(t) && !validPalette(t.palette); });
  palScanQueue.push(...want.filter((id) => !palScanQueue.includes(id)));
  if (palScanRunning) return;
  palScanRunning = true;
  (async () => {
    while (palScanQueue.length) {
      const t = S.tracks.get(palScanQueue.shift());
      if (t) await trackPalette(t).catch(() => null);
      await new Promise((r) => (globalThis.requestIdleCallback ? requestIdleCallback(r, { timeout: 400 }) : setTimeout(r, 30)));
    }
  })().finally(() => { palScanRunning = false; });
}
// Elegir un color de la portada para esta canción (null = automático).
async function choosePaletteColor(t, hex) {
  const pal = validPalette(t?.palette) ? t.palette : await trackPalette(t);
  if (!pal) return;
  const next = hex ? { ...pal, selected: hex, manual: true } : { ...pal, selected: pal.roles[0], manual: false };
  await savePalette(t, next);
  if (cur()?.id === t.id) {
    const atm = extractTrackAtmosphere(t, paletteForSelection(next));
    transitionAtmosphere(atm);
  }
}
let atmosphereJob = 0;
async function applyTrackAtmosphere(t, coverUrl = '', { paletteFromCover = true } = {}) {
  const job = ++atmosphereJob, stale = () => job !== atmosphereJob || (t && cur()?.id !== t.id);
  let rawPal = null;
  if (coverUrl && paletteFromCover) {
    rawPal = paletteForSelection(await trackPalette(t).catch(() => null));
    if (!rawPal) { try { rawPal = await paletteFromImage(coverUrl); } catch {} }
  }
  if (stale()) return;
  const atm = extractTrackAtmosphere(t, rawPal);
  transitionAtmosphere(atm);
  // La portada es la materia del entorno: textura, rejilla y composición.
  const field = await analyzeCover(coverUrl, atm.palette);
  if (stale()) return;
  stageVis.setCoverField(field);
  coverFx.setField(field);
  if (field?.stats) {
    player.style.setProperty('--cover-lum', field.stats.lum.toFixed(3));
    player.style.setProperty('--cover-contrast', field.stats.contrast.toFixed(3));
  }
}
applyVisualIdentity();
applyTrackAtmosphere(null);

// Toques en el reproductor: onda en el fondo y golpe en la bola donde cae el dedo. Pasivo: no
// bloquea botones, scroll ni la barra de tiempo (arrastrarla no cuenta como toque).
const stageEl = $('.p-stage', player), stageCanvas = $('.p-stage-2d', player);
// Anillo del toque encima de la viñeta (si no, cerca de los bordes no se ve). 3 nodos reutilizados.
const tapRings = Array.from({ length: 3 }, () => { const i = document.createElement('i'); i.className = 'p-tap'; stageEl.append(i); return i; });
let tapNext = 0;
const reducedMotionQ = matchMedia('(prefers-reduced-motion: reduce)');
function tapRing(x, y) {
  if (reducedMotionQ.matches || !tapRings[0].animate) return;
  const el = tapRings[tapNext++ % tapRings.length];
  el.style.left = x + 'px'; el.style.top = y + 'px';
  el.getAnimations?.().forEach((a) => a.cancel());
  el.animate([{ transform: 'scale(.08)', opacity: 0.95 }, { transform: 'scale(1)', opacity: 0.5, offset: 0.35 }, { transform: 'scale(1.7)', opacity: 0 }], { duration: 900, easing: 'cubic-bezier(.15,.6,.3,1)' });
}
// El lienzo es cuadrado con object-fit:cover: convierte un punto de pantalla a coordenadas de su contenido.
function toStage(clientX, clientY) {
  const r = stageEl.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  const cw = stageCanvas.width || 1, ch = stageCanvas.height || 1, k = Math.max(r.width / cw, r.height / ch);
  return [(clientX - r.left - (r.width - cw * k) / 2) / (cw * k), (clientY - r.top - (r.height - ch * k) / 2) / (ch * k)];
}
// La portada es el origen del entorno: ondas, cargas, órbitas y facetas nacen de su centro.
// Manda la portada que se está dibujando (cover-fx.js): en horizontal ocupa todo el ancho y la carátula
// DOM mide 0, así que con ella el fondo se quedaba en el centro vertical anterior y se veía doble.
function syncStageOrigin() {
  const r = stageEl.getBoundingClientRect(), c = $('.p-cover', player).getBoundingClientRect(), fx = coverFx.center();
  const x = fx ? r.left + fx[0] : r.left + r.width / 2, y = fx ? r.top + fx[1] : c.width ? c.top + c.height / 2 : r.top + r.height / 2;
  const o = toStage(x, y);
  if (o) stageVis.setOrigin(o[0], o[1]);
}
// Un observador en vez de 'resize': iOS corrige el alto de la app después de girar sin avisar, y así
// todo se acomoda antes de pintar ese cuadro. La pantalla completa mueve la portada sin cambiar el tamaño.
function relayoutStage() {
  if (!player.classList.contains('open')) return;
  wallFrame.apply(); coverFx.relayout(); syncStageOrigin();
}
if (typeof ResizeObserver === 'function') new ResizeObserver(relayoutStage).observe(stageEl);
else addEventListener('resize', () => requestAnimationFrame(relayoutStage));
// Deslizar horizontalmente el fondo (fuera de portada y controles) cambia de ambiente: 1 gesto.
let swipe = null;
player.addEventListener('pointerup', (e) => {
  const s0 = swipe; swipe = null;
  if (!s0 || e.pointerId !== s0.id || wallFrame.busy()) return;
  const dx = e.clientX - s0.x, dy = e.clientY - s0.y;
  if (Math.abs(dx) > 64 && Math.abs(dy) < Math.abs(dx) * 0.55 && performance.now() - s0.t < 800) selectEnvironment(cycleEnvironment(S.vis.environment, dx < 0 ? 1 : -1));
}, { passive: true });
player.addEventListener('pointercancel', () => { swipe = null; }, { passive: true });
document.addEventListener('pointerdown', (e) => {
  if (!envDock.hidden && !e.target.closest?.('.p-env-dock, .p-mode')) setEnvDock(false);
  if (!pMenu.hidden && !e.target.closest?.('.p-menu, .p-menu-btn')) setPlayerMenu(false);
}, { passive: true, capture: true });
player.addEventListener('pointerdown', (e) => {
  if (!player.classList.contains('open') || e.button > 0 || !e.isPrimary) return;
  if (e.target.closest?.('.seek, .p-sheet, .p-env-dock, .p-mode, input, textarea, select')) return;
  if (!e.target.closest?.('.p-art, .controls, .seek, header, button, a')) swipe = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
  const pt = toStage(e.clientX, e.clientY);
  if (!pt) return;
  const r = stageEl.getBoundingClientRect();
  const [x, y] = pt;
  stageVis.impulse(x, y, e.pointerType === 'mouse' ? 0.85 : 1);
  // Sobre la portada-materia (Órbita/Malla) el toque la mueve a ella; sin anillo encima.
  if (coverFx.impulse(e.clientX, e.clientY, e.pointerType === 'mouse' ? 0.85 : 1)) return;
  // Sobre la bola el golpe es suyo; en el resto de la pantalla, anillo en el fondo.
  if (!e.target.closest?.('.p-art')) tapRing(e.clientX - r.left, e.clientY - r.top);
}, { passive: true });
// Asset local precacheado por el SW. Se reutiliza un único blob y no se guarda como portada de la pista.
let playerLogoPromise = null;
function getPlayerLogoURL() {
  if (!playerLogoPromise) playerLogoPromise = fetch(new URL('icons/icon-512.png', import.meta.url))
    .then((r) => { if (!r.ok) throw new Error('Logo no disponible'); return r.blob(); })
    .then((blob) => URL.createObjectURL(blob))
    .catch(() => { playerLogoPromise = null; return ''; });
  return playerLogoPromise;
}
function paintCover(el, t, u) {
  el.classList.toggle('gen', !u);
  if (u) { el.innerHTML = `<img alt="" src="${u}">`; el.style.removeProperty('--h'); }
  else { el.style.setProperty('--h', hue(t.album || t.artist || t.title)); el.innerHTML = `<span>${esc(initials(t))}</span>`; }
}
/** Portada lista para pintar { u, ratio }, comprobando que la imagen abre. u = '' si la canción no tiene; lanza si falló. */
async function readCover(t) {
  if (!t.hasCover) return { u: '', ratio: 1 };
  const u = await getCoverURL(t.id);
  if (!u) throw new Error('La portada no está guardada');
  const ratio = await new Promise((done) => { const i = new Image(); i.onload = () => done(i.naturalWidth && i.naturalHeight ? i.naturalWidth / i.naturalHeight : 1); i.onerror = () => done(0); i.src = u; });
  if (!ratio) { forgetCover(t.id, u); throw new Error('La imagen de la portada no abre'); }
  return { u, ratio };
}
// Portada de la canción que suena: minirreproductor, reproductor, fondo y colores, todo a la vez.
// mini.dataset.id dice qué canción está puesta. Si la portada no llegó a pintarse hay que soltarlo:
// con el id puesto, updateUI la da por hecha y se queda la anterior hasta cambiar de canción.
let coverJob = 0;
async function paintTrackCover(t, attempt = 0) {
  const job = ++coverJob;
  let u = '', ratio = 1, failed = false;
  try { ({ u, ratio } = await readCover(t)); } catch (e) { failed = true; console.warn('portada', e); }
  // Sin portada propia el reproductor muestra el logo; sus colores (negro y morado) no son los de la
  // canción, así que la paleta sale de la firma de la canción y no del logo.
  const big = u || await getPlayerLogoURL();
  if (job !== coverJob) return; // hay una petición más nueva
  if (cur()?.id !== t.id) { mini.dataset.id = ''; return; } // si se vuelve a esta canción, se pinta
  if (!failed || !attempt) {
    paintCover($('.mini-cover', mini), t, u);
    paintCover($('.p-cover', player), t, big);
    wallFrame.show(t, big, ratio, `linear-gradient(hsl(${hue(t.album || t.artist || t.title)} 40% 30%),transparent)`);
    // La miniatura de YouTube se enseña, pero el navegador no deja leer sus colores.
    if (isYouTube(t)) applyTrackAtmosphere(t); else applyTrackAtmosphere(t, big, { paletteFromCover: !!u });
    if (S.tab === 'discovery' && constScene?.song !== t.id && !view.querySelector('input:focus')) render(true);
  }
  if (!failed) { if (attempt) setMediaSession(t); return; } // la pantalla bloqueada también la recupera
  if (attempt < COVER_RETRY.length) setTimeout(() => { if (job === coverJob) paintTrackCover(t, attempt + 1); }, COVER_RETRY[attempt]);
  else mini.dataset.id = ''; // el próximo cambio de estado (pausa, reproducir…) lo intenta otra vez
}
// Artista y álbum en el reproductor: enlaces a su vista en la biblioteca (solo si existen).
function paintPlayerMeta(t) {
  const p = $('.a', player); p.textContent = '';
  const link = (text, act, label) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'lk'; b.dataset.act = act; b.textContent = text; b.setAttribute('aria-label', label); return b; };
  if (isYouTube(t)) p.insertAdjacentHTML('afterbegin', YT_LOGO + ' ');
  if (t.artist) p.append(link(t.artist, 'goArtist', `Ir al artista ${t.artist}`)); else p.append('Artista desconocido');
  if (t.album) { const sep = document.createElement('span'); sep.className = 'sep'; sep.setAttribute('aria-hidden', 'true'); sep.textContent = '·'; p.append(sep, link(t.album, 'goAlbum', `Ir al álbum ${t.album}`)); }
}
function updateUI() {
  const t = cur();
  document.body.classList.toggle('has-mini', !!t);
  mini.hidden = !t;
  if (!t) return;
  const playing = !audio.paused;
  $('.mini-open', mini).setAttribute('aria-label', 'Abrir reproductor, ' + t.title);
  $('.t', mini).textContent = t.title; $('.a', mini).textContent = t.artist || 'Artista desconocido'; if (isYouTube(t)) $('.a', mini).insertAdjacentHTML('afterbegin', YT_LOGO + ' ');
  mini.querySelector('[data-act=toggle]').innerHTML = playing ? I.pause : I.play;
  mini.querySelector('[data-act=next]').innerHTML = I.next;
  $('.t', player).textContent = t.title; player.classList.toggle('yt-song', isYouTube(t));
  paintPlayerMeta(t);
  player.querySelector('.play').innerHTML = playing ? I.pause : I.play;
  const pc = $('.p-compact', player);
  if (pc) { $('.t', pc).textContent = t.title; $('.a', pc).textContent = t.artist || 'Artista desconocido'; $('[data-act=toggle]', pc).innerHTML = playing ? I.pause : I.play; }
  player.classList.toggle('playing', playing);
  const fav = player.querySelector('.fav'); fav.innerHTML = I.heart; fav.classList.toggle('on', !!t.fav); fav.setAttribute('aria-pressed', String(!!t.fav));
  const sh = player.querySelector('[data-act=shuffle]'); sh.classList.toggle('on', S.shuffle); sh.setAttribute('aria-pressed', String(!!S.shuffle));
  const rb = player.querySelector('[data-act=repeat]'); rb.innerHTML = S.repeat === 'one' ? I.rep1 : I.rep; rb.classList.toggle('on', S.repeat !== 'off'); rb.setAttribute('aria-pressed', String(S.repeat !== 'off')); rb.setAttribute('aria-label', S.repeat === 'one' ? 'Repetir: esta canción' : S.repeat === 'all' ? 'Repetir: toda la cola' : 'Repetir: desactivado');
  if (playErr && playErr.trackId !== t.id) clearPlayError();
  if (mini.dataset.id !== t.id) {
    mini.dataset.id = t.id;
    if (!swatchBar.hidden) setSwatchBar(true);
    ensureWave(t);
    if (!CHOREOS.has(t.id)) choreoReader.set(null);
    kicksFor = null; useChoreo(t); ensureChoreo(t);
    pulseReader.set(PULSES.get(t.id)); // pulso ya conocido de esta canción (o ninguno hasta analizarla)
    paintTrackCover(t);
  }
  tick();
  const sheet = $('.p-sheet'); if (!sheet.hidden && sheet.dataset.kind === 'queue') showQueue();
  refreshRows();
}
const pCur = $('#player .times .cur'), pRem = $('#player .times .rem');
function tick() {
  const t = cur();
  const d = audio.duration || t?.duration || 0, c = displayClock.read();
  const p = d ? (c / d) * 100 : 0;
  $('.mini-progress span').style.width = p + '%';
  const rawWave = t ? WAVES.get(t.id) : null;
  currentSignal = computeRealWaveformSignal(Array.isArray(rawWave) ? rawWave : null, d ? c / d : 0, !audio.paused);
  // Con el fondo animando, las variables CSS las pinta él a cada frame (paintVisVars); aquí solo
  // el respaldo para calidad Minimalista / movimiento reducido (sin bucle de animación).
  player.classList.toggle('stage-live', stageVis.running);
  if (!stageVis.running) {
    player.style.setProperty('--vis-energy', currentSignal.energy);
    player.style.setProperty('--vis-bass', currentSignal.bass);
    player.style.setProperty('--vis-mid', currentSignal.mid);
    player.style.setProperty('--vis-high', currentSignal.high);
  }
  const sigTag = $('[data-signal-tag]', player);
  if (sigTag) {
    const pulse = pulseReader.pulse;
    const source = pulse && !audio.paused ? 'real-pulse' : currentSignal.source;
    const text = source === 'real-pulse'
      ? `PULSO REAL${pulse.bpm ? ` · ${Math.round(pulse.bpm)} BPM` : ''}`
      : currentSignal.source === 'real-waveform' ? 'ONDA REAL · ANALIZANDO PULSO'
        : (Array.isArray(rawWave) ? 'ONDA REAL · EN PAUSA' : 'ATMÓSFERA CROMÁTICA');
    if (sigTag.textContent !== text) sigTag.textContent = text;
    sigTag.dataset.source = source;
  }
  if (player.classList.contains('open') && !seeking) {
    const r = $('.seek input'); r.value = d ? (c / d) * 1000 : 0; r.style.setProperty('--p', p + '%');
    pCur.textContent = (displayClock.estimated ? '≈' : '') + fmt(c); pRem.textContent = '-' + fmt(d - c);
  }
  // Fila que suena (biblioteca, cola): onda y tiempo. El tiempo del reproductor se busca dentro de #player: .cur también es la clase de la fila.
  for (const w of document.querySelectorAll('.row.cur .wave')) w.style.setProperty('--p', p.toFixed(2) + '%');
  for (const s of document.querySelectorAll('.row.cur .live')) s.textContent = fmt(c);
  if (player.classList.contains('open')) ribbon?.poke();
}
let seeking = false;
const seekEl = $('.seek input');
let lastScrubAt = 0;
function scrubTo(f) { seeking = true; lastScrubAt = performance.now(); const d = audio.duration || cur()?.duration || 0; seekEl.value = Math.round(f * 1000); seekEl.style.setProperty('--p', f * 100 + '%'); pCur.textContent = fmt(f * d); pRem.textContent = '-' + fmt(d - f * d); }
function commitSeek(f) { const d = audio.duration || 0; scrubTo(f); if (d) audio.currentTime = f * d; seeking = false; positionState(); tick(); }
seekEl.addEventListener('input', () => scrubTo(seekEl.value / 1000));
seekEl.addEventListener('change', () => commitSeek(seekEl.value / 1000));
// Cuerda de la canción (seek-ribbon.js): la barra de progreso con la forma real, física y secciones.
const ribbon = createSeekRibbon({
  root: $('.seek', player),
  input: seekEl,
  getPeaks: () => { const t = cur(), w = t && WAVES.get(t.id); return Array.isArray(w) ? w : (t ? placeholderPeaks(t.id) : []); },
  getProgress: () => (seeking ? seekEl.value / 1000 : progressNow() / 100),
  getDuration: () => audio.duration || cur()?.duration || 0,
  getSignal: livePulse,
  getPulse: () => pulseReader.pulse,
  isPlaying: () => !audio.paused && !audio.ended,
  onScrub: scrubTo,
  onCommit: commitSeek,
  reducedMotion: reducedMotionQ.matches,
});

// Vigilante del reloj: si el reloj se queda en modo arrastre sin dedo, lo suelta; si suena y la
// posición no avanza, lo anota en la bitácora (y reintenta un seek pendiente); y refresca la
// pantalla cada segundo aunque WebKit deje de emitir timeupdate.
const clockState = { lastT: 0, still: 0 }, clockStats = { released: 0, stalls: 0 };
setInterval(() => {
  const open = player.classList.contains('open');
  const v = clockWatchStep(clockState, { now: performance.now(), playing: !audio.paused && !audio.ended, open, uiSeeking: seeking,
    dragging: $('.seek', player).classList.contains('scrubbing'), lastScrubAt, t: audio.currentTime || 0, readyState: audio.readyState });
  if (v.releaseSeeking) { seeking = false; clockStats.released++; LIFE.record('local_audio', { event: 'clock_seeking_released', positionSec: audio.currentTime || 0 }); }
  if (v.stalled) {
    clockStats.stalls++;
    LIFE.record('local_audio', { event: 'clock_stalled', positionSec: audio.currentTime || 0, fallbackReason: audio.seeking ? 'media_seeking' : 'no_progress' });
    if (audio.seeking) { try { audio.currentTime = audio.currentTime; } catch {} }
  }
  if (!audio.paused && !document.hidden && (open || v.stalled || clockState.still >= 3)) tick();
}, 1000);

function openPlayer() {
  if (!cur()) return; player.scrollTop = 0; $('.p-main', player).scrollTop = 0; player.inert = false; player.classList.add('open'); player.setAttribute('aria-hidden', 'false'); tick(); stageVis.setOpen(true); ribbon.setOpen(true); coverFx.setOpen(true); fps.sync();
  relayoutStage(); ensureChoreo();
  player.classList.toggle('stage-live', stageVis.running);

}
function closePlayer() { setImmersive(false); wallFrame.setEditing(false); setPlayerMenu(false); setSwatchBar(false); player.classList.remove('open'); player.inert = true; player.setAttribute('aria-hidden', 'true'); $('.p-sheet').hidden = true; setEnvDock(false); stageVis.setOpen(false); ribbon.setOpen(false); coverFx.setOpen(false); fps.sync(); }

// La cola se pinta por bloques y solo cambia lo que cambió: con miles de canciones, abrirla o
// pausar no rehace la lista ni pierde el lugar por donde ibas.
const QUEUE_CHUNK = 80;
let queueShown = QUEUE_CHUNK;
let queueEditing = false, queueDrag = null;
function paintIfChanged(el, html) {
  if (el._html === html) return;
  el._html = html; el.innerHTML = html; hydrate(el);
}
function showQueue() {
  const sheet = $('.p-sheet');
  if (queueDrag) { if (queueDrag.same()) return; queueDrag.end(false); }
  if (sheet.hidden || !sheet.querySelector('.q-next')) {
    queueShown = QUEUE_CHUNK; queueEditing = false;
    sheet.innerHTML = `<h4>Cola de reproducción <button class="ic sm" data-act="sheetClose" aria-label="Cerrar"><svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button></h4>
  <div class="sub" style="margin-bottom:6px">Sonando</div><div class="q-now"></div><div class="q-next"></div>`;
  }
  sheet.hidden = false; sheet.dataset.kind = 'queue';
  const at = S.qi + 1, ids = S.queue.slice(at);
  paintIfChanged(sheet.querySelector('.q-now'), cur() ? `<div class="rows">${row(cur(), 'queueNow')}</div>` : '');
  if (!ids.length) queueEditing = false;
  const one = (t, i) => (queueEditing ? queueEditRow(t, i) : row(t, 'queueView').replace('data-play=', `data-qi="${i}" data-play=`));
  paintIfChanged(sheet.querySelector('.q-next'), `<div class="q-head"><span class="sub">${ids.length ? `A continuación · ${ids.length}` : ''}</span>${ids.length ? `<button type="button" class="q-toggle" data-act="queueEdit" aria-pressed="${queueEditing}">${queueEditing ? 'Listo' : 'Editar'}</button>` : ''}</div>
  ${ids.length ? `<div class="rows${queueEditing ? ' q-editing' : ''}">${ids.slice(0, queueShown).map((id, i) => { const t = S.tracks.get(id); return t ? one(t, at + i) : ''; }).join('')}</div>` : `<div class="empty" style="padding:20px"><b>No hay nada a continuación</b>Usa «Reproducir a continuación» en el menú ··· de una canción.</div>`}`);
}
$('.p-sheet').addEventListener('scroll', (e) => {
  const el = e.currentTarget;
  if (queueDrag || el.dataset.kind !== 'queue' || S.queue.length - S.qi - 1 <= queueShown || el.scrollHeight - el.scrollTop - el.clientHeight > 900) return;
  queueShown += QUEUE_CHUNK; showQueue();
}, { passive: true });
// Editar la cola: quitar con el botón de la izquierda y ordenar arrastrando el agarre de la derecha.
// Con teclado, las flechas mueven la canción que tiene el foco.
function queueEditRow(t, i) {
  return `<div class="row q-row" data-at="${i}" data-nolp>
    <button type="button" class="ic q-del" data-act="queueDrop" aria-label="Quitar ${esc(t.title)} de la cola"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8 12h8"/></svg></button>
    ${coverHTML(t)}<div class="tx"><b>${esc(t.title)}</b><span>${esc(t.artist || 'Artista desconocido')}</span></div>
    <button type="button" class="ic q-grip" aria-label="Mover ${esc(t.title)}. Usa las flechas arriba y abajo"><svg viewBox="0 0 24 24"><path d="M5 9h14M5 15h14"/></svg></button>
  </div>`;
}
const queueRowAt = (i) => $(`.q-row[data-at="${i}"]`, $('.p-sheet'));
function dropFromQueue(at) {
  const r = queueDrop(S, at); if (r.queue.length === S.queue.length) return;
  S.queue = r.queue; S.origQueue = r.origQueue; saveSoon();
  const sheet = $('.p-sheet'); if (!sheet.hidden && sheet.dataset.kind === 'queue') showQueue();
}
function moveInQueue(from, to) {
  S.queue = queueMove(S.queue, S.qi, from, to);
  if (!S.shuffle) S.origQueue = S.queue.slice();
  saveSoon(); showQueue();
}
$('.p-sheet').addEventListener('keydown', (e) => {
  const g = e.target.closest('.q-grip'), step = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (!g || !step) return;
  e.preventDefault();
  const from = +g.closest('.q-row').dataset.at, to = from + step;
  if (to <= S.qi || to >= S.queue.length) return;
  if (to - S.qi > queueShown) queueShown += QUEUE_CHUNK;
  moveInQueue(from, to); queueRowAt(to)?.querySelector('.q-grip').focus();
});
$('.p-sheet').addEventListener('pointerdown', (e) => {
  const grip = e.target.closest('.q-grip'); if (!grip || queueDrag || e.button > 0) return;
  e.preventDefault();
  const sheet = $('.p-sheet'), el = grip.closest('.q-row'), rows = [...el.parentElement.children];
  const from = rows.indexOf(el), base = +rows[0].dataset.at, h = rows[1] ? rows[1].offsetTop - rows[0].offsetTop : el.offsetHeight;
  const y0 = e.clientY + sheet.scrollTop, ids = S.queue.join(), qi = S.qi;
  let y = e.clientY, to = from, raf = 0;
  const place = () => {
    const dy = Math.max(-from * h, Math.min((rows.length - 1 - from) * h, y + sheet.scrollTop - y0));
    to = from + Math.round(dy / h);
    el.style.transform = `translateY(${dy}px)`;
    rows.forEach((r, i) => { if (r !== el) r.style.transform = i > from && i <= to ? `translateY(${-h}px)` : i < from && i >= to ? `translateY(${h}px)` : ''; });
  };
  const loop = () => { // cerca del borde la hoja avanza sola
    const b = sheet.getBoundingClientRect(), up = b.top + 90 - y, down = y - (b.bottom - 90);
    const v = up > 0 ? -Math.min(14, up / 5) : down > 0 ? Math.min(14, down / 5) : 0;
    if (v) { sheet.scrollTop += v; place(); }
    raf = requestAnimationFrame(loop);
  };
  const move = (ev) => { if (ev.pointerId !== e.pointerId) return; y = ev.clientY; place(); };
  const up = (ev) => { if (ev.pointerId === e.pointerId) end(ev.type === 'pointerup'); };
  function end(commit) {
    cancelAnimationFrame(raf); queueDrag = null;
    grip.removeEventListener('pointermove', move); for (const k of ['pointerup', 'pointercancel']) grip.removeEventListener(k, up);
    el.classList.remove('q-drag'); rows.forEach((r) => { r.style.transform = ''; });
    if (commit && to !== from) moveInQueue(base + from, base + to);
  }
  queueDrag = { end, same: () => S.qi === qi && S.queue.join() === ids };
  el.classList.add('q-drag'); try { grip.setPointerCapture(e.pointerId); } catch {}
  grip.addEventListener('pointermove', move); for (const k of ['pointerup', 'pointercancel']) grip.addEventListener(k, up);
  raf = requestAnimationFrame(loop);
});
function showInfo() {
  const t = cur(); if (!t) return;
  const sheet = $('.p-sheet'); sheet.hidden = false; sheet.dataset.kind = 'info';
  sheet.innerHTML = `<h4>${esc(t.title)} <button class="ic sm" data-act="sheetClose" aria-label="Cerrar"><svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button></h4>
  <dl><dt>Artista</dt><dd>${esc(t.artist || '—')}</dd><dt>Álbum</dt><dd>${esc(t.album || '—')}</dd>
  ${t.year ? `<dt>Año</dt><dd>${esc(String(t.year))}</dd>` : ''}${t.genre ? `<dt>Género</dt><dd>${esc(t.genre)}</dd>` : ''}<dt>Duración</dt><dd>${fmt(audio.duration || t.duration)}</dd>
  <dt>Escuchada</dt><dd>${t.plays || 0} ${t.plays === 1 ? 'vez' : 'veces'}</dd><dt>Añadida</dt><dd>${new Date(t.addedAt).toLocaleDateString()}</dd></dl>
  <details class="tech"><summary>Detalles técnicos</summary><dl><dt>Formato</dt><dd>${esc(t.format.toUpperCase())} · ${bytes(t.size)}</dd>
  <dt>Archivo</dt><dd>${esc(t.fileName)}</dd>
  ${t.sourceId ? `<dt>Origen</dt><dd>${esc(t.sourceId)}</dd>` : ''}<dt>SHA-256</dt><dd style="font-family:var(--mono);font-size:11px">${t.id}</dd>
  ${t.userEdited ? `<dt>Etiquetas</dt><dd>${t.tagsNote ? `Editadas solo en la biblioteca<br><span class="sub">${esc(t.tagsNote)}</span>` : t.tagsWrittenAt ? 'Editadas en la biblioteca y en el archivo' : 'Editadas en la biblioteca'}</dd>` : ''}
  ${t.prevIds?.length ? `<dt>SHA anterior</dt><dd style="font-family:var(--mono);font-size:11px">${esc(t.prevIds[t.prevIds.length - 1])}</dd>` : ''}</dl></details>
  <div class="btnrow" style="margin-top:12px"><button class="btn ghost" data-act="editCur">${I.edit} Editar título y artista</button></div>`;
}

// ---------------- menús ----------------
// El menú se abre sobre la pantalla: el foco entra en su primer ítem y vuelve al abridor al cerrar,
// para que un usuario de teclado o lector no quede detrás de la capa.
let menuReturnFocus = null;
function focusMenu(m) {
  const back = document.activeElement;
  menuReturnFocus = back instanceof HTMLElement && back !== document.body ? back : menuReturnFocus;
  const first = m.querySelector('button.mi, button');
  if (first) requestAnimationFrame(() => { if (m.isConnected) first.focus({ preventScroll: true }); });
}
function closeMenus() {
  const ms = document.querySelectorAll('.menu');
  if (!ms.length) return false;
  ms.forEach((x) => x.remove());
  const back = menuReturnFocus; menuReturnFocus = null;
  if (back && back.isConnected) back.focus({ preventScroll: true });
  return true;
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!envDock.hidden) { e.preventDefault(); setEnvDock(false); return; }
  if (!pMenu.hidden) { e.preventDefault(); setPlayerMenu(false); return; }
  if (!swatchBar.hidden) { e.preventDefault(); setSwatchBar(false); return; }
  if (closeMenus()) { e.preventDefault(); return; }
  if (wallFrame.editing) { e.preventDefault(); wallFrame.setEditing(false); return; }
  if (player.classList.contains('immersive')) { e.preventDefault(); setImmersive(false); return; }
  if (player.classList.contains('open')) { e.preventDefault(); closePlayer(); return; }
  if (S.tab === 'settings' && S.sub?.pref && !document.querySelector('dialog[open]')) backPref();
});
// Círculos con los colores de la portada: cada uno es un tono que ocupa una parte visible de la
// imagen (su tamaño sigue a cuánto ocupa). «Auto» deja que el reproductor elija.
function swatchesHTML(t, pal) {
  if (!pal) return '<span class="sw-none">No pude leer los colores de esta portada</span>';
  const sel = pal.manual ? String(pal.selected).toUpperCase() : '';
  const max = Math.max(...pal.colors.map((c) => c.weight || 0), 0.01);
  return `<button type="button" class="sw auto" data-act="pickColor" data-track="${esc(t.id)}" data-hex="" aria-pressed="${!pal.manual}" aria-label="Color automático"><span>Auto</span></button>` +
    pal.colors.map((c) => `<button type="button" class="sw" data-act="pickColor" data-track="${esc(t.id)}" data-hex="${esc(c.hex)}" style="--sw:${esc(c.hex)};--k:${(0.62 + 0.38 * Math.sqrt((c.weight || 0) / max)).toFixed(2)}" aria-pressed="${c.hex.toUpperCase() === sel}" aria-label="Usar este color (${Math.round((c.weight || 0) * 100)} % de la portada)"></button>`).join('');
}
async function fillSwatches(root, t) {
  const box = root.querySelector(`[data-swatches="${CSS.escape(t.id)}"]`); if (!box) return;
  const pal = await trackPalette(t).catch(() => null);
  if (box.isConnected) box.innerHTML = swatchesHTML(t, pal);
}
function menu(t, opts = {}) {
  if (!t) return;
  const m = document.createElement('div'); m.className = 'menu';
  const isCur = cur()?.id === t.id;
  m.classList.add('track-menu');
  const tile = (k, icon, full, short, on = false) => `<button class="mi mt${on ? ' on' : ''}" data-m="${k}" aria-label="${esc(full)}">${icon}<span class="sr-only">${esc(full)}</span><span aria-hidden="true">${esc(short)}</span></button>`;
  const sub = [t.album, t.year].filter(Boolean).join(' · ');
  m.innerHTML = `<div><div class="mh hero">${coverHTML(t)}<div><b>${esc(t.title)}</b><span>${esc(t.artist || 'Artista desconocido')}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</div>
      ${isCur ? `<button class="mplay" data-m="toggle" aria-label="${audio.paused ? 'Reanudar' : 'Pausar'}">${audio.paused ? I.play : I.pause}<span class="sr-only">${audio.paused ? 'Reanudar' : 'Pausar'}</span></button>` : `<button class="mplay" data-m="now" aria-label="Reproducir ahora">${I.play}<span class="sr-only">Reproducir ahora</span></button>`}</div>
    <div class="mtiles">
      ${tile('next', I.queue, 'Reproducir a continuación', 'Siguiente')}
      ${tile('last', I.list, 'Añadir al final de la cola', 'Al final')}
      ${tile('fav', I.heart, t.fav ? 'Quitar de favoritos' : 'Añadir a favoritos', t.fav ? 'Favorita' : 'Favorito', !!t.fav)}
      ${tile('pl', I.plus, 'Añadir a playlist', 'Playlist')}
    </div>
    ${t.hasCover ? `<div class="msec"><span>Color del reproductor</span><div class="swatches" data-swatches="${esc(t.id)}"><i class="sw-wait"></i></div></div>` : ''}
    <div class="mgroup">
      ${opts.at ? `<button class="mi" data-m="unq">${I.list} Quitar de la cola</button>` : ''}
      ${opts.player ? `<button class="mi" data-m="open">${I.up} Abrir reproductor</button><button class="mi" data-m="queue">${I.list} Ver cola de reproducción</button>` : ''}
      ${t.artist ? `<button class="mi" data-m="radio">${I.shuffle} Aleatorio de ${esc(t.artist)}</button>` : ''}
      ${t.artist ? `<button class="mi" data-m="artist">${I.user} Ir al artista</button>` : ''}
      ${t.album ? `<button class="mi" data-m="album">${I.disc} Ir al álbum</button>` : ''}
    </div>
    <div class="mgroup">
      ${isYouTube(t) ? `<a class="mi" href="${esc(officialUrl(t.videoId) || '')}" target="_blank" rel="noopener">${YT_LOGO} Abrir en YouTube</a>` : `<button class="mi" data-m="edit">${I.edit} Editar título y artista</button>
      <button class="mi" data-m="cover">${I.disc} Cambiar portada</button>
      <button class="mi" data-m="mb">${I.info} Completar datos y portada</button>`}
      ${t.orig ? `<button class="mi" data-m="orig">${I.info} Volver a los datos originales</button>` : ''}
      ${S.sub?.kind === 'playlist' ? `<button class="mi" data-m="unpl">${I.trash} Quitar de esta playlist</button>` : ''}
    </div>
    <div class="mgroup"><button class="mi danger" data-m="del">${I.trash} Quitar de la biblioteca</button></div></div>`;
  if (t.hasCover) fillSwatches(m, t);
  document.body.append(m); hydrate(m); focusMenu(m);
  m.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-m]'); if (!b && e.target !== m) return; m.remove(); if (!b) return;
    const k = b.dataset.m;
    if (k === 'next' || k === 'last') enqueue([t.id], k);
    else if (k === 'now') playFrom(opts.ctx, t.id);
    else if (k === 'unq') { if (S.queue[+opts.at] === t.id) dropFromQueue(+opts.at); }
    else if (k === 'toggle') toggle();
    else if (k === 'open') openPlayer();
    else if (k === 'queue') { openPlayer(); showQueue(); }
    else if (k === 'radio') { const ids = groupTracks('artist', t.artist).ts.map((x) => x.id); playList(ids, Math.max(0, ids.indexOf(t.id)), true); }
    else if (k === 'fav') toggleFav(t.id);
    else if (k === 'artist') openGroup('artist', t.artist);
    else if (k === 'album') openAlbum(t);
    else if (k === 'pl') pickPlaylist(t);
    else if (k === 'cover') pickCover(t);
    else if (k === 'edit') editTrack(t);
    else if (k === 'mb') { E.queue = [t.id, ...E.queue.filter((x) => x !== t.id)]; E.force.add(t.id); runEnrich(); }
    else if (k === 'orig') await restoreOriginal(t);
    else if (k === 'unpl') { const p = S.playlists.find((x) => x.id === S.sub.key); p.trackIds = p.trackIds.filter((x) => x !== t.id); await db.put('playlists', p); render(true); }
    else if (k === 'del') {
      if (!confirm(`¿Quitar «${t.title}» de la app? ${isYouTube(t) ? 'El video sigue en YouTube.' : 'El archivo original no se toca.'}`)) return;
      const wasPlaying = !audio.paused && cur()?.id === t.id;
      const delRes = await deleteAudio(t);
      if (delRes?.audioError) {
        const gc = (await db.get('kv', 'audioGC').catch(() => null)) || [];
        gc.push({ id: t.id, storage: t.storage });
        await db.put('kv', gc, 'audioGC').catch(() => {});
      }
      S.tracks.delete(t.id); musicSync.dirty();
      dropCover(t.id); if (native) nativeAudio.forget(t.id);
      const r = queueRemoveTrack({ queue: S.queue, qi: S.qi, origQueue: S.origQueue, history: S.history, playlists: S.playlists, enrich: E }, t.id);
      S.queue = r.queue; S.qi = r.qi; S.origQueue = r.origQueue; S.history = r.history; S.playlists = r.playlists;
      E.queue = r.enrich.queue; E.review = r.enrich.review;
      for (const pid of r.changedPlaylists) { const pl = S.playlists.find((x) => x.id === pid); if (pl) await db.put('playlists', pl); }
      if (r.wasCurrent) {
        loader.reset();
        const nextTrack = cur();
        if (nextTrack) loadTrack(nextTrack, wasPlaying);
        else if ('mediaSession' in navigator) { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = 'none'; }
      }
      saveSoon(); render(true); updateUI();
    }
  });
}
async function restoreOriginal(t) {
  Object.assign(t, t.orig);
  delete t.orig; delete t.mb; delete t.userEdited;
  t._n = searchKey(t);
  if (t.coverSource === 'user' || isFetchedCover(t.coverSource)) {
    // La portada del archivo sigue dentro del audio guardado: se lee antes de quitar la actual.
    try {
      const blob = await loadAudio(t);
      if (!blob) throw Error('audio');
      const { cover } = await readMeta(new File([blob], t.fileName || `audio.${t.format}`, { type: t.mime || blob.type }));
      if (cover) await db.put('covers', cover, t.id); else await db.del('covers', t.id);
      t.hasCover = !!cover;
      delete t.coverSource; delete t.coverStamp; delete t.origHadCover;
      dropCover(t.id);
      if (cover) scanPalettes([t.id]);
    } catch { toast('No se pudo leer el archivo: se conserva la portada actual'); }
  }
  await db.replaceTrack(strip(t));
  mini.dataset.id = '';
  if (cur()?.id === t.id) setMediaSession(t);
  render(true); updateUI();
}
// «A continuación» / «al final» para una o varias canciones (artista, álbum, playlist).
function enqueue(ids, where) {
  if (!ids.length) return;
  if (!S.queue.length || S.qi < 0) return playList(ids, 0, false);
  const r = queueInsert(S.queue, S.qi, ids, where); S.queue = r.queue; S.qi = r.qi;
  saveSoon(); if (player.querySelector('.p-sheet:not([hidden])')?.dataset.kind === 'queue') showQueue();
  const n = ids.length;
  toast(where === 'next' ? (n > 1 ? `${n} canciones sonarán a continuación` : 'Sonará a continuación') : (n > 1 ? `${n} canciones añadidas a la cola` : 'Añadida a la cola'));
}
// Menú de un grupo: artista, álbum, carpeta o playlist (toque largo sobre su tarjeta o fila).
function groupMenu(kind, key) {
  const { name, artist = '', ts } = groupTracks(kind, key); if (!ts.length) return;
  const ids = ts.map((t) => t.id), lead = ts.find((t) => t.hasCover) || ts[0];
  const label = { artist: 'Artista', album: 'Álbum', folder: 'Carpeta', playlist: 'Playlist' }[kind] || '';
  const m = document.createElement('div'); m.className = 'menu';
  const tile = (k, icon, full, short) => `<button class="mi mt" data-m="${k}" aria-label="${esc(full)}">${icon}<span class="sr-only">${esc(full)}</span><span aria-hidden="true">${esc(short)}</span></button>`;
  m.innerHTML = `<div><div class="mh hero">${coverHTML(lead, kind === 'artist' ? 'round' : '')}<div><b>${esc(name)}</b><span>${label} · ${ts.length} ${ts.length === 1 ? 'canción' : 'canciones'}</span><small>${fmt(ts.reduce((a, t) => a + (t.duration || 0), 0))}</small></div>
      <button class="mplay" data-m="play" aria-label="Reproducir">${I.play}<span class="sr-only">Reproducir</span></button></div>
    <div class="mtiles">
      ${tile('shuffle', I.shuffle, 'Reproducir en aleatorio', 'Aleatorio')}
      ${tile('next', I.queue, 'Reproducir a continuación', 'Siguiente')}
      ${tile('last', I.list, 'Añadir al final de la cola', 'Al final')}
      ${tile('pl', I.plus, 'Añadir todo a una playlist', 'Playlist')}
    </div>
    <div class="mgroup">
      <button class="mi" data-m="open">${kind === 'artist' ? I.user : I.disc} Abrir ${label.toLowerCase()}</button>
      ${artist ? `<button class="mi" data-m="artist">${I.user} Ir al artista</button>` : ''}
    </div>
    ${kind === 'playlist' ? `<div class="mgroup"><button class="mi danger" data-m="delpl">${I.trash} Borrar playlist</button></div>` : ''}</div>`;
  document.body.append(m); hydrate(m); focusMenu(m);
  m.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-m]'); if (!b && e.target !== m) return; m.remove(); if (!b) return;
    const k = b.dataset.m;
    if (k === 'play') playList(ids, 0, false);
    else if (k === 'shuffle') playList(ids, Math.floor(Math.random() * ids.length), true);
    else if (k === 'next' || k === 'last') enqueue(ids, k);
    else if (k === 'pl') pickPlaylist({ title: name, ids });
    else if (k === 'open') openGroup(kind, key);
    else if (k === 'artist') openGroup('artist', artist);
    else if (k === 'delpl') { const p = S.playlists.find((x) => x.id === key); if (p && confirm(`¿Borrar la playlist «${p.name}»? Las canciones se quedan.`)) { await db.del('playlists', p.id); S.playlists = S.playlists.filter((x) => x !== p); if (S.sub?.key === key) S.sub = null; render(true); } }
  });
}
async function newPlaylist(name) {
  name = (name ?? prompt('Nombre de la playlist'))?.trim(); if (!name) return null;
  const p = { id: 'pl_' + Date.now().toString(36), name, trackIds: [], createdAt: Date.now() };
  await db.put('playlists', p); S.playlists.push(p); return p;
}
function pickPlaylist(t) {
  const m = document.createElement('div'); m.className = 'menu';
  m.innerHTML = `<div><div class="mh"><div><b>Añadir a playlist</b><span>${esc(t.title)}</span></div></div>
  <button class="mi" data-p="__new">${I.plus} Nueva playlist</button>${S.playlists.map((p) => `<button class="mi" data-p="${esc(p.id)}">${I.list} ${esc(p.name)}</button>`).join('')}</div>`;
  document.body.append(m);
  m.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-p]'); if (!b && e.target !== m) return; m.remove(); if (!b) return;
    const p = b.dataset.p === '__new' ? await newPlaylist() : S.playlists.find((x) => x.id === b.dataset.p);
    if (!p) return; const add = (t.ids || [t.id]).filter((id) => !p.trackIds.includes(id)); p.trackIds.push(...add);
    await db.put('playlists', p); toast(t.ids ? `${countLabel(add.length, 'añadida')} a «${p.name}»` : `Añadida a «${p.name}»`);
  });
}

// ---------------- toast ----------------
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2400); }

// ---------------- navegación ----------------
function go(tab, sub = null) { S.tab = tab; S.sub = sub; closePlayer(); return render(); }

// Mantener presionado cualquier canción, artista, álbum, playlist, carpeta o el mini player abre su menú.
attachLongPress(document, {
  resolve: (el) => {
    const x = el.closest?.(PRESSABLE);
    // Dentro de un menú abierto no hay menús anidados; en el reproductor sólo cuenta la portada.
    if (!x || x.closest('.menu') || (x.closest('#player') && !x.classList.contains('p-cover'))) return null;
    return x;
  },
  open: (el) => {
    const it = describeItem(el); if (!it) return;
    document.querySelectorAll('.menu').forEach((m) => m.remove());
    if (it.kind === 'current') return menu(cur(), { player: el.id === 'mini' });
    if (it.kind === 'track') return menu(S.tracks.get(it.id), { ctx: it.ctx });
    if (S.tracks.size) groupMenu(it.kind, it.key);
  },
});

document.addEventListener('click', async (e) => {
  const link = e.target.closest('[data-pref]');
  if (link) return openPref(link.dataset.pref);
  if (e.target.closest('[data-pref-back]')) return backPref();
  if (e.target.closest('[data-order]')) { toggleShuffle(); return render(true); }
  const repeat = e.target.closest('[data-repeat]');
  if (repeat) { S.repeat = repeat.dataset.repeat; updateUI(); saveSoon(); return render(true); }
  const tabB = e.target.closest('#tabs [data-tab]');
  if (tabB) {
    if (S.tab === tabB.dataset.tab && !S.sub) return view.scrollTo({ top: 0, behavior: 'smooth' });
    S.sub = null;
    S.tab = tabB.dataset.tab;
    return render();
  }
  const mb = e.target.closest('[data-menu]'); if (mb) { e.stopPropagation(); return menu(S.tracks.get(mb.dataset.menu), { ctx: mb.closest('[data-ctx]')?.dataset.ctx, at: mb.closest('[data-qi]')?.dataset.qi }); }
  const qi = e.target.closest('[data-qi]'); if (qi) { S.qi = +qi.dataset.qi; loadTrack(cur()); saveSoon(); return; }
  const wv = e.target.closest('.row.cur .wave');
  if (wv && cur()?.id === wv.dataset.wave) { // tocar la onda: saltar a ese punto
    const d = audio.duration || 0, r = wv.getBoundingClientRect();
    if (d && r.width) { audio.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * d; tick(); positionState(); }
    return;
  }
  const pl = e.target.closest('[data-play]');
  if (pl) {
    const ctx = pl.dataset.ctx, id = pl.dataset.play;
    if (ctx === 'queueNow') return;
    if (cur()?.id === id) return toggle();
    return playFrom(ctx, id);
  }
  const op = e.target.closest('[data-open]'); if (op) return openGroup(op.dataset.open, op.dataset.key);
  const ep = e.target.closest('[data-eqp]'); if (ep && PRESETS[ep.dataset.eqp]) { EQS.preset = ep.dataset.eqp; EQS.gains = PRESETS[EQS.preset].slice(); EQS.preamp = Math.min(0, -Math.max(...EQS.gains)); applyEQ(); saveEQ(); return render(true); }
  const ssrc = e.target.closest('[data-search-src]');
  if (ssrc) {
    const nextMode = ssrc.dataset.searchSrc;
    if (YT.state.mode !== nextMode) {
      if (nextMode === 'local') YT.destroyPlayer();
      YT.state.mode = nextMode;
      render();
    }
    return;
  }
  const sync = e.target.closest('[data-sync]');
  if (sync) {
    try {
      await musicSync.action(sync.dataset.sync, view.querySelector('[data-sync-key]')?.value);
      await render(true);
    } catch { toast('No se pudo guardar la configuración local'); }
    return;
  }
  const m0bEl = e.target.closest('[data-m0b]');
  if (m0bEl) {
    const op = m0bEl.dataset.m0b;
    if (op === 'nativePing') {
      M0B.nativePing().then((st) => toast(st.lastResult)).catch((err) => toast(err.message)).finally(() => render(true));
    } else if (op === 'pair') {
      const code = prompt('Código de 6 caracteres generado en AppLoader → Ajustes → Túnel Companion M0b:');
      if (code) M0B.pair(code).then(() => toast('Emparejado con AppLoader')).catch((err) => toast(err.message)).finally(() => render(true));
    } else if (op === 'ping') {
      M0B.ping().then((st) => toast(st.lastResult)).catch((err) => toast(err.message)).finally(() => render(true));
    } else if (op === 'revoke') {
      M0B.revoke().then(() => toast('Sesión Companion revocada')).finally(() => render(true));
    }
    return;
  }
  if (YT.handleClick(e, { goSettings: () => openPref('youtube') })) return;
  const tj = e.target.closest('[data-tab-jump]');
  if (tj) { S.tab = tj.dataset.tabJump; S.sub = null; return render(); }
  const vd = e.target.closest('[data-vis-dir]');
  if (vd && VISUAL_DIRECTIONS[vd.dataset.visDir]) {
    S.vis.direction = vd.dataset.visDir;
    saveVisualPref('direction', S.vis.direction);
    applyVisualIdentity();
    toast(`Dirección visual: ${VISUAL_DIRECTIONS[S.vis.direction].name}`);
    return render(true);
  }
  const ve = e.target.closest('[data-vis-env]');
  if (ve && ENV_BY_ID[ve.dataset.visEnv]) {
    selectEnvironment(ve.dataset.visEnv, { flash: !!ve.closest('#player') });
    if (S.tab === 'settings' || S.tab === 'home') render(true);
    return;
  }
  const vq = e.target.closest('[data-vis-qual]');
  if (vq && QUALITY_TIERS[vq.dataset.visQual]) {
    S.vis.quality = vq.dataset.visQual;
    S.vis.qualityAuto = false;
    saveVisualPref('quality', S.vis.quality);
    applyVisualIdentity();
    toast(`Calidad visual: ${QUALITY_TIERS[S.vis.quality].name}`);
    return render(true);
  }
  const lv = e.target.closest('[data-lib-view]');
  if (lv && LIBRARY_VIEW_MODES.some((x) => x.id === lv.dataset.libView)) {
    S.vis.libView = lv.dataset.libView;
    saveVisualPref('libView', S.vis.libView);
    return render(true);
  }
  const cn = e.target.closest('[data-const-kind]');
  if (cn) {
    const kind = cn.dataset.constKind;
    if (kind === 'library_artist' && cn.dataset.artist) return openGroup('artist', cn.dataset.artist);
    if (kind === 'genre' && cn.dataset.genre) {
      genreFilter = 'g:' + genreKey(cn.dataset.genre);
      return render(true).then(() => $('#genreSongs')?.scrollIntoView({ block: 'start' }));
    }
    if (kind === 'recommendation' && cn.dataset.artist) {
      toast(`${cn.dataset.label} · ${cn.dataset.sub || 'Recomendación Discovery'}`);
    }
    return;
  }
  const sg = e.target.closest('[data-seg]'); if (sg) { S.libSeg = sg.dataset.seg; return render(); }
  if (e.target.closest('#mini') && !e.target.closest('[data-act]')) return openPlayer();
  const a = e.target.closest('[data-act]'); if (!a) return;
  const act = a.dataset.act;
  if (a.closest('.p-menu')) setPlayerMenu(false);
  ({
    import: chooseImport,
    toggle, next: () => next(false), prev, close: closePlayer, fav: () => cur() && toggleFav(cur().id),
    shuffle: toggleShuffle, repeat: cycleRepeat, queue: showQueue, info: showInfo, editCur: () => cur() && editTrack(cur()),
    sheetClose: () => { queueDrag?.end(false); $('.p-sheet').hidden = true; },
    queueEdit: () => { queueEditing = !queueEditing; showQueue(); $('.q-toggle')?.focus({ preventScroll: true }); },
    queueDrop: () => {
      const at = +a.closest('.q-row').dataset.at; dropFromQueue(at);
      (queueRowAt(at) || queueRowAt(at - 1))?.querySelector('.q-del').focus({ preventScroll: true });
    },
    envDock: () => toggleEnvDock(),
    immersive: () => setImmersive(!player.classList.contains('immersive')),
    frame: () => { setSwatchBar(false); wallFrame.setEditing(!wallFrame.editing); },
    colors: () => setSwatchBar(swatchBar.hidden),
    colorsDone: () => setSwatchBar(false),
    pMenu: () => setPlayerMenu(pMenu.hidden),
    fps: fps.toggle,
    pickColor: async () => {
      const t = S.tracks.get(a.dataset.track); if (!t) return;
      await choosePaletteColor(t, a.dataset.hex || null);
      document.querySelectorAll(`[data-swatches="${CSS.escape(t.id)}"]`).forEach((box) => { box.innerHTML = swatchesHTML(t, t.palette); });
    },
    frameDone: () => wallFrame.setEditing(false),
    frameReset: () => wallFrame.reset(),
    c3dReset: () => const3d?.reset(),
    c3dFull: () => { const sec = a.closest('.c3d'); if (!sec) return; const on = sec.classList.toggle('c3d-fullscreen'); document.body.classList.toggle('c3d-lock', on); a.setAttribute('aria-label', on ? 'Salir de pantalla completa' : 'Pantalla completa'); requestAnimationFrame(() => const3d?.resize()); },
    openPlayerFromGraph: () => openPlayer(),
    readGenres: readMissingGenres,
    back: backToList,
    shuffleAll: () => { const ids = list().map((t) => t.id); playList(ids, Math.floor(Math.random() * ids.length), true); },
    favs: () => { S.libSeg = 'favs'; go('library', null); },
    playCtx: () => playList(ctxLists[a.dataset.ctx] || [], 0, false),
    shuffleCtx: () => { const ids = ctxLists[a.dataset.ctx] || []; playList(ids, Math.floor(Math.random() * ids.length), true); },
    newPl: async () => { const p = await newPlaylist(); if (p) { S.sub = { kind: 'playlist', key: p.id }; render(); } },
    delPl: async () => { const p = S.playlists.find((x) => x.id === a.dataset.key); if (p && confirm(`¿Borrar la playlist «${p.name}»? Las canciones se quedan.`)) { await db.del('playlists', p.id); S.playlists = S.playlists.filter((x) => x !== p); S.sub = null; render(); } },
    persist: async () => { const ok = await navigator.storage?.persist?.(); toast(ok ? 'Persistencia concedida' : 'Safari no la concedió (instala la app en inicio y reintenta)'); render(true); },
    export: exportCatalog, restore: () => $('#restore').click(),
    dupes: showDupes,
    enrichMissing: () => startEnrich(savedOnly().filter((t) => !t.mb && (!t.album || !t.hasCover)).map((t) => t.id)),
    enrichAll: () => startEnrich(savedOnly().filter((t) => !t.mb).map((t) => t.id)),
    enrichPause: () => { E.paused = !E.paused; E.offline = false; if (!E.paused) runEnrich(); saveEnrich(); render(true); },
    enrichCancel: () => { E.queue = []; E.ctrl?.abort(); saveEnrich(); render(true); },
    review: showReview,
    enrichItunes: async () => { ENR.itunes = !useItunes(); await saveENR().catch(() => {}); render(true); toast(ENR.itunes ? 'iTunes activado como fuente' : 'iTunes desactivado'); },
    goArtist: () => { const t = cur(); if (t?.artist) openGroup('artist', t.artist); },
    goAlbum: () => { const t = cur(); if (t) openAlbum(t); },
    eqToggle: async () => {
      EQS.on = !EQS.on; await saveEQ();
      if (native) applyEQ(); else if (EQS.on) enableDSP(); else disableDSP();
      render(true);
    },
    wipe: async () => {
      if (importLock.busy) return toast('Espera a que termine la importación');
      if (!confirm('¿Borrar TODA la biblioteca de esta app? Tus archivos originales no se tocan.')) return;
      E.queue = []; E.review = []; E.ctrl?.abort();
      Object.assign(E, { total: 0, ok: 0, none: 0, paused: false, error: '' }); E.force.clear();
      loader.reset(); if (native) nativeAudio.clear();
      for (const id of [...coverURL.keys()]) dropCover(id);
      await mbCache.clear().catch(() => {}); // índice en memoria; wipeLibraryData borra también las entradas
      await wipeLibraryData();
      S.tracks.clear(); musicSync.dirty(); S.playlists = []; S.queue = []; S.origQueue = []; S.qi = -1; S.history = []; S.sub = null;
      ERRLOG = []; clearPlayError(); sess = null;
      if ('mediaSession' in navigator) { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = 'none'; }
      await persistState(); render(); updateUI();
    },
  })[act]?.() ?? ACTIONS_EXTRA[act]?.();
});
const ACTIONS_EXTRA = {
  hapticsToggle: () => { setHaptics(!HAPTICS.on); render(true); },
  equalizer: () => { closePlayer(); openPref('playback'); },
  updCheck: async () => { await updater.check(); const d = describeUpdate(updater.st, BUILD); toast(d.status === 'current' ? `Al día · build ${shortOf(BUILD)}` : d.text); },
  updApply: () => applyUpdate(),
  updDismiss: () => { updDismissed = updater.st.waitingBuild?.sha || 'any'; paintUpdateBanner(); },
  copyDiag: async () => copyText(await collectDiagnostic(), 'Diagnóstico copiado'),
  errCopy: async () => playErr && copyText(formatDiagnostic(playErr.diag) + '\n\n' + await collectDiagnostic(), 'Diagnóstico copiado'),
  errRetry: () => { const t = cur(); if (!t) return; loader.invalidate(); loadTrack(t, true, audio.currentTime || 0); },
  errDirect: async () => { EQS.on = false; await saveEQ(); disableDSP(); render(true); const t = cur(); if (t) { loader.invalidate(); loadTrack(t, true, audio.currentTime || 0); } },
  errLog: () => {
    const m = document.createElement('div'); m.className = 'menu';
    m.innerHTML = `<div style="max-height:78vh;overflow:auto"><div class="mh"><div><b>Errores de reproducción recientes</b><span>Solo en este dispositivo. Máximo 30.</span></div></div>
      ${ERRLOG.map((d) => `<details class="it" style="display:block;padding:8px 12px"><summary>${esc(d.code)} · ${esc(d.title || '')} · ${esc(new Date(d.at).toLocaleString())}</summary><pre>${esc(formatDiagnostic(d))}</pre></details>`).join('')}
      <button class="mi" data-m="copy">Copiar todo</button><button class="mi" data-m="clear" style="color:var(--tx3)">Vaciar historial</button></div>`;
    document.body.append(m);
    m.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-m]'); if (!b) { if (e.target === m) m.remove(); return; }
      m.remove();
      if (b.dataset.m === 'copy') copyText(ERRLOG.map(formatDiagnostic).join('\n\n----\n'), 'Historial copiado');
      else { ERRLOG = []; await db.put('kv', ERRLOG, 'errlog'); render(true); }
    });
  },
  lifeToggle: () => { const on = LIFE.setEnabled(!LIFE.enabled); toast(on ? 'Bitácora de ciclo de vida activada' : 'Bitácora desactivada'); render(true); },
  lifeExport: () => copyText(JSON.stringify(LIFE.exportSanitized(), null, 2), 'JSON de ciclo de vida copiado'),
  lifeClear: () => { LIFE.clear(); toast('Bitácora vaciada'); render(true); },
};
async function copyText(text, ok) {
  try { await navigator.clipboard.writeText(text); return toast(ok); } catch {}
  const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:-1000px';
  document.body.append(ta); ta.select(); let done = false; try { done = document.execCommand('copy'); } catch {}
  ta.remove(); toast(done ? ok : 'No se pudo copiar');
}
async function collectDiagnostic() {
  let est = {}, persisted = false; try { est = await navigator.storage.estimate(); persisted = await navigator.storage.persisted?.(); } catch {}
  const u = updater.st, c = cur();
  const lines = {
    app: 'ISyMusic', version: BUILD.version, build: BUILD.sha, builtAt: BUILD.builtAt || 'dev', cache: BUILD.cache,
    swController: u.controller ? shortOf(u.activeSW) || 'sí' : 'no', swWaiting: u.waiting ? shortOf(u.waitingBuild) || 'sí' : 'no',
    serverBuild: u.serverBuild ? shortOf(u.serverBuild) : 'sin sondear', update: describeUpdate(u, BUILD).text,
    standalone: String(matchMedia('(display-mode: standalone)').matches || !!navigator.standalone),
    storage: await audioBackend(), persisted: String(!!persisted), usage: est.usage ? bytes(est.usage) : '?', quota: est.quota ? bytes(est.quota) : '?',
    engine: engineText(), ambiente: `${S.vis.environment} · portada ${coverFx.mode || 'plana'}`, tracks: S.tracks.size,
    current: c ? `${c.title} — ${c.artist || ''} (${c.format}, ${c.mime || 'sin mime'}, ${c.storage})` : 'ninguna',
    media: `readyState=${audio.readyState} networkState=${audio.networkState} paused=${audio.paused}`,
    clock: `t=${(audio.currentTime || 0).toFixed(2)} d=${isFinite(audio.duration) ? audio.duration.toFixed(2) : String(audio.duration)} mediaSeeking=${audio.seeking} uiSeeking=${seeking} pantalla=${pCur.textContent} abierto=${player.classList.contains('open')} liberados=${clockStats.released} atascos=${clockStats.stalls}`,
    viewport: (() => { const v = window.__isyViewport; return v ? `pintado=${v.paintH} inner=${v.innerHeight} pantalla=${v.screenHeight} hueco=${v.gap}` : '?'; })(),
    errors: ERRLOG.length, ua: navigator.userAgent, at: new Date().toISOString(),
  };
  return Object.entries(lines).map(([k, v]) => `${k.padEnd(13)} ${v}`).join('\n') + (ERRLOG[0] ? '\n\nÚltimo error:\n' + formatDiagnostic(ERRLOG[0]) : '');
}

// ---------------- actualización segura ----------------
let updDismissed = null;
const editing = () => !!document.querySelector('.menu') || !!document.querySelector('.p-sheet:not([hidden])[data-kind=edit]');
const updater = createUpdater({
  build: BUILD,
  isBusy: () => busyReason({ playing: !audio.paused, importing: importLock.busy, editing: editing(), enriching: E.running }),
  // Antes de activar el build nuevo: cola, pista, posición y si sonaba quedan en IndexedDB.
  beforeApply: async () => { const wasPlaying = !audio.paused; if (wasPlaying) audio.pause(); clearTimeout(saveT); await persistState({ resume: wasPlaying, updatedFrom: BUILD.sha }); },
  onChange: () => { paintUpdateBanner(); if (S.tab === 'settings') render(true); },
});
function swText() {
  const u = updater.st;
  if (!u.supported) return 'No disponible en este navegador';
  if (!u.controller) return 'Sin controlador (primera carga)';
  const a = u.activeSW; if (!a) return 'Activo';
  return a.sha === BUILD.sha ? `Activo · ${shortOf(a)}` : `Activo · ${shortOf(a)} (distinto de la página)`;
}
function updPill() { const d = describeUpdate(updater.st, BUILD); return d.status === 'current' ? 'ok' : d.status === 'error' ? 'bad' : d.canApply ? 'warn' : ''; }
function paintUpdateBanner() {
  const el = $('#upd'), st = updater.st;
  const show = st.waiting && updDismissed !== (st.waitingBuild?.sha || 'any') && updDismissed !== 'any';
  el.hidden = !show; if (!show) return;
  $('span', el).textContent = `Versión nueva lista (${shortOf(st.waitingBuild) || 'build nuevo'}). Tu biblioteca se conserva.`;
}
async function applyUpdate() {
  const why = busyReason({ importing: importLock.busy, editing: editing(), enriching: E.running });
  if (why) return toast(BUSY_TEXT[why] + ': aplica la actualización al terminar');
  // La reproducción no bloquea una aplicación pedida por el usuario: se pausa y se guarda la posición.
  const r = await updater.apply({ force: true });
  if (!r.ok) toast(r.reason === 'none' ? 'No hay actualización pendiente' : r.reason === 'persistence' ? 'No se pudo guardar el estado; vuelve a intentarlo' : BUSY_TEXT[r.reason] || 'No se pudo aplicar');
}
document.addEventListener('change', (e) => { if (e.target.matches('[data-sort]')) { S.sort = e.target.value; saveSort(S.sort); render(true); } });
let qT; document.addEventListener('input', (e) => {
  if (e.target.id === 'q') {
    if (YT.state.mode === 'youtube') { YT.state.query = e.target.value; return; }
    S.q = e.target.value; clearTimeout(qT); qT = setTimeout(renderResults, 80);
  }
});
document.addEventListener('submit', (e) => {
  if (e.target.id === 'qform') {
    e.preventDefault();
    if (YT.state.mode === 'youtube') YT.runSearch($('#q')?.value || '');
  }
});
$('#picker').addEventListener('change', (e) => { importFiles(e.target.files); e.target.value = ''; });
$('#restore').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try { await restoreCatalog(await readCatalogBackup(f)); }
  catch (err) { toast('No se pudo restaurar: ' + (err?.message || err)); }
});

// gestos en la portada: deslizar ←/→ cambia pista, ↓ cierra
(() => {
  let x0, y0, t0;
  const el = $('.p-main');
  el.addEventListener('touchstart', (e) => { if (e.touches.length > 1 || e.target.closest('input,button')) { x0 = null; return; } x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); }, { passive: true });
  el.addEventListener('touchend', (e) => {
    if (x0 == null || wallFrame.busy()) return; const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    if (Date.now() - t0 > 600) return;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) dx < 0 ? next(false) : prev();
    else if (dy > 90 && Math.abs(dy) > Math.abs(dx) * 1.5) closePlayer();
  }, { passive: true });
})();

// ---------------- respaldo ----------------
function exportCatalog() {
  const data = { app: 'isymusic', version: 1, exportedAt: new Date().toISOString(), tracks: list().map((t) => { const x = strip(t); if (x.palette && !x.palette.manual) delete x.palette; return x; }), playlists: S.playlists, history: S.history }; // la paleta automática se recalcula; solo viaja la elegida a mano
  const a = document.createElement('a');
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  a.href = url;
  a.download = `isymusic-catalogo-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  toast('Catálogo exportado (sin audio)');
}
async function restoreCatalog(txt) {
  try {
    const d = validateCatalogBackup(txt);
    let n = 0;
    const byId = (id) => S.tracks.get(id) || list().find((x) => x.prevIds?.includes(id));
    for (const r of d.tracks) { const t = byId(r.id); if (t) { t.fav = t.fav || r.fav; t.plays = Math.max(t.plays || 0, r.plays || 0); if (r.palette && !t.palette?.manual) t.palette = r.palette; await db.replaceTrack(strip(t)); n++; } }
    for (const p of d.playlists) if (!S.playlists.find((x) => x.id === p.id)) { p.trackIds = [...new Set(p.trackIds.map((i) => byId(i)?.id || i))]; await db.put('playlists', p); S.playlists.push(p); }
    S.history = [...new Set([...S.history, ...d.history.map((i) => byId(i)?.id || i)])].slice(0, 200); saveSoon(); // lo escuchado después del respaldo va primero
    mini.dataset.id = ''; updateUI();
    const missing = d.tracks.length - n;
    toast(`Restaurado: ${n} canciones${missing ? ` · ${missing} faltan (impórtalas)` : ''}`); render();
  } catch (e) { toast('No se pudo restaurar: ' + e.message); }
}
function showDupes() {
  const g = findDupes();
  const m = document.createElement('div'); m.className = 'menu';
  const info = (t) => `${esc(t.format.toUpperCase())} · ${bytes(t.size)} · ${fmt(t.duration)} · ${esc(t.fileName)}`;
  m.innerHTML = `<div style="max-height:75vh;overflow:auto"><div class="mh"><div><b>Posibles duplicados</b><span>Toca la copia que quieras quitar. Mismo título y artista, archivo distinto.</span></div></div>
  ${g.length ? g.map((ts) => ts.map((t) => `<div class="row" data-ddel="${esc(t.id)}" role="button">${coverHTML(t)}<div class="tx"><b>${esc(t.title)}</b><span>${info(t)}</span></div><button class="ic more" data-dmenu="${esc(t.id)}" aria-label="Más">${I.more}</button></div>`).join('') + '<hr style="border:0;border-top:1px solid var(--line)">').join('') : '<div class="empty"><b>Sin duplicados</b>Todo en orden.</div>'}</div>`;
  document.body.append(m); hydrate(m); focusMenu(m);
  m.addEventListener('click', (e) => {
    const b = e.target.closest('[data-dmenu]'); if (b) { m.remove(); return menu(S.tracks.get(b.dataset.dmenu)); }
    const r = e.target.closest('[data-ddel]'); if (r) { const t = S.tracks.get(r.dataset.ddel); const grp = g.find((ts) => ts.some((x) => x.id === t?.id)); if (t && grp) { m.remove(); confirmDupe(t, grp); } return; }
    if (e.target === m) m.remove();
  });
}
// Confirmación para quitar una copia duplicada: deja claro cuál se va y cuál se queda.
function confirmDupe(t, grp) {
  const keep = pickKeeper(grp, t.id); if (!keep) return showDupes();
  const playing = cur()?.id === t.id;
  const pls = S.playlists.filter((p) => p.trackIds.includes(t.id)).length;
  const kept = [t.fav && 'favorito', pls && `${pls} playlist${pls > 1 ? 's' : ''}`, t.plays && `${t.plays} reproducciones`].filter(Boolean);
  const line = (x) => `${esc(x.format.toUpperCase())} · ${bytes(x.size)} · ${fmt(x.duration)}<br><span style="color:var(--tx3);overflow-wrap:anywhere">${esc(x.fileName)}</span>`;
  const m = document.createElement('div'); m.className = 'menu';
  m.innerHTML = `<div><div class="mh">${coverHTML(t)}<div><b>¿Quitar esta copia?</b><span>${esc(t.title)} · ${esc(t.artist || 'Artista desconocido')}</span></div></div>
    <div class="dupe-cmp"><div class="gone"><small>Se quita</small><p>${line(t)}</p></div><div class="stay"><small>Se conserva</small><p>${line(keep)}</p></div></div>
    <p class="dupe-note">${playing ? 'Esta copia está sonando ahora. Cambia de canción para poder quitarla.' : `${kept.length ? `Pasan a la copia que se conserva: ${kept.join(', ')}. ` : ''}Tu archivo original no se toca.`}</p>
    ${playing ? '' : `<button class="mi" data-m="del" style="color:var(--danger)">${I.trash} Quitar esta copia</button>`}
    <button class="mi" data-m="cancel" style="color:var(--tx2)">Cancelar</button></div>`;
  document.body.append(m); hydrate(m); focusMenu(m);
  m.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-m]'); if (!b && e.target !== m) return; m.remove();
    if (b?.dataset.m === 'del') await removeDuplicate(t, keep);
    if (findDupes().length) showDupes();
  });
}
async function removeDuplicate(t, keep) {
  if (cur()?.id === t.id) return toast('Está sonando: cambia de canción primero');
  const r = transferRefs({ drop: t, keep, playlists: S.playlists, queue: S.queue, qi: S.qi, history: S.history });
  for (const p of r.playlists) { await db.put('playlists', p); const i = S.playlists.findIndex((x) => x.id === p.id); if (i > -1) S.playlists[i] = p; }
  Object.assign(keep, r.keepPatch); await db.replaceTrack(strip(keep));
  S.queue = r.queue; S.qi = r.qi; S.history = r.history; S.origQueue = (S.origQueue || []).map((id) => (id === t.id ? keep.id : id)).filter((id, i, a) => a.indexOf(id) === i);
  const delRes = await deleteAudio(t);
  if (delRes?.audioError) {
    const gc = (await db.get('kv', 'audioGC').catch(() => null)) || [];
    gc.push({ id: t.id, storage: t.storage });
    await db.put('kv', gc, 'audioGC').catch(() => {});
  }
  S.tracks.delete(t.id); musicSync.dirty(); dropCover(t.id); if (native) nativeAudio.forget(t.id);
  await persistState(); toast('Copia quitada'); render(true); updateUI();
}

// ---------------- eventos de audio ----------------
const LIFE = createLifecycleDiag({ buildSha: BUILD.sha });
LIFE.attach();
const M0B = createCompanionM0b();
const YT = createYoutubeUI({
  onBeforePlay: () => { if (!audio.paused) audio.pause(); native?.call('audio.release').catch(() => {}); },
  onRender: () => { if (S.tab === 'search') renderResults(); else if (S.tab === 'settings') render(true); },
  onToast: toast,
  diag: LIFE,
  library: { has: (vid) => S.tracks.has('youtube_official:' + vid), save: saveYouTube, remove: removeYouTube },
});
YT.attachLifecycle();
audio.addEventListener('play', () => { YT.pause(); updateUI(); navigator.mediaSession && (navigator.mediaSession.playbackState = 'playing'); LIFE.record('local_audio', { event: 'play', source: 'local', playerState: 'playing', positionSec: audio.currentTime || 0 }); });
audio.addEventListener('pause', () => { updateUI(); navigator.mediaSession && (navigator.mediaSession.playbackState = 'paused'); LIFE.record('local_audio', { event: 'pause', source: 'local', playerState: 'paused', positionSec: audio.currentTime || 0 }); saveSoon(); });
audio.addEventListener('timeupdate', () => { tick(); if (Math.floor(audio.currentTime) % 5 === 0) saveSoon(); });
audio.addEventListener('loadedmetadata', async () => {
  positionState();
  // La duración se atribuye a la pista realmente cargada, no a la seleccionada en ese instante.
  const t = S.tracks.get(loader.loadedId); if (t && loader.owns(t.id) && isFinite(audio.duration) && Math.abs((t.duration || 0) - audio.duration) > 1) { t.duration = audio.duration; db.replaceTrack(strip(t)); }
});
audio.addEventListener('ended', () => { closeSession(true); next(true); });
// Escucha real: acumula segundos solo con avance continuo (ignora seeks/pausas); 1 sesión por carga de pista.
// Sin tramos (PC con una versión anterior), la entrega viaja en base64: 64 MiB de audio son ~85 MiB de texto.
const maxAudioBase64 = Math.ceil((64 * 1024 * 1024) / 3) * 4;
const musicSync = createMusicSync({
  details: t => ({ pulse:PULSES.get(t.id), candidates:E.review.find(e=>e.id===t.id)?.candidates }),
  queue: () => S.queue.slice(S.qi + 1, S.qi + 26).filter((id) => !isYouTube(S.tracks.get(id))),
  edit: work => importLock.run(async () => {
    if (E.running) throw Error('enrichment');
    const rows = await work();
    for (const row of rows) {
      const t = S.tracks.get(row.id);
      if (!t) continue;
      for (const field of ['title','artist','album','year','genre','remix','collaborators','mood','energy','catalogStamp','userEdited','hasCover','coverSource','coverStamp'])
        t[field] = row[field];
      t._n = searchKey(t);
      dropCover(t.id);
    }
    if (rows.length) {
      mini.dataset.id = '';
      updateUI();
      if (cur()) setMediaSession(cur());
      render(true);
    }
    return true;
  }),
  db, tracks: savedOnly, notify: toast, stats: () => !DS.statsOff,
  current: () => {
    const t = cur();
    if (!t || isYouTube(t) || !loader.owns(t.id)) return null;
    const bpm = PULSES.get(t.id)?.bpm;
    return { ...syncMetadata(t), playing: !audio.paused && !audio.ended,
      position: Math.max(0, audio.currentTime || 0), duration: Number.isFinite(audio.duration) ? audio.duration : 0,
      bpm: bpm >= 40 && bpm <= 240 ? Math.round(bpm) : null };
  },
  receive: async (delivery, allowed) => {
    const { blob, audio: text } = delivery;
    if (!(blob instanceof Blob || (typeof text === 'string' && text.length <= maxAudioBase64)) ||
        !/^[a-f0-9]{64}$/.test(delivery.hash) || !/^[a-zA-Z0-9_-]{11}$/.test(delivery.videoId)) return false;
    const data = blob || new Blob([Uint8Array.from(atob(text), c => c.charCodeAt(0))]);
    if (await data.slice(4,8).text() !== 'ftyp') return false;
    const file = new File([data], 'ISyTube [' + delivery.videoId + '].m4a', {type:'audio/mp4'});
    if (await sha256File(file) !== delivery.hash || !allowed()) return false;
    if (!S.tracks.has(delivery.hash)) await importFiles([file]);
    return S.tracks.has(delivery.hash);
  },
  execute: async cmd => {
    if (cmd.action === 'play') {
      return playLibraryTrack(cmd.trackId);
    }
    if (cmd.action === 'favorite' && typeof cmd.value === 'boolean') {
      if (!!cur().fav !== cmd.value) await toggleFav(cmd.trackId);
      musicSync.dirty();
      return !!cur()?.fav === cmd.value && cur()?.id === cmd.trackId;
    }
    if (cmd.action === 'next' || cmd.action === 'previous') {
      const index = S.qi + (cmd.action === 'next' ? 1 : -1);
      if (index < 0 || index >= S.queue.length || !S.tracks.has(S.queue[index])) return false;
      S.qi = index;
      const target = cur();
      saveSoon();
      await loadTrack(target);
      return loader.owns(target.id) && !audio.paused;
    }
    if (cmd.action === 'pause') { audio.pause(); return audio.paused; }
    if (cmd.action === 'resume') { if (audio.paused) await audio.play(); return !audio.paused && loader.owns(cmd.trackId); }
    if (cmd.action === 'seek' && cmd.seconds >= 0 && cmd.seconds <= audio.duration) {
      audio.currentTime = cmd.seconds;
      return Math.abs(audio.currentTime - cmd.seconds) < 1;
    }
    return false;
  }
});
for (const event of ['playing', 'pause', 'seeked', 'loadedmetadata']) audio.addEventListener(event, musicSync.wake);
let sess = null, lastT = 0;
function closeSession(ended, at = Date.now()) {
  if (!sess || DS.statsOff) { sess = null; return; }
  const t = S.tracks.get(sess.id); const d = (loader.loadedId === sess.id && audio.duration) || t?.duration || 0;
  if (t) {
    t.listenSec = Math.round((t.listenSec || 0) + sess.sec);
    if (sess.sec >= 30 || ended) { t.plays = (t.plays || 0) + 1; t.lastPlayed = at; if (!sess.reported && !isYouTube(t)) musicSync.played(t); }
    if (ended || (d && sess.sec >= d * 0.8)) t.completes = (t.completes || 0) + 1;
    else if (sess.sec < 30 && sess.sec > 0.5) t.skips = (t.skips || 0) + 1;
    db.replaceTrack(strip(t));
  }
  sess = null;
}
audio.addEventListener('timeupdate', () => {
  // Estadísticas: cuentan para el audio que suena de verdad (loader.loadedId), no para cur().
  const c = S.tracks.get(loader.loadedId); if (!c || !loader.owns(c.id)) return;
  if (!sess || sess.id !== c.id) { closeSession(false); sess = { id: c.id, sec: 0 }; lastT = audio.currentTime; return; }
  const dt = audio.currentTime - lastT; lastT = audio.currentTime;
  if (DS.statsOff) { sess.sec = 0; return; }
  if (!audio.paused && dt > 0 && dt < 2) sess.sec += dt;
  if (!DS.statsOff && sess.sec >= 30 && !sess.reported) { sess.reported = true; if (!isYouTube(c)) musicSync.played(c); }
});
audio.addEventListener('playing', () => {
  soundedGen = loader.gen; skipRun = 0;
  const t = cur(); if (t && loader.owns(t.id) && S.history[0] !== t.id) { S.history.unshift(t.id); S.history = S.history.slice(0, 200); saveSoon(); }
});
audio.addEventListener('error', () => {
  // Solo cuenta si el error es de la fuente vigente; los de cargas anteriores se ignoran.
  const t = cur(); if (!t || !audio.error || !loader.owns(t.id)) return;
  reportPlayError(t, { code: classify({ mediaError: audio.error }), mediaError: audio.error });
});
// ---------------- ponerse al día con la app ----------------
// Mientras la página estuvo congelada la app pudo pasar varias canciones: las cuenta, en orden, y se toma la actual.
let nativeSeen = 0;
async function applyNativeLog(log = []) {
  const fresh = log.filter((x) => x.n > nativeSeen);
  if (!fresh.length) return;
  for (const x of fresh) {
    nativeSeen = x.n;
    const id = nativeAudio.idOf(x.id);
    if (!S.tracks.has(id)) continue;
    if (sess?.id !== id) { closeSession(false); sess = { id, sec: 0 }; }
    sess.sec = Math.max(sess.sec, x.listened || 0);
    if (S.history[0] !== id) S.history = [id, ...S.history].slice(0, 200);
    closeSession(!!x.completed, x.at);
  }
  await persistState().catch(() => {});
  native.call('audio.ack', { n: nativeSeen }).catch(() => {});
}
function followNative(state, starting = false) {
  const id = state?.id && nativeAudio.idOf(state.id), t = S.tracks.get(id);
  if (!t || audio.source === 'youtube') return false;
  // Si acabas de elegir otra canción y se está cargando, manda la tuya.
  if (!starting && (loader.loadedId !== cur()?.id || !audio.readyState)) return false;
  const at = S.queue[state.qi] === id ? state.qi : S.queue.indexOf(id, S.qi + 1) >= 0 ? S.queue.indexOf(id, S.qi + 1) : S.queue.indexOf(id);
  if (at >= 0) S.qi = at;
  else { const r = queueInsert(S.queue, S.qi, [id], 'next'); S.queue = r.queue; S.qi = r.qi + 1; if (!S.shuffle) S.origQueue = S.queue.slice(); }
  if (loader.loadedId === id && nativeAudio.trackId === id) nativeAudio.refresh(state);
  else {
    clearPlayError(); loadDir = 1; lastT = state.position || 0;
    const next = nativeAudio.adopt(t, state);
    loader.adopt(t, next.url);
    next.start();
    gcAudio();
  }
  updateUI(); tick(); saveSoon();
  return true;
}
async function catchUpWithApp() {
  try { const { state, log } = await native.call('audio.state'); applyNativeLog(log); followNative(state); } catch (e) { console.warn('[ISyMusic] app', e); }
}
if (native) {
  nativeAudio.itemOf = (t) => ({ id: t.id, qi: Math.max(0, S.queue[S.qi] === t.id ? S.qi : S.queue.indexOf(t.id)), title: t.title || '', artist: t.artist || '', album: t.album || '' });
  nativeAudio.onWindow = syncWindow;
  native.on('advance', (e) => { applyNativeLog(e.log); followNative(e.state); });
  native.on('ended', (e) => { applyNativeLog(e.log); nativeAudio.finish(e.state); });
  native.on('command', (e) => { if (e.name === 'next') next(false); else prev(); });
  native.on('need', () => sendWindow());
}
// ---------------- YouTube en la biblioteca ----------------
async function saveYouTube(video) {
  const t = toSavedReference(video); if (!t) return false;
  if (S.tracks.has(t.id)) return true;
  try { await db.add('tracks', t); } catch (e) { console.warn('youtube', e); return false; }
  t._n = searchKey(t); S.tracks.set(t.id, t);
  return true;
}
async function removeYouTube(videoId) {
  const id = 'youtube_official:' + videoId, t = S.tracks.get(id); if (!t) return;
  await db.del('tracks', id); S.tracks.delete(id);
  const r = queueRemoveTrack({ queue: S.queue, qi: S.qi, origQueue: S.origQueue, history: S.history, playlists: S.playlists, enrich: E }, id);
  S.queue = r.queue; S.qi = r.qi; S.origQueue = r.origQueue; S.history = r.history; S.playlists = r.playlists;
  for (const pid of r.changedPlaylists) await db.put('playlists', S.playlists.find((x) => x.id === pid));
  if (r.wasCurrent) { loader.reset(); if (cur()) loadTrack(cur(), false); }
  saveSoon(); updateUI();
}
// YouTube pide renovar sus datos cada 30 días: título, canal y miniatura se vuelven a pedir antes.
async function refreshYouTube() {
  if (navigator.onLine === false) return;
  const old = list().filter((t) => isYouTube(t) && Date.now() - (t.fetchedAt || 0) > REFRESH_MS);
  for (let i = 0; i < old.length; i += 50) {
    const part = old.slice(i, i + 50), meta = await YT.refreshMeta(part.map((t) => t.videoId)).catch(() => null);
    if (!meta) return;
    for (const t of part) { Object.assign(t, refreshed(strip(t), meta.get(t.videoId))); t._n = searchKey(t); await db.replaceTrack(strip(t)); }
  }
  if (old.length) render(true);
}
function setYtView(view) {
  player.classList.toggle('yt-cover', view === 'cover');
  try { localStorage.setItem('isy.yt.view', view); } catch {}
  player.querySelectorAll('[data-yt-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.ytView === view)));
  ytStage.move();
}
{ let view = 'video'; try { view = localStorage.getItem('isy.yt.view') === 'cover' ? 'cover' : 'video'; } catch {} setYtView(view); }
player.addEventListener('click', (e) => { const b = e.target.closest('[data-yt-view]'); if (b) setYtView(b.dataset.ytView); });
// Al abrir, cerrar, pantalla completa o cola, el video acompaña a la portada.
new MutationObserver(() => ytStage.move()).observe(player, { attributes: true, attributeFilter: ['class'] });
new MutationObserver(() => ytStage.move()).observe($('.p-sheet'), { attributes: true, attributeFilter: ['hidden'] });
const repaintYouTube = () => { if (list().some(isYouTube) && ['library', 'home', 'search'].includes(S.tab)) render(true); };
window.addEventListener('online', repaintYouTube); window.addEventListener('offline', repaintYouTube);
window.addEventListener('online', resumeEnrichOnline); window.addEventListener('offline', () => toast('Sin conexión: tu música sigue disponible'));
function reconcileLocalMediaSession(trigger) {
  if (YT.state.playing || !cur()) return;
  if ('mediaSession' in navigator) {
    navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
    // Una posición obsoleta devolvería el reloj del Centro de control al pasado.
    displayClock.read();
    if (!displayClock.estimated) positionState();
  }
  LIFE.record('local_reconcile', { event: trigger, source: 'local', playerState: audio.paused ? 'paused' : 'playing', positionSec: audio.currentTime || 0 });
}
document.addEventListener('visibilitychange', () => {
  stageVis.setVisible(!document.hidden);
  fps.sync();
  if (document.hidden) persistState();
  else { if (native) catchUpWithApp(); ensureChoreo(); reconcileLocalMediaSession('visibilitychange'); tick(); }
});
window.addEventListener('pageshow', () => { reconcileLocalMediaSession('pageshow'); tick(); });

// ---------------- ecualizador (modo DSP, opcional) ----------------
// Web Audio solo procesa el audio de ISyMusic (no hay EQ global en iOS). El <audio> principal nunca
// pasa por Web Audio: el EQ suena a través de un <audio> sombra sincronizado (ver dsp-route.js).
// Al salir de la app o bloquear la pantalla, WebKit suspende el AudioContext; entonces la ruta vuelve
// al <audio> directo y la música sigue sin EQ hasta que la app vuelve a primer plano.
const BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const PRESETS = { Plano: [0,0,0,0,0,0,0,0,0,0], Bajos: [6,5,4,2,0,0,0,0,0,0], Vocal: [-2,-1,0,2,4,4,3,1,0,-1], Rock: [4,3,1,-1,-2,0,2,3,4,4], Electrónica: [5,4,2,0,-1,1,0,2,4,3], Psytrance: [5,6,3,-1,-2,0,1,3,4,2], Acústica: [2,2,1,0,1,1,2,3,2,1] };
const EQS = { on: false, gains: PRESETS.Plano.slice(), preamp: 0, preset: 'Plano' };
let filters, pre;
const dsp = createDspRoute({
  main: audio,
  createShadow: () => { const a = document.createElement('audio'); a.className = 'dsp-shadow'; a.hidden = true; a.setAttribute('aria-hidden', 'true'); document.body.append(a); return a; },
  createContext: () => new (window.AudioContext || window.webkitAudioContext)(),
  buildGraph: (ctx, src) => {
    pre = ctx.createGain();
    filters = BANDS.map((f, i) => { const b = ctx.createBiquadFilter(); b.type = i === 0 ? 'lowshelf' : i === BANDS.length - 1 ? 'highshelf' : 'peaking'; b.frequency.value = f; b.Q.value = 1.1; return b; });
    const tail = [src, pre, ...filters].reduce((a, b) => (a.connect(b), b));
    applyEQ();
    return tail;
  },
});
function enableDSP() { if (!FEATURES.dsp) return; dsp.enable(); applyEQ(); }
function disableDSP() { dsp.disable(); filters = pre = null; }
// El de la app vive en el audio del iPhone: sigue puesto con la pantalla bloqueada. En la PWA no hay ecualizador.
const HAS_EQ = !!native || FEATURES.dsp;
let eqT = 0;
function sendEQ() { eqT = 0; native.call('audio.eq', { eq: { on: EQS.on, gains: EQS.gains, preamp: EQS.preamp } }).catch((e) => toast(e.message)); }
function applyEQ() {
  if (native) { eqT ||= setTimeout(sendEQ, 40); return; }
  if (!pre || !filters) return;
  pre.gain.value = Math.pow(10, EQS.preamp / 20);
  filters.forEach((b, i) => { b.gain.value = EQS.gains[i]; });
}
const saveEQ = () => db.put('kv', { on: EQS.on, gains: EQS.gains, preamp: EQS.preamp, preset: EQS.preset }, 'eq');
// Vibración con el bombo: apagada de fábrica. Mientras no se active, el iPhone ni siquiera prepara el motor háptico.
const HAPTICS = { on: false, supported: false };
try { HAPTICS.on = !!native && localStorage.getItem('isy.haptics') === '1'; } catch {}
function setHaptics(on) {
  HAPTICS.on = on; kicksFor = null;
  try { on ? localStorage.setItem('isy.haptics', '1') : localStorage.removeItem('isy.haptics'); } catch {}
  native.call('haptics.set', { on }).catch((e) => toast(e.message));
  if (on) ensureChoreo();
}
function hapticsHTML() {
  return !HAPTICS.supported ? '' : `<div class="gtitle">Vibración</div><div class="group">
    <button class="it pref-switch" role="switch" aria-checked="${HAPTICS.on}" data-act="hapticsToggle"><div><b>Vibrar con el bombo</b><small>Con la app abierta, un toque en cada golpe. Gasta algo más de batería.</small></div><i></i></button></div>`;
}
function eqHTML() {
  const lab = (f) => f >= 1000 ? f / 1000 + 'k' : f;
  return `<div class="gtitle">Ecualizador</div><div class="group">
    <button class="it pref-switch" role="switch" aria-checked="${EQS.on}" data-act="eqToggle"><div><b>Usar ecualizador</b><small>Sigue puesto en segundo plano y con la pantalla bloqueada.</small></div><i></i></button>
    ${EQS.on ? `<div class="it" style="display:block">
      <div class="chips" style="margin:0 0 14px">${Object.keys(PRESETS).map((k) => `<button class="chip ${EQS.preset === k ? 'on' : ''}" data-eqp="${k}">${k}</button>`).join('')}</div>
      <div class="eqgrid">${BANDS.map((f, i) => `<label><span class="db">${EQS.gains[i] > 0 ? '+' : ''}${EQS.gains[i]}</span><input type="range" min="-12" max="12" step="1" value="${EQS.gains[i]}" data-eqb="${i}" orient="vertical"><span>${lab(f)}</span></label>`).join('')}</div>
      <div style="display:flex;align-items:center;gap:10px;margin-top:12px;font-size:13px;color:var(--tx2)">Preamp <input type="range" min="-12" max="6" step="1" value="${EQS.preamp}" data-eqpre style="flex:1"><span class="db">${EQS.preamp} dB</span></div>
    </div>` : ''}
    ${EQS.on && native && audio.engine === 'web' && cur() ? `<div class="it" style="display:block;color:var(--tx2);font-size:13px">El formato de «${esc(cur().title)}» suena sin ecualizador. Las demás sí lo usan.</div>` : ''}
  </div><p>Solo cambia la música guardada en ISyMusic. El sonido de YouTube no pasa por aquí.</p>`;
}
document.addEventListener('input', (e) => {
  const b = e.target.dataset.eqb, p = e.target.hasAttribute?.('data-eqpre');
  if (b == null && !p) return;
  if (p) EQS.preamp = +e.target.value; else { EQS.gains[+b] = +e.target.value; EQS.preset = 'Personalizado'; }
  e.target.parentElement.querySelector('.db').textContent = p ? `${EQS.preamp} dB` : `${e.target.value > 0 ? '+' : ''}${e.target.value}`;
  applyEQ(); saveEQ();
});

// ---------------- portada personalizada ----------------
function pickCover(t) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    // Reescalar a 600px (las fotos del iPhone pesan MB); queda solo en este dispositivo.
    const bmp = await createImageBitmap(f).catch(() => null);
    if (!bmp) return toast('No se pudo leer la imagen');
    let blob = null;
    try {
      const s = Math.min(bmp.width, bmp.height), c = document.createElement('canvas'); c.width = c.height = 600;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, 600, 600);
        blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
      }
    } finally {
      bmp.close?.();
    }
    if (!blob) return toast('No se pudo procesar la imagen');
    if (!t.orig) t.orig = { title: t.title, artist: t.artist, album: t.album, year: t.year };
    t.origHadCover = t.origHadCover ?? (t.hasCover && !t.coverSource);
    await db.put('covers', blob, t.id); t.hasCover = true; t.coverSource = 'user'; t.coverStamp = crypto.randomUUID(); dropCover(t.id);
    await db.replaceTrack(strip(t)); mini.dataset.id = ''; updateUI(); if (cur()?.id === t.id) setMediaSession(t); render(true); toast('Portada actualizada');
  };
  inp.click();
}

// ---------------- enriquecimiento ----------------
// ---------------- edición de título y artista ----------------
// 1) Siempre: la edición queda en la biblioteca (listas, reproductor, Media Session, agrupado).
// 2) Si el formato lo permite (MP3/ID3, M4A/MP4) y el usuario lo deja marcado: las etiquetas se
//    escriben en el archivo guardado en la app, se verifica releyéndolo, se recalcula el SHA-256 y
//    se migran favoritos, reproducciones, portada, playlists, historial y cola al id nuevo.
//    Si algo falla, el archivo y el id anteriores quedan intactos (ver tag-write.js).
const canWriteFile = (t) => ['mp3', 'm4a', 'mp4'].includes(t.container) || /^(mp3|m4a|mp4|m4b)$/i.test(t.format || '');
function editTrack(t) {
  if (!t) return;
  const m = document.createElement('div'); m.className = 'menu';
  const fileOK = canWriteFile(t);
  m.innerHTML = `<div><form class="edit-f" autocomplete="off">
    <div class="mh">${coverHTML(t)}<div><b>Editar información</b><span>${esc(t.fileName || '')}</span></div></div>
    <label>Título<input name="title" required maxlength="300" value="${esc(t.title)}" enterkeyhint="next"></label>
    <label>Artista<input name="artist" maxlength="300" value="${esc(t.artist || '')}" enterkeyhint="next"></label>
    <label>Álbum<input name="album" maxlength="300" value="${esc(t.album || '')}" enterkeyhint="done"></label>
    <label class="chk"><input type="checkbox" name="file" ${fileOK ? 'checked' : 'disabled'}><span><b>Guardar también en el archivo</b>
      ${fileOK ? 'Escribe las etiquetas en la copia de la app y recalcula su SHA-256. El audio no se toca.' : `El formato ${esc((t.format || '').toUpperCase())} solo se edita en la biblioteca.`}</span></label>
    <div class="btnrow"><button type="button" class="btn ghost" data-x>Cancelar</button><button class="btn">Guardar</button></div>
  </form></div>`;
  document.body.append(m); hydrate(m); focusMenu(m);
  const f = $('form', m);
  m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-x]')) m.remove(); });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = f.title.value.trim(), artist = f.artist.value.trim(), album = f.album.value.trim();
    if (!title) return f.title.focus();
    m.remove();
    const same = title === t.title && artist === (t.artist || '') && album === (t.album || '');
    // Sin cambios de texto solo se hace algo si se pide escribir el archivo y aún no refleja la edición.
    if (same && (!f.file.checked || (t.tagsWrittenAt && t.tagsWrittenAt >= (t.editedAt || 0)))) return toast('Sin cambios');
    await saveEdit(t, { title, artist, album }, f.file.checked);
  });
  setTimeout(() => f.title.focus(), 50);
}
function refreshTrackViews(t) {
  t._n = searchKey(t);
  mini.dataset.id = ''; updateUI(); if (cur()?.id === t.id) setMediaSession(t);
  render(true);
  const sh = $('.p-sheet'); if (!sh.hidden && sh.dataset.kind === 'info') showInfo();
}
async function saveEdit(t, tags, toFile) {
  // Exclusión con la importación: ambos escriben en el almacenamiento de audio.
  const r = await importLock.run(async () => {
    applyLibraryEdit(t, tags);
    delete t.tagsNote;
    await db.replaceTrack(strip(t));
    refreshTrackViews(t);
    if (!toFile) return 'library';
    return writeFileTags(t);
  });
  if (r === null) return toast('Espera a que termine la importación');
  toast({ library: 'Guardado en la biblioteca', file: 'Guardado en la biblioteca y en el archivo', skip: 'Guardado en la biblioteca (el archivo no se modificó)' }[r] || 'Guardado');
}
async function writeFileTags(t) {
  const note = async (why) => { t.tagsNote = why; await db.replaceTrack(strip(t)); return 'skip'; };
  try {
    const f = await loadAudio(t);
    if (!f) return note('No se encontró el audio en la app');
    const container = t.container && t.container !== 'unknown' ? t.container : sniffContainer(new Uint8Array(await f.slice(0, 16).arrayBuffer()));
    const tags = { title: t.title, artist: t.artist || '' };
    if (t.album || t.orig?.album) tags.album = t.album || ''; // sin álbum antes ni ahora: no se crea la etiqueta
    if (t.albumArtist && t.orig && t.albumArtist !== t.orig.albumArtist) tags.albumArtist = t.albumArtist;
    const w = await writeTags(f, tags, container);
    if (!w.blob) return note(w.skip);
    // Verificación: el archivo nuevo debe releerse con lo que el usuario escribió.
    const back = await readMeta(new File([w.blob], t.fileName || 'x', { type: f.type }));
    if (back.title !== t.title || (t.artist && back.artist !== t.artist) || (t.album && back.album !== t.album)) return note('La verificación del archivo reescrito no coincidió; se conserva el original');
    if (!await hasSpace(navigator.storage, w.blob.size)) return note('Almacenamiento insuficiente para reescribir el archivo');
    const newId = await sha256File(w.blob);
    const res = await rehashTrack({ track: strip(t), blob: w.blob, newId, deps: rehashDeps() });
    if (res.status === 'collision') return note('Ya existe en la biblioteca un archivo idéntico al resultado');
    if (res.status === 'error') return note(`No se pudo guardar el archivo nuevo: ${res.error?.message || res.error}`);
    if (res.status === 'same') return 'file';
    refreshTrackViews(S.tracks.get(newId));
    return 'file';
  } catch (e) {
    console.warn('writeFileTags', e);
    if (e?.rehashCommitted) {
      // Commit boundary ya cruzado: no sobrescribir oldId; resumeRehash completará al reiniciar.
      refreshTrackViews(S.tracks.get(e.newId) || e.track || t);
      return 'file';
    }
    return note(`Error al escribir el archivo: ${e.message || e}`);
  }
}
/** Dependencias reales de rehashTrack/resumeRehash (IndexedDB/OPFS + estado en memoria). */
function rehashDeps() {
  return {
    saveAudio, removeAudio: (id, st) => removeAudio(id, st),
    getCover: (id) => db.get('covers', id), putCover: (id, b) => db.put('covers', b, id), delCover: (id) => db.del('covers', id),
    getTrack: (id) => db.get('tracks', id), putTrack: (x) => db.put('tracks', strip(x)), delTrack: (id) => db.del('tracks', id),
    setPending: (p) => (p ? db.put('kv', p, 'rehash') : db.del('kv', 'rehash')),
    migrateRefs: async (oldId, newId, nt) => {
      const old = S.tracks.get(oldId);
      const t = Object.assign(old || {}, nt); t._n = searchKey(t);
      S.tracks.delete(oldId); S.tracks.set(newId, t);
      const r = remapIds({ queue: S.queue, qi: S.qi, history: S.history, playlists: S.playlists, enrich: { queue: E.queue, review: E.review } }, oldId, newId);
      S.queue = r.queue; S.history = r.history; S.playlists = r.playlists;
      if (S.origQueue) S.origQueue = S.origQueue.map((x) => (x === oldId ? newId : x));
      E.queue = r.enrich.queue; E.review = r.enrich.review;
      if (E.force.delete(oldId)) E.force.add(newId);
      for (const id of r.changedPlaylists) await db.put('playlists', S.playlists.find((p) => p.id === id));
      for (const k in ctxLists) ctxLists[k] = ctxLists[k].map((x) => (x === oldId ? newId : x));
      if (sess?.id === oldId) sess.id = newId;
      if (playErr?.trackId === oldId) playErr.trackId = newId;
      // El <audio> puede seguir sonando desde el archivo viejo: mismo Object URL, id nuevo.
      if (loader.rename(oldId, newId)) liveOld = oldId;
      if (native) nativeAudio.rename(oldId, newId);
      if (coverURL.has(oldId)) { coverURL.set(newId, coverURL.get(oldId)); coverURL.delete(oldId); }
      if (mini.dataset.id === oldId) mini.dataset.id = '';
      await persistState(); await saveEnrich();
      render(true);
    },
    dropOld: async ({ oldId, oldStorage }) => {
      await db.del('tracks', oldId); await db.del('covers', oldId);
      // Borrar el archivo que está sonando corta la reproducción en WebKit: se difiere hasta el siguiente cambio de fuente.
      if (liveOld === oldId) { const gc = (await db.get('kv', 'audioGC')) || []; gc.push({ id: oldId, storage: oldStorage }); await db.put('kv', gc, 'audioGC'); return; }
      await removeAudio(oldId, oldStorage).catch(() => {});
    },
  };
}
let liveOld = null;
async function gcAudio() {
  try {
    const gc = (await db.get('kv', 'audioGC')) || []; if (!gc.length) return;
    liveOld = null;
    // Nunca se borra el audio de una pista que exista en la biblioteca.
    for (const x of gc) if (!S.tracks.has(x.id)) await removeAudio(x.id, x.storage).catch(() => {});
    await db.del('kv', 'audioGC');
  } catch (e) { console.warn('gcAudio', e); }
}

const E = { queue: [], total: 0, ok: 0, none: 0, review: [], paused: false, offline: false, running: false, error: '', force: new Set() };
const saveEnrich = () => db.put('kv', { queue: E.queue, total: E.total, ok: E.ok, none: E.none, review: E.review, paused: E.paused, offline: E.offline }, 'enrich');
function bar(p) { const n = Math.round(p * 20); return '[' + '#'.repeat(n) + '.'.repeat(20 - n) + ']'; }
function enrichStatus() {
  if (!E.total) return '';
  const done = E.total - E.queue.length, p = E.total ? done / E.total : 0;
  return `<div class="it" style="display:block;font-family:var(--mono);font-size:12.5px;line-height:1.6">
    <div style="color:var(--tx)">${E.queue.length ? (E.paused ? 'En pausa' : '<span class="spin" id="espin">⠋</span> Enriqueciendo biblioteca') : 'Listo'}</div>
    <div style="color:var(--ac)">${bar(p)} ${Math.round(p * 100)}%</div>
    <div>${done} / ${E.total} canciones</div>
    <div>[OK] ${E.ok} coincidencias</div><div>[--] ${E.none} sin resultados</div><div>[??] ${E.review.length} pendientes de revisión</div>
    ${E.error ? `<details><summary>Último error</summary><pre>${esc(E.error)}</pre></details>` : ''}
    ${E.queue.length ? `<div style="display:flex;gap:8px;margin-top:8px"><button class="btn ghost" style="margin:0;padding:8px 16px" data-act="enrichPause">${E.paused ? 'Reanudar' : 'Pausar'}</button><button class="btn ghost" style="margin:0;padding:8px 16px" data-act="enrichCancel">Cancelar</button></div>` : ''}
  </div>`;
}
function startEnrich(ids) {
  if (!ids.length) return toast('No hay canciones por completar');
  if (!navigator.onLine) return toast('Sin conexión: el enriquecimiento necesita internet');
  Object.assign(E, { queue: ids, total: ids.length, ok: 0, none: 0, paused: false, offline: false, error: '' });
  saveEnrich(); render(true); runEnrich();
}
// Caché persistente de MusicBrainz en kv (claves mb1|…), con TTL y límite de entradas.
const mbCache = createMbCache({ store: { get: (k) => db.get('kv', k), set: (k, v) => db.put('kv', v, k), del: (k) => db.del('kv', k) } });
// Fuentes: MusicBrainz + Cover Art Archive siempre; iTunes (Apple) si el usuario no lo desactiva.
const ENR = { itunes: true };
const saveENR = () => db.put('kv', { itunes: ENR.itunes }, 'enrichOpts');
const useItunes = () => ENR.itunes !== false;
const identifyAll = createIdentifier({ useItunes });
const fetchAnyCover = createCoverFetcher({ useItunes });
const identifyCached = cachedIdentify(identifyAll, mbCache, acceptCached(useItunes));
async function applyMatch(t, data, signal) {
  // Fetch outside the transaction; merge into the latest record inside it.
  const preview = { ...t };
  const { needsCover } = mergeMatch(preview, data, { force: E.force.has(t.id) });
  let cover = null;
  if (needsCover) cover = await fetchAnyCover(data, signal).catch((e) => { if (e.name === 'AbortError') throw e; return null; });
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  let usedCover = false;
  const updated = await db.changeTrack(t.id, (latest) => {
    const { needsCover: stillNeeded } = mergeMatch(latest, data, { force: E.force.has(t.id) });
    if (cover && stillNeeded) { latest.hasCover = true; latest.coverSource = cover.source; usedCover = true; }
    return latest;
  }, () => usedCover ? cover.blob : null);
  if (!updated) return false;
  if (S.tracks.get(t.id) !== t) return false;
  Object.assign(t, updated); t._n = searchKey(t);
  if (usedCover) { dropCover(t.id); scanPalettes([t.id]); }
  return true;
}
// Solo reanuda lo que se pausó por falta de red; una pausa hecha a mano se respeta.
function resumeEnrichOnline() {
  if (!E.offline || !navigator.onLine) return;
  Object.assign(E, { offline: false, paused: false, error: '' });
  if (E.queue.length) { runEnrich(); if (S.tab === 'settings') render(true); }
}
async function runEnrich() {
  if (E.running) return; E.running = true;
  let f = 0; const sp = setInterval(() => { const el = $('#espin'); if (el) el.textContent = SPIN[f++ % SPIN.length]; }, 90);
  try {
    while (E.queue.length && !E.paused) {
      if (!navigator.onLine) { E.error = 'Sin conexión: en pausa hasta que vuelva internet'; E.paused = E.offline = true; break; }
      const id = E.queue[0], t = S.tracks.get(id);
      E.ctrl = new AbortController();
      if (t) {
        try {
          const r = await identifyCached(t, E.ctrl.signal);
          if (E.ctrl.signal.aborted) break;
          if (r.status === 'match') { await applyMatch(t, r.data, E.ctrl.signal); E.ok++; }
          else if (r.status === 'ambiguous') { E.review = [...E.review.filter((x) => x.id !== id), { id, candidates: r.candidates }]; }
          else E.none++;
          if (cur()?.id === id) { mini.dataset.id = ''; updateUI(); setMediaSession(t); }
        } catch (e) {
          if (e.name === 'AbortError') break;
          if (!navigator.onLine) continue; // se cortó a mitad: la canción sigue en la cola y se pausa arriba
          E.error = `${t.title}: ${e.message}`; E.none++;
        }
      }
      E.force.delete(id); E.queue.shift(); saveEnrich();
      if (S.tab === 'settings') render(true);
    }
  } finally { clearInterval(sp); E.running = false; saveEnrich(); if (['settings', 'library', 'discovery'].includes(S.tab)) render(true); }
  if (!E.queue.length && E.total) toast(`Metadatos: ${E.ok} completadas · ${E.review.length} por revisar`);
}
function showReview() {
  const m = document.createElement('div'); m.className = 'menu';
  m.innerHTML = `<div style="max-height:78vh;overflow:auto"><div class="mh"><div><b>Pendientes de revisión</b><span>Elige la coincidencia correcta o descártala. Nada se aplica sin tu confirmación.</span></div></div>
  ${E.review.map((r) => { const t = S.tracks.get(r.id); if (!t) return ''; return `<div style="padding:8px 10px 14px;border-bottom:1px solid var(--line)"><b>${esc(t.title)}</b> <span class="sub">${esc(t.artist || '—')} · ${fmt(t.duration)}</span>
    ${r.candidates.map((c, i) => `<button class="mi" data-rv="${esc(r.id)}" data-i="${i}">[ ] ${esc(c.title)} — ${esc(c.artist)}${c.album ? ' · ' + esc(c.album) : ''} · ${c.length ? fmt(c.length / 1000) : '?'}</button>`).join('')}
    <button class="mi" data-rv="${esc(r.id)}" data-i="-1" style="color:var(--tx3)">[x] Ninguna, conservar lo actual</button></div>`; }).join('') || '<div class="empty"><b>Nada pendiente</b></div>'}</div>`;
  document.body.append(m);
  m.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-rv]'); if (!b) { if (e.target === m) m.remove(); return; }
    const id = b.dataset.rv, i = +b.dataset.i, r = E.review.find((x) => x.id === id);
    if (!r) { m.remove(); return; }
    E.review = E.review.filter((x) => x.id !== id); saveEnrich(); m.remove();
    if (i >= 0 && r.candidates[i]) { E.force.add(id); E.queue = [id, ...E.queue]; E.total = Math.max(E.total, 1); E.reviewPick = { id, recording: r.candidates[i].id }; runEnrichPick(id, r.candidates[i]); }
    else render(true);
  });
}
async function runEnrichPick(id, c) {
  // Re-identificar usando el título/artista elegidos (la búsqueda devolverá esa grabación como coincidencia exacta).
  const t = S.tracks.get(id); E.queue = E.queue.filter((x) => x !== id);
  if (!t || !c) return;
  const r = await identifyAll({ ...t, title: c.title, artist: c.artist, duration: c.length ? c.length / 1000 : t.duration }).catch((e) => ({ status: 'err', e }));
  if (S.tracks.get(id) !== t) return; // pista eliminada o rehasheada mientras se consultaba
  if (r.status === 'match') { E.force.add(id); await applyMatch(t, r.data); E.force.delete(id); mbCache.set(t, r); toast('Información aplicada'); }
  else toast('No se pudo aplicar; queda como estaba');
  mini.dataset.id = ''; updateUI(); render(true);
}

// ---------------- Discovery ----------------
// Clave: en memoria por defecto; solo se guarda si el usuario lo consiente. Nunca en exportaciones ni logs.
const DS = { key: '', relay: '', remember: false, consentLib: false, consentStats: false, explore: 0.4, statsOff: false,
  recs: [], hidden: [], saved: [], feedback: {}, steps: [], running: false, error: '', ctrl: null, conn: '', draft: '' }; // draft: clave pegada que aún no conecta; solo en memoria
const saveDS = () => db.put('kv', { relay: DS.relay, remember: DS.remember, key: DS.remember ? DS.key : '', consentLib: DS.consentLib, consentStats: DS.consentStats, explore: DS.explore, statsOff: DS.statsOff, recs: DS.recs, hidden: DS.hidden, saved: DS.saved, feedback: DS.feedback, at: DS.at }, 'discovery');
const COMPASS = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/></svg>';
const STEP_LABEL = { library_query: 'Biblioteca consultada', taste_profile: 'Preferencias analizadas', catalog_search: 'Explorando catálogo', recommend: 'Recomendaciones preparadas', request_import: 'Importación solicitada' };
function dsRecsHTML(live) {
  let h = '';
  const recs = DS.recs.filter((r) => !DS.hidden.includes(r.key));
  if (live && !recs.length && !DS.running) h += `<div class="empty"><pre>    \   |   /
  --  (·)  --
    /   |   \</pre><b>Aún no hay recomendaciones</b>Pulsa Descubrir: tarda uno o dos minutos y puedes seguir escuchando mientras.</div>`;
  if (!live && recs.length) h += `<div class="gtitle" style="margin-top:28px">Tus recomendaciones guardadas${DS.at ? ' · ' + new Date(DS.at).toLocaleDateString() : ''}</div>`;
  for (const sec of ['Para ti', 'Artistas similares', 'Fuera de tu zona habitual', 'Redescubre tu biblioteca']) {
    const items = recs.filter((r) => r.section === sec); if (!items.length) continue;
    h += `<h3>${sec}</h3><div class="rows">${items.map((r) => `<div class="row" style="align-items:flex-start">${coverHTML({ title: r.title, artist: r.artist, album: r.album })}
      <div class="tx"><b>${esc(r.kind === 'artist' ? r.artist : r.title)}</b><span>${esc(r.kind === 'artist' ? 'Artista' : r.artist)}${r.album ? ' · ' + esc(r.album) : ''}</span><span style="white-space:normal;color:var(--tx3);font-size:12.5px;margin-top:2px">${esc(r.reason)}</span>
      <div style="display:flex;gap:14px;margin-top:6px;font-size:12.5px"><a style="color:var(--ac)" target="_blank" rel="noopener" href="${r.mbid && validMbid(r.mbid) && ['artist', 'recording'].includes(r.kind) ? `https://musicbrainz.org/${r.kind}/${encodeURIComponent(r.mbid)}` : `https://musicbrainz.org/search?type=artist&amp;query=${encodeURIComponent(String(r.artist || ''))}`}">Ver fuente</a>
      <button data-dsfb="save" data-k="${esc(r.key)}" style="color:var(--tx2)">${DS.saved.includes(r.key) ? '[*] Guardada' : 'Guardar'}</button><button data-dsfb="more" data-k="${esc(r.key)}" style="color:var(--tx2)">Más como esta</button><button data-dsfb="no" data-k="${esc(r.key)}" style="color:var(--tx3)">No me interesa</button></div></div></div>`).join('')}</div>`;
  }
  return h;
}
let genreFilter = '', readingGenres = false;
document.addEventListener('change', (e) => {
  if (!e.target.matches('[data-genre-filter]')) return;
  genreFilter = e.target.value;
  render(true);
});

// Bibliotecas importadas antes de que se leyeran los géneros. Solo se rellena
// un dato ausente y se comprueba otra vez dentro de la transacción de escritura.
async function readMissingGenres() {
  if (readingGenres) return;
  readingGenres = true;
  let found = 0, failed = 0;
  const { missing } = genreIndex(savedOnly());
  try {
    for (const [i, t] of missing.entries()) {
      const button = $('[data-act=readGenres]');
      if (button) { button.disabled = true; button.textContent = `Leyendo ${i + 1} de ${missing.length}…`; }
      try {
        const blob = await loadAudio(t);
        if (!blob) { failed++; continue; }
        const file = new File([blob], t.fileName || `audio.${t.format}`, { type: t.mime || blob.type });
        const { genre } = await readMeta(file);
        if (!genre || S.tracks.get(t.id) !== t) continue;
        const updated = await db.changeTrack(t.id, (latest) => {
          if (genreNames(latest.genre).length) return null;
          latest.genre = genre;
          return latest;
        });
        if (updated && S.tracks.get(t.id) === t) {
          t.genre = genre; t._n = searchKey(t); found++;
        }
      } catch { failed++; }
    }
  } finally {
    readingGenres = false;
    if (S.tab === 'discovery' || S.tab === 'search') render(true);
    toast(`Género recuperado en ${found} de ${missing.length}${failed ? ' · Sin leer ' + failed : ''}`);
  }
}

// Bibliotecas anteriores no guardaban el número de pista. Se lee una vez de la copia local.
async function readTrackNumbers() {
  let found = 0;
  for (const t of savedOnly().filter((x) => x.album && x.trackNo === undefined)) {
    const id = t.id;
    try {
      const blob = await loadAudio(t);
      if (!blob) continue;
      const { trackNo, discNo } = await readMeta(new File([blob], t.fileName || `audio.${t.format}`, { type: t.mime || blob.type }));
      const saved = await db.changeTrack(id, (latest) => Object.assign(latest, { trackNo, discNo }));
      if (saved && S.tracks.get(id) === t) { Object.assign(t, { trackNo, discNo }); if (trackNo) found++; }
    } catch { /* Sin leer: se reintenta al abrir la app. */ }
    await new Promise((r) => setTimeout(r, 20));
  }
  if (found && S.tab === 'library' && (S.sub?.kind === 'album' || S.libSeg === 'albums')) render(true);
}

function renderConstellationHTML() {
  const all = list(), { groups, missing } = genreIndex(all);
  const group = genreFilter.startsWith('g:') && groups.get(genreFilter.slice(2));
  const untagged = genreFilter === 'missing' && missing.length > 0;
  if (!group && !untagged) genreFilter = '';
  const tracks = group?.tracks || (untagged ? missing : all);
  const activeRecs = genreFilter ? [] : DS.recs.filter((r) => !DS.hidden.includes(r.key));
  const t = tracks.includes(cur()) ? cur() : null;
  const graph = buildDiscoveryConstellation({ tracks, current: t, filterGenre: group?.name, recommendations: activeRecs, width: 760, height: 390 });
  if (!graph.nodes.length) {
    return `<section class="constellation-card empty-const">
      <div class="const-head">
        <div><h3>El mapa de tu música</h3></div>
        <span class="const-badge">Vacío</span>
      </div>
      <p class="const-note">Aquí verás cómo se conectan tus artistas y géneros con lo que encuentre Discovery. Importa canciones para empezar.</p>
    </section>`;
  }
  const core = t ? { label: t.title, sub: [t.artist, t.genre].filter(Boolean).join(' · '), coverUrl: coverURL.get(t.id) || '' } : { label: genreFilter ? 'Selección' : 'Tu biblioteca', sub: songCount(tracks.length) };
  const options = [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  constScene = { graph, song: cur()?.id, current: t, layout: layoutConstellation3D(graph, { core }) };
  return `<section class="constellation-card c3d" aria-label="Mapa 3D de tu música">
    <div class="const-head">
      <div><h3>${t ? 'Tu música alrededor de lo que suena' : 'El mapa de tu música'}</h3></div>
      ${all.length ? `<div class="genre-tools">
        <select data-genre-filter aria-label="Filtrar el mapa por género">
          <option value="">Todos los géneros (${groups.size})</option>
          ${options.map((g) => `<option value="g:${esc(g.key)}" ${g === group ? 'selected' : ''}>${esc(g.name)} (${g.tracks.length})</option>`).join('')}
          ${missing.length ? `<option value="missing" ${untagged ? 'selected' : ''}>Sin género (${missing.length})</option>` : ''}
        </select>
        <small>${all.length - missing.length} de ${all.length} <br>con género</small>
      </div>` : ''}
    </div>
    <div class="const-stage c3d-stage">
      <canvas class="c3d-canvas" tabindex="0" role="img" aria-label="Mapa 3D: arrastra para orbitar, pellizca para acercar, toca un nodo para ver sus conexiones. Flechas y +/- con teclado."></canvas>
      <button type="button" class="c3d-btn c3d-full-btn" data-act="c3dFull" aria-label="Pantalla completa"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button>
      <button type="button" class="c3d-btn c3d-reset-btn" data-act="c3dReset" aria-label="Recentrar la vista"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg></button>
      <div class="c3d-hint" aria-hidden="true">Arrastra para girar · pellizca · toca un punto</div>
      <div class="c3d-card" hidden aria-live="polite"></div>
    </div>
    <div class="const-legend">
      <span><i class="lg-dot core"></i> Sonando / biblioteca</span>
      <span><i class="lg-dot genre"></i> Género</span>
      <span><i class="lg-dot artist"></i> Artista local</span>
      <span><i class="lg-dot rec"></i> Hallazgo Discovery</span>
    </div>
    <p class="const-note">En pantalla · ${countLabel(graph.stats.visibleArtists, 'artista')} · ${countLabel(graph.stats.visibleGenres, 'género')}${graph.stats.recommendations ? ' · ' + countLabel(graph.stats.recommendations, 'hallazgo') : ''}</p>
    <ul class="sr">${graph.nodes.map((n) => `<li><button type="button" data-const-kind="${esc(n.kind)}" ${n.artistKey ? `data-artist="${esc(n.artistKey)}"` : (n.artistName ? `data-artist="${esc(n.artistName)}"` : '')} ${n.kind === 'genre' ? `data-genre="${esc(n.label)}"` : ''} data-label="${esc(n.label)}" data-sub="${esc(n.sub || '')}">${esc(n.label)} · ${esc(n.sub || '')}</button></li>`).join('')}</ul>
  </section>
  ${!genreFilter ? '' : `<section id="genreSongs"><h3>${esc(group?.name || 'Sin género')} · ${songCount(tracks.length)}</h3>
    ${untagged ? `<p class="const-note">Busca etiquetas en las copias de este dispositivo. Solo completa géneros vacíos.</p>
    <button type="button" class="btn ghost" data-act="readGenres" ${readingGenres ? 'disabled' : ''}>${readingGenres ? 'Leyendo…' : 'Revisar archivos locales'}</button>` : ''}
    ${rows(sorted(tracks, 'title'), 'genre')}
  </section>`}`;
}
// ---------- Constelación 3D: se monta tras cada render de Discovery y conserva la cámara ----------
let constScene = null, const3d = null;
const constCam = {};
const KIND_NAME = { core: 'Núcleo', genre: 'Género en tu biblioteca', library_artist: 'Artista de tu biblioteca', recommendation: 'Hallazgo Discovery' };
function constCardHTML(n) {
  const data = `data-const-kind="${esc(n.kind)}" ${n.artistKey ? `data-artist="${esc(n.artistKey)}"` : (n.artistName ? `data-artist="${esc(n.artistName)}"` : '')} ${n.kind === 'genre' ? `data-genre="${esc(n.label)}"` : ''} data-label="${esc(n.label)}" data-sub="${esc(n.sub || '')}"`;
  const links = constScene?.layout.edges.filter((e) => e.from === n.id || e.to === n.id).length || 0;
  const action = n.kind === 'library_artist' ? 'Abrir artista' : n.kind === 'genre' ? 'Ver canciones' : n.kind === 'recommendation' ? 'Ver hallazgo' : (constScene?.current ? 'Abrir reproductor' : '');
  const btn = !action ? '' : n.kind === 'core' ? `<button type="button" class="c3d-go" data-act="openPlayerFromGraph">${action}</button>` : `<button type="button" class="c3d-go" ${data}>${action}</button>`;
  return `<i class="lg-dot ${n.kind === 'library_artist' ? 'artist' : n.kind === 'recommendation' ? 'rec' : esc(n.kind)}"></i>
    <div class="c3d-card-tx"><small>${esc(KIND_NAME[n.kind] || '')} · ${links} ${links === 1 ? 'conexión' : 'conexiones'}</small><b>${esc(n.label)}</b>${n.sub ? `<span>${esc(n.sub)}</span>` : ''}${n.reason ? `<em>${esc(n.reason)}</em>` : ''}</div>${btn}`;
}
function mountConstellation() {
  const canvas = view.querySelector('.c3d-canvas');
  if (const3d && (!canvas || !canvas.isConnected || const3d.canvas !== canvas)) { const3d.destroy(); const3d = null; }
  if (!canvas || !constScene || const3d) return;
  const css = getComputedStyle(document.documentElement);
  const v = (n, fb) => (css.getPropertyValue(n) || '').trim() || fb;
  const card = canvas.parentElement.querySelector('.c3d-card');
  const inst = createConstellation3D(canvas, {
    layout: constScene.layout, camera: constCam,
    colors: { c1: v('--vis-c1', '#ff7a45'), c2: v('--vis-c2', '#7b3fe4'), genre: v('--ac2', '#f5b841'), artist: v('--ac', '#ff5e3a'), rec: v('--tx2', '#a8a5a0') },
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    lowPower: S.vis.quality !== 'immersive',
    onSelect: (n) => { if (!card) return; card.hidden = !n; if (n) card.innerHTML = constCardHTML(n); canvas.parentElement.classList.toggle('has-sel', !!n); },
  });
  if (inst) { inst.canvas = canvas; const3d = inst; }
}

function renderDiscovery() {
  let h = `<div class="top"><div class="brand">${EQ(DS.running)} Discovery</div>
    <button type="button" class="chat-entry" data-act="openChat"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 0 1-8 8H4l1.7-3.3A8 8 0 1 1 20 11Z"/><path d="M8 11h2m1 0h2m1 0h2"/></svg>ISyChat</button></div><h1>Descubrir</h1>`;
  h += renderConstellationHTML();
  if (!DS.key || !DS.relay) {
    return h + `<div class="group"><div class="it" style="display:block;color:var(--tx2);font-size:14px;line-height:1.55">
      Discovery usa tu biblioteca y lo que escuchas para encontrarte música nueva con un modelo de NVIDIA. Es opcional: el reproductor funciona igual sin él. Necesitas dos cosas:
      <button class="btn" data-act="dsGuide" style="margin:12px 0 4px">Ver guía paso a paso</button><br><br>
      <b style="color:var(--tx)">1. Una API key de NVIDIA.</b> Entra en NVIDIA, genera una clave (empieza por <span class="mono">nvapi-</span>) y pégala abajo.
      <br><a class="btn ghost" href="https://build.nvidia.com/settings/api-keys" target="_blank" rel="noopener">Obtener API key de NVIDIA</a><br><br>
      <b style="color:var(--tx)">2. La URL de tu relay.</b> NVIDIA no acepta llamadas directas desde una app web, así que se usa un pequeño programa intermediario que corre en tu ordenador. Arráncalo, publícalo con Tailscale y pega aquí su dirección, que tiene esta forma:
      <div class="mono ds-url">https://&lt;tu-pc&gt;.&lt;tu-red&gt;.ts.net/nim</div>
      <details class="ds-help"><summary>Cómo poner en marcha el relay</summary>
        <p><b style="color:var(--tx)">Qué es.</b> <span class="mono">relay/relay.mjs</span> (en el repositorio de ISyMusic) recibe la petición de la app y la reenvía a NVIDIA añadiendo el permiso CORS que NVIDIA no da. Solo reenvía al chat de NVIDIA; tu clave pasa por él en cada petición, pero no la guarda ni la registra.</p>
        <p><b style="color:var(--tx)">a. En tu ordenador</b> (Node 18 o superior), dentro de la carpeta del repositorio:</p>
        <pre>node relay/relay.mjs</pre>
        <p>Queda escuchando solo en el propio ordenador (<span class="mono">127.0.0.1:8797</span>). Déjalo abierto.</p>
        <p><b style="color:var(--tx)">b. Publícalo en tu red privada</b> con Tailscale (en el mismo ordenador):</p>
        <pre>tailscale serve --bg --set-path /nim 8797</pre>
        <p>Tailscale te mostrará la dirección, por ejemplo <span class="mono">https://mi-pc.tail1234.ts.net/nim</span>. Esa es la URL que va aquí. Si te pide activar HTTPS, acéptalo en el panel de Tailscale.</p>
        <p><b style="color:var(--tx)">c. En este teléfono</b> instala la app de Tailscale, entra con la misma cuenta y déjala conectada. Para comprobarlo, abre en Safari la URL terminada en <span class="mono">/nim/health</span>: debe responder <span class="mono">{"error":null}</span>.</p>
        <p><b style="color:var(--tx)">Otras opciones.</b> Sirve cualquier dirección HTTPS que lleve a ese relay (otro proxy o túnel propio). En el mismo ordenador donde abres la app vale <span class="mono">http://127.0.0.1:8797</span>. No lo publiques abierto a internet (Tailscale Funnel) sin revisarlo antes.</p>
        <p><b style="color:var(--tx)">Si falla.</b> El ordenador del relay debe estar encendido, con el relay abierto y con internet. Más detalles en <span class="mono">relay/README.md</span>.</p>
      </details></div>
      <div class="it" style="display:block"><input id="dsKey" type="password" placeholder="nvapi-…" autocomplete="off" value="${esc(DS.key || DS.draft)}" class="field" aria-label="API key de NVIDIA">
      <input id="dsRelay" type="url" placeholder="https://tu-pc.tu-red.ts.net/nim" value="${esc(DS.relay)}" class="field" style="margin-top:8px" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="URL del relay">
      <label style="display:flex;gap:8px;align-items:center;margin-top:10px;font-size:13px;color:var(--tx2)"><input type="checkbox" id="dsRemember" ${DS.remember ? 'checked' : ''}> Recordar la clave en este dispositivo (queda en el almacenamiento de la app; cualquiera con acceso al teléfono desbloqueado podría verla)</label>
      <button class="btn" data-act="dsConnect">Conectar Discovery</button>${DS.conn ? `<div class="sub" style="margin-top:10px">${esc(DS.conn)}</div>` : ''}</div>
      <div class="it" style="display:block;color:var(--tx3);font-size:12px">NVIDIA puede cambiar sus límites o condiciones.</div></div>` + dsRecsHTML(false);
  }
  if (!DS.consentLib) {
    return h + `<div class="group"><div class="it" style="display:block;font-size:14px;color:var(--tx2);line-height:1.5"><b style="color:var(--tx)">¿Qué se comparte con NVIDIA?</b><br>Títulos, artistas, álbumes y géneros de tu biblioteca, y estadísticas agregadas (más escuchados, favoritos, saltos). Nunca el audio, tus archivos, la clave ni tus fotos.</div>
      <label class="it"><b>Leer metadatos de la biblioteca (necesario)</b><input type="checkbox" id="dsCLib" ${DS.consentLib ? 'checked' : ''}></label>
      <label class="it"><b>Leer estadísticas de escucha (opcional)</b><input type="checkbox" id="dsCStats" ${DS.consentStats ? 'checked' : ''}></label>
      <button class="it" data-act="dsConsent"><b style="color:var(--ac)">Continuar</b><span></span></button></div>` + dsRecsHTML(false);
  }
  h += `<div class="tools"><span>Experimentar</span><input type="range" min="0" max="100" value="${Math.round(DS.explore * 100)}" data-dsexp style="flex:1;margin:0 12px;accent-color:var(--ac)"><span class="db">${Math.round(DS.explore * 100)}%</span></div>`;
  h += DS.running ? `<div class="quick" style="grid-template-columns:1fr"><button data-act="dsStop">[x] Detener</button></div>` : `<div class="quick" style="grid-template-columns:1fr"><button data-act="dsRun">${COMPASS} ${DS.recs.length ? 'Nuevas recomendaciones' : 'Descubrir música'}</button></div>`;
  if (DS.steps.length || DS.error) {
    const agg = new Map(); for (const s of DS.steps) { const a = agg.get(s.name) || { n: 0, state: s.state, ms: 0, err: 0 }; a.n++; a.state = s.state === 'run' ? 'run' : a.state === 'run' ? s.state : a.state; a.ms += s.ms || 0; if (s.state === 'err') a.err++; agg.set(s.name, a); }
    h += `<div class="importing" style="display:block;font-family:var(--mono);font-size:12.5px;line-height:1.7;margin-top:14px">${[...agg].map(([n, a]) => `<div>${a.state === 'run' ? '<span style="color:var(--ac)">[&gt;&gt;]</span>' : a.err === a.n ? '[!!]' : '<span style="color:var(--ac)">[OK]</span>'} ${STEP_LABEL[n] || esc(n)}${a.n > 1 ? ` ×${a.n}` : ''}</div>`).join('')}
      ${DS.error ? `<div style="color:var(--danger)">[!!] ${esc(DS.error)}</div>` : ''}
      <details><summary>Detalles</summary><pre>${DS.steps.filter((s) => s.state !== 'run').map((s) => `${esc(String(s.state).padEnd(6))} ${esc(s.name)} ${esc(s.ms)}ms ${esc(s.detail || '')}`).join('\n')}</pre></details></div>`;
  }
  h += dsRecsHTML(true);
  h += `<div class="gtitle" style="margin-top:28px">Privacidad</div><div class="group">
    <button class="it" data-act="dsStats"><b>Estadísticas de escucha</b><span>${DS.statsOff ? 'Desactivadas' : 'Activadas'}</span></button>
    <button class="it" data-act="dsShareStats"><b>Compartir estadísticas con NVIDIA</b><span>${!DS.consentStats ? 'No' : DS.statsOff ? 'Sí, pero están desactivadas' : 'Sí'}</span></button>
    <button class="it" data-act="dsForget"><b>Borrar historial de Discovery</b><span>Recomendaciones y feedback</span></button>
    <button class="it danger" data-act="dsDisconnect"><b>Desconectar</b><span>Olvida la clave</span></button>
    <details class="it" style="display:block"><summary>Permisos del agente (fijos)</summary><pre>${Object.entries(POLICY).map(([k, v]) => k.padEnd(24) + v).join('\n')}</pre></details></div>`;
  return h;
}
async function dsRun(ask) {
  if (DS.running) return;
  Object.assign(DS, { running: true, steps: [], error: '', ctrl: new AbortController() }); render(true);
  try {
    const ctx = { tracks: savedOnly(), history: S.history, get consent() { return { library: DS.consentLib, stats: DS.consentStats && !DS.statsOff }; }, explore: DS.explore, feedback: DS.feedback, seen: new Set(DS.hidden) };
    const r = await runDiscovery({ key: DS.key, relay: DS.relay }, ctx, { signal: DS.ctrl.signal, ask, onStep: (s) => { const i = DS.steps.findIndex((x) => x.id === s.id); i > -1 ? (DS.steps[i] = s) : DS.steps.push(s); if (S.tab === 'discovery') render(true); } });
    DS.recs = r.items.map((x) => ({ ...x, key: x.mbid || norm(x.artist + ' ' + x.title) })); DS.at = Date.now();
  } catch (e) { DS.error = e.name === 'AbortError' ? 'Detenido' : e.message || String(e); }
  DS.running = false; saveDS(); if (S.tab === 'discovery') render(true);
}
document.addEventListener('click', async (e) => {
  const fb = e.target.closest('[data-dsfb]'); if (!fb) return;
  const k = fb.dataset.k, r = DS.recs.find((x) => x.key === k), kind = fb.dataset.dsfb;
  if (kind === 'save') DS.saved = DS.saved.includes(k) ? DS.saved.filter((x) => x !== k) : [...DS.saved, k];
  if (kind === 'no' && r) { DS.hidden.push(k); DS.feedback[`${r.artist} — ${r.title}`] = 'no_interesa'; }
  if (kind === 'more' && r) { DS.feedback[`${r.artist} — ${r.title}`] = 'mas_como_esta'; saveDS(); if (!DS.key || !DS.relay) return render(true); return dsRun(`Más como "${r.title}" de ${r.artist}. Recomiéndame música parecida que no tenga.`); }
  saveDS(); render(true);
});
document.addEventListener('input', (e) => { if (e.target.matches('[data-dsexp]')) { DS.explore = e.target.value / 100; e.target.nextElementSibling.textContent = e.target.value + '%'; saveDS(); } });
// Lo que un modelo puede hacer con tu música: buscar, ver qué suena y controlar la reproducción. Nada de editar ni borrar.
const songBrief = (t) => ({ id: t.id.slice(0, 16), title: t.title, artist: t.artist || '', album: t.album || '', ...(t.genre && { genre: t.genre }), ...(t.year && { year: t.year }), ...(t.fav && { favorite: true }), ...(t.plays && { plays: t.plays }), ...(isYouTube(t) && { source: 'youtube, solo con internet' }) });
const songById = (id) => (id.length >= 8 ? S.tracks.get(id) || list().find((t) => t.id.startsWith(id)) : null);
const chatMusic = {
  search({ query = '', order = 'relevance', only_favorites = false, limit = 12 } = {}) {
    const words = norm(String(query)).split(' ').filter(Boolean);
    let found = list().filter((t) => (!only_favorites || t.fav) && words.every((w) => (t._n || searchKey(t)).includes(w)));
    if (!found.length && words.length > 1) found = list().filter((t) => words.some((w) => w.length > 3 && (t._n || searchKey(t)).includes(w)));
    const by = { most_played: (a, b) => (b.plays || 0) - (a.plays || 0), recently_added: (a, b) => b.addedAt - a.addedAt, recently_played: (a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) }[order];
    if (by) found.sort(by); else if (!words.length) found = fisherYates(found);
    return { library_total: S.tracks.size, matches: found.length, songs: found.slice(0, Math.min(25, Math.max(1, +limit || 12))).map(songBrief) };
  },
  now() {
    const t = cur(); if (!t) return { playing: false };
    return { playing: !audio.paused, song: songBrief(t), second: Math.round(audio.currentTime || 0), duration: Math.round(audio.duration || t.duration || 0), next: S.queue.slice(S.qi + 1, S.qi + 6).map((id) => S.tracks.get(id)).filter(Boolean).map(songBrief) };
  },
  async play(id) {
    const t = songById(id); if (!t) return { error: 'Esa canción no está en la biblioteca' };
    return await playLibraryTrack(t.id) ? { playing: true, song: songBrief(t) } : { error: 'No se pudo reproducir' };
  },
  async control(action, id) {
    if (action === 'play_next' || action === 'add_to_queue') {
      const t = songById(id); if (!t) return { error: 'Esa canción no está en la biblioteca' };
      const r = queueInsert(S.queue, S.qi, [t.id], action === 'play_next' ? 'next' : 'last');
      S.queue = r.queue; S.qi = r.qi; if (!S.shuffle) S.origQueue = S.queue.slice();
      saveSoon(); updateUI(); return { queued: songBrief(t) };
    }
    if (!cur()) return { error: 'No hay ninguna canción elegida' };
    if (action === 'pause') audio.pause(); else if (action === 'resume') { if (audio.paused) toggle(); }
    else if (action === 'next') next(false); else if (action === 'previous') prev(); else return { error: 'Acción desconocida' };
    await new Promise((r) => setTimeout(r, 400));
    return chatMusic.now();
  },
};
const phoneMemory = native && createPhoneMemory(db);
const MODEL = { list: [], id: null };
try { MODEL.id = native ? localStorage.getItem('isy.chat.model') : null; } catch {}
const refreshModels = async () => { MODEL.list = await native.call('models.profiles').catch(() => MODEL.list); };
const chatModels = native && {
  onConsent: async () => false,
  memory: phoneMemory,
  profiles: () => MODEL.list,
  active: () => MODEL.list.find((p) => p.id === MODEL.id && p.model) || null,
  choose(id) { MODEL.id = id; try { id ? localStorage.setItem('isy.chat.model', id) : localStorage.removeItem('isy.chat.model'); } catch {} },
  async edit(id) { const saved = await native.call('models.edit', id ? { id } : {}); await refreshModels(); return saved; },
  async remove(id) { await native.call('models.remove', { id }); await refreshModels(); },
  list: (id) => native.call('models.list', { id }),
  async pick(id, model) { await native.call('models.pick', { id, model }); await refreshModels(); },
};
if (native) {
  chatModels.chat = createModelChat({ native, db, music: chatMusic, memory: phoneMemory, consent: (what) => chatModels.onConsent(what),
    pcMemory: async (query) => (await musicSync.chat('isymem', { query })).text || '' });
}
function chatPlayer() {
  return {
    models: chatModels,
    list, cur, audio, coverHTML, hydrate, searchKey, norm, open: openPlayer,
    playing: id => cur()?.id === id && loader.owns(id) && !audio.paused,
    play: playLibraryTrack, linked: musicSync.linked,
    request: musicSync.chat, reach: musicSync.reach,
    albumArt: async song => (await thumbnail(db,song))?.jpeg,
    saveChatCover: musicSync.saveChatCover, missingCoverPermission: musicSync.missingCoverPermission,
    coverSettings: () => openPref('assistant'),
    card: musicSync.card, downloadSettings: () => openPref('downloads'),
    setup: () => openPref('sync'),
  };
}
Object.assign(ACTIONS_EXTRA, {
  askSong: () => {
    if (!cur()) return;
    chatPage ??= createChatPage(chatPlayer());
    chatPage.askSong(cur(), () => go('chat'));
  },
  openChat: () => native || list().length || musicSync.linked() ? go('chat') : openChat(chatPlayer()),
  dsConnect: async () => {
    DS.key = $('#dsKey').value.trim(); DS.remember = $('#dsRemember').checked;
    const rel = normalizeRelay($('#dsRelay').value); DS.relay = rel.url || $('#dsRelay').value.trim();
    if (!DS.key) { DS.conn = 'Falta la API key de NVIDIA'; return render(true); }
    if (rel.error) { DS.conn = rel.error; DS.draft = DS.key; DS.key = ''; return render(true); }
    DS.conn = 'Probando conexión…'; const k = DS.key; DS.draft = k; DS.key = ''; render(true); DS.key = k;
    try { const r = await testConnection({ key: DS.key, relay: DS.relay }); DS.conn = DS.draft = ''; toast(`Discovery conectado (${r.ms} ms)`); saveDS(); }
    catch (e) { DS.conn = 'No se pudo conectar: ' + e.message; DS.key = ''; }
    render(true);
  },
  dsGuide: () => {
    if ($('#guide')) return;
    const g = document.createElement('div'); g.id = 'guide'; g.setAttribute('role', 'dialog'); g.setAttribute('aria-label', 'Guía de Discovery');
    g.innerHTML = '<div class="g-top"><b>Guía de Discovery</b><button class="g-x" aria-label="Cerrar guía">Cerrar</button></div><iframe src="guia-discovery.html" title="Guía paso a paso"></iframe>';
    g.querySelector('.g-x').onclick = () => g.remove();
    document.body.appendChild(g);
  },
  dsConsent: () => { DS.consentLib = $('#dsCLib').checked; DS.consentStats = $('#dsCStats').checked; if (!DS.consentLib) return toast('Discovery necesita leer los metadatos de tu biblioteca. Las estadísticas son opcionales.'); saveDS(); render(true); },
  dsRun: () => dsRun(), dsStop: () => DS.ctrl?.abort(),
  dsStats: () => { DS.ctrl?.abort(); DS.statsOff = !DS.statsOff; musicSync.dirty(); saveDS(); render(true); },
  dsShareStats: () => { DS.ctrl?.abort(); DS.consentStats = !DS.consentStats; saveDS(); render(true); },
  dsForget: () => { Object.assign(DS, { recs: [], hidden: [], saved: [], feedback: {}, steps: [], error: '' }); saveDS(); render(true); toast('Historial de Discovery borrado'); },
  dsDisconnect: () => { DS.ctrl?.abort(); Object.assign(DS, { key: '', draft: '', conn: '', remember: false, consentLib: false, consentStats: false }); saveDS(); render(true); },
});

// ---------------- arranque ----------------
(async () => {
  let st = null, libraryReady = false;
  try {
    const [ts, pls] = await Promise.all([db.all('tracks'), db.all('playlists')]);
    st = await db.get('kv', 'state');
    for (const t of ts) { t._n = searchKey(t); S.tracks.set(t.id, t); }
    S.playlists = pls.sort((a, b) => a.createdAt - b.createdAt);
    if (st) Object.assign(S, restoreQueueState(st, (id) => S.tracks.has(id)));
    libraryReady = true;
  } catch (e) { console.error(e); toast('No se pudo abrir la biblioteca'); }
  try { ERRLOG = (await db.get('kv', 'errlog')) || []; } catch {}
  try { Object.assign(E, (await db.get('kv', 'enrich')) || {}); E.force = new Set(); } catch {}
  try { Object.assign(ENR, (await db.get('kv', 'enrichOpts')) || {}); } catch {}
  // Una edición con SHA nuevo interrumpida (app cerrada a mitad) se completa o se descarta aquí.
  try { const pend = await db.get('kv', 'rehash'); if (pend) console.info('rehash pendiente:', await resumeRehash(pend, rehashDeps())); } catch (e) { console.warn('rehash', e); }
  gcAudio();
  try { Object.assign(DS, (await db.get('kv', 'discovery')) || {}); } catch {}
  try { Object.assign(EQS, (await db.get('kv', 'eq')) || {}); if (native) applyEQ(); else if (EQS.on && FEATURES.dsp) enableDSP(); } catch {}
  if (libraryReady) { try { await musicSync.start(); } catch {} }
  setupMediaSession();
  readSettingLink();
  render();
  if (E.queue.length && !E.paused) runEnrich(); else resumeEnrichOnline(); updateUI();
  setTimeout(() => $('#splash').classList.add('out'), 250);
  setTimeout(() => scanPalettes(), 4000);
  setTimeout(readTrackNumbers, 6000);
  setTimeout(() => refreshYouTube().catch(console.warn), 9000);
  // Restaurar cola, pista y posición. La posición solo se aplica si pertenece a esa misma pista.
  let live = false;
  if (native && libraryReady) {
    // La app pudo seguir tocando mientras la página se recargaba: se retoma sin cortar el sonido.
    try { const hello = await native.call('hello'); canPickMusic = hello.musicImport === true; await refreshModels(); HAPTICS.supported = !!hello.haptics; if (HAPTICS.on) setHaptics(true); await applyNativeLog(hello.state.log); live = followNative(hello.state.state, true); } catch (e) { console.warn('[ISyMusic] app', e); }
    if (live && st?.resume && audio.paused) audio.play().catch(() => {});
  }
  const updated = () => { if (st?.updatedFrom && st.updatedFrom !== BUILD.sha) toast(`Actualizado a ${shortOf(BUILD)} · ${songCount(S.tracks.size)} ${S.tracks.size === 1 ? 'intacta' : 'intactas'}`); };
  if (live) { updated(); if (st?.resume || st?.updatedFrom) { st.resume = false; delete st.updatedFrom; db.put('kv', st, 'state').catch(() => {}); } }
  else if (st && cur()) {
    const samePos = !st.trackId || st.trackId === cur().id;
    loadTrack(cur(), !!st.resume, samePos ? st.pos || 0 : 0);
    updated();
    if (st.resume || st.updatedFrom) { st.resume = false; delete st.updatedFrom; db.put('kv', st, 'state').catch(() => {}); }
  }
  await updater.register('sw.js');
  // Punto seguro: recién abierta, sin reproducción, importación ni edición. Un intento por sesión.
  let tried = false; try { tried = sessionStorage.getItem('isymusic.launchApply') === '1'; sessionStorage.setItem('isymusic.launchApply', '1'); } catch {}
  if (!tried && updater.st.waiting && !busyReason({ playing: !audio.paused, importing: importLock.busy, editing: editing(), enriching: E.running })) updater.apply();
})();

// Superficie de QA de solo lectura (sin red, sin escritura): la usan las pruebas E2E y el diagnóstico.
Object.defineProperty(window, 'ISyMusicDebug', { value: Object.freeze({
  build: BUILD,
  loaded: () => ({ id: loader.loadedId, gen: loader.gen, cur: cur()?.id || null, title: cur()?.title || null }),
  update: () => ({ ...updater.st }), errors: () => ERRLOG.slice(), tracks: () => S.tracks.size, engine: () => engineText(), dspRoute: () => dsp.state(), features: () => ({ ...FEATURES }), eqSaved: () => ({ ...EQS }), queue: () => ({ ids: S.queue.slice(), qi: S.qi, shuffle: S.shuffle }), ytState: () => ({ mode: YT.state.mode, playing: YT.state.playing, playerState: YT.state.playerState, selected: YT.state.selected?.videoId || null, channel: YT.state.channel?.id || null }), lifecycleDiag: () => LIFE.exportSanitized(),
  c3dPick: (kind = 'library_artist') => const3d?.frontmost(kind) || null,
  visual: () => ({ ...S.vis, ribbon: ribbon.stats(), coverFx: coverFx.stats(), fps: fps.read(), stageRunning: stageVis.running, origin: stageVis.origin, coverStats: stageVis.coverStats, dockOpen: !envDock.hidden, constellation: const3d ? { ...const3d.stats(), selected: const3d.selected } : null, atmosphere: stageVis.atmosphere, signal: currentSignal, stage: stageVis.stats(), choreo: choreoReader.choreo ? Object.fromEntries(['kick', 'snare', 'hat', 'voice'].map((k) => [k, choreoReader.choreo[k].t.length])) : null, pulse: pulseReader.pulse ? { bpm: pulseReader.pulse.bpm, frames: pulseReader.pulse.n, onsets: pulseReader.pulse.onsetT.length } : null }),
}) });
