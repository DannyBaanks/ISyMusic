// ISyMusic NIM relay — reenvía SOLO POST /v1/chat/completions a NVIDIA. Sin dependencias (Node >= 18).
// La clave llega en Authorization, se reenvía y NO se guarda ni se registra.
//   node relay/relay.mjs            (por defecto: 127.0.0.1:8797, origen https://dannybaanks.github.io)
//   ALLOW_ORIGIN=http://localhost:8080 PORT=8797 node relay/relay.mjs   (para desarrollo local)
import http from 'node:http';
const UPSTREAM = 'https://integrate.api.nvidia.com/v1/chat/completions';
const ORIGIN = process.env.ALLOW_ORIGIN || 'https://dannybaanks.github.io';
const PORT = +process.env.PORT || 8797, MAX = 512 * 1024, TIMEOUT = 120_000;
const cors = { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Max-Age': '600', Vary: 'Origin' };

http.createServer(async (req, res) => {
  const end = (code, msg) => { res.writeHead(code, { ...cors, 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: msg })); };
  if (req.headers.origin && req.headers.origin !== ORIGIN) return end(403, 'origin not allowed');
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  if (req.method === 'GET' && req.url === '/health') return end(200, null);
  if (req.method !== 'POST' || req.url !== '/v1/chat/completions') return end(404, 'only POST /v1/chat/completions');
  const auth = req.headers.authorization || '';
  if (!/^Bearer [\w.-]{10,}$/.test(auth)) return end(401, 'missing bearer key');
  let size = 0; const chunks = [];
  try {
    for await (const c of req) {
      size += c.length;
      if (size > MAX) {
        res.writeHead(413, { ...cors, 'Content-Type': 'application/json', Connection: 'close' });
        res.end(JSON.stringify({ error: 'body too large' }), () => req.destroy());
        return;
      }
      chunks.push(c);
    }
  } catch { if (!res.headersSent) end(400, 'request aborted'); return; }
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), TIMEOUT);
  req.on('close', () => ctrl.abort());
  try {
    const up = await fetch(UPSTREAM, { method: 'POST', signal: ctrl.signal, redirect: 'error', headers: { Authorization: auth, 'Content-Type': 'application/json', Accept: req.headers.accept || 'application/json' }, body: Buffer.concat(chunks) });
    res.writeHead(up.status, { ...cors, 'Content-Type': up.headers.get('content-type') || 'application/json', 'Cache-Control': 'no-store' });
    if (up.body) for await (const c of up.body) res.write(c);
    res.end();
  } catch (e) { if (!res.headersSent) end(502, e.name === 'AbortError' ? 'timeout' : 'upstream error'); else res.end(); }
  finally { clearTimeout(t); }
  console.log(new Date().toISOString(), req.method, req.url, size, 'B'); // sin cabeceras ni cuerpo
}).listen(PORT, '127.0.0.1', () => console.log(`NIM relay en http://127.0.0.1:${PORT} (origin ${ORIGIN})`));
