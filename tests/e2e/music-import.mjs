// Run directly with node. Exercise the installed app's UI with a mock media picker and digital silence.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { resolve, sep } from 'node:path';

const audio = execFileSync('ffmpeg', ['-nostdin','-v','error','-f','lavfi','-i','anullsrc=r=44100:cl=stereo',
  '-t','1','-c:a','aac','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1']);
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--mute-audio'] });
try {
  const page = await browser.newPage({ viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  page.setDefaultTimeout(8000);
  const errors = [], alerts = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', async dialog => { alerts.push(dialog.message()); await dialog.accept(); });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const path = resolve('web', url.pathname.slice(1) || 'index.html');
    if (url.origin !== 'https://music.test' || !path.startsWith(resolve('web') + sep)) return route.abort();
    return route.fulfill({path});
  });
  await page.addInitScript(({size, data}) => {
    window.mode = 'cancel';
    window.calls = [];
    window.webkit = {messageHandlers:{isymusic:{postMessage: async ({m}) => {
      if (m.startsWith('music.')) calls.push(m);
      switch (m) {
        case 'hello': return {musicImport: !location.search, state: {state: {}, log: []}};
        case 'models.profiles': return [];
        case 'audio.state': return {state: {}, log: []};
        case 'music.pick':
          if (mode === 'deny') throw Error('PERMISSION|Sin acceso');
          return {session:'batch', tracks:mode === 'cancel' ? [] : [{title:'Prueba local', id:'9876543210123456789'}]};
        case 'music.export': return {size, artist:'Silencio', album:'Prueba'};
        case 'music.read': return data;
        default: return null;
      }
    }}}};
  }, {size: audio.length, data: audio.toString('base64')});
  const open = async (suffix = '') => {
    await page.goto('https://music.test/' + suffix);
    await page.waitForFunction(() => window.ISyMusicDebug && document.querySelector('#splash.out'));
    await page.click('[data-tab=library]');
  };
  const select = async mode => {
    await page.evaluate(m => { window.mode = m; }, mode);
    await page.click('.top [data-act=import]');
    await page.click('[data-from=music]');
  };
  await open();
  await select('cancel');
  await select('deny');
  await select('ok');
  await page.waitForFunction(() => ISyMusicDebug.tracks() === 1 && calls.includes('music.close'));
  await select('again');
  await page.waitForFunction(() => calls.filter(c => c === 'music.close').length === 2);
  assert.equal(await page.evaluate(() => calls.filter(c => c === 'music.export').length), 1);
  const tracks = await page.evaluate(async () => {
    const {db, loadAudio} = await import('/db.js');
    return Promise.all((await db.all('tracks')).map(async t => [t.title, t.artist, t.musicID, (await loadAudio(t)).size]));
  });
  assert.deepEqual(tracks, [['Prueba local', 'Silencio', '9876543210123456789', audio.length]]);
  assert.deepEqual(alerts, ['PERMISSION · Sin acceso']);
  await open('?older');
  const chooser = page.waitForEvent('filechooser');
  await page.click('.top [data-act=import]');
  await chooser;
  assert.deepEqual(errors, []);
  console.log('OK · cancel, deny, import, metadata, persisted audio, duplicate, legacy picker');
} finally { await browser.close(); }
