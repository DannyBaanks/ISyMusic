// Álbumes ordenados y separados, bibliotecas anteriores y portada original.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export async function testAlbums(browser, app, dir, check) {
  mkdirSync(dir, { recursive: true });
  const files = [];
  const make = (name, tags, cover) => {
    const path = join(dir, name);
    files.push(path);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-t', '2', '-i', 'anullsrc',
      ...(cover ? ['-i', 'web/icons/icon-180.png', '-map', '0', '-map', '1', '-c:v', 'png', '-disposition:v', 'attached_pic'] : []),
      ...Object.entries(tags).flatMap(([k, v]) => ['-metadata', k + '=' + v]), path]);
  };
  const names = ['Zeta', 'Delta', 'Mango', 'Alfa', 'Kilo', 'Beta'];
  names.forEach((title, i) => make(title + '.m4a', { title, artist: 'Banda', album: 'Ordenado', track: `${i + 1}/6` }));
  make('ana.mp3', { title: 'De Ana', artist: 'Ana', album: 'Greatest Hits', track: 1 });
  make('beto.mp3', { title: 'De Beto', artist: 'Beto', album: 'Greatest Hits', track: 1 });
  make('portada.m4a', { title: 'Con Portada', artist: 'Ana' }, true);

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(app);
    await page.setInputFiles('#picker', files.sort()); // orden de importación distinto al de las pistas
    await page.waitForFunction((n) => ISyMusicDebug.tracks() === n && !document.querySelector('.importing'), files.length);
    const titles = () => page.$$eval('#view .row .tx b', (all) => all.map((el) => el.textContent));
    const openAlbums = async () => { await page.click('#tabs [data-tab=library]'); await page.click('[data-seg=albums]'); };
    const openAlbum = async (i, name) => { await page.locator('#view [data-open=album]', { hasText: name }).nth(i).click(); await page.waitForSelector('#view [data-act=back]'); };
    await openAlbums();
    await openAlbum(0, 'Ordenado');
    const order = await titles();
    await page.click('#view [data-act=playCtx]');
    await page.waitForFunction(() => ISyMusicDebug.loaded().title === 'Zeta');
    check('el álbum se muestra y suena en el orden de sus pistas', order.join() === names.join(), order.join());
    await page.click('#view [data-act=back]');
    const same = [];
    for (const i of [0, 1]) { await openAlbum(i, 'Greatest Hits'); same.push(await titles()); await page.click('#view [data-act=back]'); }
    check('dos álbumes con el mismo título se abren por separado', JSON.stringify(same) === '[["De Ana"],["De Beto"]]', JSON.stringify(same));

    // Biblioteca creada antes de guardar el número de pista.
    await page.evaluate(() => new Promise((resolve) => {
      const open = indexedDB.open('isymusic');
      open.onsuccess = () => {
        const tx = open.result.transaction('tracks', 'readwrite'), store = tx.objectStore('tracks');
        store.getAll().onsuccess = (e) => { for (const t of e.target.result) { delete t.trackNo; delete t.discNo; store.put(t); } };
        tx.oncomplete = () => { open.result.close(); resolve(); };
      };
    }));
    await page.reload();
    await openAlbums();
    await openAlbum(0, 'Ordenado');
    const recovered = await page.waitForFunction((want) => [...document.querySelectorAll('#view .row .tx b')].map((el) => el.textContent).join() === want,
      names.join(), { timeout: 15000 }).then(() => true, () => false);
    check('una biblioteca anterior recupera el orden sin reimportar', recovered, (await titles()).join());
    await page.click('#view [data-act=back]');

    await page.click('[data-seg=songs]');
    const cover = () => page.evaluate(() => new Promise((resolve) => {
      const open = indexedDB.open('isymusic');
      open.onsuccess = () => {
        const tx = open.result.transaction(['tracks', 'covers']);
        tx.objectStore('tracks').getAll().onsuccess = (e) => {
          const t = e.target.result.find((x) => x.title === 'Con Portada');
          tx.objectStore('covers').get(t.id).onsuccess = (c) => { open.result.close(); resolve([t.hasCover, t.coverSource ?? null, c.target.result?.size ?? 0]); };
        };
      };
    }));
    const menu = async (item) => { await page.locator('#view .row', { hasText: 'Con Portada' }).locator('[data-menu]').click(); await page.click(`.menu [data-m=${item}]`); };
    const before = await cover();
    const chooser = page.waitForEvent('filechooser');
    await menu('cover');
    await (await chooser).setFiles('web/icons/icon-512.png');
    await page.waitForSelector('#toast:has-text("Portada actualizada")');
    const changed = await cover();
    await menu('orig');
    await page.waitForTimeout(800);
    const after = await cover();
    check('volver a los datos originales recupera la portada del archivo',
      changed[1] === 'user' && changed[2] !== before[2] && JSON.stringify(after) === JSON.stringify(before), JSON.stringify({ before, changed, after }));
  } finally { await ctx.close(); }
}

/** Chat tras un corte: el borrador solo queda si el mensaje no obtuvo respuesta. */
export async function testDraft(page, check) {
  const drafts = await page.evaluate(async () => {
    const { createChatPage } = await import('./chat.js');
    const song = { id: 1, title: 'T', artist: 'A', album: 'D' }, result = [];
    for (const arrived of [true, false]) {
      // The same question already has an older answer in this thread.
      const old = [{ role: 'user', text: 'hola' }, { role: 'assistant', text: 'antes' }];
      let messages = old;
      const c = createChatPage({
        list: () => [song], cur: () => song, norm: String, searchKey: (x) => x.title, playing: () => false,
        audio: new Audio(), coverHTML: () => '', hydrate: () => {}, linked: () => true,
        request: async (action) => {
          if (action === 'ask') {
            if (arrived) messages = [...old, { role: 'user', text: 'hola' }, { role: 'assistant', text: 'ya' }];
            throw Error('network');
          }
          return { state: 'connected', web: true, thread: { id: 'one', entries: [], messages } };
        },
      });
      document.querySelector('#view').replaceChildren(c.root);
      c.enter();
      const until = async (ready) => {
        for (let i = 0; !ready(); i++) {
          if (i > 200) throw Error('Chat sin respuesta: ' + ready);
          await new Promise((r) => setTimeout(r, 25));
        }
      };
      const answers = () => c.root.querySelectorAll('.answer').length;
      const input = c.root.querySelector('footer textarea');
      await until(() => answers() === 1);
      input.value = 'hola';
      input.dispatchEvent(new Event('input'));
      c.root.querySelector('form').requestSubmit();
      await until(() => c.root.querySelector('.chat-note button'));
      result.push(input.value);
      c.root.querySelector('.chat-note button').click();
      await until(() => !c.root.querySelector('.chat-note').textContent && answers() === (arrived ? 2 : 1));
      result.push(input.value);
      c.leave();
    }
    return result;
  });
  check('Chat retira el borrador si la respuesta sí llegó y lo conserva si no', JSON.stringify(drafts) === '["hola","","hola","hola"]', JSON.stringify(drafts));
}
