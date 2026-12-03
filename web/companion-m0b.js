// Cliente M0b (Compose rev.2): prueba de transporte PWA HTTPS <-> AppLoader loopback (127.0.0.1:47831).
// - Datos 100% sintéticos (sin YouTube, sin credenciales, sin biblioteca).
// - Opt-in explícito; token efímero SOLO en memoria (nunca en localStorage, URL ni logs).
// - Timeout estricto (3 s) y fail-closed.

export const COMPANION_SCHEMA = 'isy-companion.v1';
export const COMPANION_BASE = 'http://127.0.0.1:47831';
export const COMPANION_SCHEME_HELLO = 'apploader://companion/hello';

function makeNonce() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function createCompanionM0b({ baseUrl = COMPANION_BASE, fetchFn = (...a) => fetch(...a), timeoutMs = 3000 } = {}) {
  let token = null;
  let seq = 0;
  let state = {
    paired: false,
    busy: false,
    lastLatencyMs: null,
    lastResult: null,
    lastError: null,
    capabilities: null,
  };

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
    get state() { return { ...state }; },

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
