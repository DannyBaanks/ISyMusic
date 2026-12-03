// Cliente M0b (Compose rev.2): prueba de transporte PWA HTTPS <-> AppLoader loopback (127.0.0.1:47831).
// - Datos 100% sintéticos (sin YouTube, sin credenciales, sin biblioteca).
// - Opt-in explícito; token efímero SOLO en memoria (nunca en localStorage, URL ni logs).
// - Timeout estricto (3 s) y fail-closed.

export const COMPANION_SCHEMA = 'isy-companion.v1';
export const PROVIDER_V1_SCHEMA = 'music-provider.v1';
export const COMPANION_BASE = 'http://127.0.0.1:47831';
export const COMPANION_SCHEME_HELLO = 'apploader://companion/hello';

function makeNonce() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function hasNativeHostBridge(win = typeof window !== 'undefined' ? window : null) {
  return !!(win && win.webkit && win.webkit.messageHandlers && typeof win.webkit.messageHandlers.isyCompanion?.postMessage === 'function');
}

export function createCompanionM0b({ baseUrl = COMPANION_BASE, fetchFn = (...a) => fetch(...a), timeoutMs = 3000, win = typeof window !== 'undefined' ? window : null } = {}) {
  let token = null;
  let seq = 0;
  let state = {
    paired: false,
    nativeHost: hasNativeHostBridge(win),
    busy: false,
    lastLatencyMs: null,
    lastResult: null,
    lastError: null,
    capabilities: null,
  };

  function sendNativeHost(op, extra = {}, schema = PROVIDER_V1_SCHEMA) {
    if (!hasNativeHostBridge(win)) {
      return Promise.reject(Object.assign(new Error('No estás dentro del host nativo AppLoader (WKWebView)'), { code: 'NO_NATIVE_HOST' }));
    }
    const id = makeNonce();
    const t0 = Date.now();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        win.removeEventListener('isy-companion-reply', onReply);
        reject(Object.assign(new Error('Timeout en bridge nativo (3 s)'), { code: 'TIMEOUT' }));
      }, timeoutMs);
      function onReply(ev) {
        const d = ev?.detail;
        if (!d || d.id !== id) return;
        clearTimeout(timer);
        win.removeEventListener('isy-companion-reply', onReply);
        const latencyMs = Date.now() - t0;
        if (!d.ok) {
          const err = new Error(`${d.error || 'HOST_ERROR'}: ${d.message || 'Rechazado por host'}`);
          err.code = d.error || 'HOST_ERROR';
          return reject(err);
        }
        resolve({ data: d, latencyMs });
      }
      win.addEventListener('isy-companion-reply', onReply);
      try {
        win.webkit.messageHandlers.isyCompanion.postMessage({ id, schema, op, ...extra });
      } catch (e) {
        clearTimeout(timer);
        win.removeEventListener('isy-companion-reply', onReply);
        reject(Object.assign(new Error(e?.message || 'Error enviando mensaje al host'), { code: 'BRIDGE_SEND_ERROR' }));
      }
    });
  }

  async function postJSON(path, body, { auth = false } = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const t0 = Date.now();
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (auth) {
        if (!token) throw new Error('Sin sesión emparejada');
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetchFn(`${baseUrl}${path}`, {
        method: 'POST',
        mode: 'cors',
        headers,
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      const latencyMs = Date.now() - t0;
      let data = null;
      try { data = await res.json(); } catch { data = null; }
      if (!res.ok || !data?.ok) {
        const code = data?.error || `HTTP_${res.status}`;
        const msg = data?.message || `AppLoader respondió ${res.status}`;
        const err = new Error(`${code}: ${msg}`);
        err.code = code;
        err.status = res.status;
        throw err;
      }
      return { data, latencyMs };
    } catch (e) {
      if (e?.name === 'AbortError') {
        const err = new Error('Timeout (3 s): AppLoader apagado, suspendido en segundo plano o bloqueado por Safari');
        err.code = 'TIMEOUT';
        throw err;
      }
      if (!e.code) {
        const err = new Error(`Bloqueado o sin respuesta (${e?.message || 'red/mixed-content/CORS'})`);
        err.code = 'TRANSPORT_BLOCKED';
        throw err;
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    get state() { return { ...state, nativeHost: hasNativeHostBridge(win) }; },

    async nativePing() {
      state.busy = true; state.lastError = null;
      try {
        const nextSeq = ++seq;
        const { data, latencyMs } = await sendNativeHost('ping', { seq: nextSeq }, PROVIDER_V1_SCHEMA);
        state = {
          ...state,
          paired: true,
          nativeHost: true,
          busy: false,
          lastLatencyMs: latencyMs,
          lastResult: `Plan B (WKWebView) Pong #${data.seq} OK (${latencyMs} ms)`,
          lastError: null,
          capabilities: data.capabilities || null,
        };
        return { ...state };
      } catch (e) {
        state = { ...state, busy: false, lastError: e.message };
        throw e;
      }
    },

    async negotiateCapabilities() {
      const { data } = await sendNativeHost('capabilities.get', {}, PROVIDER_V1_SCHEMA);
      state = { ...state, paired: true, nativeHost: true, capabilities: data.capabilities || null, lastError: null };
      return data.capabilities || {};
    },

    async setCapabilityPref(capability, userEnabled) {
      const { data } = await sendNativeHost('capabilities.setUserPref', { capability, user_enabled: !!userEnabled }, PROVIDER_V1_SCHEMA);
      state = { ...state, capabilities: data.capabilities || state.capabilities, lastError: null };
      return data.capability;
    },

    async handoffOfficial(kind, targetId) {
      const { data } = await sendNativeHost('handoff.official', { kind, target_id: targetId }, PROVIDER_V1_SCHEMA);
      return data.opened_url;
    },

    async pair(code) {
      const clean = String(code || '').trim().toUpperCase();
      if (!clean) throw Object.assign(new Error('Introduce el código de 6 caracteres de AppLoader'), { code: 'EMPTY_CODE' });
      state.busy = true; state.lastError = null;
      try {
        const { data, latencyMs } = await postJSON('/v1/pair', { schema: COMPANION_SCHEMA, code: clean });
        if (!data.session_token || typeof data.session_token !== 'string') {
          throw Object.assign(new Error('Respuesta de pairing sin token de sesión'), { code: 'BAD_RESPONSE' });
        }
        token = data.session_token;
        seq = 0;
        state = {
          paired: true,
          busy: false,
          lastLatencyMs: latencyMs,
          lastResult: `Emparejado con ${data.app || 'AppLoader'} (${latencyMs} ms)`,
          lastError: null,
          capabilities: data.capabilities || null,
        };
        return { ...state };
      } catch (e) {
        token = null;
        state = { ...state, paired: false, busy: false, lastError: e.message };
        throw e;
      }
    },

    async ping() {
      state.busy = true; state.lastError = null;
      try {
        const nextSeq = ++seq;
        const { data, latencyMs } = await postJSON('/v1/ping', {
          schema: COMPANION_SCHEMA,
          seq: nextSeq,
          nonce: makeNonce(),
        }, { auth: true });
        state = {
          ...state,
          busy: false,
          lastLatencyMs: latencyMs,
          lastResult: `Pong sintético #${data.seq} OK (${latencyMs} ms)`,
          lastError: null,
          capabilities: data.capabilities || state.capabilities,
        };
        return { ...state };
      } catch (e) {
        if (e.status === 401) { token = null; state.paired = false; }
        state = { ...state, busy: false, lastError: e.message };
        throw e;
      }
    },

    async revoke() {
      state.busy = true;
      try {
        if (token) {
          await postJSON('/v1/revoke', { schema: COMPANION_SCHEMA }, { auth: true }).catch(() => {});
        }
      } finally {
        token = null;
        seq = 0;
        state = { paired: false, busy: false, lastLatencyMs: null, lastResult: 'Sesión revocada', lastError: null, capabilities: null };
      }
      return { ...state };
    },
  };
}
