import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const track = JSON.parse(execFileSync(process.execPath, ['probe.mjs']));
const view = resolve(process.argv[2], 'src/music/view.ts');
const html = execFileSync('bun', ['-e', 'import {renderPlayer} from ' + JSON.stringify(view) +
  ';process.stdout.write(renderPlayer())'], { encoding: 'utf8' });
const content = execFileSync('bun', ['build', 'host.js', '--target=browser', '--format=iife'], { encoding: 'utf8', maxBuffer: 8e6 });
const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 620 }, colorScheme: 'dark', hasTouch: true });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
  await page.route('**/*', r => r.abort());
  await page.route("https://isychat.test/", r => r.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
  await page.goto("https://isychat.test/");
  await page.setContent(`<style>
    body{background:#050505;color:white;font:15px system-ui;margin:16px}
    p{background:#272727;margin:18px 0 8px auto;padding:12px 16px;border-radius:22px;width:fit-content}
    small{color:#aaa}iframe{border:none;width:100%;height:360px}
    button{background:white;color:black;border:none;border-radius:30px;padding:12px 18px;font:inherit}
    #open{position:fixed;bottom:18px;right:16px}
    header{display:flex;align-items:center;justify-content:space-between}
    #close{background:transparent;color:white;font-size:22px;padding:6px 12px}
    #ask{display:block;margin:24px auto}
    </style>
    <button id="open">✦ Discovery</button>
    <section id="chat" style="display:none">
      <header><b>Discovery</b><small>Prueba con datos de ejemplo</small>
      <button id="close" aria-label="Cerrar">×</button></header>
      <button id="ask">¿De qué álbum es In The Zone?</button>
      <p hidden>¿De qué álbum es In The Zone?</p>
      <iframe sandbox="allow-scripts"></iframe>
    </section>
    <script>
      const show = visible => {
        document.querySelector('#open').hidden = visible;
        document.querySelector('#chat').style.display = visible ? 'block' : 'none';
      };
      document.querySelector('#open').onclick = () => show(true);
      document.querySelector('#close').onclick = () => show(false);
      document.querySelector('#ask').onclick = e => {
        e.target.style.display = 'none';
        document.querySelector('p').hidden = false;
      };
    </script>`);
  await page.locator('#open').tap();
  await page.locator('#ask').tap();
  await page.addScriptTag({ content });
  await page.evaluate(([html, track]) => window.mountAlbum(html, track), [html, track]);
  const card = page.frameLocator('iframe');
  await card.getByRole('heading', { name: track.album }).waitFor();
  await card.getByText(track.title, { exact: true }).waitFor();
  const phone = card.getByRole('button', { name: 'iPhone', exact: true });
  await phone.tap();
  assert.equal(await phone.getAttribute('aria-pressed'), 'true');
  assert(await card.getByRole('button', { name: 'Reproducir en el iPhone' }).isDisabled());
  const web = card.getByRole('button', { name: 'Reproductor web' });
  await web.tap();
  assert.equal(await web.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(errors, []);
  await page.locator('#close').tap();
  await page.locator('#open').tap();
  assert.equal(await web.getAttribute('aria-pressed'), 'true');
  await page.mouse.move(0, 0);
  if (process.argv[3]) await page.screenshot({ path: process.argv[3] });
  console.log('MCP Apps handshake, album, iPhone disabled offline, web selection OK');
} finally {
  await browser.close();
}
