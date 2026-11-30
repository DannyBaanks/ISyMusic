// E2E reales en navegador (Playwright/Chromium, viewport móvil). No corre en CI: `node tests/e2e/run.mjs`.
// Sirve web/ bajo /ISyMusic/ (como GitHub Pages), con builds A y B estampados, audio sintético de ffmpeg.
// Salida: tests/e2e/out/ (capturas + results.json). Una prueba en Chromium NO equivale a un iPhone físico.
import { createRequire } from 'node:module';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, cpSync, readFileSync, writeFileSync, mkdirSync, existsSync, statSync, } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';

const require = createRequire(import.meta.url);
const pwPath = (() => { try { return require.resolve('playwright'); } catch { return require.resolve('playwright', { paths: [execFileSync('npm', ['root', '-g']).toString().trim(), '/opt/node-tools/node_modules'] }); } })();
const { chromium, devices } = require(pwPath);
const PW_VERSION = require(join(pwPath, '..', 'package.json')).version;
const ROOT = resolve('.');
const OUT = join(ROOT, 'tests/e2e/out'); mkdirSync(OUT, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'isym-e2e-'));
const SHA_A = 'a1'.repeat(20), SHA_B = 'b2'.repeat(20);
function stage(name, sha, src = join(ROOT, 'web')) {
  const d = join(tmp, name); cpSync(src, join(d, 'web'), { recursive: true }); cpSync(join(ROOT, 'package.json'), join(d, 'package.json'));
  if (sha) execFileSync('node', [join(ROOT, 'scripts/stamp-build.mjs'), '--sha', sha], { cwd: d });
  return join(d, 'web');
}
const A = stage('A', SHA_A), B = stage('B', SHA_B);
let OLD = null;
try { const d = join(tmp, 'old'); mkdirSync(d); execFileSync('sh', ['-c', `git -C ${ROOT} archive 2a02dfc web | tar -x -C ${d}`]); OLD = join(d, 'web'); } catch {}

// audio sintético
const aud = join(tmp, 'audio'); mkdirSync(aud);
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);
ff('-f', 'lavfi', '-i', 'sine=f=110:d=40', '-f', 'lavfi', '-i', 'sine=f=3000:d=40', '-filter_complex', 'amix=inputs=2', '-i', join(ROOT, 'web/icons/icon-512.png'), '-map', '0', '-map', '2', '-c:a', 'aac', '-c:v', 'png', '-disposition:v', 'attached_pic',
  '-metadata', 'title=Tono Grave', '-metadata', 'artist=Sintético', '-metadata', 'album=QA V2', join(aud, 'tono-grave.m4a'));
ff('-f', 'lavfi', '-i', 'sine=f=880:d=40', '-metadata', 'title=Tono Agudo', '-metadata', 'artist=Sintético', join(aud, 'tono-agudo.mp3'));
ff('-f', 'lavfi', '-i', 'sine=f=440:d=40', '-metadata', 'title=Tono Medio', '-metadata', 'artist=Sintético', join(aud, 'tono-medio.mp3'));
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

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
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

  // ---------- 2. importación ----------
  await page.setInputFiles('#picker', ['tono-grave.m4a', 'tono-agudo.mp3', 'tono-medio.mp3', 'Testarudo Y Al Rescate (danado).mp3'].map((f) => join(aud, f)));
  await page.waitForFunction(() => ISyMusicDebug.tracks() >= 4 && !document.querySelector('.importing'), null, { timeout: 30000 });
  check('importación de 4 archivos sintéticos', (await dbg(() => ISyMusicDebug.tracks())) === 4);
  await page.setInputFiles('#picker', [join(aud, 'tono-medio.mp3')]); await settle(1200);
  check('reimportar no duplica (SHA-256)', (await dbg(() => ISyMusicDebug.tracks())) === 4);

  // ---------- 3. reproducción convencional ----------
  await tab('library');
  await page.click('.row[data-play] >> text=Tono Grave'); await page.waitForFunction(() => { const a = document.querySelector('#audio'); return a.currentTime > 0.3 && !a.paused; }, null, { timeout: 10000 });
  check('reproduce M4A sintético (modo directo)', true, await dbg(() => ISyMusicDebug.engine()));
  await page.click('#mini'); await settle(700); await shot(page, '02-reproductor');
  check('botón del visualizador visible en el reproductor', await page.isVisible('.orb-toggle'));
  await page.click('.orb-toggle'); await settle(500); await shot(page, '03-visualizador-requiere-dsp');
  check('sin DSP: el botón explica cómo activarlo', await page.isVisible('.menu >> text=El visualizador necesita Modo DSP'));
  await page.click('.menu [data-m=cancel]'); await page.click('#player [data-act=close]'); await settle(500);

  // ---------- 4. concurrencia real: ráfaga de selecciones ----------
  const titles = ['Tono Agudo', 'Tono Medio', 'Tono Grave', 'Tono Agudo', 'Tono Medio'];
  for (const t of titles) await page.click(`.row[data-play] >> text=${t}`, { delay: 0, noWaitAfter: true });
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
  await page.click('#player [data-act=close]'); await settle(400);

  // ---------- 5b. editar título y artista (archivo + SHA nuevo) mientras suena ----------
  await page.click('.row[data-play] >> text=Tono Agudo'); await page.waitForFunction(() => { const a = document.querySelector('#audio'); const l = ISyMusicDebug.loaded(); return l.title === 'Tono Agudo' && l.id === l.cur && a.currentTime > 0.5 && !a.paused; }, null, { timeout: 10000 });
  const before5 = await dbg(() => ISyMusicDebug.loaded());
  await page.click('.row[data-play]:has-text("Tono Agudo") .more'); await settle(300);
  await page.click('.menu [data-m=fav]'); await settle(300);
  await page.click('.row[data-play]:has-text("Tono Agudo") .more'); await settle(300);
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

  // ---------- 6. DSP + visualizador + métricas ----------
  await tab('settings'); await page.click('[data-act=eqToggle]'); await settle(500);
  await tab('library'); await page.click('.row[data-play] >> text=Tono Grave'); await page.waitForFunction(() => !document.querySelector('#audio').paused, null, { timeout: 8000 });
  await page.click('#mini'); await settle(500);
  const cdp = await ctx.newCDPSession(page); await cdp.send('Performance.enable');
  const task = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
  const frameProbe = (ms) => page.evaluate((ms) => new Promise((res) => { const ts = []; const t0 = performance.now(); const f = (t) => { ts.push(t); if (t - t0 < ms) requestAnimationFrame(f); else { const d = ts.slice(1).map((x, i) => x - ts[i]); d.sort((a, b) => a - b); res({ frames: ts.length, p50: d[Math.floor(d.length / 2)], p95: d[Math.floor(d.length * 0.95)], max: d[d.length - 1] }); } }; requestAnimationFrame(f); }), ms);
  const t0 = await task(); const fOff = await frameProbe(5000); const t1 = await task();
  await page.click('.orb-toggle'); await settle(300);
  await dbg(() => ISyMusicDebug.orbReset());
  const t2 = await task(); const fOn = await frameProbe(5000); const t3 = await task();
  const os = await dbg(() => ISyMusicDebug.orbStats());
  await shot(page, '05-visualizador');
  check('visualizador animando con DSP', await dbg(() => ISyMusicDebug.orbRunning()) && os.samples > 0, JSON.stringify(os));
  check('muestreo FFT ≤ 30 Hz', os.samples / os.seconds <= 31, `${(os.samples / os.seconds).toFixed(1)} Hz`);
  R.metrics.orb = { note: 'Chromium headless en contenedor Linux; no extrapolar a iPhone', taskSecPer5s_off: +(t1 - t0).toFixed(4), taskSecPer5s_on: +(t3 - t2).toFixed(4), framesOff: fOff, framesOn: fOn, orbStats: os, sampleHz: +(os.samples / os.seconds).toFixed(2) };
  await page.click('#player [data-act=toggle]'); await settle(300);
  check('en pausa el visualizador se detiene', !(await dbg(() => ISyMusicDebug.orbRunning())));
  await page.click('#player [data-act=toggle]'); await settle(300); await page.click('#player [data-act=close]'); await settle(500);
  check('reproductor cerrado: visualizador detenido', !(await dbg(() => ISyMusicDebug.orbRunning())));
  check('una sola instancia de AudioContext (motor DSP)', /Web Audio DSP \(running\)/.test(await dbg(() => ISyMusicDebug.engine())));
  // Segundo plano simulado (Chromium no suspende el contexto como iOS: aquí se valida la lógica, no WebKit).
  const hide = (h) => page.evaluate((h) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); }, h);
  const routeNow = () => page.evaluate(() => ({ ...ISyMusicDebug.dspRoute(), mainMuted: document.querySelector('#audio').muted, mainPaused: document.querySelector('#audio').paused }));
  const fgBefore = await routeNow();
  check('DSP visible: suena la ruta ecualizada (principal en mute)', fgBefore.route === 'dsp' && fgBefore.mainMuted && !fgBefore.mainPaused, JSON.stringify(fgBefore));
  await hide(true); const bg = await routeNow(); await settle(600); const bg2 = await routeNow();
  check('DSP al salir de la app: principal sin mute y sonando, sombra en pausa', bg.route === 'direct' && !bg.mainMuted && !bg2.mainPaused && bg2.shadowPaused, JSON.stringify(bg2));
  await hide(false); await page.waitForFunction(() => ISyMusicDebug.dspRoute().route === 'dsp', null, { timeout: 5000 }).catch(() => {});
  const fg = await routeNow();
  check('DSP al volver: ecualizador reanudado y sincronizado', fg.route === 'dsp' && fg.drift <= 0.25 && !fg.mainPaused, JSON.stringify(fg));
  await page.evaluate(() => { delete document.hidden; });

  // ---------- 7. Ajustes con identidad ----------
  await tab('settings'); await page.evaluate(() => { const v = document.querySelector('#view'); v.scrollTop = v.scrollHeight; }); await settle(400);
  await shot(page, '01-ajustes-build');
  const appText = await page.textContent('.group.diag');
  check('Ajustes muestra SHA, caché, SW, almacenamiento y motor', appText.includes('a1a1a1a') && appText.includes('isymusic-shell-2.0.0-a1a1a1a') && /Motor de audio\s*Web Audio DSP/.test(appText) && /Almacenamiento(OPFS|IndexedDB)/.test(appText.replace(/\s+/g, '')), appText.replace(/\s+/g, ' ').slice(0, 400));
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
  const libOld = OLD ? await measureLib(ORIGIN + '/old/') : null;
  R.metrics.library5000 = { v2: libNew, previous_2a02dfc: libOld, note: 'tiempo desde el toque en Biblioteca hasta 2 frames; Chromium headless' };
  check('biblioteca de 5004 pistas: renderizado incremental', libNew.rows <= 300, JSON.stringify(R.metrics.library5000));
  await page.evaluate(async () => { const db = await new Promise((res) => { const r = indexedDB.open('isymusic'); r.onsuccess = () => res(r.result); });
    const tx = db.transaction('tracks', 'readwrite'); const s = tx.objectStore('tracks'); for (let i = 0; i < 5000; i++) s.delete('synthetic-' + i); await new Promise((r) => (tx.oncomplete = r)); });

  // ---------- 11. migración real v7 (2a02dfc) -> V2 en el mismo scope ----------
  if (OLD) {
    const mctx = await browser.newContext({ viewport: iphone.viewport, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'es-ES' });
    const mp = await mctx.newPage(); const merr = []; mp.on('pageerror', (e) => merr.push(e.message));
    current = OLD;
    await mp.goto(APP); await mp.evaluate(() => navigator.serviceWorker.ready); await mp.reload(); await mp.waitForTimeout(1200);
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
  await browser.close(); server.close();
  process.exitCode = R.passed === R.total ? 0 : 1;
}
