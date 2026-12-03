// Ciclo de vida de actualización de la PWA. Push-based: escucha eventos del Service Worker,
// no hace polling. La activación de un build nuevo solo ocurre en un punto seguro.

/** Motivo por el que NO es seguro aplicar ahora (o null si sí lo es). */
export function busyReason({ playing = false, importing = false, editing = false, enriching = false } = {}) {
  if (importing) return 'importing';
  if (editing) return 'editing';
  if (playing) return 'playing';
  if (enriching) return 'enriching';
  return null;
}
export const BUSY_TEXT = {
  importing: 'Hay una importación en curso',
  editing: 'Hay una edición abierta',
  playing: 'La música está sonando',
  enriching: 'Se están completando metadatos',
};

/** Resumen legible y decisión de UI a partir del estado del updater. Pura y testeable. */
export function describeUpdate(st, active) {
  const short = (b) => (b && b.sha ? (b.short || b.sha.slice(0, 7)) : '');
  if (!st.supported) return { status: 'unsupported', text: 'Service Worker no disponible', canApply: false };
  if (st.error) return { status: 'error', text: 'Error: ' + st.error, canApply: false };
  if (st.waiting) return { status: 'ready', text: `Build ${short(st.waitingBuild) || 'nuevo'} listo para aplicar`, canApply: true };
  if (st.installing) return { status: 'downloading', text: 'Descargando build nuevo', canApply: false };
  if (st.serverBuild && st.serverBuild.sha && active.sha !== 'dev' && st.serverBuild.sha !== active.sha)
    return { status: 'published', text: `Publicado ${short(st.serverBuild)}; preparando descarga`, canApply: false };
  if (st.checking) return { status: 'checking', text: 'Buscando', canApply: false };
  if (st.lastCheck) return { status: 'current', text: 'Al día', canApply: false };
  return { status: 'idle', text: st.controller ? 'Activo' : 'Sin controlar (primera carga)', canApply: false };
}

function askBuild(worker, ms = 1500) {
  return new Promise((res) => {
    if (!worker) return res(null);
    const ch = new MessageChannel();
    const done = (v) => { clearTimeout(t); ch.port1.close(); res(v); };
    const t = setTimeout(() => done(null), ms);
    ch.port1.onmessage = (e) => done(e.data || null);
    try { worker.postMessage({ type: 'GET_BUILD' }, [ch.port2]); } catch { done(null); }
  });
}

export const CHECK_TIMEOUT_MSG = 'Sin respuesta del servidor (¿red sin internet?)';

export function createUpdater({ build, isBusy = () => null, beforeApply = async () => {}, onChange = () => {}, sw = globalThis.navigator?.serviceWorker, reload = () => location.reload(), checkTimeoutMs = 10000 }) {
  const st = { supported: !!sw, controller: !!sw?.controller, activeSW: null, waiting: false, waitingBuild: null, installing: false, serverBuild: null, checking: false, lastCheck: 0, error: '' };
  let reg = null, applying = false;
  const emit = () => { try { onChange(st); } catch (e) { console.warn(e); } };

  async function refresh() {
    if (!reg) return;
    st.controller = !!sw.controller;
    st.installing = !!reg.installing;
    st.waiting = !!reg.waiting;
    st.waitingBuild = reg.waiting ? await askBuild(reg.waiting) : null;
    st.activeSW = sw.controller ? await askBuild(sw.controller) : null;
    emit();
  }
  function watch(w) { if (w) w.addEventListener('statechange', refresh); }

  async function register(url = 'sw.js') {
    if (!sw) return emit();
    try {
      reg = await sw.register(url);
      watch(reg.installing); watch(reg.waiting);
      reg.addEventListener('updatefound', () => { watch(reg.installing); refresh(); });
      sw.addEventListener('controllerchange', () => { if (applying) reload(); else refresh(); });
      await refresh();
    } catch (e) { st.error = e.message || String(e); emit(); }
    return reg;
  }

  async function probe() {
    try {
      const r = await fetch(`build.json?probe=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout?.(checkTimeoutMs) });
      if (r.ok) st.serverBuild = await r.json();
    } catch { /* sin red: el build activo sigue funcionando */ }
  }

  async function check() {
    if (!reg) return st;
    st.checking = true; st.error = ''; emit();
    // Con una red que conecta pero no tiene internet, update() y el sondeo pueden no responder nunca:
    // sin tope la búsqueda se quedaba en «Buscando» para siempre (iPhone, 2026-12-03).
    let timer = 0;
    const limit = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(CHECK_TIMEOUT_MSG)), checkTimeoutMs); });
    try { await Promise.race([Promise.all([reg.update().catch((e) => { throw e; }), probe()]), limit]); }
    catch (e) { st.error = navigator.onLine === false ? 'Sin conexión' : (e.message || String(e)); }
    finally { clearTimeout(timer); }
    st.checking = false; st.lastCheck = Date.now();
    await refresh();
    return st;
  }

  /** Aplica el build en espera si es seguro. Devuelve {ok, reason}. */
  async function apply({ force = false } = {}) {
    if (!reg?.waiting) return { ok: false, reason: 'none' };
    if (applying) return { ok: false, reason: 'applying' };
    const blocked = () => { const why = isBusy(); return why && !(force && why === 'playing') ? why : null; };
    const why = blocked();
    if (why) return { ok: false, reason: why };
    applying = true; st.error = ''; emit();
    const worker = reg.waiting;
    try {
      await beforeApply();
      const now = blocked();
      if (now || reg.waiting !== worker) { applying = false; return { ok: false, reason: now || 'none' }; }
      worker.postMessage({ type: 'SKIP_WAITING' });
      return { ok: true };
    } catch (e) {
      applying = false; st.error = `No se pudo guardar el estado: ${e.message || String(e)}`; emit();
      return { ok: false, reason: 'persistence' };
    }
  }

  return { st, register, check, apply, refresh, get registration() { return reg; } };
}
