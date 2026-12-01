// Bridge de proveedor multimedia — lado JS del contrato `music-provider.v1`.
//
// Aislado a propósito: no importa app.js ni db.js, no toca IndexedDB ni el DOM.
// Si el contenedor nativo (ISyWebKit) no está disponible, el módulo queda inerte
// y la PWA sigue funcionando igual. Ver docs/PROVIDER_CONTRACT.md.
//
// Transporte: el contrato es independiente de él. Aquí se define `post` inyectable
// para que los tests usen datos sintéticos sin WebKit.

export const SCHEMA = 'music-provider.v1';
export const PROVIDER = 'youtube_music';

/** Eventos del contrato. `search.results` es el único que ISyWebKit aún no emite. */
export const EVENT = Object.freeze({
  READY: 'provider.ready',
  ERROR: 'provider.error',
  SEARCH_RESULTS: 'search.results',
  TRACK_CHANGED: 'track.changed',
  METADATA_UPDATED: 'metadata.updated',
  PLAYBACK_CHANGED: 'playback.changed',
  CAPABILITIES_CHANGED: 'capabilities.changed',
});

/** Capacidades tal como las declara ISyWebKit V0 (ProviderCapabilities.v0). */
export const V0_CAPABILITIES = Object.freeze({
  search: true, metadata: true,
  play: false, pause: false, seek: false,
  next: false, previous: false,
  offline: false, audio_analysis: false,
});

const isNil = (v) => v === null || v === undefined;

/**
 * Normaliza una pista externa al shape del contrato.
 * Devuelve nulls explícitos, no undefined: el consumidor distingue "desconocido".
 */
export function normalizeTrack(raw = {}) {
  return {
    id: isNil(raw.id) ? null : String(raw.id),
    title: isNil(raw.title) ? null : String(raw.title),
    artist: isNil(raw.artist) ? null : String(raw.artist),
    album: isNil(raw.album) ? null : String(raw.album),
    artwork_url: isNil(raw.artwork_url) ? null : String(raw.artwork_url),
    canonical_url: isNil(raw.canonical_url) ? null : String(raw.canonical_url),
    duration_ms: Number.isFinite(raw.duration_ms) ? Math.round(raw.duration_ms) : null,
  };
}

/**
 * Convierte una pista del contrato al shape de ISyMusic, sin escribir en IndexedDB.
 * `duration_ms` (ms) -> `duration` (segundos, como el resto de ISyMusic).
 * El id externo lleva prefijo para no colisionar con claves locales.
 */
export function toLocalShape(track, { provider = PROVIDER } = {}) {
  if (!track || isNil(track.id)) return null;
  return {
    id: `${provider}:${track.id}`,
    title: track.title ?? '(sin título)',
    artist: track.artist ?? '',
    album: track.album ?? '',
    duration: isNil(track.duration_ms) ? 0 : Math.round(track.duration_ms / 1000),
    source_type: 'external',
    owner: 'external_provider',
    storage: null,          // no hay archivo local
    hasCover: !isNil(track.artwork_url),
    artworkUrl: track.artwork_url ?? null,
    canonicalUrl: track.canonical_url ?? null,
    fav: false, plays: 0, lastPlayed: 0,
  };
}

/** Snapshot por defecto: todo desconocido, nada inventado. */
export function emptySnapshot(overrides = {}) {
  return {
    schema: SCHEMA,
    provider: PROVIDER,
    source_type: 'external',
    track: normalizeTrack({}),
    playback: { owner: 'external_provider', state: 'unknown', position_ms: null },
    capabilities: { ...V0_CAPABILITIES },
    ...overrides,
  };
}

/**
 * Bridge. Sin `post` utilizable, `available` es false y todo es no-op:
 * así la PWA funciona igual cuando no hay contenedor nativo (§9).
 */
export function createBridge({ post = null, onChange = null } = {}) {
  const canPost = typeof post === 'function';
  let seq = 0;
  let lastSeq = -1;
  let dropped = 0;
  let snapshot = emptySnapshot();

  function emit(kind, detail = null) {
    const event = { seq: ++seq, timestampMS: Date.now(), kind, detail };
    if (onChange) { try { onChange(event, snapshot); } catch { /* el consumidor no rompe el bridge */ } }
    return event;
  }

  return {
    get available() { return canPost; },
    get snapshot() { return snapshot; },
    get lastSeq() { return lastSeq; },
    get dropped() { return dropped; },

    /** Aplica un evento que llega del nativo. Ignora duplicados y cuenta pérdidas. */
    receive(event) {
      if (!event || typeof event.kind !== 'string') return false;
      if (Number.isInteger(event.seq)) {
        if (event.seq <= lastSeq) return false;             // duplicado o viejo
        if (lastSeq >= 0 && event.seq > lastSeq + 1) dropped += event.seq - lastSeq - 1;
        lastSeq = event.seq;
      }
      switch (event.kind) {
        case EVENT.TRACK_CHANGED:
          snapshot = { ...snapshot, track: normalizeTrack(event.track ?? {}) };
          break;
        case EVENT.METADATA_UPDATED:
          snapshot = { ...snapshot, track: normalizeTrack({ ...snapshot.track, ...(event.track ?? {}) }) };
          break;
        case EVENT.PLAYBACK_CHANGED: {
          const p = event.playback ?? {};
          snapshot = {
            ...snapshot,
            playback: {
              owner: 'external_provider',
              state: p.state ?? snapshot.playback.state,
              position_ms: Number.isFinite(p.position_ms) ? Math.round(p.position_ms) : snapshot.playback.position_ms,
            },
          };
          break;
        }
        case EVENT.CAPABILITIES_CHANGED: {
          const raw = event.capabilities && typeof event.capabilities === 'object' ? event.capabilities : {};
          const nextCaps = { ...V0_CAPABILITIES };
          for (const k of Object.keys(V0_CAPABILITIES)) {
            if (Object.hasOwn(raw, k) && typeof raw[k] === 'boolean') nextCaps[k] = raw[k];
          }
          snapshot = { ...snapshot, capabilities: nextCaps };
          break;
        }
        case EVENT.READY:
        case EVENT.ERROR:
        case EVENT.SEARCH_RESULTS:
          break;
        default:
          return false;
      }
      emit(event.kind, event.detail ?? null);
      return true;
    },

    /** Pide búsqueda al proveedor. Sin bridge, devuelve false: el llamador decide. */
    requestSearch(query) {
      if (!canPost || typeof query !== 'string' || !query.trim()) return false;
      post({ schema: SCHEMA, op: 'search', query: query.trim(), seq: ++seq });
      return true;
    },

    /** Encapsula una pista externa para guardarla como referencia (no descarga audio). */
    asLibraryEntry(track) { return toLocalShape(track); },
  };
}
