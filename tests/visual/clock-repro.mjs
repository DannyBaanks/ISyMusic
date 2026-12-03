// Reproducción del reloj congelado (iPhone 2026-12-03): reproduce, recorre ambientes tocando y
// deslizando la portada, y compara el reloj en pantalla con audio.currentTime en cada paso.
// Uso: node tests/visual/clock-repro.mjs
import { createRequire } from 'node:module';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, statSync, mkdtempSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const WEB = join(resolve('.'), 'web');
const tmp = mkdtempSync(join(tmpdir(), 'isym-clock-'));
const tracks = [0, 1].map((i) => {
  const png = join(tmp, `c${i}.png`), mp3 = join(tmp, `t${i}.mp3`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=400x400', '-frames:v', '1', png]);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=0.8*exp(-mod(t\\,0.5)*14)*sin(2*PI*${55 + i * 20}*t):d=90`, '-i', png,
    '-map', '0:a', '-map', '1:v', '-c:a', 'libmp3lame', '-c:v', 'png', '-id3v2_version', '3', '-metadata:s:v', 'comment=Cover (front)', '-metadata', `title=Pista ${i}`, '-metadata', 'artist=Prueba', mp3]);
  return mp3;
});
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' };
const server = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x'); if (!u.pathname.startsWith('/ISyMusic/')) { r.writeHead(404); return r.end(); }
  let p = join(WEB, decodeURIComponent(u.pathname.slice(10)) || 'index.html'); if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html');
  if (!existsSync(p)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': T[extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' }); r.end(readFileSync(p));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const iphone = devices['iPhone 13'];
const ctx = await browser.newContext({ ...iphone, locale: 'es-ES' });
const page = await ctx.newPage(); const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const wait = (ms) => page.waitForTimeout(ms);
const clock = () => page.evaluate(() => ({ ui: document.querySelector('#player .times .cur').textContent, audio: +document.querySelector('#audio').currentTime.toFixed(1), paused: document.querySelector('#audio').paused, env: ISyMusicDebug.visual().environment }));
let frozen = 0;
async function step(name, fn) {
  const a = await clock(); await fn(); await wait(1600); const b = await clock();
  const stuck = !b.paused && b.audio - a.audio > 1 && a.ui === b.ui;
  if (stuck) frozen++;
  console.log(`${stuck ? 'CONGELADO' : 'ok       '} ${name.padEnd(28)} ui ${a.ui}→${b.ui}  audio ${a.audio}→${b.audio}  env=${b.env}`);
}
try {
  await page.goto(`http://127.0.0.1:${server.address().port}/ISyMusic/`); await page.waitForFunction(() => window.ISyMusicDebug);
  await page.setInputFiles('#picker', tracks); await page.waitForFunction(() => ISyMusicDebug.tracks() >= 2 && !document.querySelector('.importing'), null, { timeout: 30000 });
  await page.click('#tabs [data-tab=library]'); await wait(300);
  await page.click('.row[data-play]'); await page.waitForFunction(() => !document.querySelector('#audio').paused);
  await page.tap('#mini'); await wait(800);
  await step('reproduciendo', async () => {});
  const art = await page.locator('#player .p-art').boundingBox();
  for (const env of ['cover_wall', 'liquid_crystal', 'obsidian', 'plasma', 'procedural_smoke', 'deep_space', 'chrome', 'sound_spectrum', 'editorial_minimal']) {
    const chip = page.locator(`[data-vis-env=${env}]`);
    if (!(await chip.count())) { console.log('sin chip', env); continue; }
    await step(`ambiente ${env}`, async () => { await page.keyboard.press('Escape'); await page.evaluate(() => document.querySelector('.menu')?.remove()); await page.tap('#player .p-mode'); await wait(300); await chip.tap(); });
    await step(`  toque portada`, async () => { await page.touchscreen.tap(art.x + art.width * 0.4, art.y + art.height * 0.4); await page.touchscreen.tap(art.x + art.width * 0.7, art.y + art.height * 0.7); });
    await step(`  arrastre portada`, async () => {
      const c = await page.context().newCDPSession(page); const y = art.y + art.height * 0.5;
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: art.x + 20, y }] });
      for (let k = 1; k <= 8; k++) await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: art.x + 20 + k * 25, y: y - k * 5 }] });
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    });
  }
  await page.evaluate(() => document.querySelector('.menu')?.remove());
  // Escenario iPhone: la app se cierra a media canción y al volver restaura la posición en pausa.
  await page.evaluate(() => { const a = document.querySelector('#audio'); a.currentTime = 70; }); await wait(6000);
  await page.reload(); await page.waitForFunction(() => window.ISyMusicDebug); await wait(1500);
  await page.tap('#mini'); await wait(1200);
  console.log('tras recargar', JSON.stringify(await page.evaluate(() => ({ ui: document.querySelector('#player .times .cur').textContent, audio: document.querySelector('#audio').currentTime, paused: document.querySelector('#audio').paused }))));
  await step('play tras restaurar', async () => { await page.tap('#player .play[data-act=toggle]'); });
  await step('sigue', async () => {});
  await step('ambiente cover_wall', async () => { await page.tap('#player .p-mode'); await wait(300); await page.locator('[data-vis-env=cover_wall]').tap(); });
  await step('sigue', async () => {});
} finally {
  console.log(`congelados: ${frozen} · errores JS: ${errors.length ? errors.join(' | ') : 0}`);
  await browser.close(); server.close();
}
