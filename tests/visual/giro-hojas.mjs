// Explorador de giros (no corre en CI): recorre la matriz completa, guarda una captura por casilla y escribe
// lo que no cuadra en giro.json. Render por software, sin pantalla.
// Uso: E2E_CHANNEL=chrome node tests/visual/giro-hojas.mjs [ambiente...]   -> tests/e2e/out/giro/
import { createRequire } from 'node:module';
import http from 'node:http';
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import { ENVS, openGiro, testGiro } from '../e2e/giro.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const WEB = resolve(process.env.WEB || 'web'), OUT = resolve(process.env.OUT || 'tests/e2e/out/giro'); mkdirSync(OUT, { recursive: true });
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' };
const server = http.createServer((q, r) => {
  let p = join(WEB, decodeURIComponent(new URL(q.url, 'http://x').pathname.replace(/^\/ISyMusic\//, '')) || 'index.html');
  if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html');
  if (!existsSync(p)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': T[extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' }); r.end(readFileSync(p));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL, args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const rows = [];
if (process.env.CHECKS) { // la batería de CI, sola: CHECKS=1 node tests/visual/giro-hojas.mjs [ambiente...]
  let failed = 0;
  try { await testGiro(browser, `http://127.0.0.1:${server.address().port}/ISyMusic/`, join(OUT, 'canciones'), (n, ok, d = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${d && !ok ? ' — ' + d : ''}`); }, { envs: process.argv.slice(2).length ? process.argv.slice(2) : ENVS, out: OUT }); }
  finally { await browser.close(); server.closeAllConnections(); server.close(); }
  process.exit(failed ? 1 : 0);
}
try {
  const G = await openGiro(browser, `http://127.0.0.1:${server.address().port}/ISyMusic/`, join(OUT, 'canciones'));
  const envs = process.argv.slice(2).length ? process.argv.slice(2) : ENVS;
  await G.press('toggle'); await G.wait(1500);
  for (const env of envs) for (const full of [false, true]) {
    await G.turn(false); await G.full(full); await G.env(env); await G.song('Roja'); await G.wait(1500);
    let step = 0;
    const look = async (what) => {
      const title = await G.title(), id = `${env}-${full ? 'completa' : 'normal'}-${++step}-${what}`;
      const buf = await G.shot(join(OUT, id + '.png'));
      const row = { id, title, bad: await G.geometry(), ...(await G.ghost(buf, title)), loops: await G.dupLoops() };
      rows.push(row); console.log(JSON.stringify(row)); return buf;
    };
    await look('vertical');
    await G.turn(true); await G.wait(1300); await look('horizontal');
    await G.next(); await G.wait(1600); await look('horizontal-verde');
    await G.turn(false); await G.wait(1300); await look('vertical-verde');
    await G.next(); await G.wait(1600); await look('vertical-azul');
    await G.turn(true); await G.wait(1300); await look('horizontal-azul');
    await G.next(); await G.wait(1600); await look('horizontal-sin-portada');
    await G.turn(false); await G.wait(1300); await look('vertical-sin-portada');
  }
  console.log('errores JS:', G.errors.length ? G.errors : 'ninguno');
} finally { writeFileSync(join(OUT, 'giro.json'), JSON.stringify(rows, null, 1)); await browser.close(); server.close(); }
