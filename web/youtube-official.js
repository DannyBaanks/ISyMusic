// YouTubeOfficialProvider (M1) — solo interfaces oficiales y autorizadas:
//  - YouTube Data API v3 (search / videos / channels) con clave OPCIONAL del usuario.
//  - IFrame Player API: el player queda SIEMPRE visible, con sus controles y anuncios.
// No hay bloqueo de anuncios, reproducción oculta, extracción de streams ni lectura del DOM
// de youtube.com. Ver Compose rev.2 (isymem: isymusic-yt-isywebkit-native-provider-20261202).
// Módulo puro: `fetch` y el cargador del IFrame API son inyectables para probar sin red.

export const PROVIDER = 'youtube_official';
export const API_BASE = 'https://www.googleapis.com/youtube/v3';
export const IFRAME_API_SRC = 'https://www.youtube.com/iframe_api';
const ID_RE = /^[A-Za-z0-9_-]{11}$/;
const CHANNEL_RE = /^UC[A-Za-z0-9_-]{22}$/;

export const isVideoId = (s) => typeof s === 'string' && ID_RE.test(s);
export const isChannelId = (s) => typeof s === 'string' && CHANNEL_RE.test(s);

/** Extrae el id de video de un id suelto o de una URL de YouTube; null si no es válido. */
export function parseVideoId(input) {
  if (typeof input !== 'string') return null;
  const s = input.trim();
  if (isVideoId(s)) return s;
  let u;
  try { u = new URL(s); } catch { return null; }
  const host = u.hostname.replace(/^www\.|^m\.|^music\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else { const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/); id = m ? m[1] : null; }
  }
  return isVideoId(id) ? id : null;
}

const bestThumb = (th = {}) => (th.maxres || th.standard || th.high || th.medium || th.default || {}).url ?? null;

/** ISO-8601 (PT#H#M#S) -> segundos; null si no parsea. */
export function parseDuration(iso) {
  const m = typeof iso === 'string' && iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m || (!m[1] && !m[2] && !m[3])) return null;
  return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
}

/** Pista externa en shape de ISyMusic. `channel` reemplaza a disco/autor; sin archivo local. */
export function toTrack({ videoId, title, channelTitle, channelId, thumbnails, durationSec }) {
  if (!isVideoId(videoId)) return null;
  return {
    id: `${PROVIDER}:${videoId}`,
    videoId,
    title: title ?? '(sin título)',
    artist: channelTitle ?? '',
    album: '',
    channel: { id: isChannelId(channelId) ? channelId : null, title: channelTitle ?? '' },
    duration: Number.isFinite(durationSec) ? durationSec : 0,
    source_type: 'external',
    owner: 'external_provider',
    storage: null,
    hasCover: !!bestThumb(thumbnails),
    artworkUrl: bestThumb(thumbnails),
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
    fav: false, plays: 0, lastPlayed: 0,
  };
}

/** Errores tipados: el llamador decide mensaje y degradación. */
export class YtError extends Error {
  constructor(code, message, status = null) { super(message); this.code = code; this.status = status; }
}

/**
 * Cliente de Data API. Sin clave -> `available=false`: la UI ofrece solo pegar enlaces.
 * La clave nunca se guarda ni se loguea aquí (la persiste quien la inyecta, en el dispositivo).
 */
export function createDataApi({ getKey = () => null, getToken = () => null, fetchFn = (...a) => fetch(...a) } = {}) {
  async function call(path, params, signal) {
    const token = getToken();
    const key = getKey();
    if (!token && !key) throw new YtError('NO_AUTH', 'Conecta con Google (OAuth) o añade una clave de YouTube Data API');
    const qs = new URLSearchParams(token ? params : { ...params, key });
    const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
    let res;
    try { res = await fetchFn(`${API_BASE}/${path}?${qs}`, { signal, ...(headers ? { headers } : {}) }); }
    catch (e) { if (e?.name === 'AbortError') throw e; throw new YtError('NETWORK', 'Sin conexión con YouTube'); }
    if (res.status === 401) throw new YtError('UNAUTHORIZED', 'Sesión de Google expirada; vuelve a conectar', 401);
    if (res.status === 403) throw new YtError('QUOTA_OR_FORBIDDEN', 'Cuota agotada o permiso/clave restringida', 403);
    if (res.status === 400) throw new YtError('BAD_REQUEST', 'Petición o credencial inválida', 400);
    if (!res.ok) throw new YtError('HTTP', `YouTube respondió ${res.status}`, res.status);
    return res.json();
  }
  return {
    get available() { return !!(getToken() || getKey()); },

    /** search.list cuesta 100 unidades de cuota: el llamador debe usar debounce y cache. */
    async search(query, { maxResults = 15, pageToken } = {}, signal) {
      const q = typeof query === 'string' ? query.trim() : '';
      if (!q) return { items: [], nextPageToken: null };
      const data = await call('search', {
        part: 'snippet', type: 'video', videoCategoryId: '10', maxResults: String(maxResults),
        q, ...(pageToken ? { pageToken } : {}),
      }, signal);
      const items = (data.items ?? []).map((it) => toTrack({
        videoId: it.id?.videoId, title: it.snippet?.title, channelTitle: it.snippet?.channelTitle,
        channelId: it.snippet?.channelId, thumbnails: it.snippet?.thumbnails,
      })).filter(Boolean);
      return { items, nextPageToken: data.nextPageToken ?? null };
    },

    /** videos.list (1 unidad): completa duración y canal de ids dados. */
    async videos(ids, signal) {
      const list = [...new Set(ids)].filter(isVideoId).slice(0, 50);
      if (!list.length) return [];
      const data = await call('videos', { part: 'snippet,contentDetails', id: list.join(',') }, signal);
      return (data.items ?? []).map((it) => toTrack({
        videoId: it.id, title: it.snippet?.title, channelTitle: it.snippet?.channelTitle,
        channelId: it.snippet?.channelId, thumbnails: it.snippet?.thumbnails,
        durationSec: parseDuration(it.contentDetails?.duration),
      })).filter(Boolean);
    },

    /** Página interna de canal: datos del canal + uploads recientes (vía search por canal). */
    async channel(channelId, signal) {
      if (!isChannelId(channelId)) throw new YtError('BAD_ID', 'Id de canal inválido');
      const data = await call('channels', { part: 'snippet', id: channelId }, signal);
      const c = data.items?.[0];
      if (!c) throw new YtError('NOT_FOUND', 'Canal no encontrado', 404);
      return {
        id: channelId, title: c.snippet?.title ?? '', description: c.snippet?.description ?? '',
        thumbnail: bestThumb(c.snippet?.thumbnails),
        officialUrl: `https://www.youtube.com/channel/${channelId}`,
      };
    },
  };
}

/** Estados del IFrame API (YT.PlayerState) -> estados del contrato. */
export const PLAYER_STATE = Object.freeze({ '-1': 'unstarted', 0: 'ended', 1: 'playing', 2: 'paused', 3: 'buffering', 5: 'cued' });
export const mapPlayerState = (n) => PLAYER_STATE[n] ?? 'unknown';

/** Códigos de error del IFrame API -> error tipado (101/150: el dueño no permite embeber). */
export function mapPlayerError(code) {
  if (code === 101 || code === 150) return new YtError('EMBED_BLOCKED', 'El dueño del video no permite reproducirlo aquí; ábrelo en YouTube');
  if (code === 100) return new YtError('NOT_FOUND', 'Video no disponible');
  if (code === 2) return new YtError('BAD_ID', 'Id de video inválido');
  if (code === 5) return new YtError('HTML5', 'El player no pudo reproducir este contenido');
  return new YtError('PLAYER', `Error del player (${code})`);
}

/** Enlace para abrir el cliente oficial (fallback siempre disponible). */
export const officialUrl = (videoId) => (isVideoId(videoId) ? `https://www.youtube.com/watch?v=${videoId}` : null);

/**
 * Controlador del player oficial. `loadApi()` resuelve el objeto `YT` (inyectable).
 * El contenedor lo posee la UI y debe estar visible (>= 200x200 CSS px).
 */
export function createPlayer({ loadApi, container, onState = null, onError = null, onReady = null }) {
  let player = null;
  let destroyed = false;
  return {
    async load(videoId) {
      if (!isVideoId(videoId)) throw new YtError('BAD_ID', 'Id de video inválido');
      const YT = await loadApi();
      if (destroyed) return;
      if (player) { player.loadVideoById(videoId); return; }
      player = new YT.Player(container, {
        videoId,
        playerVars: { playsinline: 1, rel: 0 },
        events: {
          onReady: () => onReady?.(),
          onStateChange: (e) => onState?.(mapPlayerState(e.data)),
          onError: (e) => onError?.(mapPlayerError(e.data)),
        },
      });
    },
    play() { player?.playVideo(); },
    pause() { player?.pauseVideo(); },
    seek(sec) { if (Number.isFinite(sec) && sec >= 0) player?.seekTo(sec, true); },
    position() { return player?.getCurrentTime?.() ?? null; },
    destroy() { destroyed = true; try { player?.destroy?.(); } catch { /* ya liberado */ } player = null; },
  };
}
