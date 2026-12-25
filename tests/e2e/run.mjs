import { testSettings } from './settings.mjs';
// E2E reales en navegador (Playwright/Chromium, viewport móvil).
// Sirve web/ bajo /ISyMusic/ (como GitHub Pages), con builds A y B estampados, audio sintético de ffmpeg.
// Salida: tests/e2e/out/ (capturas + results.json). Una prueba en Chromium NO equivale a un iPhone físico.
import { testPairCamera } from './pair-qr.mjs';
import { testAlbums, testDraft } from './albums.mjs';
import { testParser, testCards, testPendingScroll, testChatAlbum, testShufflePlay, testDiscoveryConsent, testFaults, testAlbumCard } from './chat-fixes.mjs';
import { testRegressions } from './regressions.mjs';
import { testQueueEdit } from './queue-edit.mjs';
import { testCovers } from './covers.mjs';
import { testGiro } from './giro.mjs';
import { testDelivery } from './delivery.mjs';
import { testChatTop } from './chat-top.mjs';
import { testNativa } from './nativa.mjs';
import { createRequire } from 'node:module';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, cpSync, readFileSync, writeFileSync, mkdirSync, existsSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';

const require = createRequire(import.meta.url);
const pwPath = require.resolve('playwright');
const { chromium, devices } = require(pwPath);
const PW_VERSION = require(join(pwPath, '..', 'package.json')).version;
const ROOT = resolve('.');
const OUT = resolve(process.env.E2E_OUT || join(ROOT, 'tests/e2e/out')); mkdirSync(OUT, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'isym-e2e-'));
const SHA_A = 'a1'.repeat(20), SHA_B = 'b2'.repeat(20);
function stage(name, sha, src = join(ROOT, 'web')) {
  const d = join(tmp, name); cpSync(src, join(d, 'web'), { recursive: true }); cpSync(join(ROOT, 'package.json'), join(d, 'package.json'));
  if (sha) execFileSync('node', [join(ROOT, 'scripts/stamp-build.mjs'), '--sha', sha], { cwd: d });
  return join(d, 'web');
}
const A = stage('A', SHA_A), B = stage('B', SHA_B);
const OLD = join(ROOT, 'tests/e2e/fixtures/v7/web');
if (!existsSync(join(OLD, 'sw.js'))) throw new Error('Falta fixture de migración v7');

// audio sintético
const aud = join(tmp, 'audio'); mkdirSync(aud);
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);
// Tono Grave lleva un bombo a 120 BPM (55 Hz con caída) para medir el pulso real en el navegador.
// Dura 120 s: en un runner lento las pruebas visuales pasan de 40 s y la pista terminaba (pausada en 0:00)
// antes de comprobar la fila que suena.
ff('-f', 'lavfi', '-i', 'aevalsrc=0.25*sin(2*PI*110*t)+0.75*exp(-mod(t\\,0.5)*14)*sin(2*PI*55*t):d=120', '-f', 'lavfi', '-i', 'sine=f=3000:d=120', '-filter_complex', 'amix=inputs=2', '-i', join(ROOT, 'web/icons/icon-192.png'), '-map', '0', '-map', '2', '-c:a', 'aac', '-c:v', 'png', '-disposition:v', 'attached_pic',
  '-metadata', 'title=Tono Grave', '-metadata', 'artist=Sintético', '-metadata', 'album=QA V2', '-metadata', 'genre=House; Techno', join(aud, 'tono-grave.m4a'));
ff('-f', 'lavfi', '-i', 'sine=f=880:d=40', '-metadata', 'title=Tono Agudo', '-metadata', 'artist=Sintético', join(aud, 'tono-agudo.mp3'));
ff('-f', 'lavfi', '-i', 'sine=f=440:d=40', '-metadata', 'title=Tono Medio', '-metadata', 'artist=Sintético', join(aud, 'tono-medio.mp3'));
ff('-f', 'lavfi', '-i', 'sine=f=450:d=40', '-metadata', 'title=Tono Medio', '-metadata', 'artist=Sintético', join(aud, 'tono-medio-copia.mp3'));
// Metadatos extremos: los casos de regresión conocidos + 512 caracteres sin espacios + emoji/CJK.
const W512 = 'W'.repeat(512);
ff('-f', 'lavfi', '-i', 'sine=f=220:d=12', '-metadata', "title=THE INNER MAN (I'M THE INNER MAN)", '-metadata', 'artist=Kannibals At The Beach', '-metadata', 'album=MELODY OF CERTAIN DAMAGED LEMONS', join(aud, 'inner.m4a'));
ff('-f', 'lavfi', '-i', 'sine=f=330:d=12', '-metadata', 'title=KANNIBALS AT THE BEACH (Live at the Very Long Venue Name That Keeps Going)', '-metadata', 'artist=Bizarrap & Duki & Tiago PZK & Lit Killah', join(aud, 'kannibals.m4a'));
ff('-f', 'lavfi', '-i', 'sine=f=440:d=12', '-metadata', 'title=Tú', '-metadata', 'artist=Tino El Pingüino', join(aud, 'tu.m4a'));
ff('-f', 'lavfi', '-i', 'sine=f=550:d=12', '-metadata', `title=${W512}`, '-metadata', `artist=${W512}`, '-metadata', `album=${W512}`, join(aud, 'massive.m4a'));
ff('-f', 'lavfi', '-i', 'sine=f=660:d=12', '-metadata', 'title=🎧 Emoji 🎵 sin espacios NiMayúsculas', '-metadata', 'artist=艺术家名字非常长的一串中文字符用于测试截断行为是否正常', join(aud, 'emoji.m4a'));
writeFileSync(join(aud, 'Testarudo Y Al Rescate (danado).mp3'), randomBytes(200_000));

// servidor: /ISyMusic/ -> build actual; /old/ -> build previo; /Other/ -> otro proyecto del mismo origen
let current = A; const hits = {};
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  hits[u.pathname] = (hits[u.pathname] || 0) + 1;
  if (u.pathname.startsWith('/Other/')) { res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }); return res.end('otro-proyecto-' + hits[u.pathname]); }
  const [base, rootDir] = u.pathname.startsWith('/old/') ? ['/old/', OLD] : ['/ISyMusic/', current];
  if (!u.pathname.startsWith(base) || !rootDir) { res.writeHead(404); return res.end(); }
  let p = join(rootDir, decodeURIComponent(u.pathname.slice(base.length)) || 'index.html');
  if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html');
  if (!existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream', 'cache-control': 'max-age=600' }); // como Pages
  res.end(readFileSync(p));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`, APP = ORIGIN + '/ISyMusic/';

const R = { startedAt: new Date().toISOString(), browser: 'chromium (Playwright ' + PW_VERSION + ')', checks: [], metrics: {}, consoleErrors: [] };
const check = (name, ok, detail = '') => { R.checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); };
const shot = (page, n) => page.screenshot({ path: join(OUT, n + '.png') });
// Gesto táctil emulado en Chromium. La comprobación física se registra por separado.
const longPressRow = async (page2, sel, ms = 700) => {
  const bx = await page2.locator(sel).first().boundingBox(), client = await page2.context().newCDPSession(page2);
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bx.x + bx.width / 2, y: bx.y + bx.height / 2 }] });
  await page2.waitForTimeout(ms);
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await client.detach(); await page2.waitForTimeout(400);
};

const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL, args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const iphone = devices['iPhone 13'];
const ctx = await browser.newContext({ viewport: iphone.viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: iphone.userAgent, locale: 'es-ES' });
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') R.consoleErrors.push(m.text()); });
page.on('pageerror', (e) => { R.consoleErrors.push('pageerror: ' + e.message); if (process.env.E2E_STACK) console.log(e.stack); });
const dbg = (expr) => page.evaluate(expr);
const settle = (ms = 400) => page.waitForTimeout(ms);
const tab = async (t) => { await page.click(`#tabs [data-tab=${t}]`); await settle(300); };

try {
  // ---------- 1. arranque y SW ----------
  await page.goto(APP); await page.waitForFunction(() => navigator.serviceWorker?.controller || window.ISyMusicDebug, null, { timeout: 15000 });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
  await settle(800);
  check('build A activo en la página', (await dbg(() => ISyMusicDebug.build.sha)) === SHA_A);
  const cacheNames = await page.evaluate(() => caches.keys());
  check('caché por build', cacheNames.includes('isymusic-shell-2.0.0-a1a1a1a'), cacheNames.join(','));

  await testSettings(browser, APP, OUT);
  check("Ajustes a 320 px, búsqueda, navegación y permisos independientes", true);
  await testAlbums(browser, APP, join(tmp, 'albums'), check);
  await testShufflePlay(browser, APP, join(tmp, 'shuffle'), check);
  await testDiscoveryConsent(browser, APP, check);
  await testRegressions(browser, APP, join(tmp, 'regresiones'), check);
  await testQueueEdit(browser, APP, join(tmp, 'cola'), check, OUT);
  await testCovers(browser, APP, join(tmp, 'portadas'), check);
  await testGiro(browser, APP, join(tmp, 'giro'), check);
  await testDelivery(browser, APP, join(tmp, 'entrega'), check);
  await testChatTop(browser, APP, join(tmp, 'chat'), check);
  await testNativa(browser, APP, join(tmp, 'nativa'), check, OUT);
  const qrPage = await ctx.newPage();
  try {
    await testPairCamera(qrPage, APP);
    check('QR local, permiso denegado, cierre de cámara y confirmación previa', true);
  } finally { await qrPage.close(); }

  // ---------- 2. importación ----------
  await page.setInputFiles('#picker', ['tono-grave.m4a', 'tono-agudo.mp3', 'tono-medio.mp3', 'Testarudo Y Al Rescate (danado).mp3'].map((f) => join(aud, f)));
  await page.waitForFunction(() => ISyMusicDebug.tracks() >= 4 && !document.querySelector('.importing'), null, { timeout: 30000 });
  check('importación de 4 archivos sintéticos', (await dbg(() => ISyMusicDebug.tracks())) === 4);
  await page.setInputFiles('#picker', [join(aud, 'tono-medio.mp3')]); await settle(1200);
  check('reimportar no duplica (SHA-256)', (await dbg(() => ISyMusicDebug.tracks())) === 4);

  // ---------- 2b. orden alfabético por defecto + barra A–Z ----------
  await tab('library');
  const AZ0 = await dbg(() => ({ sort: document.querySelector('[data-sort]')?.value, titles: [...document.querySelectorAll('.row[data-play] .tx b')].map((b) => b.textContent),
    rail: !document.querySelector('#azrail').hidden, on: [...document.querySelectorAll('#azrail span:not(.off)')].map((s) => s.dataset.l).join('') }));
  check('Canciones en orden alfabético por defecto, con barra A–Z (solo letras presentes activas)', AZ0.sort === 'title' && AZ0.rail && AZ0.on === 'T' && AZ0.titles.join('|') === [...AZ0.titles].sort(new Intl.Collator('es', { numeric: true, sensitivity: 'base' }).compare).join('|'), JSON.stringify(AZ0));
  const sel0 = await dbg(() => { const r = document.querySelector('.row[data-play] .tx b'); const ev = new Event('selectstart', { bubbles: true, cancelable: true }); r.dispatchEvent(ev);
    return { css: getComputedStyle(r).userSelect || getComputedStyle(r).webkitUserSelect, blocked: ev.defaultPrevented }; });
  check('sin selección de texto en filas (CSS + selectstart bloqueado)', sel0.css === 'none' && sel0.blocked, JSON.stringify(sel0));
  // El resto del recorrido asume el orden «Recientes» (anterior por defecto); se elige a mano y se recuerda.
  await page.selectOption('[data-sort]', 'added'); await settle(300);
  check('orden «Recientes» oculta la barra A–Z', await dbg(() => document.querySelector('#azrail').hidden && localStorage.getItem('isy.sort') === 'added'));

  // ---------- 3. reproducción convencional ----------
  await page.click('.row[data-play] >> text=Tono Grave'); await page.waitForFunction(() => { const a = document.querySelector('#audio'); return a.currentTime > 0.3 && !a.paused; }, null, { timeout: 10000 });
  check('reproduce M4A sintético (modo directo)', true, await dbg(() => ISyMusicDebug.engine()));
  await page.tap('#mini button.mini-open .t'); await settle(700);
  check('un toque sobre el título del mini abre el reproductor', await page.isVisible('#player.open'));
  await shot(page, '02-reproductor');
  // Motor visual: el pulso se calcula del audio real (sin Web Audio en vivo) y mueve fondo y bola.
  await page.waitForFunction(() => ISyMusicDebug.visual().pulse, null, { timeout: 15000 }).catch(() => {});
  await settle(2500);
  const VIS = await dbg(() => ({ ...ISyMusicDebug.visual(), dsp: ISyMusicDebug.features().dsp }));
  check('pulso real calculado (bombo 120 BPM) y el fondo sigue sus golpes sin DSP', VIS.pulse && [60, 120, 240].some((b) => Math.abs(VIS.pulse.bpm - b) < 3) && VIS.pulse.onsets >= 60 && VIS.stageRunning && VIS.stage.beats >= 3 && VIS.dsp === false,
    JSON.stringify({ pulse: VIS.pulse, stage: VIS.stage, quality: VIS.quality, env: VIS.environment, tag: await page.locator('[data-signal-tag]').textContent() }));
  const box = await page.locator('#player').boundingBox();
  await page.mouse.click(box.x + box.width * 0.82, box.y + box.height * 0.2); await settle(260);
  await shot(page, '02b-toque-fondo');
  check('tocar el reproductor lanza onda en el fondo', (await dbg(() => ISyMusicDebug.visual().stage.taps)) >= 1);
  // Portada por defecto: la carátula es el fondo a pantalla completa, sin recuadro y sin escenario.
  const WALL = await dbg(() => { const bg = getComputedStyle(document.querySelector('#player .p-bg')), v = ISyMusicDebug.visual(); return { env: v.environment, fx: v.coverFx.mode, renderer: v.stage.renderer, filter: bg.filter, op: bg.opacity, img: bg.backgroundImage.slice(0, 12), cover: getComputedStyle(document.querySelector('#player .p-cover')).opacity }; });
  check('Portada por defecto: carátula nítida a pantalla completa, sin recuadro', WALL.env === 'cover_wall' && !WALL.fx && WALL.renderer === 'none' && WALL.filter === 'none' && WALL.op === '1' && WALL.img.startsWith('url(') && WALL.cover === '0', JSON.stringify(WALL));
  await shot(page, '02c-portada-fondo');
  const REAL_COVER = await dbg(async () => {
    const { db: storage } = await import(new URL('db.js', location.href).href);
    const id = ISyMusicDebug.loaded().cur, t = await storage.get('tracks', id), stored = await storage.get('covers', id);
    const displayed = await (await fetch(document.querySelector('.p-cover img').src)).blob();
    const logo = await (await fetch('icons/icon-512.png')).blob();
    const hash = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))].join(',');
    return { hasCover: t.hasCover, real: await hash(stored) === await hash(displayed), replacedByLogo: await hash(displayed) === await hash(logo) };
  });
  check('portada existente: conserva sus bytes y no se sustituye por el logo', REAL_COVER.hasCover && REAL_COVER.real && !REAL_COVER.replacedByLogo, JSON.stringify(REAL_COVER));
  // Portada-materia: en cada ambiente la carátula está hecha de su física, anima y responde al toque.
  const FXMODES = { liquid_crystal: 'water', obsidian: 'shards', plasma: 'charge', procedural_smoke: 'smoke', deep_space: 'orbit', chrome: 'mercury', sound_spectrum: 'spectrum', editorial_minimal: 'litho' };
  await page.click('#player [data-act=pMenu]');
  await page.click('#player [data-act=fps]');
  await page.waitForFunction(() => ISyMusicDebug.visual().fps !== null);
  check('FPS distingue Portada sin motor de una animación a cero', await dbg(() =>
    ISyMusicDebug.visual().fps.cover === null && !document.querySelector('.p-fps').hidden));
  const fxBad = [];
  for (const [env, mode] of Object.entries(FXMODES)) {
    await page.evaluate((id) => document.querySelector(`#player .p-env-dock [data-vis-env=${id}]`).click(), env); await settle(500);
    const a = await dbg(() => ISyMusicDebug.visual().coverFx);
    const cb = await page.locator('#player .p-cover').boundingBox();
    await page.mouse.click(cb.x + cb.width * 0.4, cb.y + cb.height * 0.45); await settle(450);
    // Con WebGL por software (SwiftShader en CI) un cuadro de Cristal puede tardar más que la pausa
    // fija: se espera a que la materia avance tras el toque antes de medir, con tope.
    await page.waitForFunction((f) => ISyMusicDebug.visual().coverFx.frames > f, a.frames, { timeout: 5000 }).catch(() => {});
    const b = await dbg(() => ISyMusicDebug.visual().coverFx);
    if (env === 'liquid_crystal') {
      await page.waitForFunction(() => ISyMusicDebug.visual().fps?.cover > 0);
      check('FPS mide la portada y el fondo activos', await dbg(() => ISyMusicDebug.visual().fps.stage > 0));
      await page.click('#player [data-act=pMenu]');
      await page.click('#player [data-act=fps]');
      check('desactivar FPS apaga el contador', await dbg(() => document.querySelector('.p-fps').hidden && !ISyMusicDebug.visual().fps));
    }
    await shot(page, `02d-materia-${env}`);
    if (a.mode !== mode || b.frames <= a.frames || b.touches <= a.touches) fxBad.push({ env, a: [a.mode, a.frames, a.touches], b: [b.frames, b.touches] });
  }
  check('portada-materia en los 8 ambientes: su propia física, anima y responde al toque', !fxBad.length, JSON.stringify(fxBad).slice(0, 500));
  await page.evaluate(() => document.querySelector('#player .p-env-dock [data-vis-env=cover_wall]').click()); await settle(300);
  // Humo: los golpes del bombo lo empujan y un toque suelta tinta donde cae el dedo.
  // Selector de ambientes: cerrado por defecto (no ocupa sitio), se abre desde la cabecera y se cierra al elegir.
  check('selector de ambientes recogido por defecto', await dbg(() => document.querySelector('.p-env-dock').hidden && !document.querySelector('.p-env-rail')));
  await page.click('#player .p-mode'); await settle(350);
  check('el botón de la cabecera abre el panel de 9 ambientes', await dbg(() => !document.querySelector('.p-env-dock').hidden && document.querySelectorAll('.p-env-dock [data-vis-env]').length === 9 && document.querySelector('.p-mode').getAttribute('aria-expanded') === 'true'));
  await page.click('#player .p-env-dock [data-vis-env=procedural_smoke]'); await settle(1500);
  check('elegir un ambiente cierra el panel', await dbg(() => document.querySelector('.p-env-dock').hidden));
  await page.mouse.click(box.x + box.width * 0.78, box.y + box.height * 0.3); await settle(350);
  await shot(page, '02d-humo-toque');
  check('ambiente Humo: anima con el pulso y recibe el toque', await dbg(() => { const v = ISyMusicDebug.visual(); return v.environment === 'procedural_smoke' && v.stageRunning && v.stage.taps >= 2; }));
  // Deslizar el fondo cambia de ambiente (1 gesto) y la portada es el origen del escenario.
  const swY = await dbg(() => { const r = document.querySelector('.p-meta').getBoundingClientRect(); return r.top + r.height / 2; });
  // El gesto cuenta solo si dura menos de 800 ms (app.js). Con Humo por WebGL de software en CI el
  // navegador va lento y 6 pasos de arrastre podían pasar de ese límite; 2 bastan para medir dx.
  // Si aun así la página lo midió más largo, no fue el gesto que se prueba: se repite, con tope.
  await dbg(() => { const p = document.querySelector('#player'); p.addEventListener('pointerdown', () => { window.swDown = performance.now(); }, true); p.addEventListener('pointerup', () => { window.swMs = performance.now() - window.swDown; }, true); });
  let swMs = [];
  do {
    await page.mouse.move(box.x + box.width * 0.97, swY); await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.25, swY, { steps: 2 }); await page.mouse.up(); await settle(400);
    swMs.push(Math.round(await dbg(() => window.swMs)));
  } while (swMs.at(-1) >= 800 && swMs.length < 4);
  const SW = await dbg(() => { const v = ISyMusicDebug.visual(); return { env: v.environment, origin: v.origin, cs: v.coverStats }; });
  check('deslizar el fondo pasa al ambiente siguiente', SW.env === 'deep_space', JSON.stringify({ env: SW.env, ms: swMs }));
  check('el escenario nace de la portada (origen y estadísticas de portada)', SW.origin && SW.origin[1] > 0.15 && SW.origin[1] < 0.6 && SW.cs && typeof SW.cs.lum === 'number', JSON.stringify(SW));
  await page.click('#player .p-mode'); await settle(300);
  await page.click('#player .p-env-dock [data-vis-env=liquid_crystal]'); await settle(200);
  await page.click('#player [data-act=pMenu]'); await settle(150); await page.click('#player .p-menu [data-act=close]'); await settle(500);
  // Fila que suena: con el reproductor abierto, el tiempo se pintaba DENTRO de la fila (bug «0:02»).
  await page.waitForFunction(() => document.querySelector('.row.cur .wave.real'), null, { timeout: 12000 }).catch(() => {});
  const NOW = await dbg(() => { const r = document.querySelector('.row.cur'); return r && { wave: !!r.querySelector('.wave'), real: !!r.querySelector('.wave.real'), cover: !!r.querySelector('.cover'), live: r.querySelector('.live')?.textContent, more: !!r.querySelector('.more'), sr: r.querySelector('.sr')?.textContent, p: r.querySelector('.wave')?.style.getPropertyValue('--p'), player: document.querySelector('#player .times .cur').textContent }; });
  check('fila que suena: portada + onda real + tiempo + ···, sin pisar el tiempo del reproductor', NOW && NOW.wave && NOW.real && NOW.cover && NOW.more && /^\d+:\d\d$/.test(NOW.live) && /Tono Grave/.test(NOW.sr) && parseFloat(NOW.p) > 0 && /^\d+:\d\d$/.test(NOW.player), JSON.stringify(NOW));
  await shot(page, '03-fila-onda');
  const tBefore = await dbg(() => document.querySelector('#audio').currentTime);
  const waveL = page.locator('.row.cur .wave');
  await waveL.scrollIntoViewIfNeeded();
  const wb = await waveL.boundingBox();
  // Posición relativa resuelta por el locator: la fila que suena se repinta sola y una coordenada
  // absoluta medida antes puede quedar obsoleta (el toque caía fuera de la onda).
  await waveL.click({ position: { x: Math.round(wb.width * 0.75), y: Math.round(wb.height / 2) } }); await settle(300);
  const tAfter = await dbg(() => ({ t: document.querySelector('#audio').currentTime, paused: document.querySelector('#audio').paused, d: document.querySelector('#audio').duration }));
  // Salta a la fracción tocada, no "hacia delante": en un runner lento la pista ya puede ir
  // más allá del 75 % y el salto es hacia atrás, igual de válido.
  check('tocar la onda salta a ese punto (sin pausar)', Math.abs(tAfter.t / tAfter.d - 0.75) < 0.08 && !tAfter.paused && Math.abs(tAfter.t - tBefore) > 0.5, JSON.stringify({ tBefore, ...tAfter }));

  // ---------- 4. concurrencia real: ráfaga de selecciones ----------
  const titles = ['Tono Agudo', 'Tono Medio', 'Tono Grave', 'Tono Agudo', 'Tono Medio'];
  // La fila que suena ya no muestra el título en texto visible: se pulsa por su nombre accesible.
  for (const t of titles) await page.locator(`.row[data-play] .rowhit[aria-label*="${t}"]`).first().click({ delay: 0, noWaitAfter: true });
  await settle(1500);
  const L = await dbg(() => ({ ...ISyMusicDebug.loaded(), mini: document.querySelector('#mini .t').textContent, ms: navigator.mediaSession?.metadata?.title, playing: !document.querySelector('#audio').paused }));
  check('ráfaga de 5 selecciones: gana la última y audio/UI/Media Session coinciden', L.title === 'Tono Medio' && L.id === L.cur && L.mini === 'Tono Medio' && (L.ms === undefined || L.ms === 'Tono Medio'), JSON.stringify(L));

  // ---------- 5. error tipado ----------
  await page.click('.row[data-play] >> text=Testarudo'); await page.waitForFunction(() => ISyMusicDebug.errors().length > 0, null, { timeout: 10000 });
  const err = (await dbg(() => ISyMusicDebug.errors()))[0];
  check('archivo dañado -> error tipado (no "formato" genérico)', /^MEDIA_ERR_|STORAGE|UNKNOWN/.test(err.code), `${err.code} native=${err.nativeCode ?? '-'} container=${err.container} mime=${err.blobMime} rs=${err.readyState} ns=${err.networkState}`);
  await page.click('#mini'); await settle(600); await page.click('.p-err summary'); await settle(300); await shot(page, '04-diagnostico-error');
  check('un fallo = un registro (play() y evento error no se duplican)', (await dbg(() => ISyMusicDebug.errors())).length === 1);
  check('panel de error con Reintentar y Copiar', await page.isVisible('.p-err [data-act=errRetry]') && await page.isVisible('.p-err [data-act=errCopy]'));
  await page.click('#player [data-act=next]'); await settle(800);
  check('error obsoleto desaparece al cambiar de pista', await page.isHidden('.p-err'));
  await page.click('#player [data-act=pMenu]'); await settle(150); await page.click('#player .p-menu [data-act=close]'); await settle(400);

  // Chromium emulation halves the sandboxed frame viewport at emulated DPR 2
  // on a DPR 1 host. Keep physical and emulated scale together for touch targets.
  const chatContext = await browser.newContext({ viewport: iphone.viewport, isMobile: true,
    hasTouch: true, userAgent: iphone.userAgent, locale: 'es-ES', deviceScaleFactor: 1 });
  try {
    const preview = await chatContext.newPage();
    preview.on('pageerror', e => R.consoleErrors.push('pageerror: ' + e.message));
    await preview.goto(APP);
    await preview.evaluate(() => navigator.serviceWorker.ready);
    await preview.reload();
    await preview.waitForFunction(() => !!navigator.serviceWorker.controller);
    await chatContext.setOffline(true);
    await preview.tap('[data-tab=chat]');
    await preview.tap('.chat-model');
    await preview.tap('#music-chat [data-tab-jump=discovery]');
    await preview.tap('[data-act="openChat"]');
    await preview.tap('#isychat .chat-prompt');
    const demo = preview.frameLocator('#isychat iframe');
    await demo.getByRole('heading', {name: 'Mr. Foolish'}).waitFor({timeout: 10000});
    const phoneDest = demo.getByRole('button', {name: 'iPhone', exact: true});
    await phoneDest.tap();
    await demo.locator('.dest button[aria-pressed="true"]').filter({hasText:'iPhone'}).waitFor({timeout: 3000});
    check('ISyChat oculta Play en el ejemplo sin archivo',
      await phoneDest.getAttribute('aria-pressed') === 'true' &&
      await demo.locator('.track button').count() === 1 && await demo.locator('.track button').isHidden());
    await demo.getByRole('button', {name:'Reproductor web'}).tap();
    await shot(preview, '05b-isychat');
    await preview.tap('#isychat .ic');
    await preview.tap('[data-act="openChat"]');
    check('ISyChat conserva el destino al volver a abrirse',
      await demo.getByRole('button', {name:'Reproductor web'}).getAttribute('aria-pressed') === 'true');
    const chooser = preview.waitForEvent('filechooser', { timeout: 5000 });
    await preview.tap('#isychat [data-act=import]');
    await (await chooser).setFiles([join(aud, 'tono-medio.mp3')]);
    await preview.waitForFunction(() => ISyMusicDebug.tracks() === 1);
    await preview.tap('[data-act="openChat"]');
    await preview.tap('.choose-song');
    check('Chat evita zoom por doble toque', await preview.evaluate(() =>
      ['.dialogue','.track-control','.choose-song'].every(sel=>getComputedStyle(document.querySelector(sel)).touchAction==='manipulation')));
    await preview.tap('.options .track-control');
    await preview.waitForFunction(()=>!document.querySelector('#audio').paused && document.querySelector('#audio').currentTime > 0.2);
    await preview.tap('.options .track-control');
    await preview.waitForFunction(()=>document.querySelector('#audio').paused);
    await preview.tap('dialog[open] .ic');
    await preview.tap('[data-tab=library]');
    await preview.tap('#mini .mini-open');
    await preview.tap('[data-act=askSong]');
    await preview.tap('.ask-song .ideas button:first-child');
    await shot(preview,'05c-ask-song');
    await preview.tap('.ask-song .submit-message');
    await preview.waitForSelector('#music-chat .attached:not([hidden])');
    check('La pregunta del reproductor conserva la canción y queda como borrador sin conexión',
      (await preview.inputValue('#music-chat textarea')).includes('parecidas') &&
      (await preview.textContent('#music-chat .attached')).includes('Tono Medio'));
    await preview.evaluate(async()=>{
      const {createChatPage}=await import('./chat.js');
      const t={title:'Tono Medio',artist:'Prueba',album:'Disco',id:1,path:'privado'};
      window.chatCalls=[];
      const c=createChatPage({
        list:()=>[t],cur:()=>t,norm:String,searchKey:x=>x.title,playing:()=>false,
        audio:new Audio(),coverHTML:()=>'',hydrate:()=>{},linked:()=>true,
        request:async (action,body,emit)=>{
          if(action==='ask'){
            window.chatCalls.push(body);
            if (window.chatCalls.length===1) {
              emit({type:'tool',tool:'library_query',state:'ok'});
              emit({type:'tool',tool:'isymcp_ask',state:'running'});
              emit({type:'progress',text:'**En curso** <img src=x>'});
              await new Promise(resolve=>{ window.finishChat=resolve; });
              emit({type:'tool',tool:'isymcp_ask',state:'ok'});
            }
            return {threadId:'one',text:'**Tono Medio — Prueba**\n- **BPM:** 90\n<img src=x>',url:'https://chatgpt.com/c/test'};
          }
          return {state:'connected',web:true,thread:{id:null,entries:[],messages:[]}};
        }
      });
      document.querySelector('#view').replaceChildren(c.root);
      c.enter();
    });
    await preview.tap('.suggestion');
    await preview.tap('.submit-message');
    await preview.waitForSelector('.live-copy strong');
    check('Chat distingue ISyMusic e ISyMCP durante el turno sin interpretar HTML',
      await preview.locator('.tool-step.music[data-state=ok]').count()===1 &&
      await preview.locator('.tool-step.mcp[data-state=running]').count()===1 &&
      await preview.locator('.live-copy img').count()===0 && await preview.isDisabled('.submit-message'));
    await preview.evaluate(()=>window.finishChat());
    await preview.waitForSelector('.chat-activity');
    check('La respuesta final sustituye el avance y conserva la actividad',
      await preview.locator('.live-reply').count()===0 && await preview.locator('.chat-activity [data-state=ok]').count()===2 &&
      await preview.locator('.chat-activity summary > svg').count()===1 && !(await preview.textContent('.chat-activity summary')).includes('<svg'));
    await preview.waitForSelector('.answer strong');
    await preview.fill('#music-chat textarea','¿Y otra?');
    await preview.tap('.submit-message');
    await preview.waitForFunction(()=>document.querySelectorAll('.answer').length===2);
    check('Sol recibe la ficha una vez y continúa el hilo sin reiniciar ni copiar el historial',
      await preview.evaluate(()=>JSON.stringify(window.chatCalls[0].song)===JSON.stringify({title:'Tono Medio',artist:'Prueba',album:'Disco'}) &&
        !window.chatCalls[1].song && window.chatCalls[1].threadId==='one' && !window.chatCalls[1].history.length));
    check('Chat aplica formato y evita HTML del modelo',await preview.locator('.answer li strong').count()===2 &&
      await preview.locator('.answer img:not(.tool-brand img)').count()===0);
    check('Chat adapta tablas de Sol, totales y recomendaciones sin activar HTML ni comandos', await preview.evaluate(async()=>{
      const {answer}=await import('./answers.js');
      const node=answer([
        'Canción | Artista | En tu biblioteca',
        'Una | Artista con un nombre muy largo | ❌ No encontrada',
        'Otra | Dúo | ✅ Disponible',
        'Tercera | Trío | ⚠️ Revisar',
        '', 'Coincidencias', '', '# **1/3**', '', 'No encontradas', '# **1/3**', 'Ambiguas', '# **1**',
        '', '**1. Canción — Artista**', '', 'Una **nota**. <img src=x>', '', '[Escuchar](https://example.org/)',
        '', 'Fuente. Spotalike+3', '', '[Otro](ui://ejemplo)', '[Click](javascript:alert(1))',
        '', '| A | B |', '| :--- | ---: |', '| x\\|y | `a|b` |',
        '', '```', 'a | b', 'c | d', 'e | f', '```', 'Una | frase'
      ].join('\n'));
      document.querySelector('#music-chat .dialogue').append(node);
      const table=node.querySelector('.matched-tracks');
      const ok=table?.querySelectorAll('tbody tr').length===3 && table.scrollWidth<=table.clientWidth &&
        [...node.querySelectorAll('.match-result')].map(el=>el.dataset.state).join()==='missing,found,review' &&
        [...node.querySelectorAll('dd')].map(el=>el.textContent).join()==='1/3,1/3,1' &&
        node.querySelector('.answer-pick a')?.href==='https://example.org/' &&
        node.querySelector('.answer-source')?.textContent==='Spotalike+3' &&
        node.querySelectorAll('a,img,iframe').length===1 && node.querySelectorAll('table').length===2 &&
        node.querySelector('td code')?.textContent==='a|b' && node.textContent.includes('x|y') &&
        node.querySelector('pre')?.textContent.includes('e | f') && node.lastChild.textContent==='Una | frase';
      node.remove();
      return ok;
    }));
    await preview.tap('[aria-label="Nuevo chat"]');
    await preview.waitForSelector('.chat-start');
    await testDraft(preview, check);
    await testParser(preview, check);
    await testCards(preview, check);
    await testPendingScroll(preview, check);
    await testChatAlbum(preview, check);
    await testFaults(preview, check);
    await testAlbumCard(preview, check, (p) => shot(p, '05c-tarjeta-descarga'));
  } finally {
    await chatContext.close();
  }

  // ---------- 5b. editar título y artista (archivo + SHA nuevo) mientras suena ----------
  await page.click('.row[data-play] >> text=Tono Agudo'); await page.waitForFunction(() => { const a = document.querySelector('#audio'); const l = ISyMusicDebug.loaded(); return l.title === 'Tono Agudo' && l.id === l.cur && a.currentTime > 0.5 && !a.paused; }, null, { timeout: 10000 });
  const before5 = await dbg(() => ISyMusicDebug.loaded());
  await longPressRow(page, '.row[data-play]:has-text("Tono Agudo")');
  await page.click('.menu [data-m=fav]'); await settle(300);
  await longPressRow(page, '.row[data-play]:has-text("Tono Agudo")');
  await page.click('.menu [data-m=edit]'); await settle(300);
  await page.fill('.edit-f input[name=title]', 'Testarudo Y Al Rescate'); await page.fill('.edit-f input[name=artist]', 'Tino El Pingüino');
  check('hoja de edición: archivo editable por defecto en MP3', await page.isChecked('.edit-f input[name=file]'));
  await shot(page, '07-editar-metadatos');
  const tEdit0 = await dbg(() => document.querySelector('#audio').currentTime);
  await page.click('.edit-f button:not([type=button])');
  await page.waitForFunction((old) => ISyMusicDebug.loaded().id !== old, before5.id, { timeout: 15000 });
  await settle(800);
  const E5 = await dbg(() => ({ ...ISyMusicDebug.loaded(), mini: document.querySelector('#mini .t').textContent, ms: navigator.mediaSession?.metadata?.title, msA: navigator.mediaSession?.metadata?.artist, paused: document.querySelector('#audio').paused, t: document.querySelector('#audio').currentTime, n: ISyMusicDebug.tracks(), toast: document.querySelector('#toast').textContent }));
  check('editar: SHA recalculado, la pista sigue siendo la misma en cola/reproductor', E5.id !== before5.id && E5.id === E5.cur && E5.n === 4, `${before5.id.slice(0, 8)} -> ${E5.id.slice(0, 8)} · ${E5.toast}`);
  check('editar: título/artista nuevos en reproductor y Media Session', E5.title === 'Testarudo Y Al Rescate' && E5.mini === 'Testarudo Y Al Rescate' && (E5.ms === undefined || (E5.ms === 'Testarudo Y Al Rescate' && E5.msA === 'Tino El Pingüino')), JSON.stringify(E5));
  check('editar: la reproducción no se corta', !E5.paused && E5.t > tEdit0, `${tEdit0.toFixed(1)} -> ${E5.t.toFixed(1)}`);
  const rec = await page.evaluate(async (id) => {
    const db = await new Promise((r) => { const q = indexedDB.open('isymusic'); q.onsuccess = () => r(q.result); });
    const get = (s, k) => new Promise((r) => { const q = db.transaction(s).objectStore(s).get(k); q.onsuccess = () => r(q.result); });
    const t = await get('tracks', id); const st = await get('kv', 'state'); const pend = await get('kv', 'rehash');
    return { fav: t?.fav, prev: t?.prevIds, artist: t?.artist, hist: st?.history?.[0], pend: pend ?? null };
  }, E5.id);
  check('editar: favorito, historial y SHA anterior migrados; sin migración pendiente', rec.fav === true && rec.prev?.[0] === before5.id && rec.hist === E5.id && rec.pend === null, JSON.stringify(rec));
  // El archivo nuevo, leído desde el almacenamiento de la app, lleva las etiquetas.
  const tagOK = await page.evaluate(async (id) => {
    const { loadAudio, db } = await import('./db.js'); const { readMeta } = await import('./meta.js');
    const f = await loadAudio(await db.get('tracks', id)); const m = await readMeta(new File([f], 'x.mp3'));
    return m.title + ' / ' + m.artist;
  }, E5.id);
  check('editar: etiquetas ID3 escritas en el archivo guardado', tagOK === 'Testarudo Y Al Rescate / Tino El Pingüino', tagOK);
  await page.click('.row[data-play] >> text=Tono Medio'); await page.waitForFunction(() => ISyMusicDebug.loaded().title === 'Tono Medio', null, { timeout: 8000 }); await settle(800);
  const files = await page.evaluate(async () => { try { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('isymusic-audio'); const n = []; for await (const k of d.keys()) n.push(k); return n; } catch (e) { return ['ERR ' + e.message]; } });
  check('editar: audio viejo borrado al cambiar de pista (sin huérfanos)', !files.includes(before5.id) && files.includes(E5.id) && files.length === 4, files.map((x) => x.slice(0, 8)).join(','));
  await page.setInputFiles('#picker', [join(aud, 'tono-agudo.mp3')]); await settle(1200);
  check('reimportar el archivo original sin editar no lo duplica (alias de SHA)', (await dbg(() => ISyMusicDebug.tracks())) === 4);
  await tab('library'); await page.click('[data-seg=artists]').catch(() => {}); await settle(300);
  check('editar: agrupado por artista actualizado', await page.isVisible('text=Tino El Pingüino'));
  await page.click('[data-seg=songs]').catch(() => {}); await settle(300);

  // La tira se reconstruye tras cada toque. La opción seleccionada debe quedar a la vista.
  for (const seg of ['folders', 'favs', 'songs']) {
    await page.click('[data-seg=' + seg + ']');
    await page.waitForSelector('[data-seg=' + seg + '].on');
    check('Biblioteca mantiene visible ' + seg, await dbg(() => {
      const chip = document.querySelector('[data-seg].on');
      const rect = chip.getBoundingClientRect(), strip = chip.parentElement.getBoundingClientRect();
      return rect.left >= strip.left && rect.right <= strip.right && chip.getAttribute('aria-pressed') === 'true';
    }));
  }
  await tab('search');
  await page.fill('#q', 'Pingüino');
  await page.click('#results [data-open=artist]');
  await page.click('[data-act=back]');
  await page.waitForSelector('#results [data-open=artist]');
  check('Volver desde artista recupera Buscar y la consulta', await page.inputValue('#q') === 'Pingüino');
  await page.fill('#q', ''); await settle(150);
  await tab('home');
  await page.click('#mini [data-act=toggle]');
  const statusMatches = () => {
    const paused = document.querySelector('#audio').paused;
    return document.querySelector('.atelier-kicker').textContent === (paused ? 'EN PAUSA' : 'SONANDO AHORA');
  };
  await settle(200);
  check('Inicio refleja el cambio de reproducción', await dbg(statusMatches));
  await page.click('#mini [data-act=toggle]'); await settle(250);
  check('Inicio recupera el estado al alternar de nuevo', await dbg(statusMatches));
  await tab('library');

  // ---------- 5b. Constelación sonora 3D (Discovery) ----------
  // Aquí suena música: arriba está el minirreproductor y las opciones se abren desde Conversaciones.
  await tab('chat'); await page.click('#music-chat [aria-label=Conversaciones]'); await page.click('#music-chat dialog >> text=Opciones del chat'); await page.click('#music-chat [data-tab-jump=discovery]'); await settle(900);
  await page.locator('.c3d-canvas').scrollIntoViewIfNeeded(); await settle(500);
  const C3 = await dbg(() => ISyMusicDebug.visual().constellation);
  check('Discovery monta la constelación 3D (lienzo vivo, núcleo + capas reales)', C3 && C3.nodes >= 3 && C3.edges >= 2 && C3.frames > 3, JSON.stringify(C3));
  const cbox = await page.locator('.c3d-canvas').boundingBox();
  await page.mouse.move(cbox.x + cbox.width * 0.3, cbox.y + cbox.height * 0.5); await page.mouse.down();
  await page.mouse.move(cbox.x + cbox.width * 0.7, cbox.y + cbox.height * 0.45, { steps: 6 }); await page.mouse.up(); await settle(500);
  const pk = await dbg(() => ISyMusicDebug.c3dPick('library_artist') || ISyMusicDebug.c3dPick('genre'));
  if (pk) { await page.mouse.click(cbox.x + pk.x, cbox.y + pk.y); await settle(700); }
  const C3b = await dbg(() => ({ sel: ISyMusicDebug.visual().constellation?.selected, card: !document.querySelector('.c3d-card').hidden, txt: document.querySelector('.c3d-card b')?.textContent }));
  check('tocar un nodo lo selecciona y abre su tarjeta', !!pk && C3b.sel === pk.id && C3b.card && !!C3b.txt, JSON.stringify({ pk, ...C3b }));
  await shot(page, '05b-constelacion-3d');
  const genreSelect = page.locator('[data-genre-filter]');
  check('Discovery reconoce las dos etiquetas del M4A', await genreSelect.locator('option[value^="g:"]').count() === 2);
  await genreSelect.selectOption('g:techno');
  await page.waitForSelector('#genreSongs .row');
  check('el filtro de género lista solo canciones de ese género', await page.locator('#genreSongs .row').count() === 1 && (await page.locator('#genreSongs .row').innerText()).includes('Tono Grave'));
  await genreSelect.selectOption('missing');
  await page.waitForSelector('[data-act=readGenres]');
  check('se pueden revisar las canciones sin género', !(await page.locator('#genreSongs').innerText()).includes('Tono Grave'));
  await genreSelect.selectOption('');

  // ---------- 6. DSP retirado de la PWA (vuelve con isymusic.ipa) ----------
  // Usuario que tenía el ecualizador activado: su ajuste se conserva, pero no se crea ningún AudioContext.
  await page.evaluate(() => new Promise((res, rej) => { const r = indexedDB.open('isymusic'); r.onerror = rej; r.onsuccess = () => { const tx = r.result.transaction('kv', 'readwrite'); tx.objectStore('kv').put({ on: true, gains: [6,5,4,2,0,0,0,0,0,0], preamp: -6, preset: 'Bajos' }, 'eq'); tx.oncomplete = () => { r.result.close(); res(); }; tx.onerror = rej; }; }));
  await page.reload(); await page.waitForFunction(() => !!window.ISyMusicDebug, null, { timeout: 15000 }); await settle(800);
  check('ajuste del ecualizador guardado se conserva', (await dbg(() => ISyMusicDebug.eqSaved())).preset === 'Bajos');
  await tab('settings'); await settle(300);
  check('Ajustes sin sección de ecualizador', (await page.locator('[data-act=eqToggle]').count()) === 0);
  await tab('library'); await page.click('.row[data-play] >> text=Tono Grave'); await page.waitForFunction(() => { const a = document.querySelector('#audio'); return a.currentTime > 0.3 && !a.paused; }, null, { timeout: 10000 });
  const st = await page.evaluate(() => ({ engine: ISyMusicDebug.engine(), route: ISyMusicDebug.dspRoute(), muted: document.querySelector('#audio').muted, shadows: document.querySelectorAll('audio').length }));
  check('con EQ guardado activo: motor directo, sin AudioContext ni audio sombra', st.engine === 'HTMLAudioElement directo' && !st.route.enabled && st.route.context === 'none' && !st.muted && st.shadows === 1, JSON.stringify(st));
  const hide = (h) => page.evaluate((h) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); }, h);
  const bgT0 = await page.evaluate(() => document.querySelector('#audio').currentTime);
  await hide(true); await settle(1500); await hide(false); await settle(1500);
  const bgBack = await page.evaluate(() => { const a = document.querySelector('#audio'); return { t: a.currentTime, paused: a.paused, muted: a.muted }; });
  check('salir y volver a la app: el audio sigue avanzando sin saltos atrás', !bgBack.paused && !bgBack.muted && bgBack.t > bgT0 + 2 && bgBack.t < bgT0 + 6, JSON.stringify({ bgT0, ...bgBack }));
  await page.evaluate(() => { delete document.hidden; });

  // ---------- 6b. mantener presionado (toque real vía CDP: touchStart → espera → touchEnd) ----------
  {
    const cdp = await ctx.newCDPSession(page);
    const center = async (sel) => { const b = await page.locator(sel).first().boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: p.x, y: p.y }] });
    const hold = async (sel, ms = 700, dy = 0) => { const p = await center(sel); await touch('touchStart', p); for (let i = 1; dy && i <= 4; i++) { await settle(30); await touch('touchMove', { x: p.x, y: p.y + (dy * i) / 4 }); } await settle(ms); await touch('touchEnd', { x: p.x, y: p.y + dy }); await settle(350); };
    await tab('library'); await page.evaluate(() => document.querySelector('#view').scrollTo(0, 0));
    const before = await dbg(() => ISyMusicDebug.loaded().id);
    // «Tono Agudo» se renombró en la sección de edición: se localiza por su id (SHA nuevo).
    const agudo = E5.id;
    await hold(`.row[data-play="${agudo}"]`);
    const m1 = await page.evaluate(() => ({ open: !!document.querySelector('.menu'), text: document.querySelector('.menu')?.textContent || '', sel: String(getSelection()) }));
    await shot(page, '08-menu-cancion-toque-largo');
    check('toque largo en una canción abre su menú (sin selección de texto)', m1.open && m1.text.includes('Reproducir ahora') && m1.text.includes('Reproducir a continuación') && m1.sel === '', JSON.stringify({ ...m1, text: m1.text.slice(0, 120) }));
    check('soltar tras el toque largo no reproduce la canción ni cierra el menú', (await dbg(() => ISyMusicDebug.loaded().id)) === before && m1.open);
    await page.click('.menu [data-m=next]'); await settle(300);
    const q1 = await dbg(() => ISyMusicDebug.queue());
    check('«Reproducir a continuación» desde el menú de toque largo', q1.ids[q1.qi + 1] === agudo, JSON.stringify({ qi: q1.qi, next: q1.ids[q1.qi + 1]?.slice(0, 8) }));
    await hold('.row[data-play]:has-text("Tono Medio")', 700, 60);
    check('arrastrar (scroll) no abre el menú', !(await page.evaluate(() => !!document.querySelector('.menu'))));
    await page.click('.chip[data-seg=artists]'); await settle(300);
    await hold('.tile[data-open=artist]');
    const m2 = await page.evaluate(() => document.querySelector('.menu')?.textContent || '');
    await shot(page, '09-menu-artista-toque-largo');
    check('toque largo en un artista abre menú de reproductor', /Reproducir en aleatorio/.test(m2) && /Añadir al final de la cola/.test(m2) && /canci(ón|ones)/.test(m2), m2.slice(0, 140));
    const n0 = (await dbg(() => ISyMusicDebug.queue())).ids.length;
    await page.click('.menu [data-m=last]'); await settle(300);
    const q2 = await dbg(() => ISyMusicDebug.queue());
    check('artista completo añadido a la cola sin duplicar la que suena', q2.ids.length >= n0 && new Set(q2.ids).size === q2.ids.length, `${n0} -> ${q2.ids.length}`);
    check('seguimos en Artistas (el soltar no abrió el artista)', await page.isVisible('.chip.on[data-seg=artists]'));
    await hold('#mini');
    const m3 = await page.evaluate(() => document.querySelector('.menu')?.textContent || '');
    check('toque largo en el mini player: menú con Abrir reproductor y Ver cola', /Abrir reproductor/.test(m3) && /Ver cola/.test(m3) && /(Pausar|Reanudar)/.test(m3), m3.slice(0, 140));
    check('el mini player no se abrió al soltar', !(await page.evaluate(() => document.querySelector('#player').classList.contains('open'))));
    await page.click('.menu [data-m=open]'); await settle(500);
    check('«Abrir reproductor» abre el reproductor', await page.evaluate(() => document.querySelector('#player').classList.contains('open')));
    await page.click('#player [data-act=pMenu]'); await settle(150); await page.click('#player .p-menu [data-act=close]'); await settle(400);
    await tab('search');
    const us = await page.evaluate(() => ({ tile: getComputedStyle(document.querySelector('.tile')).webkitUserSelect || getComputedStyle(document.querySelector('.tile')).userSelect, input: getComputedStyle(document.querySelector('#q')).webkitUserSelect || getComputedStyle(document.querySelector('#q')).userSelect }));
    check('tarjetas sin selección de texto; el buscador sigue editable', us.tile === 'none' && us.input !== 'none', JSON.stringify(us));
    await page.click('#q'); await page.keyboard.type('Tono'); await settle(300);
    check('escribir en el buscador funciona', (await page.inputValue('#q')) === 'Tono');
    await page.fill('#q', ''); await page.dispatchEvent('#q', 'input'); await settle(200);
    await cdp.detach();
  }

  // ---------- 6c. duplicados: tocar una copia pide confirmación y la quita ----------
  {
    await page.setInputFiles('#picker', [join(aud, 'tono-medio-copia.mp3')]);
    await page.waitForFunction(() => ISyMusicDebug.tracks() === 5 && !document.querySelector('.importing'), null, { timeout: 15000 });
    await tab('settings'); await page.click('[data-pref=library]'); await page.click('[data-act=dupes]'); await settle(300);
    await page.click('.menu [data-ddel]:has-text("tono-medio-copia")'); await settle(300);
    const conf = await page.evaluate(() => ({ gone: document.querySelector('.dupe-cmp .gone')?.textContent || '', stay: document.querySelector('.dupe-cmp .stay')?.textContent || '', btn: !!document.querySelector('.menu [data-m=del]') }));
    await shot(page, '10-duplicado-confirmar');
    check('tocar un duplicado muestra qué copia se quita y cuál se conserva', conf.btn && conf.gone.includes('tono-medio-copia') && conf.stay.includes('tono-medio.mp3'), JSON.stringify(conf));
    await page.click('.menu [data-m=cancel]'); await settle(300);
    check('Cancelar no borra nada', (await dbg(() => ISyMusicDebug.tracks())) === 5);
    await page.evaluate(() => document.querySelectorAll('.menu').forEach((m) => m.remove()));
    await page.click('[data-act=dupes]'); await settle(300);
    await page.click('.menu [data-ddel]:has-text("tono-medio-copia")'); await settle(300);
    await page.click('.menu [data-m=del]'); await settle(800);
    const left = await page.evaluate(() => ({ n: ISyMusicDebug.tracks(), menus: document.querySelectorAll('.menu').length }));
    check('confirmar quita solo esa copia', left.n === 4 && left.menus === 0, JSON.stringify(left));
  }

  // ---------- 7. Ajustes con identidad ----------
  await tab('settings'); await page.click('[data-pref=advanced]'); await page.evaluate(() => { const v = document.querySelector('#view'); v.scrollTop = v.scrollHeight; }); await settle(400);
  await shot(page, '01-ajustes-build');
  const appText = await page.textContent('.group.diag');
  check('Ajustes muestra SHA, caché, SW, almacenamiento y motor', appText.includes('a1a1a1a') && appText.includes('isymusic-shell-2.0.0-a1a1a1a') && /Motor de audio\s*HTMLAudioElement directo/.test(appText) && /Almacenamiento(OPFS|IndexedDB)/.test(appText.replace(/\s+/g, '')), appText.replace(/\s+/g, ' ').slice(0, 400));
  check('etiqueta corregida: IndexedDB ya no figura como motor de audio', !/Motor de audio\s*IndexedDB/.test(appText));

  // ---------- 8. SW no intercepta otros proyectos ----------
  const other = await page.evaluate(async () => { const a = await (await fetch('/Other/x.txt')).text(); const b = await (await fetch('/Other/x.txt')).text(); return { a, b, cached: !!(await caches.match('/Other/x.txt')) }; });
  check('SW no intercepta ni cachea /Other/ del mismo origen', other.a !== other.b && !other.cached, JSON.stringify(other));

  // ---------- 9. actualización A -> B sin pérdida ----------
  await page.evaluate(() => document.querySelector('#audio').play()).catch(() => {}); // que suene durante la detección
  const before = await page.evaluate(async () => { const a = document.querySelector('#audio'); a.currentTime = 12.3; await new Promise((r) => setTimeout(r, 400));
    const n = await new Promise((res) => { const r = indexedDB.open('isymusic'); r.onsuccess = () => { const q = r.result.transaction('tracks').objectStore('tracks').count(); q.onsuccess = () => res(q.result); }; });
    return { n, pos: a.currentTime, id: ISyMusicDebug.loaded().id, playing: !a.paused }; });
  current = B; // publicar build B
  await page.click('[data-pref-back]'); await page.click('[data-pref=updates]');
  await page.click('[data-act=updCheck]');
  await page.waitForFunction(() => ISyMusicDebug.update().waiting, null, { timeout: 20000 });
  await settle(500);
  check('build B detectado como disponible sin recargar sola mientras suena', (await dbg(() => ISyMusicDebug.build.sha)) === SHA_A && !(await page.isHidden('#upd')));
  await shot(page, '06-actualizacion-disponible');
  const nav = page.waitForEvent('load', { timeout: 20000 });
  await page.click('#upd [data-act=updApply]'); await nav; await settle(1500);
  const after = await page.evaluate(async () => { const a = document.querySelector('#audio');
    const n = await new Promise((res) => { const r = indexedDB.open('isymusic'); r.onsuccess = () => { const q = r.result.transaction('tracks').objectStore('tracks').count(); q.onsuccess = () => res(q.result); }; });
    return { sha: ISyMusicDebug.build.sha, n, pos: a.currentTime, id: ISyMusicDebug.loaded().id, caches: await caches.keys() }; });
  check('tras aplicar: build B activo', after.sha === SHA_B, after.caches.join(','));
  check('biblioteca intacta tras actualizar (IndexedDB)', after.n === before.n && after.n === 4, `${before.n} -> ${after.n}`);
  check('pista y posición restauradas', after.id === before.id && Math.abs(after.pos - before.pos) < 2.5, `${before.id?.slice(0, 8)}@${before.pos.toFixed(1)} -> ${after.id?.slice(0, 8)}@${after.pos.toFixed(1)}`);
  check('caché antigua eliminada, solo la de B', after.caches.length === 1 && after.caches[0].endsWith('b2b2b2b'));
  await tab('settings'); await page.evaluate(() => { const v = document.querySelector('#view'); v.scrollTop = v.scrollHeight; }); await settle(300);
  await shot(page, '07-ajustes-tras-actualizar');

  // ---------- 10. biblioteca grande: renderizado incremental vs build previo ----------
  await page.evaluate(async () => {
    const db = await new Promise((res) => { const r = indexedDB.open('isymusic'); r.onsuccess = () => res(r.result); });
    const tx = db.transaction('tracks', 'readwrite'); const s = tx.objectStore('tracks');
    for (let i = 0; i < 5000; i++) s.put({ id: 'synthetic-' + i, title: 'Pista sintética ' + i, artist: 'Artista ' + (i % 300), album: 'Álbum ' + (i % 500), duration: 180, format: 'mp3', size: 1, fileName: 'x.mp3', addedAt: i, storage: 'idb', plays: 0 });
    await new Promise((r) => (tx.oncomplete = r));
  });
  const measureLib = async (url) => {
    const p = await ctx.newPage(); await p.goto(url); await p.waitForFunction(() => document.querySelector('#splash.out'), null, { timeout: 20000 }); await p.waitForTimeout(800);
    const r = await p.evaluate(async () => { const t0 = performance.now(); document.querySelector('#tabs [data-tab=library]').click();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return { ms: +(performance.now() - t0).toFixed(1), rows: document.querySelectorAll('.row[data-play]').length }; });
    await p.close(); return r;
  };
  const libNew = await measureLib(APP);
  const libOld = await measureLib(ORIGIN + '/old/');
  R.metrics.library5000 = { v2: libNew, previous_2a02dfc: libOld, note: 'tiempo desde el toque en Biblioteca hasta 2 frames; Chromium headless' };
  check('biblioteca de 5004 pistas: renderizado incremental', libNew.rows <= 300, JSON.stringify(R.metrics.library5000));
  await page.evaluate(async () => { const db = await new Promise((res) => { const r = indexedDB.open('isymusic'); r.onsuccess = () => res(r.result); });
    const tx = db.transaction('tracks', 'readwrite'); const s = tx.objectStore('tracks'); for (let i = 0; i < 5000; i++) s.delete('synthetic-' + i); await new Promise((r) => (tx.oncomplete = r)); });

  // ---------- 11. migración real v7 (2a02dfc) -> V2 en el mismo scope ----------
  {
    const mctx = await browser.newContext({ viewport: iphone.viewport, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'es-ES' });
    const mp = await mctx.newPage(); const merr = []; mp.on('pageerror', (e) => merr.push(e.message));
    current = OLD;
    await mp.goto(APP); await mp.evaluate(() => navigator.serviceWorker.ready);
    // v7 recarga su propia página en controllerchange (clients.claim): esperar a que eso termine
    // antes de nuestra recarga, si no ambas navegaciones chocan (ERR_ABORTED intermitente).
    await mp.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 }); await mp.waitForLoadState('load'); await mp.waitForTimeout(600);
    await mp.reload(); await mp.waitForTimeout(1200);
    await mp.setInputFiles('#picker', [join(aud, 'tono-agudo.mp3'), join(aud, 'tono-medio.mp3')]);
    await mp.waitForFunction(() => !document.querySelector('.importing') && document.body.innerText.includes('Tono'), null, { timeout: 20000 }); await mp.waitForTimeout(800);
    const legacy = await mp.evaluate(async () => ({ caches: await caches.keys(), v2: !!window.ISyMusicDebug }));
    current = A; // se publica V2
    const reloaded = mp.waitForEvent('load', { timeout: 25000 });
    await mp.reload(); // navegación: el navegador revisa sw.js; la página v7 recarga al cambiar de controlador
    await reloaded; await mp.waitForFunction(() => !!window.ISyMusicDebug, null, { timeout: 25000 }).catch(() => {});
    const mig = await mp.evaluate(async () => ({ v2: !!window.ISyMusicDebug, sha: window.ISyMusicDebug?.build.sha, tracks: window.ISyMusicDebug?.tracks(), caches: await caches.keys() }));
    check('migración v7 -> V2 sin borrar datos: build V2 activo y biblioteca intacta', !legacy.v2 && legacy.caches.includes('isymusic-shell-v7') && mig.v2 && mig.sha === SHA_A && mig.tracks === 2 && !mig.caches.includes('isymusic-shell-v7'), JSON.stringify({ legacy, mig, merr }));
    await mctx.close(); current = B;
  }

  // ---------- 11b. barra A–Z con biblioteca grande: mantener agranda, arrastrar hasta la Z ----------
  {
    const zctx = await browser.newContext({ viewport: iphone.viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-ES' });
    const zp = await zctx.newPage(); zp.on('pageerror', (e) => R.consoleErrors.push('az pageerror: ' + e.message));
    await zp.goto(APP); await zp.waitForFunction(() => document.querySelector('#splash.out'), null, { timeout: 20000 });
    await zp.evaluate(() => new Promise((res, rej) => { // 312 pistas solo-catálogo (sin audio): 12 por letra
      const r = indexedDB.open('isymusic'); r.onerror = () => rej(r.error);
      r.onsuccess = () => { const tx = r.result.transaction('tracks', 'readwrite'); const st = tx.objectStore('tracks'); let n = 0;
        for (const L of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') for (let i = 0; i < 12; i++) st.put({ id: `az-${L}-${i}-`.padEnd(64, 'x'), title: `${L}${L.toLowerCase()} canción ${i}`, artist: 'Prueba', album: '', duration: 60, addedAt: ++n, folder: 'AZ' });
        tx.oncomplete = () => { r.result.close(); res(); }; tx.onerror = () => rej(tx.error); };
    }));
    await zp.reload(); await zp.waitForFunction(() => document.querySelector('#splash.out'), null, { timeout: 20000 });
    await zp.click('#tabs [data-tab=library]'); await zp.waitForTimeout(400);
    const rail = await zp.locator('#azrail').boundingBox();
    const y0 = rail.y + rail.height / 2;
    await zp.mouse.move(rail.x + rail.width / 2, y0); await zp.mouse.down(); await zp.waitForTimeout(450);
    const big = await zp.evaluate(() => ({ big: document.querySelector('#azrail').classList.contains('big'), bubble: !document.querySelector('#azbubble').hidden }));
    const railBig = await zp.locator('#azrail').boundingBox();
    await zp.mouse.move(railBig.x + railBig.width / 2, railBig.y + railBig.height - 4, { steps: 8 }); await zp.waitForTimeout(250);
    await shot(zp, '09-indice-az-z');
    const Z = await zp.evaluate(() => { const v = document.querySelector('#view'), vt = v.getBoundingClientRect().top + parseFloat(getComputedStyle(v).paddingTop);
      const first = [...document.querySelectorAll('.row[data-play]')].find((r) => r.getBoundingClientRect().bottom > vt + 2);
      return { bubble: document.querySelector('#azbubble').textContent, first: first?.querySelector('.tx b').textContent, rows: document.querySelectorAll('.row[data-play]').length }; });
    await zp.mouse.up(); await zp.waitForTimeout(250);
    const after = await zp.evaluate(() => ({ big: document.querySelector('#azrail').classList.contains('big'), bubble: !document.querySelector('#azbubble').hidden, sel: String(getSelection()) }));
    check('A–Z: mantener pulsado agranda la barra y arrastrar hasta la Z salta a la Z (pinta filas pendientes)', big.big && big.bubble && railBig.height >= rail.height && Z.bubble === 'Z' && /^Zz canción 0$/.test(Z.first) && Z.rows === 312 && !after.big && !after.bubble && after.sel === '', JSON.stringify({ rail: Math.round(rail.height), railBig: Math.round(railBig.height), big, Z, after }));
    await zctx.close();
  }

  // ---------- 11c. YouTube oficial M1 (sin red real: IFrame API inyectado, player visible >= 200x200, sin doble audio) ----------
  {
    await tab('library');
    await page.click('.row[data-play] >> text=Tono Grave');
    await page.waitForFunction(() => !document.querySelector('#audio').paused, null, { timeout: 10000 });
    await tab('search');
    await page.click('[data-search-src=youtube]'); await settle(250);
    await page.fill('#q', 'https://youtu.be/dQw4w9WgXcQ');
    await page.click('.yt-go'); await settle(250);
    const cardOk = await dbg(() => ({
      badge: document.querySelector('.yt-badge')?.textContent || '',
      hasChannel: !!document.querySelector('[data-yt=channel]'),
      officialHref: document.querySelector('.yt-actions a')?.getAttribute('href') || '',
      localStillPlaying: !document.querySelector('#audio').paused,
    }));
    check('YouTube M1: pegar enlace sin API key abre ficha oficial con enlace a canal y a YouTube', /YouTube \(oficial\)/.test(cardOk.badge) && cardOk.hasChannel && /youtube\.com\/watch\?v=dQw4w9WgXcQ/.test(cardOk.officialHref), JSON.stringify(cardOk));
    await page.click('[data-yt=channel]'); await settle(200);
    const chOk = await dbg(() => /Canal · YouTube/.test(document.querySelector('.yt-badge')?.textContent || ''));
    check('YouTube M1: enlace de canal abre vista interna de canal', chOk);
    await page.click('[data-yt=closeChannel]'); await settle(200);
    await page.evaluate(() => {
      window.__YT_LOAD_API = async () => ({
        Player: class FakeYT {
          constructor(el, opts) {
            this.el = el; this.opts = opts;
            el.textContent = 'YouTube Official Player (stub E2E)';
            setTimeout(() => { opts.events?.onReady?.(); opts.events?.onStateChange?.({ data: 1 }); }, 30);
          }
          playVideo() { this.opts.events?.onStateChange?.({ data: 1 }); }
          pauseVideo() { this.opts.events?.onStateChange?.({ data: 2 }); }
          destroy() { this.el.textContent = ''; }
        },
      });
    });
    await page.click('[data-yt=play]'); await settle(300);
    await shot(page, '10-youtube-m1');
    const playBox = await page.locator('.yt-player-wrap').boundingBox();
    const afterPlay = await dbg(() => ({ localPaused: document.querySelector('#audio').paused, yt: ISyMusicDebug.ytState() }));
    check('YouTube M1: player oficial visible (>=200x200) y pausa audio local (sin doble audio)', !!playBox && playBox.width >= 200 && playBox.height >= 200 && afterPlay.localPaused && afterPlay.yt.playing && afterPlay.yt.playerState === 'playing', JSON.stringify({ playBox, afterPlay }));
    await page.click('[data-yt=closePlayer]'); await settle(200);
    const closedOk = await dbg(() => !ISyMusicDebug.ytState().playing && !!document.querySelector('.yt-cover-card'));
    check('YouTube M1: cerrar reproductor vuelve a ficha de portada sin reproducción oculta', closedOk);
    await page.click('[data-search-src=local]'); await settle(200);
  }

  // ---------- 13. UI: ··· en la fila que suena, metadatos extremos y escenario a todo el ancho ----------
  {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.click('#tabs button[data-tab="home"]'); await settle(200);
    await page.setInputFiles('#picker', ['inner.m4a', 'kannibals.m4a', 'tu.m4a', 'massive.m4a', 'emoji.m4a'].map((f) => join(aud, f)));
    await settle(3500);
    await page.click('#tabs button[data-tab="library"]'); await settle(1200);

    // FIX-01: la fila que suena pierde el ··· visible; el resto lo conserva
    await page.evaluate(() => { const r = [...document.querySelectorAll('#view .row[data-play] .rowhit')].find((x) => /KANNIBALS/.test(x.getAttribute('aria-label') || '')); r && r.click(); });
    await page.waitForFunction(() => !document.querySelector('#audio').paused, null, { timeout: 8000 }); await settle(600);
    const MORE = await dbg(() => {
      const cur = document.querySelector('#view .row.cur .more'), other = document.querySelector('#view .row[data-play]:not(.cur) .more');
      const a = getComputedStyle(cur), b = getComputedStyle(other);
      const r = cur.getBoundingClientRect();
      return { curOp: a.opacity, curPE: a.pointerEvents, otherOp: b.opacity, box: `${Math.round(r.width)}x${Math.round(r.height)}`, focusable: cur.tabIndex, ariaHidden: cur.getAttribute('aria-hidden'), rowW: Math.round(document.querySelector('#view .row.cur').getBoundingClientRect().width) };
    });
    check('FIX-01 ··· oculto en la fila que suena (sigue enfocable, caja intacta)', MORE.curOp === '0' && MORE.curPE === 'none' && MORE.otherOp === '1' && MORE.box === '44x44' && MORE.focusable === 0 && MORE.ariaHidden === null, JSON.stringify(MORE));

    // toque largo abre el menú; toque normal no
    await longPressRow(page, '#view .row.cur');
    const LP = await dbg(() => ({ menu: !!document.querySelector('.menu'), items: document.querySelectorAll('.menu button.mi').length }));
    check('FIX-01 toque largo en la fila que suena sigue abriendo el menú', LP.menu && LP.items > 8, JSON.stringify(LP));
    await page.keyboard.press('Escape'); await settle(300);
    const TAP = await dbg(() => ({ menu: !!document.querySelector('.menu') }));
    check('FIX-01 soltar el toque largo no deja menú abierto tras Escape', !TAP.menu);

    // cambiar de pista devuelve el ··· a la fila anterior
    await page.evaluate(() => { const r = [...document.querySelectorAll('#view .row[data-play] .rowhit')].find((x) => /Tino El Ping/.test(x.getAttribute('aria-label') || '')); r && r.click(); });
    await settle(900);
    const REST = await dbg(() => { const prev = [...document.querySelectorAll('#view .row[data-play]:not(.cur) .more')]; return { op: prev.map((m) => getComputedStyle(m).opacity).slice(0, 3), menu: !!document.querySelector('.menu') }; });
    check('FIX-01 al cambiar de pista el ··· reaparece en la anterior', REST.op.every((o) => o === '1') && !REST.menu, JSON.stringify(REST));

    // FIX-02: contención de metadatos extremos (390 y 320, tres modos)
    const contain = async () => page.evaluate(() => {
      const rows = [...document.querySelectorAll('#view .row[data-play]')];
      const bad = [];
      for (const r of rows) {
        const t = r.querySelector('.tx b'), d = r.querySelector('.dur');
        if (!d) continue;
        const rt = t?.getBoundingClientRect(), rd = d.getBoundingClientRect(), rr = r.getBoundingClientRect();
        // Invasión real = las cajas se cruzan en los dos ejes (en mosaico la duración vive sobre la portada).
        if (rt && rt.right > rd.left + 1 && rt.bottom > rd.top + 1 && rt.top < rd.bottom - 1) bad.push({ why: 'título invade duración', right: Math.round(rt.right), durLeft: Math.round(rd.left), ty: Math.round(rt.top), dy: Math.round(rd.top) });
        if (rr.right > document.documentElement.clientWidth + 1) bad.push({ why: 'fila fuera de pantalla', right: Math.round(rr.right) });
        for (const el of r.querySelectorAll('.tx > b, .tx > span, .mosaic-badge')) {
          const re = el.getBoundingClientRect();
          if (re.left < rr.left - 1 || re.right > rr.right + 1) bad.push({ why: 'texto fuera de tarjeta', text: el.textContent.slice(0,40) });
        }
        const badge = r.querySelector('.mosaic-badge');
        if (badge) {
          const rb = badge.getBoundingClientRect(), cover = r.querySelector('.cover').getBoundingClientRect();
          if (rb.left < cover.left || rb.right > cover.right || rb.right > rd.left - 2 || rd.right > cover.right) bad.push({ why: 'etiqueta invade duración o portada', text: badge.textContent.slice(0,40) });
        }
      }
      return { rows: rows.length, bad: bad.slice(0, 4), doc: document.documentElement.scrollWidth - document.documentElement.clientWidth, view: document.getElementById('view').scrollWidth - document.getElementById('view').clientWidth };
    });
    const metadataCases = [];
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 }); await settle(200);
      for (const mode of ['compact', 'mosaic', 'vinyl']) {
        await page.locator(`.lib-mode-btn[data-lib-view="${mode}"]`).click(); await settle(250);
        const C = await contain();
        if (mode === 'mosaic') await shot(page, `15-mosaico-${width}`);
        const selected = await page.locator(`.lib-mode-btn[data-lib-view="${mode}"]`).getAttribute('aria-pressed');
        metadataCases.push({ width, mode, selected, ...C });
        check(`FIX-02 ${mode} a ${width}: modo real, filas y contención`, selected === 'true' && C.rows >= 5 && C.bad.length === 0 && C.doc === 0 && C.view === 0, JSON.stringify(C));
      }
    }
    R.metrics.metadataCases = metadataCases;
    await page.locator('.lib-mode-btn[data-lib-view="compact"]').click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#view .rowhit').filter({ hasText: 'THE INNER MAN' }).first().click(); await settle(900);
    await page.evaluate(() => document.getElementById('mini')?.click()); await settle(700);
    const fallback = await dbg(async () => {
      const img = document.querySelector('#player .p-cover img'), src = img?.src;
      const blob = src ? await (await fetch(src)).blob() : null;
      const logo = await (await fetch('icons/icon-512.png')).blob();
      const hash = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))].join(',');
      const { db: storage } = await import(new URL('db.js', location.href).href);
      const track = (await storage.all('tracks')).find((t) => t.id === ISyMusicDebug.loaded().cur);
      const persistedCover = await storage.get('covers', track.id);
      return { same: blob && await hash(blob) === await hash(logo), bg: getComputedStyle(document.querySelector('.p-bg')).backgroundImage.includes(src), gen: document.querySelector('.p-cover').classList.contains('gen'), hasCover: track.hasCover, persisted: !!persistedCover };

    });
    check('sin portada: logo local exacto en reproductor y fondo, sin iniciales', fallback.same && fallback.bg && !fallback.gen && !fallback.hasCover && !fallback.persisted, JSON.stringify(fallback));
    await page.evaluate(() => document.querySelector('#player .p-env-dock [data-vis-env="sound_spectrum"]').click()); await settle(300);
    check('sin portada: el logo alimenta el material reactivo', await dbg(() => ISyMusicDebug.visual().coverFx.mode === 'spectrum' && ISyMusicDebug.visual().coverFx.frames > 0));
    await shot(page, '14-gatito-sin-portada');
    await page.evaluate(() => { document.querySelector('#audio').loop = true; });
    const scenes = [];
    for (const [width, height] of [[390, 844], [390, 797], [320, 568], [844, 390], [1280, 900]]) {
      await page.setViewportSize({ width, height });
      for (const env of ['liquid_crystal', 'sound_spectrum', 'procedural_smoke', 'editorial_minimal']) {
        const before = await page.evaluate((id) => {
          const frames = ISyMusicDebug.visual().coverFx.frames;
          document.querySelector(`#player .p-env-dock [data-vis-env="${id}"]`).click();
          return frames;
        }, env);
        // setViewportSize puede resolverse antes del ResizeObserver y del repintado.
        // Exigir un cuadro nuevo con las medidas pedidas antes de leer el lienzo.
        await page.waitForFunction(({ width, height, env, before }) => {
          const { environment, coverFx } = ISyMusicDebug.visual();
          const surface = coverFx.surface;
          return environment === env && coverFx.frames > before &&
            Math.abs(surface.width - width) < 1 && Math.abs(surface.height - height) < 1;
        }, { width, height, env, before }, { timeout: 8000 });
        const S = await dbg(async () => {
          const c = document.querySelector('.p-cover-fx'), r = c.getBoundingClientRect(), cover = document.querySelector('.p-cover').getBoundingClientRect();
          // Muestrea la capa que contiene la foto, incluida la malla WebGL antes de que el navegador la componga.
          const mesh = document.querySelector('.p-cover-relief:not([hidden])');
          const probe = document.createElement('canvas');
          probe.width = c.width; probe.height = c.height;
          const ctx = probe.getContext('2d');
          if (mesh) {
            const start = ISyMusicDebug.visual().coverFx.frames;
            const deadline = performance.now() + 4000;
            while (ISyMusicDebug.visual().coverFx.frames === start && performance.now() < deadline)
              await new Promise(requestAnimationFrame);
            const m = mesh.getBoundingClientRect();
            ctx.drawImage(mesh, (m.x-r.x)*c.width/r.width, (m.y-r.y)*c.height/r.height, m.width*c.width/r.width, m.height*c.height/r.height);
          } else ctx.drawImage(c, 0, 0);
          const pixels = ctx.getImageData(0, 0, c.width, c.height).data;
          let left = 0, right = 0;
          for (let y = 0; y < c.height; y++) { if (pixels[(y * c.width) * 4 + 3]) left++; if (pixels[(y * c.width + c.width - 1) * 4 + 3]) right++; }
          const ancestors = []; for (let p = c.parentElement; p; p = p.parentElement) ancestors.push(p.className || p.id || p.tagName);
          return { x: r.x, w: r.width, h: r.height, buffer: [c.width, c.height], parent: c.parentElement.className, ancestors, left, right, cover: { w: cover.width, h: cover.height }, fx: ISyMusicDebug.visual().coverFx };
        });
        scenes.push({ width, height, env, ...S });
        const coverSquare = height < 480 || Math.abs(S.cover.w - S.cover.h) < 4;
        check(`FIX-03 ${env} ${width}×${height}: plano sin recorte y buffer acotado`, S.parent === 'p-stage' && !S.ancestors.includes('p-main') && S.x === 0 && Math.abs(S.w - width) < 1 && Math.abs(S.h - height) < 1 && Math.max(...S.buffer) <= 960 && coverSquare, JSON.stringify({ parent: S.parent, rect: [S.x, S.w, S.h], buffer: S.buffer, cover: S.cover }));
        if (env === 'liquid_crystal') check(`FIX-03 píxeles visibles en ambos extremos ${width}×${height}`, S.left > Math.min(S.buffer[1], S.fx.surface.side * S.buffer[0] / S.w) * 0.80 && S.right > Math.min(S.buffer[1], S.fx.surface.side * S.buffer[0] / S.w) * 0.80, JSON.stringify({ left: S.left, right: S.right, height: S.buffer[1] }));
      }
      await shot(page, `13-superficie-${width}x${height}`);
    }
    R.metrics.playerScenes = scenes;
    await page.setViewportSize({ width: 390, height: 844 }); await settle(200);
    // El menú no desaparece mientras alguien lo lee; teclado y lector comparten la selección.
    await page.click('#player .p-mode');
    await settle(100);
    check('ambientes: foco en seleccionado y lista sobria vertical', await dbg(() => document.activeElement.getAttribute('aria-checked') === 'true' && getComputedStyle(document.querySelector('.p-env-dock')).flexDirection === 'column' && !document.querySelector('.p-mode-glyph')));
    await page.keyboard.press('End'); await page.keyboard.press('Enter');
    check('ambientes: teclado elige último y devuelve foco', await dbg(() => ISyMusicDebug.visual().environment === 'editorial_minimal' && document.querySelector('.p-env-dock').hidden && document.activeElement.matches('.p-mode')));
    await page.click('#player .p-mode'); await page.keyboard.press('Escape');
    check('ambientes: Escape cierra lista y conserva reproductor', await dbg(() => document.querySelector('.p-env-dock').hidden && document.querySelector('#player').classList.contains('open') && document.activeElement.matches('.p-mode')));
    await page.click('#player .p-mode'); await shot(page, '13-lista-ambientes'); await page.keyboard.press('Escape');
    await page.click('#player [data-act=pMenu]'); await settle(150); await page.click('#player .p-menu [data-act=close]'); await settle(400);
  }

  // ---------- 12. safe areas ----------
  const css = readFileSync(join(ROOT, 'web/app.css'), 'utf8'), html = readFileSync(join(ROOT, 'web/index.html'), 'utf8');
  check('safe areas: viewport-fit=cover y env(safe-area-inset-*) en vista, nav, reproductor y banner', /viewport-fit=cover/.test(html) && /safe-area-inset-top/.test(css) && /safe-area-inset-bottom/.test(css) && /#upd\{[^}]*--st/.test(css));
} catch (e) {
  check('E2E sin excepción', false, e.stack || String(e));
  await shot(page, 'zz-fallo').catch(() => {});
} finally {
  R.consoleErrors = R.consoleErrors.filter((t) => !/favicon|Failed to load resource: the server responded with a status of 404/.test(t));
  check('sin errores de JavaScript en consola', R.consoleErrors.length === 0, R.consoleErrors.slice(0, 5).join(' | '));
  R.finishedAt = new Date().toISOString(); R.passed = R.checks.filter((c) => c.ok).length; R.total = R.checks.length;
  writeFileSync(join(OUT, 'results.json'), JSON.stringify(R, null, 2));
  console.log(`\n${R.passed}/${R.total} checks E2E`);
  // Cierra primero las páginas con audio/SW; después el proceso y sus conexiones HTTP.
  await Promise.all(browser.contexts().map((context) => context.close()));
  await browser.close(); server.closeAllConnections(); await new Promise((resolve) => server.close(resolve));
  rmSync(tmp, { recursive: true, force: true }); // builds y audio de esta corrida: no se acumulan en /tmp
  process.exitCode = R.passed === R.total ? 0 : 1;
}
