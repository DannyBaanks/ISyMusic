// Capturas del motor visual (no es un test de CI): sirve web/, importa una pista con bombo,
// abre el reproductor y fotografía cada ambiente justo después de un toque y en un golpe.
// Uso: node tests/visual/stage-shots.mjs [ambiente...]   -> tests/e2e/out/vis-*.png
import { createRequire } from 'node:module';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, statSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const ROOT = resolve('.'), WEB = join(ROOT, 'web'), OUT = join(ROOT, 'tests/e2e/out'); mkdirSync(OUT, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'isym-vis-')), track = join(tmp, 'bombo.m4a');
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'aevalsrc=0.2*sin(2*PI*110*t)+0.8*exp(-mod(t\\,0.5)*14)*sin(2*PI*55*t)+0.15*exp(-mod(t+0.25\\,0.5)*60)*sin(2*PI*2900*t):d=30', '-c:a', 'aac', '-metadata', 'title=Bombo 120', '-metadata', 'artist=Prueba', track]);
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' };
const server = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x'); if (!u.pathname.startsWith('/ISyMusic/')) { r.writeHead(404); return r.end(); }
  let p = join(WEB, decodeURIComponent(u.pathname.slice(10)) || 'index.html'); if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html');
  if (!existsSync(p)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': T[extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' }); r.end(readFileSync(p));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const envs = process.argv.slice(2).length ? process.argv.slice(2) : ['liquid_crystal', 'procedural_smoke', 'plasma', 'sound_spectrum'];
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const iphone = devices['iPhone 13'];
const ctx = await browser.newContext({ viewport: iphone.viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: iphone.userAgent, locale: 'es-ES' });
const page = await ctx.newPage(); const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
try {
  await page.goto(`http://127.0.0.1:${server.address().port}/ISyMusic/`); await page.waitForFunction(() => window.ISyMusicDebug);
  await page.setInputFiles('#picker', [track]); await page.waitForTimeout(1500); await page.click('#tabs [data-tab=library]'); await page.waitForTimeout(400);
  await page.click('.row[data-play]'); await page.waitForFunction(() => !document.querySelector('#audio').paused);
  await page.click('#mini'); await page.waitForFunction(() => ISyMusicDebug.visual().pulse, null, { timeout: 15000 });
  for (const env of envs) {
    await page.evaluate((e) => document.querySelector(`[data-vis-env=${e}]`).click(), env); await page.waitForTimeout(1200);
    const box = await page.locator('#player').boundingBox();
    await page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.13);
    if (process.env.DEBUG_TAP) console.log(JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.p-tap')].map((t) => ({ an: t.getAnimations().map((a) => [a.playState, a.currentTime]), op: getComputedStyle(t).opacity, tr: getComputedStyle(t).transform, z: getComputedStyle(t.parentNode).zIndex, vis: getComputedStyle(t).visibility, disp: getComputedStyle(t).display })))));
    // La captura en headless tarda más que el anillo (900 ms): se congela su animación en cada instante.
    for (const ms of [120, 300]) {
      await page.evaluate((t) => document.querySelectorAll('.p-tap').forEach((el) => el.getAnimations().forEach((a) => { a.currentTime = t; a.pause(); })), ms);
      const t0 = Date.now(); await page.screenshot({ path: join(OUT, `vis-${env}-toque-${ms}.png`) }); if (process.env.DEBUG_TAP) console.log('captura ms', Date.now() - t0);
    }
    await page.evaluate(() => document.querySelectorAll('.p-tap').forEach((el) => el.getAnimations().forEach((a) => a.play())));
    console.log(env, JSON.stringify(await page.evaluate(() => ({ st: ISyMusicDebug.visual().stage, taps: [...document.querySelectorAll('.p-tap')].map((t) => ({ l: t.style.left, t: t.style.top, an: t.getAnimations().length, cs: getComputedStyle(t).opacity, box: t.getBoundingClientRect().width })) }))));
  }
  console.log('errores JS:', errors.length ? errors : 'ninguno');
} finally { await browser.close(); server.close(); }
