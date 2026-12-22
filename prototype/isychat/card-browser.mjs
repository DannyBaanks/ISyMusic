// Exercise the same UI resource advertised to ChatGPT, inside the ISyMusic chat layout.
// No connected account, user music, external requests or write-capable tools.
import { chromium, webkit } from 'playwright';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';

const output = resolve(process.argv[3] || '../../tests/e2e/out/isychat');
mkdirSync(output, { recursive: true });
const run = mkdtempSync(join(output, 'cards-'));
const home = join(run, 'home');
mkdirSync(home, { mode: 0o700 });
const fixture = JSON.parse(execFileSync('bun', ['card-fixture.mjs', resolve(process.argv[2]), home],
  { env: { HOME:home, PATH:process.env.PATH }, encoding:'utf8' }));
const { uri, html, expired, cases } = fixture;
console.log(run, uri, createHash('sha256').update(html).digest('hex'), expired);
const host = execFileSync('bun', ['build', 'host.js', '--target=browser', '--format=iife'],
  { encoding:'utf8', maxBuffer:8e6 });
const engine = process.env.ENGINE === 'webkit' ? webkit : chromium;
const browser = await engine.launch(engine === chromium ? { channel:'chrome' } : {});
try {
  const page = await browser.newPage({ viewport:{width:390,height:844}, isMobile:true, hasTouch:true, colorScheme:'dark' });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e=>errors.push(e.message));
  await page.route('**/*', r=>{
    const u = new URL(r.request().url());
    if (u.origin === 'https://music.test' && ['/', '/answers.js', '/chat.js', '/app.css'].includes(u.pathname))
      return r.fulfill({ path:resolve('../../web', u.pathname.slice(1) || 'index.html') });
    return r.abort();
  });
  await page.goto('https://music.test/');
  await page.evaluate(async()=>{
    const { createChatPage } = await import('/chat.js');
    const chat = createChatPage({audio:new Audio(), list:()=>[], cur:()=>null, linked:()=>true,
      hydrate(){}, request:async()=>({state:'connected', web:true, thread:{entries:[],messages:[
        {role:'user',text:'Prueba de tarjeta musical'}, {role:'assistant',text:'Vista previa · Biblioteca de prueba'}]}})});
    document.body.replaceChildren(chat.root);
    chat.enter();
  });
  await page.waitForSelector('.dialogue .answer');
  await page.addScriptTag({content:host});
  for (const [index, test] of cases.entries()) {
    await page.evaluate(async ({html,args,result})=>{
      const frame = document.createElement('iframe');
      frame.sandbox = 'allow-scripts';
      frame.style.cssText='width:100%;height:450px;border:0;display:block';
      document.querySelector('.answer iframe')?.remove();
      document.querySelector('.answer .copy').before(frame);
      await window.mountCard(frame,html,args,result);
    }, {html,...test});
    const card = page.frameLocator('.answer iframe');
    if (!index) {
      await card.locator('#album img[alt="Portada propuesta"]').evaluate(img=>img.decode());
      await card.locator('#coverAction').getByText('Guardar portada').waitFor();
      console.log('PASS music_suggest_cover: decoded preview + save action present, untouched');
    } else {
      await card.getByRole('heading',{name:'Mr. Foolish'}).waitFor();
      for (const name of ['iPhone','Reproductor web']) {
        const button = card.getByRole('button',{name,exact:true});
        await button.tap();
        assert.equal(await button.getAttribute('aria-pressed'),'true');
      }
      console.log('PASS music_match_tracks: catalog, iPhone and web destination toggles');
    }
    await page.screenshot({path:join(run,index?'album.png':'cover.png')});
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
