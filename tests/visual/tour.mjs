// Recorrido visual (no es un test de CI): sirve web/, importa pistas con portada embebida,
// y fotografía inicio, biblioteca (3 vistas), reproductor en cada ambiente, Discovery y Ajustes.
// Uso: node tests/visual/tour.mjs [prefijo]   -> tests/e2e/out/tour-<prefijo>-*.png
import { createRequire } from 'node:module';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, statSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const ROOT = resolve('.'), WEB = join(ROOT, 'web'), OUT = join(ROOT, 'tests/e2e/out'); mkdirSync(OUT, { recursive: true });
const PFX = process.argv[2] || 'now';
const tmp = mkdtempSync(join(tmpdir(), 'isym-tour-'));
const covers = [['mandelbrot=s=600x600', 'Bombo 120', 'Prueba', 'Synthwave'], ['testsrc2=s=600x600', 'Luz Ámbar', 'Coral Norte', 'Indie'], ['cellauto=s=600x600:rule=110', 'Nocturno', 'Coral Norte', 'Indie'], ['life=s=600x600:mold=10:ratio=0.3:death_color=#1a2a6c:life_color=#ff7a3d', 'Mareas', 'Atlas Sur', 'Ambient'],
  ['gradients=s=600x600:c0=#2b1055:c1=#ff6a3d:c2=#ffd166', 'Fuego Lento', 'Vela Roja', 'Synthwave'], ['gradients=s=600x600:c0=#002b36:c1=#2aa198:c2=#b58900', 'Bajamar', 'Atlas Sur', 'Ambient'],
  ['plasma=s=600x600', 'Prisma', 'Nube Ocho', 'Electrónica'], ['gradients=s=600x600:c0=#0d1b2a:c1=#e0e1dd:c2=#778da9', 'Niebla', 'Nube Ocho', 'Electrónica'],
  ['mandelbrot=s=600x600:start_scale=0.4', 'Espiral', 'Kora Kai', 'Jazz'], ['testsrc=s=600x600', 'Señal', 'Vela Roja', 'Indie']];
const tracks = covers.map(([src, title, artist, genre], i) => {
  if (src.startsWith('plasma')) src = 'mandelbrot=s=600x600:outer=normalized_iteration_count:start_x=-0.75:start_y=0.1';
  const png = join(tmp, `c${i}.png`), mp3 = join(tmp, `t${i}.mp3`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', src, '-frames:v', '1', png]);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=0.2*sin(2*PI*${110 + i * 30}*t)+0.8*exp(-mod(t\\,0.5)*14)*sin(2*PI*55*t)+0.15*exp(-mod(t+0.25\\,0.5)*60)*sin(2*PI*2900*t):d=20`, '-i', png,
    '-map', '0:a', '-map', '1:v', '-c:a', 'libmp3lame', '-c:v', 'png', '-id3v2_version', '3', '-metadata:s:v', 'comment=Cover (front)', '-metadata', `title=${title}`, '-metadata', `artist=${artist}`, '-metadata', `album=${title} LP`, '-metadata', `genre=${genre}`, mp3]);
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
const ctx = await browser.newContext({ viewport: iphone.viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: iphone.userAgent, locale: 'es-ES', reducedMotion: process.env.REDUCED ? 'reduce' : 'no-preference' });
const page = await ctx.newPage(); const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const shot = (n) => page.screenshot({ path: join(OUT, `tour-${PFX}-${n}.png`) });
const wait = (ms) => page.waitForTimeout(ms);
try {
  await page.goto(`http://127.0.0.1:${server.address().port}/ISyMusic/`); await page.waitForFunction(() => window.ISyMusicDebug);
  await page.setInputFiles('#picker', tracks); await page.waitForFunction((n) => ISyMusicDebug.tracks() >= n && !document.querySelector('.importing'), tracks.length, { timeout: 30000 });
  await wait(800); await shot('01-inicio');
  await page.click('#tabs [data-tab=library]'); await wait(400);
  for (const v of ['compact', 'vinyl', 'mosaic']) { const b = page.locator(`[data-lib-view=${v}]`); if (await b.count()) { await b.first().click(); await wait(400); } await shot(`02-biblioteca-${v}`); }
  await page.click('.row[data-play]'); await page.waitForFunction(() => !document.querySelector('#audio').paused);
  await page.click('#mini'); await page.waitForFunction(() => ISyMusicDebug.visual().pulse, null, { timeout: 15000 }).catch(() => {});
  await wait(1200); await shot('03-reproductor');
  { // Cuerda de la canción: reposo, arrastre con burbuja y arrastre fino.
    const rb = await page.locator('#player .ribbon-canvas').boundingBox();
    const clip = { x: 0, y: rb.y - 40, width: 390, height: rb.height + 70 };
    await page.screenshot({ path: join(OUT, `tour-${PFX}-03r-cuerda.png`), clip });
    await page.mouse.move(rb.x + rb.width * 0.3, rb.y + rb.height / 2); await page.mouse.down();
    await page.mouse.move(rb.x + rb.width * 0.55, rb.y + rb.height / 2, { steps: 8 }); await wait(120);
    await page.screenshot({ path: join(OUT, `tour-${PFX}-03s-arrastre.png`), clip });
    await page.mouse.move(rb.x + rb.width * 0.6, rb.y - 120, { steps: 6 }); await wait(80);
    await page.screenshot({ path: join(OUT, `tour-${PFX}-03t-fino.png`), clip });
    await page.mouse.up(); await wait(300);
    console.log('cuerda:', JSON.stringify(await page.evaluate(() => ISyMusicDebug.visual().ribbon)));
  }
  if (process.env.REDUCED) console.log('movimiento reducido:', JSON.stringify(await page.evaluate(() => { const v = ISyMusicDebug.visual(); return { running: v.stageRunning, frames: v.stage.frames, renderer: v.stage.renderer }; })));
  const envs = await page.evaluate(() => [...new Set([...document.querySelectorAll('#player [data-vis-env]')].map((b) => b.dataset.visEnv))]);
  for (const env of envs) {
    await page.evaluate((e) => document.querySelector(`#player [data-vis-env=${e}]`).click(), env); await wait(900);
    const box = await page.locator('#player').boundingBox();
    await page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.16); await wait(220);
    await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.5); await wait(260);
    await shot(`04-env-${env}`);
    if (env !== 'cover_wall') { // portada hecha del sistema: reposo y toque encima
      await wait(2500); await shot(`04-env-${env}-reposo`);
      const cb = await page.locator('#player .p-cover').boundingBox();
      await page.mouse.click(cb.x + cb.width * 0.62, cb.y + cb.height * 0.4); await wait(240);
      await shot(`04-env-${env}-toque`);
      console.log(env, JSON.stringify(await page.evaluate(() => ISyMusicDebug.visual().coverFx)));
    }
  }
  await page.click('#player .p-mode'); await wait(500); await shot('03b-dock-abierto');
  await page.click('#player .p-env-dock [data-vis-env=plasma]'); await wait(400); await shot('03c-flash-plasma');
  const pb = await page.locator('#player').boundingBox();
  await page.mouse.move(pb.x + pb.width * 0.85, pb.y + pb.height * 0.6); await page.mouse.down();
  await page.mouse.move(pb.x + pb.width * 0.25, pb.y + pb.height * 0.6, { steps: 6 }); await page.mouse.up(); await wait(400);
  console.log('tras deslizar:', await page.evaluate(() => ISyMusicDebug.visual().environment));
  await page.click('#player [data-act=close]'); await wait(500);
  await page.click('#tabs [data-tab=chat]');
  await page.click('#music-chat [aria-label=Conversaciones]'); await page.click('#music-chat dialog >> text=Opciones del chat');
  await page.click('#music-chat [data-tab-jump=discovery]'); await wait(1800); await shot('05-discovery');
  const cb = await page.locator('.c3d-canvas').boundingBox();
  if (cb) {
    await page.mouse.move(cb.x + cb.width * 0.3, cb.y + cb.height * 0.5); await page.mouse.down();
    await page.mouse.move(cb.x + cb.width * 0.7, cb.y + cb.height * 0.4, { steps: 8 }); await page.mouse.up(); await wait(600);
    await page.locator('.c3d-canvas').scrollIntoViewIfNeeded(); await shot('05b-orbitado');
    // Toca el nodo proyectado más cercano a la cámara que no sea el núcleo.
    const pick = await page.evaluate(() => ISyMusicDebug.c3dPick());
    if (pick) { const b2 = await page.locator('.c3d-canvas').boundingBox(); await page.mouse.click(b2.x + pick.x, b2.y + pick.y); await wait(1400); await shot('05c-nodo'); }
    console.log('grafo:', JSON.stringify(await page.evaluate(() => ISyMusicDebug.visual().constellation)), 'card:', await page.locator('.c3d-card').isVisible());
    await page.click('[data-act=c3dFull]'); await wait(900); await shot('05d-pantalla-completa'); await page.click('[data-act=c3dFull]'); await wait(300);
  }
  await page.click('#tabs [data-tab=settings]'); await wait(500); await shot('06-ajustes');
  console.log(JSON.stringify(await page.evaluate(() => ISyMusicDebug.visual().stage)));
  console.log('errores JS:', errors.length ? errors : 'ninguno');
} finally { await browser.close(); server.close(); }
