// Regenera los recursos de la guía de Discovery (no corre en CI):
//   web/guide/discovery-conectar.png  captura real de la pestaña Discovery con datos FICTICIOS
//   web/guia-discovery.pdf            PDF A4 de web/guia-discovery.html
// Uso: node scripts/build-guide.mjs   (necesita Playwright + Chromium, como tests/e2e/run.mjs)
import { createRequire } from 'node:module';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const pwPath = (() => { try { return require.resolve('playwright'); } catch { return require.resolve('playwright', { paths: [execFileSync('npm', ['root', '-g']).toString().trim(), '/opt/node-tools/node_modules'] }); } })();
const { chromium, devices } = require(pwPath);
const WEB = resolve('web');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.pdf': 'application/pdf' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname.replace(/^\/ISyMusic\//, '/'));
  p = join(WEB, p.endsWith('/') ? p + 'index.html' : p);
  if (!p.startsWith(WEB) || !existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); res.end(readFileSync(p));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}/ISyMusic/`;
const browser = await chromium.launch();
try {
  // 1) Captura real de Discovery con clave y URL ficticias.
  const ctx = await browser.newContext({ ...devices['iPhone 13'], colorScheme: 'dark', serviceWorkers: 'block' });
  const p = await ctx.newPage();
  await p.goto(APP); await p.waitForSelector('#splash.out', { timeout: 20000 });
  await p.click('#tabs [data-tab=chat]');
  await p.click('.chat-model');
  await p.click('#music-chat [data-tab-jump=discovery]'); await p.waitForSelector('#dsRelay');
  await p.fill('#dsKey', 'nvapi-ejemplo-no-es-una-clave-real');
  await p.fill('#dsRelay', 'https://mi-pc.tail1234.ts.net/nim');
  // Sin barra de pestañas ni mini reproductor encima del recorte.
  await p.addStyleTag({ content: 'nav,#mini,.mini,#tabs{display:none!important}' });
  mkdirSync(join(WEB, 'guide'), { recursive: true });
  await p.locator('.it:has(#dsKey)').screenshot({ path: join(WEB, 'guide/discovery-conectar.png') });
  await ctx.close();
  // 2) PDF de la guía.
  const g = await browser.newPage();
  await g.goto(APP + 'guia-discovery.html', { waitUntil: 'load' });
  await g.emulateMedia({ media: 'print' });
  await g.pdf({ path: join(WEB, 'guia-discovery.pdf'), format: 'A4', printBackground: true, margin: { top: 0, bottom: 0, left: 0, right: 0 } });
  console.log('OK web/guide/discovery-conectar.png, web/guia-discovery.pdf');
} finally { await browser.close(); server.close(); }
