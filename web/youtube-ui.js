// UI de YouTubeOfficialProvider (M1 · Compose rev.2).
// - Solo interfaces oficiales: YouTube Data API v3 (clave opcional) + IFrame Player API visible.
// - Sin bloqueo de anuncios, sin player oculto, sin segundo plano de YouTube, sin scraping DOM.
// - Modo portada = ficha previa/posterior fuera de reproducción; al reproducir, el player oficial
//   ocupa un contenedor visible (>= 200×200 CSS px) con controles y anuncios intactos.
import {
  IFRAME_API_SRC, parseVideoId, toTrack, createDataApi, createPlayer, officialUrl, isChannelId,
} from './youtube-official.js';

/** Loguito de YouTube para marcar en la biblioteca lo que solo suena en línea. */
export const YT_LOGO = '<svg class="yt-logo" viewBox="0 0 28 20" aria-hidden="true"><rect width="28" height="20" rx="5" fill="#f03"/><path d="M11 5.5v9l8-4.5z" fill="#fff"/></svg>';

const KEY_STORAGE = 'isy.yt.key';
const OAUTH_CLIENT_STORAGE = 'isy.yt.oauthClientId';
// Clave pública de YouTube Data API v3 restringida por HTTP referrer (https://dannybaanks.github.io/*).
// Permite buscar sin cuenta ni configuración; cualquier usuario puede sobreescribirla en Ajustes.
export const DEFAULT_YT_PUBLIC_KEY = 'AIzaSyBgowC6vTmi3XzQBGfaouFvz1xaHOhVqSM';
export const DEFAULT_YT_KEY_ORIGIN = 'https://dannybaanks.github.io';
export const YT_ACCOUNT_URL = 'https://accounts.google.com/ServiceLogin?service=youtube&continue=https://m.youtube.com/';
const SEARCH_CACHE_MAX = 50;
const GIS_SRC = 'https://accounts.google.com/gsi/client';
const YT_READONLY_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDur = (s) => (!s || !Number.isFinite(s) ? '' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);

let gisPromise = null;
function loadGis() {
  if (typeof window !== 'undefined' && window.google?.accounts?.oauth2) return Promise.resolve(window.google.accounts.oauth2);
  if (gisPromise) return gisPromise;
  gisPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = GIS_SRC;
    s.async = true;
    s.onload = () => (window.google?.accounts?.oauth2 ? resolve(window.google.accounts.oauth2) : reject(new Error('Google Identity Services no cargó')));
    s.onerror = () => { gisPromise = null; reject(new Error('No se pudo cargar Google Identity Services')); };
    document.head.appendChild(s);
  });
  return gisPromise;
}

export function getYtOAuthClientId() {
  try { return (localStorage.getItem(OAUTH_CLIENT_STORAGE) || '').trim() || null; } catch { return null; }
}
export function setYtOAuthClientId(id) {
  const v = String(id || '').trim();
  try { v ? localStorage.setItem(OAUTH_CLIENT_STORAGE, v) : localStorage.removeItem(OAUTH_CLIENT_STORAGE); } catch {}
}

let apiPromise = null;
/** Carga el script oficial de YouTube IFrame API una sola vez. Inyectable en tests vía window.__YT_LOAD_API. */
export function loadIframeApi() {
  if (typeof window !== 'undefined' && typeof window.__YT_LOAD_API === 'function') return window.__YT_LOAD_API();
  if (typeof window !== 'undefined' && window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); resolve(window.YT); };
    const s = document.createElement('script');
    s.src = IFRAME_API_SRC;
    s.async = true;
    s.onerror = () => { apiPromise = null; reject(new Error('No se pudo cargar YouTube IFrame API')); };
    document.head.appendChild(s);
  });
  return apiPromise;
}

export function isDefaultKeyOrigin() {
  try {
    return typeof location !== 'undefined' && location.origin === DEFAULT_YT_KEY_ORIGIN;
  } catch { return false; }
}
export function getPersonalYtKey() {
  try { return (localStorage.getItem(KEY_STORAGE) || '').trim() || null; } catch { return null; }
}
export function getYtKey(fallbackKey = isDefaultKeyOrigin() ? DEFAULT_YT_PUBLIC_KEY : '') {
  return getPersonalYtKey() || (String(fallbackKey || '').trim() || null);
}
export function setYtKey(k) {
  const v = String(k || '').trim();
  try { v ? localStorage.setItem(KEY_STORAGE, v) : localStorage.removeItem(KEY_STORAGE); } catch {}
}

export function createYoutubeUI({ onBeforePlay = () => {}, onRender = () => {}, onToast = () => {}, fetchFn, defaultKey, diag = null, loadApiFn = loadIframeApi, library = null } = {}) {
  const effectiveDefaultKey = defaultKey !== undefined
    ? String(defaultKey || '').trim()
    : (isDefaultKeyOrigin() ? DEFAULT_YT_PUBLIC_KEY : '');
  let oauthToken = null;
  let oauthExpMs = 0;
  const searchCache = new Map();
  const getOAuthToken = () => (oauthToken && Date.now() < oauthExpMs ? oauthToken : null);
  const api = createDataApi({ getKey: () => getYtKey(effectiveDefaultKey), getToken: getOAuthToken, fetchFn });

  async function connectOAuth() {
    const clientId = getYtOAuthClientId();
    if (!clientId) { onToast('Primero configura el Client ID web de Google en Ajustes'); return; }
    try {
      const oauth2 = await loadGis();
      const res = await new Promise((resolve, reject) => {
        const client = oauth2.initTokenClient({
          client_id: clientId,
          scope: YT_READONLY_SCOPE,
          callback: (resp) => (resp?.error ? reject(new Error(resp.error_description || resp.error)) : resolve(resp)),
          error_callback: (err) => reject(new Error(err?.message || 'Cancelado o bloqueado por el navegador')),
        });
        client.requestAccessToken({ prompt: 'consent' });
      });
      oauthToken = res.access_token || null;
      oauthExpMs = Date.now() + Math.max(60, Number(res.expires_in || 3600) - 60) * 1000;
      onToast(oauthToken ? 'YouTube conectado vía OAuth (solo lectura)' : 'No se recibió token');
      onRender();
    } catch (e) {
      oauthToken = null; oauthExpMs = 0;
      onToast(`OAuth Google: ${e?.message || 'error'}`);
      onRender();
    }
  }

  function disconnectOAuth() {
    const tok = oauthToken;
    oauthToken = null; oauthExpMs = 0;
    try { if (tok && window.google?.accounts?.oauth2?.revoke) window.google.accounts.oauth2.revoke(tok, () => {}); } catch {}
    onToast('Sesión OAuth de YouTube cerrada');
    onRender();
  }
  const state = {
    mode: 'local',          // 'local' | 'youtube' dentro de Buscar
    query: '',
    loading: false,
    error: null,            // { code, message }
    items: [],
    selected: null,         // pista seleccionada (ficha o en reproducción)
    playing: false,         // true solo cuando el player oficial visible está montado
    playerState: 'idle',    // idle | loading | playing | paused | buffering | ended | cued | suspended | needs_reload | error
    playerError: null,
    lastPositionSec: 0,
    reconcileReason: null,
    channel: null,          // { id, title, description, thumbnail, officialUrl, loading, error, items }
  };
  // library: { has(videoId), save(track), remove(videoId) }; las guardadas viven en la biblioteca de siempre.
  const isSaved = (videoId) => !!library?.has(videoId);
  let player = null;
  let searchCtrl = null;
  let channelCtrl = null;
  let cmdTimer = null;
  let lifecycleListeners = [];

  function clearCmdTimer() {
    if (cmdTimer) { clearTimeout(cmdTimer); cmdTimer = null; }
  }

  function destroyPlayer() {
    clearCmdTimer();
    if (player) {
      diag?.record('yt_player', { event: 'destroy', source: 'youtube_official', instanceId: player.instanceId, gen: player.gen, positionSec: player.position() ?? state.lastPositionSec });
      player.destroy();
      player = null;
    }
    state.playing = false;
    state.playerState = 'idle';
    state.playerError = null;
    state.reconcileReason = null;
  }

  function pause() {
    if (player && state.playing) {
      const res = player.pause();
      if (state.playerState === 'playing' || state.playerState === 'buffering') state.playerState = 'paused';
      diag?.record('yt_cmd', { command: 'pause', source: 'youtube_official', instanceId: player.instanceId, gen: player.gen, fallbackReason: res?.ok ? undefined : res?.reason });
      paintStatus();
    }
  }

  async function runSearch(raw) {
    const q = String(raw ?? state.query).trim();
    state.query = q;
    state.error = null;
    state.channel = null;
    if (!q) { state.items = []; state.loading = false; onRender(); return; }

    // Permite pegar un enlace o ID de YouTube sin necesitar API key.
    const directId = parseVideoId(q);
    if (directId) {
      let track = toTrack({ videoId: directId, title: `Video de YouTube (${directId})`, channelTitle: 'YouTube' });
      if (api.available && navigator.onLine !== false) {
        state.loading = true; onRender();
        try {
          const [meta] = await api.videos([directId]);
          if (meta) track = meta;
        } catch { /* degradación limpia: queda el id directo */ }
        state.loading = false;
      }
      state.items = [track];
      state.selected = track;
      destroyPlayer();
      onRender();
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      state.error = { code: 'OFFLINE', message: 'Sin conexión. Tu biblioteca local sigue disponible.' };
      onRender(); return;
    }
    if (!api.available) {
      state.error = { code: 'NO_KEY', message: 'Configura tu clave de YouTube Data API en Ajustes para buscar por texto, o pega un enlace de YouTube.' };
      onRender(); return;
    }

    const cacheKey = q.toLowerCase();
    if (searchCache.has(cacheKey)) {
      state.items = searchCache.get(cacheKey);
      state.loading = false;
      onRender();
      return;
    }

    searchCtrl?.abort();
    searchCtrl = new AbortController();
    state.loading = true;
    onRender();
    try {
      const r = await api.search(q, { maxResults: 15 }, searchCtrl.signal);
      let items = r.items;
      if (items.length) {
        try {
          const full = await api.videos(items.map((x) => x.videoId), searchCtrl.signal);
          const byId = new Map(full.map((x) => [x.videoId, x]));
          items = items.map((x) => byId.get(x.videoId) || x);
        } catch { /* snippets siguen siendo útiles */ }
      }
      if (searchCache.size >= SEARCH_CACHE_MAX) {
        const oldest = searchCache.keys().next().value;
        if (oldest !== undefined) searchCache.delete(oldest);
      }
      searchCache.set(cacheKey, items);
      state.items = items;
      state.loading = false;
      onRender();
    } catch (e) {
      if (e?.name === 'AbortError') return;
      state.loading = false;
      state.error = { code: e.code || 'ERROR', message: e.message || 'No se pudo buscar en YouTube' };
      onRender();
    }
  }

  function selectTrack(videoId) {
    const found = state.items.find((t) => t.videoId === videoId)
      || state.channel?.items?.find((t) => t.videoId === videoId)
      || (state.selected?.videoId === videoId ? state.selected : null);
    if (!found) return;
    if (state.selected?.videoId !== found.videoId) destroyPlayer();
    state.selected = found;
    state.channel = null;
    onRender();
  }

  async function startPlayback(mountEl, { resumeAt = 0 } = {}) {
    if (!state.selected) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      state.playerError = { code: 'OFFLINE', message: 'YouTube necesita internet. Lo guardado en la app sí suena.' };
      diag?.record('yt_cmd', { command: 'play', source: 'youtube_official', errorCode: 'OFFLINE', fallbackReason: 'offline' });
      onRender(); return;
    }
    clearCmdTimer();
    onBeforePlay(); // pausa audio local antes de arrancar YouTube (sin doble audio)
    state.playing = true;
    state.playerState = 'loading';
    state.playerError = null;
    state.reconcileReason = null;
    onRender();

    const host = mountEl || (typeof document !== 'undefined' ? document.getElementById('yt-player-host') : null);
    if (!host) return;
    if (player) { player.destroy(); player = null; }
    const seekSec = Number.isFinite(resumeAt) && resumeAt > 1 ? resumeAt : 0;
    const p = createPlayer({
      loadApi: loadApiFn,
      container: host,
      onReady: ({ instanceId, gen } = {}) => {
        if (player !== p) return;
        state.playerState = 'cued';
        diag?.record('yt_player', { event: 'ready', source: 'youtube_official', instanceId, gen, ready: true, attached: p.isAttached() });
        onBeforePlay();
        if (seekSec > 0) p.seek(seekSec);
        p.play();
        paintStatus();
      },
      onState: (st, { instanceId, gen } = {}) => {
        if (player !== p) return;
        clearCmdTimer();
        state.playerState = st;
        const pos = p.position();
        if (Number.isFinite(pos) && pos >= 0) state.lastPositionSec = pos;
        if (st === 'playing') { state.reconcileReason = null; onBeforePlay(); }
        diag?.record('yt_player', { event: 'state', source: 'youtube_official', instanceId, gen, playerState: st, ready: p.ready, attached: p.isAttached(), positionSec: state.lastPositionSec });
        paintStatus();
      },
      onError: (err, { instanceId, gen } = {}) => {
        if (player !== p) return;
        clearCmdTimer();
        state.playerError = { code: err.code, message: err.message };
        state.playerState = 'error';
        diag?.record('yt_player', { event: 'error', source: 'youtube_official', instanceId, gen, errorCode: err.code });
        onRender();
      },
    });
    player = p;
    try {
      const res = await p.load(state.selected.videoId);
      diag?.record('yt_cmd', { command: 'load', source: 'youtube_official', instanceId: p.instanceId, gen: p.gen, fallbackReason: res?.ok ? undefined : res?.reason });
      if (res && !res.ok && res.reason !== 'stale' && player === p) {
        state.playerState = 'needs_reload';
        state.reconcileReason = res.reason;
        paintStatus();
      }
    } catch (e) {
      state.playerError = { code: e.code || 'LOAD', message: e.message || 'No se pudo iniciar el reproductor oficial' };
      state.playerState = 'error';
      diag?.record('yt_player', { event: 'load_error', source: 'youtube_official', instanceId: p.instanceId, gen: p.gen, errorCode: e.code || 'LOAD' });
      onRender();
    }
  }

  /** Registra paso a background sin inventar keep-alive ni mantener 'playing' sin confirmación. */
  function onBackground(trigger = 'visibilitychange') {
    if (!state.playing || !player) return;
    clearCmdTimer();
    const pos = player.position();
    if (Number.isFinite(pos) && pos >= 0) state.lastPositionSec = pos;
    if (state.playerState === 'playing' || state.playerState === 'buffering') {
      state.playerState = 'suspended';
      state.reconcileReason = 'background_suspended';
    }
    diag?.record('yt_lifecycle', {
      event: trigger,
      source: 'youtube_official',
      instanceId: player.instanceId,
      gen: player.gen,
      playerState: state.playerState,
      ready: player.ready,
      attached: player.isAttached(),
      positionSec: state.lastPositionSec,
    });
    paintStatus();
  }

  /**
   * Reconciliación autorizada al regresar a foreground:
   * - Inspecciona estado real del player (sin acceder a DOM cross-origin).
   * - Nunca hace auto-play sorpresivo ni bucles de reintento.
   * - Corrige estado stale para ofrecer acción explícita del usuario o apertura oficial.
   */
  function reconcileForeground(trigger = 'visibilitychange') {
    if (!state.playing) return { status: 'inactive' };
    if (!player || player.destroyed || !player.isAttached()) {
      state.playerState = 'needs_reload';
      state.reconcileReason = !player ? 'no_instance' : (player.destroyed ? 'destroyed' : 'iframe_detached');
      diag?.record('yt_reconcile', {
        event: trigger,
        source: 'youtube_official',
        instanceId: player?.instanceId,
        gen: player?.gen,
        playerState: state.playerState,
        ready: false,
        attached: false,
        positionSec: state.lastPositionSec,
        fallbackReason: state.reconcileReason,
      });
      paintStatus();
      return { status: 'needs_reload', reason: state.reconcileReason };
    }
    const realState = player.playerState();
    const pos = player.position();
    if (Number.isFinite(pos) && pos >= 0) state.lastPositionSec = pos;
    if (realState === 'unready' || realState === 'destroyed') {
      state.playerState = 'needs_reload';
      state.reconcileReason = 'iframe_unready';
    } else {
      state.playerState = realState;
      state.reconcileReason = realState === 'playing' ? null : 'paused_after_background';
    }
    diag?.record('yt_reconcile', {
      event: trigger,
      source: 'youtube_official',
      instanceId: player.instanceId,
      gen: player.gen,
      playerState: state.playerState,
      ready: player.ready,
      attached: player.isAttached(),
      positionSec: state.lastPositionSec,
      fallbackReason: state.reconcileReason || undefined,
    });
    paintStatus();
    return { status: state.playerState, reason: state.reconcileReason, positionSec: state.lastPositionSec };
  }

  /** Comando explícito iniciado por el usuario para reanudar o recargar el player visible. */
  async function resumePlayback({ timeoutMs = 2500 } = {}) {
    if (!state.selected) return { ok: false, reason: 'no_selection' };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      state.playerError = { code: 'OFFLINE', message: 'Sin conexión para reproducir YouTube.' };
      diag?.record('yt_cmd', { command: 'resume', source: 'youtube_official', errorCode: 'OFFLINE', fallbackReason: 'offline' });
      onRender();
      return { ok: false, reason: 'offline' };
    }
    if (!player || player.destroyed || !player.isAttached() || !player.ready) {
      diag?.record('yt_cmd', { command: 'reload', source: 'youtube_official', instanceId: player?.instanceId, gen: player?.gen, positionSec: state.lastPositionSec, fallbackReason: 'explicit_reload' });
      await startPlayback(null, { resumeAt: state.lastPositionSec });
      return { ok: true, reason: 'reloaded' };
    }
    onBeforePlay();
    const p = player;
    const res = p.play();
    diag?.record('yt_cmd', { command: 'resume', source: 'youtube_official', instanceId: p.instanceId, gen: p.gen, positionSec: state.lastPositionSec, fallbackReason: res.ok ? undefined : res.reason });
    if (!res.ok) {
      state.playerState = 'needs_reload';
      state.reconcileReason = res.reason;
      paintStatus();
      return res;
    }
    clearCmdTimer();
    if (timeoutMs > 0) {
      cmdTimer = setTimeout(() => {
        cmdTimer = null;
        if (player !== p || !state.playing) return;
        const st = p.playerState();
        if (st !== 'playing' && st !== 'buffering') {
          state.playerState = 'needs_reload';
          state.reconcileReason = 'resume_timeout';
          diag?.record('yt_cmd', { command: 'resume', source: 'youtube_official', instanceId: p.instanceId, gen: p.gen, timeout: true, playerState: st, fallbackReason: 'resume_timeout' });
          paintStatus();
        }
      }, timeoutMs);
    }
    return { ok: true, reason: 'sent' };
  }

  function attachLifecycle(win = typeof window !== 'undefined' ? window : null, doc = typeof document !== 'undefined' ? document : null) {
    if (lifecycleListeners.length) return;
    const on = (t, ev, fn) => {
      if (!t || typeof t.addEventListener !== 'function') return;
      t.addEventListener(ev, fn);
      lifecycleListeners.push([t, ev, fn]);
    };
    on(doc, 'visibilitychange', () => {
      if (doc?.hidden) onBackground('visibilitychange');
      else reconcileForeground('visibilitychange');
    });
    on(win, 'pagehide', () => onBackground('pagehide'));
    on(win, 'pageshow', () => reconcileForeground('pageshow'));
    on(win, 'focus', () => reconcileForeground('focus'));
  }

  function detachLifecycle() {
    clearCmdTimer();
    while (lifecycleListeners.length) {
      const [t, ev, fn] = lifecycleListeners.pop();
      try { t.removeEventListener(ev, fn); } catch {}
    }
  }

  function paintStatus() {
    if (typeof document === 'undefined') return;
    const el = document.querySelector('[data-yt-status]');
    if (el) {
      const labels = {
        idle: 'Listo', loading: 'Cargando reproductor oficial…', playing: 'Reproduciendo en YouTube',
        paused: 'En pausa', buffering: 'Cargando…', ended: 'Finalizado', cued: 'Listo',
        suspended: 'En pausa (en segundo plano)', needs_reload: 'Reproductor detenido — toca para recargar',
        error: 'Error de reproducción',
      };
      el.textContent = labels[state.playerState] || 'YouTube (oficial)';
    }
    const resumeBtn = document.querySelector('[data-yt="resume"]');
    if (resumeBtn) {
      const needAction = state.playing && ['paused', 'cued', 'ended', 'suspended', 'needs_reload'].includes(state.playerState);
      resumeBtn.hidden = !needAction;
      resumeBtn.textContent = state.playerState === 'needs_reload' ? 'Recargar reproductor' : 'Reanudar';
    }
  }

  async function openChannel(channelId, fallbackTitle = '') {
    const validId = isChannelId(channelId) ? channelId : null;
    state.channel = {
      id: validId,
      title: fallbackTitle || 'Canal de YouTube',
      description: '',
      thumbnail: null,
      officialUrl: validId ? `https://www.youtube.com/channel/${validId}` : null,
      loading: !!(validId && api.available),
      error: null,
      items: state.items.filter((t) => (validId ? t.channel?.id === validId : t.channel?.title === fallbackTitle)),
    };
    onRender();
    if (!validId || !api.available) return;
    channelCtrl?.abort();
    channelCtrl = new AbortController();
    try {
      const info = await api.channel(validId, channelCtrl.signal);
      if (!state.channel || state.channel.id !== validId) return;
      Object.assign(state.channel, info, { loading: false });
      onRender();
    } catch (e) {
      if (e?.name === 'AbortError') return;
      if (!state.channel || state.channel.id !== validId) return;
      state.channel.loading = false;
      state.channel.error = e.message || 'No se pudo cargar el canal';
      onRender();
    }
  }

  function renderPanel() {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    let h = `<div class="yt-note">Origen: <b>YouTube (oficial)</b> · El reproductor respeta tu cuenta (Premium sin anuncios / gratis con anuncios). <a href="${esc(YT_ACCOUNT_URL)}" target="_blank" rel="noopener">Cuenta YouTube</a></div>`;

    if (state.channel) {
      const c = state.channel;
      h += `<div class="yt-card">
        <div class="yt-head">
          <button type="button" class="yt-back" data-yt="closeChannel" aria-label="Volver a YouTube">← Volver</button>
          <span class="yt-badge">Canal · YouTube</span>
        </div>
        <div class="yt-ch-head">
          ${c.thumbnail ? `<img class="yt-ch-img" src="${esc(c.thumbnail)}" alt="">` : ''}
          <div class="yt-ch-meta">
            <h2>${esc(c.title)}</h2>
            ${c.description ? `<p class="sub">${esc(c.description.slice(0, 180))}${c.description.length > 180 ? '…' : ''}</p>` : ''}
          </div>
        </div>
        ${c.loading ? `<p class="sub">Cargando datos del canal…</p>` : ''}
        ${c.error ? `<p class="yt-err" role="alert">${esc(c.error)}</p>` : ''}
        <div class="yt-actions">
          ${c.officialUrl ? `<a class="btn ghost" href="${esc(c.officialUrl)}" target="_blank" rel="noopener">Abrir canal en YouTube</a>` : ''}
        </div>
      </div>`;
      if (c.items.length) {
        h += `<h3>Videos en esta sesión</h3><div class="rows">${c.items.map(renderRow).join('')}</div>`;
      }
      return h;
    }

    if (state.selected) {
      const t = state.selected;
      const url = officialUrl(t.videoId);
      const chBtn = t.channel?.title
        ? `<button type="button" class="yt-ch-link" data-yt="channel" data-cid="${esc(t.channel.id || '')}" data-ctitle="${esc(t.channel.title)}">${esc(t.channel.title)}</button>`
        : `<span class="sub">YouTube</span>`;
      h += `<section class="yt-card" aria-label="Ficha de video de YouTube">
        <div class="yt-head">
          <span class="yt-badge">${YT_LOGO} YouTube (oficial) · solo con conexión</span>
          <span class="sub" data-yt-status>${state.playing ? 'Reproductor oficial activo' : 'Ficha previa'}</span>
        </div>
        ${state.playing
          ? `<div class="yt-player-wrap"><div id="yt-player-host"></div></div>`
          : `<div class="yt-cover-card">${t.artworkUrl ? `<img src="${esc(t.artworkUrl)}" alt="${esc(t.title)}">` : `<div class="yt-cover-ph">YouTube</div>`}</div>`}
        <div class="yt-meta">
          <h2 class="yt-title">${esc(t.title)}</h2>
          <div class="yt-channel">Canal: ${chBtn}${t.duration ? ` · <span>${fmtDur(t.duration)}</span>` : ''}</div>
        </div>
        ${state.playerError ? `<div class="yt-err" role="alert">${esc(state.playerError.message)}</div>` : ''}
        <div class="yt-actions">
          ${state.playing
            ? `<button type="button" class="btn" data-yt="resume"${['paused', 'cued', 'ended', 'suspended', 'needs_reload'].includes(state.playerState) ? '' : ' hidden'}>${state.playerState === 'needs_reload' ? 'Recargar reproductor' : 'Reanudar'}</button><button type="button" class="btn ghost" data-yt="closePlayer">Cerrar reproductor</button>`
            : `<button type="button" class="btn" data-yt="play">Reproducir video</button>`}
          ${url ? `<a class="btn ghost" href="${esc(url)}" target="_blank" rel="noopener">Abrir en YouTube</a>` : ''}
          ${library ? (isSaved(t.videoId)
            ? `<button type="button" class="btn ghost" data-yt="unsave">Quitar de la biblioteca</button>`
            : `<button type="button" class="btn ghost" data-yt="save">Guardar en la biblioteca</button>`) : ''}
        </div>
        ${library ? `<p class="sub">En tu biblioteca queda junto a tus canciones y suena solo con internet y con el video a la vista. No se descarga, y el ecualizador no le hace efecto.</p>` : ''}
      </section>`;
    }

    if (offline) {
      return h + `<div class="empty"><b>Sin conexión</b>Las canciones de YouTube necesitan internet: no están descargadas. Cambia a «Local» para escuchar tu biblioteca sin conexión.</div>`;
    }
    if (state.loading) {
      return h + `<div class="empty"><b>Buscando en YouTube…</b>Consultando la API oficial.</div>`;
    }
    if (state.error) {
      return h + `<div class="empty" role="alert"><b>No se pudo completar</b>${esc(state.error.message)}<div class="yt-actions" style="justify-content:center">${state.error.code === 'NO_KEY' ? `<button type="button" class="btn" data-yt="goSettings">Configurar clave en Ajustes</button>` : `<button type="button" class="btn" data-yt="retry">Reintentar</button>`}</div></div>`;
    }
    if (state.items.length) {
      return h + `<h3>Resultados en YouTube</h3><div class="rows">${state.items.map(renderRow).join('')}</div>`;
    }
    return h + `<div class="empty"><b>YouTube oficial</b>${api.available
      ? 'Escribe para buscar canciones o pega un enlace de YouTube.'
      : 'Pega un enlace o ID de YouTube para reproducirlo aquí, o añade tu clave de YouTube Data API en Ajustes para buscar por texto.'}</div>`;
  }

  function renderRow(t) {
    const active = state.selected?.videoId === t.videoId;
    return `<div class="yt-row"><button type="button" class="row${active ? ' cur' : ''}" data-yt="select" data-vid="${esc(t.videoId)}">
      <div class="cover">${t.artworkUrl ? `<img src="${esc(t.artworkUrl)}" alt="" loading="lazy">` : ''}</div>
      <div class="tx"><b>${esc(t.title)}</b><span>${YT_LOGO} ${esc(t.channel?.title || 'YouTube')}${isSaved(t.videoId) ? ' · en tu biblioteca' : ''}</span></div>
      ${t.duration ? `<span class="dur">${fmtDur(t.duration)}</span>` : ''}
    </button>${library ? `<button type="button" class="ic" data-yt="save" data-vid="${esc(t.videoId)}" aria-label="${isSaved(t.videoId) ? 'En tu biblioteca: ' : 'Guardar en la biblioteca: '}${esc(t.title)}"${isSaved(t.videoId) ? ' disabled' : ''}><svg viewBox="0 0 24 24"><path d="${isSaved(t.videoId) ? 'm5 12 4 4 10-10' : 'M12 5v14M5 12h14'}"/></svg></button>` : ''}</div>`;
  }

  function renderSettingsGroup() {
    const hasPersonalKey = !!getPersonalYtKey();
    const hasDefaultKey = !!effectiveDefaultKey;
    const hasClientId = !!getYtOAuthClientId();
    const hasOAuth = !!getOAuthToken();
    const keyStatus = hasPersonalKey
      ? 'Clave personal en este dispositivo'
      : (hasDefaultKey ? 'Búsqueda integrada activa (sin cuenta)' : 'Sin clave (solo enlaces)');
    return `<div class="gtitle">Tu cuenta</div>
    <div class="group">
      <div class="it"><b>Iniciar sesión para usar Premium</b><span>Opcional</span></div>
      <div class="btnrow">
        <a class="btn ghost" href="${esc(YT_ACCOUNT_URL)}" target="_blank" rel="noopener">Iniciar sesión en YouTube</a>
      </div>
    </div>
    <p>${hasPersonalKey || hasDefaultKey ? 'Puedes buscar videos sin iniciar sesión.' : 'Para encontrar un video, pega su enlace de YouTube.'} Si tienes Premium, inicia sesión en este navegador.</p>
    <details class="group"><summary class="it">Configuración avanzada de búsqueda</summary>
      <div class="it"><b>Buscador Data API v3</b><span>${keyStatus}</span></div>
      <div class="btnrow">
        <button type="button" class="btn ghost" data-yt="setKey">${hasPersonalKey ? 'Cambiar clave personal' : 'Usar clave personal'}</button>
        ${hasPersonalKey ? `<button type="button" class="btn ghost" data-yt="clearKey">Borrar clave</button>` : ''}
      </div>
      <div class="it"><b>OAuth 2.0 opcional (youtube.readonly)</b><span>${hasOAuth ? 'Conectado (en memoria)' : (hasClientId ? 'Client ID listo' : 'Opcional')}</span></div>
      <div class="btnrow">
        <button type="button" class="btn ghost" data-yt="setOAuthClient">${hasClientId ? 'Cambiar Client ID web' : 'Añadir Client ID web'}</button>
        ${hasClientId && !hasOAuth ? `<button type="button" class="btn" data-yt="oauthConnect">Conectar con Google</button>` : ''}
        ${hasOAuth ? `<button type="button" class="btn ghost" data-yt="oauthDisconnect">Desconectar</button>` : ''}
      </div>
    </details>`;
  }

  function handleClick(e, { goSettings } = {}) {
    const el = e.target.closest('[data-yt]');
    if (!el) return false;
    const act = el.dataset.yt;
    if (act === 'select') { selectTrack(el.dataset.vid); return true; }
    if (act === 'save' && library) {
      const vid = el.dataset.vid || state.selected?.videoId;
      const t = [state.selected, ...state.items, ...(state.channel?.items || [])].find((x) => x?.videoId === vid);
      if (t) library.save(t).then((ok) => { onToast(ok ? 'En tu biblioteca · suena solo con internet' : 'No se pudo guardar'); onRender(); });
      return true;
    }
    if (act === 'unsave' && library && state.selected) {
      library.remove(state.selected.videoId).then(() => { onToast('Quitada de tu biblioteca'); onRender(); });
      return true;
    }
    if (act === 'play') { startPlayback(); return true; }
    if (act === 'resume') { resumePlayback(); return true; }
    if (act === 'closePlayer') { destroyPlayer(); onRender(); return true; }
    if (act === 'channel') { openChannel(el.dataset.cid, el.dataset.ctitle); return true; }
    if (act === 'closeChannel') { state.channel = null; onRender(); return true; }
    if (act === 'retry') { runSearch(state.query); return true; }
    if (act === 'goSettings') { goSettings?.(); return true; }
    if (act === 'setOAuthClient') {
      const val = prompt('Pega tu OAuth 2.0 Client ID (tipo Aplicación web, termina en .apps.googleusercontent.com):', getYtOAuthClientId() || '');
      if (val === null) return true;
      setYtOAuthClientId(val);
      onToast(getYtOAuthClientId() ? 'Client ID web guardado' : 'Client ID eliminado');
      onRender(); return true;
    }
    if (act === 'oauthConnect') { connectOAuth(); return true; }
    if (act === 'oauthDisconnect') { disconnectOAuth(); return true; }
    if (act === 'setKey') {
      const val = prompt('Pega tu clave de YouTube Data API v3 (se guarda solo en este dispositivo):', getYtKey() || '');
      if (val === null) return true;
      setYtKey(val);
      onToast(getYtKey() ? 'Clave de YouTube guardada' : 'Clave eliminada');
      onRender(); return true;
    }
    if (act === 'clearKey') {
      if (confirm('¿Borrar la clave de YouTube Data API guardada en este dispositivo?')) {
        setYtKey(''); onToast('Clave de YouTube eliminada'); onRender();
      }
      return true;
    }
    return false;
  }

  return {
    state,
    runSearch,
    selectTrack,
    startPlayback,
    resumePlayback,
    onBackground,
    reconcileForeground,
    attachLifecycle,
    detachLifecycle,
    openChannel,
    pause,
    destroyPlayer,
    renderPanel,
    renderSettingsGroup,
    handleClick,
    /** Fichas al día para las guardadas: { videoId → ficha }; las que YouTube ya no tiene no vienen. */
    async refreshMeta(ids) { return api.available ? new Map((await api.videos(ids)).map((t) => [t.videoId, t])) : null; },
    isSaved,
  };
}
