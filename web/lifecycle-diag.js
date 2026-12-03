// Diagnóstico acotado y opt-in del ciclo de vida (Safari vs PWA iOS, Media Session y YouTube oficial).
// - Sin red, sin actividad artificial para mantener procesos vivos, sin DOM cross-origin.
// - Sin credenciales, cookies, tokens, historial ni URLs privadas: exportación estrictamente allowlisted.
// - Ver Compose: isymusic-ios-pwa-media-session-lifecycle-20261202.

export const LIFECYCLE_SCHEMA = 'isymusic.lifecycle.v1';
export const DEFAULT_MAX_ENTRIES = 200;
const ENABLED_STORAGE = 'isy.diag.lifecycle.enabled';

export const CAPABILITY_STATUS = Object.freeze({
  AVAILABLE: 'AVAILABLE',
  UNSUPPORTED: 'UNSUPPORTED',
  RESTRICTED: 'RESTRICTED',
  BLOCKED_BY_PROVIDER: 'BLOCKED_BY_PROVIDER',
  NOT_DEMONSTRATED: 'NOT_DEMONSTRATED',
});

/** Contrato explícito de capacidades: no promete background ni controles del sistema si el proveedor lo restringe. */
export const LIFECYCLE_CAPABILITIES = Object.freeze({
  local_background_audio: CAPABILITY_STATUS.AVAILABLE,
  local_media_session: CAPABILITY_STATUS.AVAILABLE,
  youtube_visible_foreground: CAPABILITY_STATUS.AVAILABLE,
  youtube_foreground_reconcile: CAPABILITY_STATUS.AVAILABLE,
  youtube_background_audio: CAPABILITY_STATUS.BLOCKED_BY_PROVIDER,
  youtube_system_background_controls: CAPABILITY_STATUS.BLOCKED_BY_PROVIDER,
  ios_pwa_physical_abc_matrix: CAPABILITY_STATUS.NOT_DEMONSTRATED,
});

const ALLOWED_FIELDS = new Set([
  'seq', 'kind', 'event', 'source', 'visibility', 'persisted',
  'monoMs', 'wallIso', 'docId', 'sessionId', 'instanceId', 'gen',
  'playerState', 'ready', 'attached', 'positionSec', 'mediaSessionState',
  'command', 'ackMs', 'timeout', 'fallbackReason', 'errorCode', 'online',
]);

function shortId(prefix) {
  const r = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${r}`;
}

export function detectDisplayMode(win = typeof window !== 'undefined' ? window : null, nav = typeof navigator !== 'undefined' ? navigator : null) {
  try {
    if (nav && nav.standalone === true) return 'standalone-ios';
    if (win && typeof win.matchMedia === 'function') {
      if (win.matchMedia('(display-mode: standalone)').matches) return 'standalone';
      if (win.matchMedia('(display-mode: fullscreen)').matches) return 'fullscreen';
      if (win.matchMedia('(display-mode: minimal-ui)').matches) return 'minimal-ui';
      if (win.matchMedia('(display-mode: browser)').matches) return 'browser';
    }
  } catch {}
  return 'unknown';
}

function sanitizeValue(k, v) {
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 1000) / 1000 : undefined;
  if (typeof v === 'string') {
    // Nunca exportar URLs, tokens Bearer, claves ni cadenas largas arbitrarias.
    if (/https?:\/\/|bearer\s|aiza[a-z0-9_-]{10,}|cookie|token=/i.test(v)) return '[REDACTED]';
    return v.slice(0, 80);
  }
  return undefined;
}

export function sanitizeEntry(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    if (!ALLOWED_FIELDS.has(k)) continue;
    const clean = sanitizeValue(k, v);
    if (clean !== undefined) out[k] = clean;
  }
  return out;
}

export function createLifecycleDiag({
  buildSha = 'dev',
  maxEntries = DEFAULT_MAX_ENTRIES,
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
  win = typeof window !== 'undefined' ? window : null,
  doc = typeof document !== 'undefined' ? document : null,
  nav = typeof navigator !== 'undefined' ? navigator : null,
  nowWall = () => Date.now(),
  nowMono = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now()),
  initialEnabled = null,
} = {}) {
  const docId = shortId('doc');
  let sessionId = shortId('ses');
  let seq = 0;
  let enabled = false;
  if (typeof initialEnabled === 'boolean') {
    enabled = initialEnabled;
  } else {
    try { enabled = storage?.getItem?.(ENABLED_STORAGE) === '1'; } catch {}
  }

  const entries = [];
  const bootWallIso = new Date(nowWall()).toISOString();
  const bootMonoMs = Math.round(nowMono() * 1000) / 1000;

  function record(kind, data = {}) {
    if (!enabled) return null;
    const entry = sanitizeEntry({
      seq: ++seq,
      kind,
      monoMs: nowMono(),
      wallIso: new Date(nowWall()).toISOString(),
      docId,
      sessionId,
      visibility: doc?.visibilityState,
      mediaSessionState: nav?.mediaSession?.playbackState,
      online: typeof nav?.onLine === 'boolean' ? nav.onLine : undefined,
      ...data,
    });
    entries.push(entry);
    if (entries.length > maxEntries) entries.splice(0, entries.length - maxEntries);
    return entry;
  }

  function setEnabled(next) {
    enabled = !!next;
    try {
      if (enabled) storage?.setItem?.(ENABLED_STORAGE, '1');
      else storage?.removeItem?.(ENABLED_STORAGE);
    } catch {}
    if (enabled) record('diag', { event: 'enabled' });
    return enabled;
  }

  function clear() {
    entries.length = 0;
    seq = 0;
  }

  function rotateSession() {
    sessionId = shortId('ses');
    return sessionId;
  }

  function exportSanitized() {
    return {
      schema: LIFECYCLE_SCHEMA,
      exportedAt: new Date(nowWall()).toISOString(),
      buildSha: sanitizeValue('buildSha', String(buildSha || 'dev')) || 'dev',
      displayMode: detectDisplayMode(win, nav),
      docId,
      sessionId,
      bootWallIso,
      bootMonoMs,
      enabled,
      maxEntries,
      capabilities: { ...LIFECYCLE_CAPABILITIES },
      count: entries.length,
      entries: entries.map((e) => ({ ...e })),
    };
  }

  const listeners = [];
  function attach() {
    if (listeners.length) return;
    const on = (target, ev, fn) => {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(ev, fn);
      listeners.push([target, ev, fn]);
    };
    on(doc, 'visibilitychange', () => record('lifecycle', { event: 'visibilitychange', visibility: doc?.visibilityState }));
    on(win, 'pagehide', (e) => record('lifecycle', { event: 'pagehide', persisted: !!e?.persisted }));
    on(win, 'pageshow', (e) => record('lifecycle', { event: 'pageshow', persisted: !!e?.persisted }));
    on(win, 'focus', () => record('lifecycle', { event: 'focus' }));
    on(win, 'blur', () => record('lifecycle', { event: 'blur' }));
    on(win, 'online', () => record('lifecycle', { event: 'online', online: true }));
    on(win, 'offline', () => record('lifecycle', { event: 'offline', online: false }));
    if (enabled) record('lifecycle', { event: 'boot' });
  }

  function detach() {
    while (listeners.length) {
      const [t, ev, fn] = listeners.pop();
      try { t.removeEventListener(ev, fn); } catch {}
    }
  }

  return {
    get enabled() { return enabled; },
    get docId() { return docId; },
    get sessionId() { return sessionId; },
    get count() { return entries.length; },
    setEnabled,
    record,
    clear,
    rotateSession,
    attach,
    detach,
    exportSanitized,
    capabilities: LIFECYCLE_CAPABILITIES,
  };
}
