// Barra de arriba del Chat: minirreproductor mientras suena; el modelo y el gatito en silencio.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export async function testChatTop(browser, app, dir, check) {
  mkdirSync(dir, { recursive: true });
  const files = ['Primera con un título larguísimo que no cabe en la barra', 'Segunda'].map((title, i) => {
    const path = join(dir, i + '.m4a');
    execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=f=${300 + i * 90}:d=60`, '-metadata', 'title=' + title, '-metadata', 'artist=Banda', path]);
    return path;
  });
  const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' }), page = await ctx.newPage(); page.setDefaultTimeout(12000);
  const ready = () => page.waitForFunction(() => window.ISyMusicDebug && document.querySelector('#splash.out'));
  try {
    await page.goto(app); await ready(); await page.setInputFiles('#picker', files);
    await page.waitForFunction(() => ISyMusicDebug.tracks() === 2 && !document.querySelector('.importing')); await page.reload(); await ready();
    await page.click('#tabs [data-tab=chat]');
    check('Chat en silencio: modelo y gatito, sin minirreproductor', await page.isVisible('.chat-model b') && await page.isVisible('.chat-cat') && await page.isHidden('.chat-player'));
    await page.click('#tabs [data-tab=library]'); await page.click('.row[data-play]:has-text("Primera") .rowhit');
    await page.waitForFunction(() => !document.querySelector('#audio').paused); await page.click('#tabs [data-tab=chat]');
    const fit = await page.evaluate(() => { const r = (s) => document.querySelector('#music-chat ' + s).getBoundingClientRect(), n = r('.chat-player [data-act=next]'), top = r('.chat-top'), out = r('header>.ic:last-child');
      return { title: document.querySelector('.chat-now .t').textContent, ok: n.right <= top.right && top.right <= out.left && top.height <= 50 && out.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth, now: r('.chat-now').width }; });
    check('Chat sonando: minirreproductor con portada en vez del modelo, y cabe a 320 px', fit.ok && fit.now >= 110 && /^Primera/.test(fit.title) && await page.isVisible('.chat-now .cover') && await page.isHidden('.chat-model') && await page.isHidden('.chat-cat'), JSON.stringify(fit));
    await page.click('.chat-player [data-act=next]'); await page.waitForFunction(() => document.querySelector('.chat-now .t').textContent === 'Segunda');
    await page.click('#music-chat [aria-label=Conversaciones]'); await page.click('#music-chat dialog >> text=Opciones del chat');
    check('las opciones del chat siguen a mano mientras suena', await page.isVisible('#music-chat dialog[open] >> text=Mis dispositivos')); await page.click('#music-chat dialog [aria-label=Cerrar]');
    await page.click('.chat-player [data-act=toggle]'); await page.waitForFunction(() => document.querySelector('#audio').paused); await page.waitForTimeout(600);
    const resume = await page.isVisible('.chat-player [aria-label=Reproducir]');
    await page.waitForSelector('.chat-model b', { state: 'visible', timeout: 8000 });
    check('al pausar deja reanudar un momento y vuelve el modelo', resume && await page.isHidden('.chat-player'));
    await page.evaluate(() => document.querySelector('#audio').play()); await page.click('.chat-now');
    check('tocar el título abre el reproductor', await page.waitForFunction(() => document.querySelector('#player.open')).then(() => true, () => false));
  } finally { await ctx.close(); }
}
