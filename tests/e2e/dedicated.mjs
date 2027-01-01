// Dos sitios ficticios, sin tráfico externo ni datos del perfil del usuario.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, sep } from 'node:path';

const origin = 'https://music.example';
const legacy = 'https://dannybaanks.github.io';
const dir = mkdtempSync(tmpdir() + '/music-browser-') + '/ISyMusic';
execFileSync(process.execPath, ['scripts/build-dedicated.mjs', dir], {
  env: { ...process.env, GITHUB_SHA:'cafe123', ISYMUSIC_ORIGIN:origin }
});
const browser = await chromium.launch({ args:['--mute-audio'], executablePath:process.env.CHROME });
try {
  const context = await browser.newContext({serviceWorkers:'block'});
  await context.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.origin === legacy && u.pathname === '/other/') return route.fulfill({contentType:'text/html',body:'other'});
    if (![legacy, origin].includes(u.origin) || !u.pathname.startsWith('/ISyMusic/')) return route.abort();
    const file = resolve(dir, u.pathname.slice('/ISyMusic/'.length) || 'index.html');
    return file.startsWith(dir + sep) ? route.fulfill({path:file}) : route.abort();
  });
  const app = await context.newPage();
  await app.goto(origin + '/ISyMusic/');
  await app.waitForFunction(async () => (await indexedDB.databases()).some(d => d.name === 'isymusic'), null, {timeout:10000});
  const shell = origin + '/ISyMusic/index.html';
  await app.evaluate(async url => {
    localStorage.setItem('probe','private');
    await (await navigator.storage.getDirectory()).getFileHandle('probe',{create:true});
    await (await caches.open('isymusic-shell-test')).put(url,new Response('clean'));
  },shell);
  const sibling = await context.newPage();
  await sibling.goto(legacy + '/other/');
  assert.deepEqual(await sibling.evaluate(async url => {
    const before = [localStorage.getItem('probe'), await indexedDB.databases(),
      await (await navigator.storage.getDirectory()).getFileHandle('probe').catch(e => e.name),
      await caches.keys()];
    await (await caches.open('isymusic-shell-test')).put(url,new Response('other'));
    return before;
  },shell), [null, [], 'NotFoundError', []]);
  assert.equal(await app.evaluate(async url => (await caches.match(url)).text(), shell),'clean');
  await sibling.goto(legacy + '/ISyMusic/');
  await sibling.getByText('Esta copia está fuera').waitFor({ timeout:5000 });
  assert.deepEqual(await sibling.evaluate(() => indexedDB.databases()), []);
  console.log('OK: inicio, IndexedDB, OPFS, localStorage y Cache Storage');
} finally { await browser.close(); }
