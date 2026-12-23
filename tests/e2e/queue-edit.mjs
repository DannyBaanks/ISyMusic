// Editar la cola (quitar, arrastrar, teclado, menú ···) y saltar canciones que no se pueden leer.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export async function testQueueEdit(browser, app, dir, check, out) {
  mkdirSync(dir, { recursive: true });
  const names = ['Uno', 'Dos', 'Tres', 'Cuatro', 'Cinco', 'Seis'];
  const files = names.map((title, i) => {
    const path = join(dir, title + '.m4a');
    execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=f=${200 + i * 90}:d=30`, '-metadata', 'title=' + title, '-metadata', 'artist=Banda', path]);
    return path;
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  const page = await ctx.newPage(); page.setDefaultTimeout(10000);
  const ready = () => page.waitForFunction(() => window.ISyMusicDebug && document.querySelector('#splash.out'));
  const idb = (fn, arg) => page.evaluate(`(async()=>{const m=await import('./db.js');return (${fn})(m,${JSON.stringify(arg ?? null)})})()`);
  const plays = (t) => page.waitForFunction((x) => ISyMusicDebug.loaded().title === x && !document.querySelector('#audio').paused, t);
  const setQueue = async (qi, extra = {}) => {
    await idb(async ({ db }, { names, qi, extra }) => {
      const id = Object.fromEntries((await db.all('tracks')).map((t) => [t.title, t.id])), queue = names.map((n) => id[n]);
      await db.put('kv', { queue, qi, trackId: queue[qi], history: [], repeat: 'off', ...extra }, 'state');
    }, { names, qi, extra });
    await page.goto('about:blank'); await page.goto(app); await ready();
  };
  const order = () => idb(async ({ db }, _) => { const t = new Map((await db.all('tracks')).map((x) => [x.id, x.title])); return ISyMusicDebug.queue().ids.map((i) => t.get(i)).join(' '); });
  const shot = (n) => out && page.screenshot({ path: join(out, n + '.png') });
  try {
    await page.goto(app); await ready();
    await page.setInputFiles('#picker', files);
    await page.waitForFunction(() => ISyMusicDebug.tracks() === 6 && !document.querySelector('.importing'));
    await page.goto('about:blank'); await page.goto(app); await ready(); await setQueue(0);
    await page.click('#mini .mini-open'); await page.click('.p-foot [data-act=queue]'); await page.click('.q-toggle');
    await shot('20-cola-editar');

    await page.click('.q-row:has-text("Tres") .q-del');
    check('editar cola: quitar una canción y el foco pasa a la siguiente', (await order()) === 'Uno Dos Cuatro Cinco Seis' && await page.evaluate(() => /Cuatro/.test(document.activeElement.getAttribute('aria-label'))), await order());

    const cdp = await ctx.newCDPSession(page), at = async (n) => { const b = await page.locator(`.q-row:has-text("${n}") .q-grip`).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
    const a = await at('Seis'), z = await at('Dos');
    await touch('touchStart', a);
    for (let i = 1; i <= 8; i++) { await touch('touchMove', { x: a.x, y: a.y + ((z.y - a.y) * i) / 8 }); await page.waitForTimeout(16); }
    await shot('21-cola-arrastrar');
    await touch('touchEnd'); await page.waitForTimeout(200);
    check('editar cola: arrastrar con el dedo reordena', (await order()) === 'Uno Seis Dos Cuatro Cinco', await order());

    await page.focus('.q-row:has-text("Seis") .q-grip'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowUp');
    check('editar cola: las flechas mueven y conservan el foco', (await order()) === 'Uno Dos Seis Cuatro Cinco' && await page.evaluate(() => /Mover Seis/.test(document.activeElement.getAttribute('aria-label'))), await order());
    await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp');
    check('editar cola: nada pasa por encima de la que suena', (await order()) === 'Uno Seis Dos Cuatro Cinco', await order());

    await page.click('.q-toggle');
    await page.click('.q-next .row:has-text("Dos") .more'); await page.click('.menu [data-m=unq]');
    check('··· en la cola: «Quitar de la cola»', (await order()) === 'Uno Seis Cuatro Cinco', await order());
    await page.waitForTimeout(800); await page.goto('about:blank'); await page.goto(app); await ready();
    check('la cola editada se conserva al reabrir', (await order()) === 'Uno Seis Cuatro Cinco', await order());

    // Saltar: Dos pierde su audio y Tres está dañada; al avanzar suena Cuatro. Elegida a mano, explica el fallo.
    await idb(async ({ db, removeAudio }) => {
      const t = Object.fromEntries((await db.all('tracks')).map((x) => [x.title, x]));
      for (const n of ['Dos', 'Tres']) await removeAudio(t[n].id, t[n].storage);
      await db.put('blobs', new Blob([new Uint8Array(9000).fill(7)], { type: 'audio/mp4' }), t.Tres.id); await db.put('tracks', { ...t.Tres, storage: 'idb' });
    });
    await setQueue(0);
    await page.click('#mini [data-act=toggle]'); await plays('Uno');
    await page.click('#mini [data-act=next]'); await plays('Cuatro');
    check('al avanzar salta las canciones que no se pueden leer', /No pude leer «Tres»\. Sigue «Cuatro»/.test(await page.textContent('#toast')) && (await page.evaluate(() => ISyMusicDebug.errors().length)) >= 2, await page.textContent('#toast'));
    await page.evaluate(() => { document.querySelector('#audio').currentTime = 0; });
    await page.evaluate(() => document.querySelector('#player [data-act=prev]').click()); await plays('Uno');
    check('hacia atrás también las salta', true);
    await page.click('#tabs [data-tab=library]'); await page.click('.row[data-play]:has-text("Dos") .rowhit');
    await page.waitForFunction(() => !document.querySelector('.p-err').hidden); await page.waitForTimeout(400);
    check('elegida a mano se queda en ella y explica el fallo', (await page.evaluate(() => ISyMusicDebug.loaded().title)) === 'Dos' && /ya no está en la app/.test(await page.evaluate(() => document.querySelector('.p-err').textContent)));

    // Todas rotas: se detiene en vez de dar vueltas.
    await idb(async ({ db, removeAudio }) => { for (const t of await db.all('tracks')) await removeAudio(t.id, t.storage); });
    await setQueue(0, { repeat: 'all' });
    const before = await page.evaluate(() => ISyMusicDebug.errors().length);
    await page.click('#mini [data-act=next]'); await page.waitForFunction(() => /Me detuve aquí/.test(document.querySelector('#toast').textContent)); await page.waitForTimeout(500);
    const n = (await page.evaluate(() => ISyMusicDebug.errors().length)) - before;
    check('si fallan varias seguidas se detiene', n === 6, String(n));
  } finally { await ctx.close(); }
}
