// Regresiones de la inspección de diciembre de 2026: listas de origen, cola larga, audio perdido,
// respaldo, pausa sin red y reproductor oficial al cambiar de pestaña.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export async function testRegressions(browser, app, dir, check) {
  mkdirSync(dir, { recursive: true });
  const files = ['Uno', 'Dos', 'Tres'].map((title, i) => {
    const path = join(dir, title + '.m4a');
    execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=f=${200 + i * 90}:d=60`, '-metadata', 'title=' + title, '-metadata', 'artist=Banda', path]);
    return path;
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); page.setDefaultTimeout(10000);
  const ready = () => page.waitForFunction(() => window.ISyMusicDebug && document.querySelector('#splash.out'));
  const tab = (t) => page.click(`#tabs [data-tab=${t}]`);
  const idb = (fn, arg) => page.evaluate(`(async()=>{const m=await import('./db.js');return (${fn})(m,${JSON.stringify(arg ?? null)})})()`);
  const queue = () => page.evaluate(() => ISyMusicDebug.queue());
  const title = () => page.evaluate(() => ISyMusicDebug.loaded().title);
  const plays = (t) => page.waitForFunction((x) => ISyMusicDebug.loaded().title === x && !document.querySelector('#audio').paused, t);
  try {
    await page.route(/^https:\/\//, async (r) => { await new Promise((x) => setTimeout(x, 250)); await r.fulfill({ json: { recordings: [], results: [] }, headers: { 'access-control-allow-origin': '*' } }).catch(() => {}); });
    await page.goto(app); await ready();
    await page.setInputFiles('#picker', files);
    await page.waitForFunction(() => ISyMusicDebug.tracks() === 3 && !document.querySelector('.importing'));

    // ··· → Reproducir ahora conserva la lista donde se tocó.
    await tab('library');
    await page.click('.row[data-play]:has-text("Tres") .more'); await page.click('.menu [data-m=now]'); await plays('Tres');
    check('··· → «Reproducir ahora» deja la lista como cola', (await queue()).ids.length === 3);

    // La tarjeta de Inicio toca lo que muestra aunque no esté entre las recién añadidas.
    const uno = await idb(async ({ db }) => {
      const t = (await db.all('tracks')).find((x) => x.title === 'Uno');
      for (let i = 0; i < 13; i++) await db.put('tracks', { ...t, id: 'nueva' + i, title: 'Nueva ' + i, addedAt: Date.now() + i });
      return t.id;
    });
    await page.goto('about:blank'); await page.goto(app); await ready();
    await idb(({ db }, id) => db.put('kv', { queue: [], qi: -1, history: [id] }, 'state'), uno);
    await page.reload(); await ready();
    await page.click('.atelier-hero'); await plays('Uno');
    check('la tarjeta de Inicio reproduce la canción que muestra', (await title()) === 'Uno');

    // Cola larga: se pinta por bloques, crece al bajar y pausar no la rehace.
    await idb(async ({ db }, id) => {
      const t = await db.get('tracks', id), ids = [id];
      for (let i = 0; i < 600; i++) { await db.put('tracks', { ...t, id: 'q' + i, title: 'Pista ' + i }); ids.push('q' + i); }
      await db.put('kv', { queue: ids, qi: 0, trackId: id, history: [] }, 'state');
    }, uno);
    await page.evaluate(() => localStorage.setItem('isy.vis.quality.v1', 'dynamic'));
    await page.goto('about:blank'); await page.goto(app); await ready();
    await page.click('#mini .mini-open'); await page.click('.p-foot [data-act=queue]');
    const Q = await page.evaluate(async () => {
      const sheet = document.querySelector('.p-sheet'), rows = () => sheet.querySelectorAll('.q-next .row').length, first = rows();
      sheet.scrollTop = sheet.scrollHeight; await new Promise((r) => setTimeout(r, 400));
      const grown = rows(), node = sheet.querySelector('.q-next .row'); sheet.scrollTop = 3000;
      document.querySelector('.p-compact [data-act=toggle]').click(); await new Promise((r) => setTimeout(r, 400));
      return { first, grown, scroll: sheet.scrollTop, same: node.isConnected };
    });
    check('cola de 600: por bloques, y pausar conserva el lugar', Q.first < 200 && Q.grown > Q.first && Q.scroll === 3000 && Q.same, JSON.stringify(Q));
    await page.click('.q-next .row[data-qi="5"] .more'); await page.click('.menu [data-m=now]'); await plays('Pista 4');
    const jump = await queue();
    check('··· en la cola salta a esa canción sin rehacer la cola', jump.qi === 5 && jump.ids.length === 601, JSON.stringify({ qi: jump.qi, n: jump.ids.length }));

    // Si el sistema quita el contexto WebGL, el fondo sigue en 2D y vuelve al recuperarlo.
    await page.click('.p-sheet [data-act=sheetClose]'); await page.click('#player .p-mode'); await page.click('.p-env-dock :text("Plasma")');
    const renders = (r) => page.waitForFunction((x) => ISyMusicDebug.visual().stage.renderer === x, r);
    await renders('gl');
    await page.evaluate(() => { window.__lose = document.querySelector('.p-stage-gl').getContext('webgl').getExtension('WEBGL_lose_context'); __lose.loseContext(); });
    await renders('2d'); await page.evaluate(() => __lose.restoreContext()); await renders('gl');
    check('el fondo animado sobrevive a perder el contexto WebGL', true);

    // Audio perdido: reimportar el archivo lo recupera con favoritos incluidos.
    await idb(async ({ db, removeAudio }, id) => {
      for (const t of await db.all('tracks')) if (!/^(q|nueva)\d/.test(t.id)) { await removeAudio(t.id, t.storage); await db.put('tracks', { ...t, fav: true, album: '' }); } else await db.del('tracks', t.id);
      await db.put('kv', { queue: [], qi: -1, history: [] }, 'state');
    }, uno);
    await page.goto('about:blank'); await page.goto(app); await ready();
    await page.setInputFiles('#picker', files.slice(0, 2)); await page.waitForFunction(() => /recuperada/.test(document.querySelector('#toast').textContent));
    const fixed = await idb(async ({ db, loadAudio }) => { const out = []; for (const t of await db.all('tracks')) out.push([t.title, t.fav, !!(await loadAudio(t).catch(() => null))]); return out.sort(); });
    check('reimportar recupera el audio perdido sin duplicar ni perder favoritos', JSON.stringify(fixed) === '[["Dos",true,true],["Tres",true,false],["Uno",true,true]]', JSON.stringify(fixed));

    // Buscar datos se reanuda solo cuando vuelve la red.
    await tab('settings'); await page.click('[data-pref=library]'); await page.click('[data-act=enrichMissing]');
    await ctx.setOffline(true); await page.waitForFunction(() => /En pausa/.test(document.querySelector('[data-pref-page=library]').textContent));
    await ctx.setOffline(false); await page.waitForFunction(() => /100%/.test(document.querySelector('[data-pref-page=library]').textContent), null, { timeout: 25000 });
    check('buscar datos se reanuda al volver internet', true);

    // Respaldo: el color elegido a mano vuelve y lo reciente queda arriba.
    const B = await idb(async ({ db }) => {
      const [a, b] = await db.all('tracks');
      const palette = { colors: [{ hex: '#C9A227', weight: 0.6 }, { hex: '#2F5D3A', weight: 0.3 }], roles: ['#C9A227', '#2F5D3A', '#101510'], selected: '#2F5D3A', manual: true };
      await db.put('kv', { queue: [], qi: -1, history: [a.id] }, 'state');
      return { a: a.id, b: b.id, json: JSON.stringify({ app: 'isymusic', version: 1, tracks: [{ id: a.id, fav: false, plays: 3, palette }], playlists: [], history: [b.id] }) };
    });
    await page.goto('about:blank'); await page.goto(app); await ready();
    await page.setInputFiles('#restore', { name: 'respaldo.json', mimeType: 'application/json', buffer: Buffer.from(B.json) });
    await page.waitForFunction(() => /Restaurado/.test(document.querySelector('#toast').textContent)); await page.waitForTimeout(900);
    const back = await idb(async ({ db }, id) => ({ sel: (await db.get('tracks', id)).palette?.selected, fav: (await db.get('tracks', id)).fav, history: (await db.get('kv', 'state')).history }), B.a);
    check('restaurar trae el color elegido, conserva los favoritos nuevos y deja arriba lo reciente', back.sel === '#2F5D3A' && back.fav && back.history.join() === [B.a, B.b].join(), JSON.stringify(back.sel));

    // YouTube: al salir de Buscar se cierra; al volver no queda un recuadro vacío.
    await page.evaluate(() => { window.__YT_LOAD_API = async () => ({ Player: class { constructor(el, o) { this.o = o; setTimeout(() => o.events.onReady(), 20); } playVideo() { this.o.events.onStateChange({ data: 1 }); } pauseVideo() {} getPlayerState() { return 1; } getCurrentTime() { return 5; } getIframe() { return document.querySelector('#yt-player-host'); } destroy() {} } }); });
    await tab('search'); await page.click('[data-search-src=youtube]'); await page.fill('#q', 'https://youtu.be/dQw4w9WgXcQ'); await page.click('.yt-go');
    await page.click('[data-yt=play]'); await page.waitForFunction(() => ISyMusicDebug.ytState().playerState === 'playing');
    await tab('library'); await tab('search');
    const yt = await page.evaluate(() => ({ ...ISyMusicDebug.ytState(), host: !!document.querySelector('#yt-player-host') }));
    check('YouTube se cierra al salir de Buscar y al volver ofrece reproducir', !yt.playing && !yt.host && yt.selected === 'dQw4w9WgXcQ', JSON.stringify(yt));
  } finally { await ctx.close(); }
}
