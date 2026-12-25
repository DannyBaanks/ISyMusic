// Núcleo de reproducción sin DOM: generaciones de carga, ciclo de vida de Object URLs,
// detección de contenedor y errores tipados. app.js es el único propietario del <audio>;
// este módulo solo decide qué hacer con él y es testeable con un elemento falso.

// ---------------- contenedor y MIME ----------------
/** Detecta el contenedor por la firma de los primeros bytes (no por la extensión). */
export function sniffContainer(b) {
  if (!b || b.length < 4) return 'unknown';
  const s = (i, n) => String.fromCharCode(...b.subarray(i, i + n));
  if (b.length >= 12 && s(4, 4) === 'ftyp') {
    const brand = s(8, 4).trim();
    return /^(qt)$/.test(brand) ? 'mov' : (/^(M4A|M4B|M4P)$/.test(brand) ? 'm4a' : 'mp4');
  }
  if (s(0, 3) === 'ID3') return 'mp3';
  if (s(0, 4) === 'fLaC') return 'flac';
  if (s(0, 4) === 'OggS') return 'ogg';
  if (s(0, 4) === 'RIFF' && b.length >= 12 && s(8, 4) === 'WAVE') return 'wav';
  if (s(0, 4) === 'caff') return 'caf';
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return 'aac'; // ADTS
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'mp3'; // MPEG frame sync
  if (s(0, 4) === '\x1aE\xdf\xa3') return 'webm';
  return 'unknown';
}
const MIME = { m4a: 'audio/mp4', mp4: 'audio/mp4', mov: 'video/quicktime', mp3: 'audio/mpeg', flac: 'audio/flac', ogg: 'audio/ogg', wav: 'audio/wav', caf: 'audio/x-caf', aac: 'audio/aac', webm: 'audio/webm' };
const EXT = { m4a: 'm4a', m4b: 'm4a', mp4: 'mp4', aac: 'aac', mp3: 'mp3', flac: 'flac', ogg: 'ogg', opus: 'ogg', wav: 'wav', alac: 'm4a', caf: 'caf', webm: 'webm' };
/**
 * MIME con el que se crea el Blob que recibe <audio>. Los archivos de OPFS llegan sin `type`;
 * declarar 'audio/mp4' para un MP3 puede producir MEDIA_ERR_SRC_NOT_SUPPORTED en WebKit.
 * Prioridad: contenedor detectado > MIME declarado > extensión.
 */
export function effectiveMime({ declared = '', container = 'unknown', ext = '' } = {}) {
  if (MIME[container]) return MIME[container];
  if (declared && /^(audio|video)\//.test(declared)) return declared;
  const k = EXT[String(ext).toLowerCase()];
  return (k && MIME[k]) || 'audio/mp4';
}

// ---------------- errores tipados ----------------
export const CODES = ['MEDIA_ERR_ABORTED', 'MEDIA_ERR_NETWORK', 'MEDIA_ERR_DECODE', 'MEDIA_ERR_SRC_NOT_SUPPORTED',
  'AUTOPLAY_BLOCKED', 'FILE_MISSING', 'STORAGE_ERROR', 'AUDIO_CONTEXT', 'OFFLINE', 'YOUTUBE', 'SUPERSEDED', 'UNKNOWN'];
const MEDIA = { 1: 'MEDIA_ERR_ABORTED', 2: 'MEDIA_ERR_NETWORK', 3: 'MEDIA_ERR_DECODE', 4: 'MEDIA_ERR_SRC_NOT_SUPPORTED' };

export class PlaybackError extends Error {
  constructor(code, message, extra = {}) { super(message || code); this.name = 'PlaybackError'; this.code = code; Object.assign(this, extra); }
}

/** Clasifica cualquier fallo de reproducción en uno de CODES. */
export function classify({ mediaError, error, phase } = {}) {
  if (error instanceof PlaybackError) return error.code;
  if (mediaError?.yt) return 'YOUTUBE';
  if (mediaError && MEDIA[mediaError.code]) return MEDIA[mediaError.code];
  const n = error?.name || '';
  if (n === 'OfflineError') return 'OFFLINE';
  if (n === 'YouTubeError') return 'YOUTUBE';
  if (n === 'NotAllowedError') return 'AUTOPLAY_BLOCKED';
  if (n === 'AbortError') return 'SUPERSEDED'; // play() interrumpido por un load()/src nuevo
  if (n === 'NotSupportedError') return 'MEDIA_ERR_SRC_NOT_SUPPORTED';
  if (n === 'NotFoundError') return 'FILE_MISSING';
  if (phase === 'read') return 'STORAGE_ERROR';
  if (phase === 'context') return 'AUDIO_CONTEXT';
  return 'UNKNOWN';
}

/** Texto humano, breve y accionable. `ctx.dsp` habilita la sugerencia de modo directo. */
export function explain(code, ctx = {}) {
  const T = {
    MEDIA_ERR_ABORTED: ['Carga interrumpida', 'La carga se detuvo antes de terminar.', ['retry']],
    MEDIA_ERR_NETWORK: ['No se pudo leer el audio', 'El navegador no pudo leer el archivo desde el almacenamiento de la app.', ['retry']],
    MEDIA_ERR_DECODE: ['El audio está dañado o no se puede decodificar', 'El archivo se abrió, pero el decodificador falló a mitad.', ['retry']],
    MEDIA_ERR_SRC_NOT_SUPPORTED: ['Este dispositivo no acepta este archivo', 'El navegador rechazó la fuente. Puede ser el formato, el códec o el tipo declarado.', ['retry']],
    AUTOPLAY_BLOCKED: ['Toca reproducir para empezar', 'El sistema exige un toque antes de sonar.', ['retry']],
    FILE_MISSING: ['El archivo ya no está en la app', 'El catálogo conserva la canción, pero su audio no aparece en el almacenamiento. Vuelve a importar ese archivo para recuperarla: conserva favoritos y playlists.', []],
    STORAGE_ERROR: ['No se pudo abrir el almacenamiento', 'Falló la lectura de IndexedDB u OPFS.', ['retry']],
    AUDIO_CONTEXT: ['El modo DSP está detenido', 'El procesador de audio quedó suspendido; el audio puede sonar mudo.', ['retry']],
    OFFLINE: ['Esta canción necesita internet', 'Es de YouTube: suena cuando tengas conexión. Lo guardado en la app sí suena.', ['retry']],
    YOUTUBE: ['YouTube no dejó reproducirla aquí', 'Puede que su dueño no permita verla fuera de YouTube o que ya no exista.', ['retry', 'youtube']],
    SUPERSEDED: ['', '', []],
    UNKNOWN: ['No se pudo reproducir', 'Ocurrió un error no clasificado.', ['retry']],
  }[code] || ['No se pudo reproducir', '', ['retry']];
  const actions = T[2].slice();
  if (ctx.dsp && ['MEDIA_ERR_SRC_NOT_SUPPORTED', 'MEDIA_ERR_DECODE', 'AUDIO_CONTEXT', 'UNKNOWN', 'MEDIA_ERR_NETWORK'].includes(code)) actions.push('direct');
  if (code !== 'SUPERSEDED' && code !== 'AUTOPLAY_BLOCKED') actions.push('copy');
  return { title: T[0], detail: T[1], actions };
}

/** Diagnóstico estructurado; solo incluye lo que tiene evidencia (sin campos inventados). */
export function buildDiagnostic({ code, mediaError, error, track, media, context, dsp, route, storage, build, container, mime, now = Date.now() }) {
  const d = { code, at: new Date(now).toISOString() };
  if (mediaError) { d.nativeCode = mediaError.code; if (mediaError.message) d.nativeMessage = mediaError.message; }
  if (error) { d.errorName = error.name || 'Error'; if (error.message) d.errorMessage = String(error.message).slice(0, 300); }
  if (track) Object.assign(d, { trackId: track.id, title: track.title, artist: track.artist || '', fileName: track.fileName || '', declaredMime: track.mime || '', ext: track.format || '', size: track.size ?? null, storage: track.storage || storage || '' });
  if (container) d.container = container;
  if (mime) d.blobMime = mime;
  if (media) { d.readyState = media.readyState; d.networkState = media.networkState; d.currentTime = +(media.currentTime || 0).toFixed(2); if (isFinite(media.duration)) d.duration = +media.duration.toFixed(2); }
  d.engine = dsp ? 'webaudio-dsp' : 'html-audio-direct';
  if (context) d.audioContext = context;
  if (route) d.dspRoute = route;
  if (build) d.build = `${build.version}+${build.short || String(build.sha).slice(0, 7)}`;
  return d;
}
export function formatDiagnostic(d) {
  return Object.entries(d).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k.padEnd(14)} ${v}`).join('\n');
}

/** Historial local acotado (más reciente primero). */
export function pushBounded(log, entry, max = 30) { return [entry, ...(log || [])].slice(0, max); }

// ---------------- cargador con generaciones ----------------
/**
 * La última intención válida gana. Cada load() incrementa la generación; cualquier await que
 * resuelva con una generación vieja se descarta sin tocar el elemento ni la UI. El Object URL
 * anterior se revoca solo después de que el nuevo ya está asignado; uno creado por una carga
 * obsoleta nunca llega a crearse.
 */
export function createLoader({ media, readFile, remote = () => null, createURL, revokeURL, sniff = async () => 'unknown' }) {
  let gen = 0, url = null, loadedId = null, mime = '', container = 'unknown';
  const state = () => ({ gen, loadedId, url, mime, container });
  async function load(track, { autoplay = true, at = 0 } = {}) {
    const my = ++gen;
    const stale = () => my !== gen;
    if (!track) return { status: 'stale', gen: my };
    try {
      const away = loadedId !== track.id && remote(track);
      if (away) {
        const prev = url;
        media.src = away; url = away; loadedId = track.id; mime = ''; container = 'youtube';
        if (prev) revokeURL(prev);
        if (at) media.currentTime = at;
      } else if (loadedId !== track.id) {
        let f;
        try { f = await readFile(track); }
        catch (e) { if (stale()) return { status: 'stale', gen: my }; throw new PlaybackError(e?.name === 'NotFoundError' ? 'FILE_MISSING' : 'STORAGE_ERROR', e?.message, { cause: e }); }
        if (stale()) return { status: 'stale', gen: my };
        if (!f) throw new PlaybackError('FILE_MISSING', 'El archivo no está en el almacenamiento de la app');
        const c = await sniff(f);
        if (stale()) return { status: 'stale', gen: my };
        const m = effectiveMime({ declared: f.type || track.mime, container: c, ext: track.format });
        const blob = f.type === m ? f : new Blob([f], { type: m });
        const next = createURL(blob, track), prev = url;
        media.src = next; url = next; loadedId = track.id; mime = m; container = c;
        if (prev) revokeURL(prev);
        if (at) media.addEventListener('loadedmetadata', () => { if (!stale() && loadedId === track.id) media.currentTime = at; }, { once: true });
      } else if (at) {
        media.currentTime = at;
      }
      if (autoplay) await media.play();
      if (stale()) return { status: 'stale', gen: my };
      return { status: 'ok', gen: my };
    } catch (error) {
      if (stale()) return { status: 'stale', gen: my };
      const code = classify({ error, phase: 'play' });
      if (code === 'SUPERSEDED') return { status: 'stale', gen: my };
      return { status: code === 'AUTOPLAY_BLOCKED' ? 'blocked' : 'error', code, error, gen: my };
    }
  }
  /** ¿Pertenece este evento del elemento a la carga vigente? */
  const owns = (trackId) => trackId === loadedId && media.src === url;
  function reset() {
    gen++;
    try { media.pause?.(); media.removeAttribute?.('src'); media.src = ''; media.load?.(); } catch {}
    if (url) revokeURL(url);
    url = null; loadedId = null;
  }
  /** La app nativa ya está tocando otra canción: se toma tal cual, sin recargarla. */
  function adopt(track, next) {
    gen++;
    const prev = url;
    url = next; loadedId = track.id; mime = ''; container = 'unknown';
    if (prev) revokeURL(prev);
  }
  /** Fuerza recargar la misma pista (reintento). */
  function invalidate() { loadedId = null; }
  /** La pista cargada cambió de id (SHA recalculado tras editar etiquetas): misma fuente, id nuevo. */
  function rename(oldId, newId) { if (loadedId === oldId) { loadedId = newId; return true; } return false; }
  return { load, owns, reset, adopt, invalidate, rename, state, get gen() { return gen; }, get loadedId() { return loadedId; } };
}
