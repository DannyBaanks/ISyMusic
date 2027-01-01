// ISyMusic NIM relay — reenvía SOLO POST /v1/chat/completions a NVIDIA. Sin dependencias (Node >= 18).
// La clave llega en Authorization, se reenvía y NO se guarda ni se registra.
//   node relay/relay.mjs            (por defecto: 127.0.0.1:8797, origen https://dannybaanks.github.io)
//   ALLOW_ORIGIN=http://localhost:8080 PORT=8797 node relay/relay.mjs   (para desarrollo local)
import { dedicatedOrigin } from '../origin.mjs';
import http from 'node:http';
import { pathToFileURL } from 'node:url';

export const UPSTREAM = 'https://integrate.api.nvidia.com/v1/chat/completions';

/** Servidor del relay. `upstream` solo se cambia en pruebas; en uso real es siempre NVIDIA. */
export function createRelayServer({ origin = 'https://dannybaanks.github.io', upstream = UPSTREAM, max = 512 * 1024, timeout = 120_000, log = console.log } = {}) {
  const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Max-Age': '600', Vary: 'Origin' };
  return http.createServer(async (req, res) => {
    const end = (code, msg) => { res.writeHead(code, { ...cors, 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: msg })); };
    if (req.headers.origin && req.headers.origin !== origin) return end(403, 'origin not allowed');
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    if (req.method === 'GET' && req.url === '/health') return end(200, null);
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') return end(404, 'only POST /v1/chat/completions');
    const auth = req.headers.authorization || '';
    if (!/^Bearer [\w.-]{10,}$/.test(auth)) return end(401, 'missing bearer key');
    let size = 0; const chunks = [];
    try {
      for await (const c of req) {
        size += c.length;
        if (size > max) {
          res.writeHead(413, { ...cors, 'Content-Type': 'application/json', Connection: 'close' });
          res.end(JSON.stringify({ error: 'body too large' }), () => req.destroy());
          return;
        }
        chunks.push(c);
      }
    } catch { if (!res.headersSent) end(400, 'request aborted'); return; }
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), timeout);
    // Cliente desconectado (p. ej. «Detener» en Discovery): cortar también la llamada a NVIDIA.
    // `req` ya está cerrado tras leer el body (Node >= 16): su 'close' no sirve para esto; el de `res` sí.
    res.on('close', () => { if (!res.writableFinished) ctrl.abort(); });
    try {
      const up = await fetch(upstream, { method: 'POST', signal: ctrl.signal, redirect: 'error', headers: { Authorization: auth, 'Content-Type': 'application/json', Accept: req.headers.accept || 'application/json' }, body: Buffer.concat(chunks) });
      res.writeHead(up.status, { ...cors, 'Content-Type': up.headers.get('content-type') || 'application/json', 'Cache-Control': 'no-store' });
      if (up.body) for await (const c of up.body) res.write(c);
      res.end();
    } catch (e) { if (!res.headersSent) end(502, e.name === 'AbortError' ? 'timeout' : 'upstream error'); else res.end(); }
    finally { clearTimeout(t); }
    log(new Date().toISOString(), req.method, req.url, size, 'B'); // sin cabeceras ni cuerpo
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ORIGIN = process.env.ISYMUSIC_ORIGIN === undefined
    ? process.env.ALLOW_ORIGIN || 'https://dannybaanks.github.io'
    : dedicatedOrigin(process.env.ISYMUSIC_ORIGIN);
  const PORT = +process.env.PORT || 8797;
  createRelayServer({ origin: ORIGIN }).listen(PORT, '127.0.0.1', () => console.log(`NIM relay en http://127.0.0.1:${PORT} (origin ${ORIGIN})`));
}
