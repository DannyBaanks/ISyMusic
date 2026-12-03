// Catálogo versionado de pantallas (M3 · Compose rev.2 · YT-13).
// - Mapea exclusivamente objetos oficiales de YouTube Data API v3 y eventos del IFrame Player API.
// - Sin scraping DOM de youtube.com, sin cookies/sesión ni datos privados en índices.
// - Determinista en runtime con detección explícita de schema drift y fallback seguro.
import { isVideoId, isChannelId, parseDuration, mapPlayerState, officialUrl } from './youtube-official.js';

export const CATALOG_SCHEMA_VERSION = '1.0.0';

/** Metadatos versionados de las 5 pantallas requeridas por Compose rev.2 §M3. */
export const SCREEN_CATALOG = Object.freeze({
  home: Object.freeze({
    schema_version: CATALOG_SCHEMA_VERSION,
    screen_id: 'home',
    source: 'youtube_data_api_v3',
    allowed_fields: Object.freeze(['sections', 'items', 'nextPageToken']),
    capabilities: Object.freeze({ browse_official: true, background_audio: false, adblock: false }),
    provenance: 'YouTube Data API v3 (videos.list / playlists.list)',
    tested_revision: '2026-12-02',
    validation_status: 'synthetic_fixture',
    blocked_capabilities: Object.freeze({ background_audio: 'BLOCKED_BY_PROVIDER', adblock: 'BLOCKED_BY_PROVIDER' }),
  }),
  search: Object.freeze({
    schema_version: CATALOG_SCHEMA_VERSION,
    screen_id: 'search',
    source: 'youtube_data_api_v3',
    allowed_fields: Object.freeze(['query', 'items', 'nextPageToken']),
    capabilities: Object.freeze({ search_official: true, paste_url_without_key: true }),
    provenance: 'YouTube Data API v3 (search.list + videos.list)',
    tested_revision: '2026-12-02',
    validation_status: 'synthetic_fixture',
    blocked_capabilities: Object.freeze({ dom_scraping: 'BLOCKED_BY_PROVIDER' }),
  }),
  player: Object.freeze({
    schema_version: CATALOG_SCHEMA_VERSION,
    screen_id: 'player',
    source: 'youtube_iframe_api',
    allowed_fields: Object.freeze(['videoId', 'title', 'channelId', 'channelTitle', 'state', 'positionSec', 'durationSec', 'officialUrl', 'visible']),
    capabilities: Object.freeze({ visible_iframe_player: true, hidden_player: false, background_audio: false, adblock: false }),
    provenance: 'YouTube IFrame Player API (onStateChange / getCurrentTime / getVideoData)',
    tested_revision: '2026-12-02',
    validation_status: 'synthetic_fixture',
    blocked_capabilities: Object.freeze({ hidden_player: 'BLOCKED_BY_PROVIDER', background_audio: 'BLOCKED_BY_PROVIDER', adblock: 'BLOCKED_BY_PROVIDER' }),
  }),
  channel: Object.freeze({
    schema_version: CATALOG_SCHEMA_VERSION,
    screen_id: 'channel',
    source: 'youtube_data_api_v3',
    allowed_fields: Object.freeze(['channelId', 'title', 'description', 'thumbnail', 'officialUrl', 'items']),
    capabilities: Object.freeze({ channel_page_official: true }),
    provenance: 'YouTube Data API v3 (channels.list)',
    tested_revision: '2026-12-02',
    validation_status: 'synthetic_fixture',
    blocked_capabilities: Object.freeze({ dom_scraping: 'BLOCKED_BY_PROVIDER' }),
  }),
  playlist: Object.freeze({
    schema_version: CATALOG_SCHEMA_VERSION,
    screen_id: 'playlist',
    source: 'youtube_data_api_v3',
    allowed_fields: Object.freeze(['playlistId', 'title', 'channelId', 'channelTitle', 'thumbnail', 'officialUrl', 'items', 'nextPageToken']),
    capabilities: Object.freeze({ playlist_read_official: true }),
    provenance: 'YouTube Data API v3 (playlists.list + playlistItems.list)',
    tested_revision: '2026-12-02',
    validation_status: 'synthetic_fixture',
    blocked_capabilities: Object.freeze({ dom_scraping: 'BLOCKED_BY_PROVIDER' }),
  }),
});

const bestThumb = (th = {}) => (th?.maxres || th?.standard || th?.high || th?.medium || th?.default || {}).url ?? null;
const cleanText = (v, fallback = '') => (typeof v === 'string' && v.trim() ? v.trim() : fallback);

function mapOfficialItem(raw) {
  const videoId = raw?.id?.videoId || raw?.snippet?.resourceId?.videoId || raw?.id;
  if (!isVideoId(videoId)) return null;
  const sn = raw?.snippet || {};
  return {
    videoId,
    title: cleanText(sn.title, '(sin título)'),
    channelId: isChannelId(sn.channelId) ? sn.channelId : null,
    channelTitle: cleanText(sn.channelTitle, ''),
    thumbnail: bestThumb(sn.thumbnails),
    durationSec: parseDuration(raw?.contentDetails?.duration) ?? null,
    officialUrl: officialUrl(videoId),
  };
}

/**
 * Mapea y valida de forma determinista una carga oficial a una de las 5 pantallas.
 * Devuelve `{ schema_version, screen_id, data, drift: { missing, unknown, degraded } }`.
 * Nunca incluye campos no permitidos (cookies, tokens, DOM).
 */
export function mapScreen(screenId, raw = {}) {
  const spec = SCREEN_CATALOG[screenId];
  if (!spec) throw new Error(`Pantalla desconocida en catálogo: ${screenId}`);
  const obj = raw && typeof raw === 'object' ? raw : {};
  const missing = [];
  const unknown = Object.keys(obj).filter((k) => !['items', 'nextPageToken', 'query', 'sections', 'videoId', 'title', 'channelId', 'channelTitle', 'state', 'playerState', 'positionSec', 'durationSec', 'description', 'thumbnails', 'id', 'snippet', 'playlistId'].includes(k));

  let data;
  if (screenId === 'home') {
    const rawItems = Array.isArray(obj.items) ? obj.items : [];
    if (!Array.isArray(obj.items)) missing.push('items');
    data = {
      sections: Array.isArray(obj.sections) ? obj.sections.map((s) => cleanText(s)).filter(Boolean) : ['Destacados'],
      items: rawItems.map(mapOfficialItem).filter(Boolean),
      nextPageToken: typeof obj.nextPageToken === 'string' ? obj.nextPageToken : null,
    };
  } else if (screenId === 'search') {
    if (typeof obj.query !== 'string') missing.push('query');
    const rawItems = Array.isArray(obj.items) ? obj.items : [];
    if (!Array.isArray(obj.items)) missing.push('items');
    data = {
      query: cleanText(obj.query),
      items: rawItems.map(mapOfficialItem).filter(Boolean),
      nextPageToken: typeof obj.nextPageToken === 'string' ? obj.nextPageToken : null,
    };
  } else if (screenId === 'player') {
    const vid = isVideoId(obj.videoId) ? obj.videoId : null;
    if (!vid) missing.push('videoId');
    const state = typeof obj.playerState === 'number' ? mapPlayerState(obj.playerState) : (typeof obj.state === 'string' ? obj.state : 'unknown');
    data = {
      videoId: vid,
      title: cleanText(obj.title, '(sin título)'),
      channelId: isChannelId(obj.channelId) ? obj.channelId : null,
      channelTitle: cleanText(obj.channelTitle, ''),
      state,
      positionSec: Number.isFinite(obj.positionSec) && obj.positionSec >= 0 ? obj.positionSec : null,
      durationSec: Number.isFinite(obj.durationSec) && obj.durationSec >= 0 ? obj.durationSec : null,
      officialUrl: vid ? officialUrl(vid) : null,
      visible: true, // invariante Compose rev.2: nunca player oculto
    };
  } else if (screenId === 'channel') {
    const cid = isChannelId(obj.id || obj.channelId) ? (obj.id || obj.channelId) : null;
    if (!cid) missing.push('channelId');
    const sn = obj.snippet || obj;
    if (!cleanText(sn.title)) missing.push('title');
    data = {
      channelId: cid,
      title: cleanText(sn.title, 'Canal de YouTube'),
      description: cleanText(sn.description),
      thumbnail: bestThumb(sn.thumbnails),
      officialUrl: cid ? `https://www.youtube.com/channel/${cid}` : null,
      items: Array.isArray(obj.items) ? obj.items.map(mapOfficialItem).filter(Boolean) : [],
    };
  } else if (screenId === 'playlist') {
    const pid = typeof (obj.id || obj.playlistId) === 'string' && /^[A-Za-z0-9_-]{10,}$/.test(obj.id || obj.playlistId) ? (obj.id || obj.playlistId) : null;
    if (!pid) missing.push('playlistId');
    const sn = obj.snippet || obj;
    data = {
      playlistId: pid,
      title: cleanText(sn.title, 'Playlist de YouTube'),
      channelId: isChannelId(sn.channelId) ? sn.channelId : null,
      channelTitle: cleanText(sn.channelTitle),
      thumbnail: bestThumb(sn.thumbnails),
      officialUrl: pid ? `https://www.youtube.com/playlist?list=${pid}` : null,
      items: Array.isArray(obj.items) ? obj.items.map(mapOfficialItem).filter(Boolean) : [],
      nextPageToken: typeof obj.nextPageToken === 'string' ? obj.nextPageToken : null,
    };
  }

  return {
    schema_version: spec.schema_version,
    screen_id: spec.screen_id,
    source: spec.source,
    validation_status: spec.validation_status,
    data,
    drift: {
      missing,
      unknown,
      degraded: missing.length > 0 || unknown.length > 0,
    },
  };
}
