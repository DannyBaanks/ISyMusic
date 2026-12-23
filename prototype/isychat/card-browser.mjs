// Exercise the same UI resource advertised to ChatGPT, inside the ISyMusic chat layout.
// No connected account, user music, external requests or write-capable tools.
import { DatabaseSync } from 'node:sqlite';
import { readCard } from './cards.mjs';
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
const browser = await engine.launchPersistentContext(join(run,'profile'),{
  ...(engine===chromium && {channel:'chrome',args:['--mute-audio']}),
  viewport:{width:390,height:844},isMobile:true,hasTouch:true,colorScheme:'dark'
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e=>errors.push(e.message));
  await page.route('**/*', r=>{
    const u = new URL(r.request().url());
    if (u.origin === 'https://music.test' && ['/', '/answers.js', '/chat.js', '/chat-fault.js', '/album-card.js', '/icons/isymcp.webp', '/app.css','/vendor/isymcp-album.html',
      '/db.js','/private-sync.js','/catalog-sync.js','/meta.js','/pair-camera.js'].includes(u.pathname))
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
  // Test the actual PWA path, including reload and the local IndexedDB commit.
  const db = new DatabaseSync(join(home,'.local/share/isymusic-sync/music.sqlite'),{readOnly:true});
  const key = createHash('sha256').update(cases[0].args.chatRef).digest('hex');
  const preview = readCard(db,key);
  assert.equal(preview?.uri,uri);
  assert.equal(readCard(db,key,preview.expires),undefined);
  assert.equal(readCard(db,'0'.repeat(64)),undefined);
  db.close();
  const modified = new DatabaseSync(join(home,'.local/share/isymusic-sync/music.sqlite'));
  modified.exec("UPDATE music_suggestions SET jpeg='/9j/replaced'");
  assert.equal(readCard(modified,key),undefined);
  modified.close();
  await page.goto('https://music.test/');
  await page.evaluate(async card=>{
    const {createChatPage} = await import('/chat.js');
    const {db} = await import('/db.js');
    const {createMusicSync} = await import('/private-sync.js');
    const t = {id:card.track,title:card.title,artist:card.artist};
    await db.put('tracks',t);
    await db.put('kv',{device:'test',extended:true,write:true,url:'https://test.ts.net:10443',
      key:'0'.repeat(64)},'musicSync.v1');
    const thread = {entries:[],id:'test',messages:[]};
    const state = {state:'connected',web:true,thread};
    window.fetch = ((fetch)=> (url,opts)=>url instanceof URL && url.pathname==='/status' ?
      Promise.resolve(Response.json(state)) : fetch(url,opts))(window.fetch.bind(window));
    const sync = createMusicSync({db,tracks:()=>[t],current:()=>null,stats:()=>false,edit:f=>f()});
    await sync.start();
    const chat = createChatPage({...sync,audio:new Audio(),list:()=>[t],cur:()=>null,hydrate(){},
      norm:x=>x,searchKey:t=>t.title,coverHTML:()=>'',playing:()=>false,request:async(action,b)=>{
        if(action!=='ask')return structuredClone(state);
        const reply = {role:'assistant',text:'Preparé una portada para esta canción.',card,
          activity:['library_query','isymcp_ask',card.tool].map(tool=>({tool,state:'ok'}))};
        thread.messages.push({role:'user',text:b.prompt},reply);
        return {...reply,threadId:thread.id};
      }});
    document.body.replaceChildren(chat.root);
    window.testChat=chat;
    chat.enter();
  },preview);
  await page.fill('#music-chat textarea','¿Le ponemos portada?');
  await page.tap('.submit-message');
  const image = page.frameLocator('.chat-cover iframe').locator('#album img');
  await image.evaluate(img=>img.decode());
  await page.evaluate(()=>{
    window.testChat.leave();
    window.testChat.root.remove();
    document.body.append(window.testChat.root);
    window.testChat.enter();
  });
  await page.tap('.chat-activity summary');
  assert.equal(await page.locator('.tool-step').count(),3);
  await image.evaluate(img=>img.decode());
  await page.screenshot({path:join(run,'restored.png')});
  await page.getByRole('button',{name:'Guardar portada',exact:true}).tap();
  await page.getByText('Portada guardada en tu biblioteca.').waitFor();
  assert.equal(await page.evaluate(async id=>(await (await import('/db.js')).db.get('covers',id)).type,
    preview.track),'image/jpeg');
  console.log('PASS PWA chat activity + MCP cover after re-entry + local save');
  await page.evaluate(async id=>{
    const {showAlbum} = await import('/answers.js');
    const {db} = await import('/db.js');
    const {thumbnail} = await import('/catalog-sync.js');
    const track = {...await db.get('tracks',id),album:'Prueba'};
    const box = document.createElement('section');
    box.id='local-album';
    document.body.append(box);
    await showAlbum(box,track,{list:()=>[track],albumArt:async t=>(await thumbnail(db,t))?.jpeg},
      new AbortController().signal);
  },preview.track);
  await page.frameLocator('#local-album iframe').locator('.release img').evaluate(img=>img.decode());
  await page.evaluate(()=>document.querySelector('#local-album').remove());
  // Match iOS standalone when both reported heights shrink at the same time.
  await page.focus('#music-chat textarea');
  await page.setViewportSize({width:390,height:509});
  await page.fill('#music-chat textarea','Varias líneas para probar el teclado. '.repeat(6));
  await page.waitForSelector('#music-chat.typing');
  const send = await page.locator('#music-chat .submit-message').boundingBox();
  assert(send.y>0 && send.y+send.height<=509);
  await page.evaluate(()=>document.activeElement.blur());
  await page.setViewportSize({width:390,height:844});
  await page.waitForSelector('#music-chat:not(.typing)');
  console.log('PASS saved album art and multiline composer after viewport resize');
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
