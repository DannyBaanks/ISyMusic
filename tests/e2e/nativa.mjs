// La app instalada, con un iPhone de mentira: el puente nativo se simula en la página y guarda lo que recibe.
// Comprueba lo que la PWA no tiene: ecualizador, avance con la pantalla bloqueada, vibración, chat con
// otros modelos y YouTube en la biblioteca. No sustituye a la prueba en el teléfono.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

function fakePhone() {
  const app = window.__app = { files: {}, calls: [], eq: null, window: null, haptics: false, kicks: null, cur: null, playing: false, pos: 0, at: 0, log: [], n: 0, script: [], pages: {} };
  const pos = () => (app.playing ? app.pos + (Date.now() - app.at) / 1000 : app.pos);
  const state = () => ({ ...(app.cur && { id: app.cur.id, qi: app.cur.qi, duration: 30 }), playing: app.playing, position: pos(), latency: 0.18, listened: 0, at: Date.now(), rev: app.window?.rev ?? 0 });
  const run = async (m, a) => {
    if (m !== 'audio.put') app.calls.push({ m, a });
    switch (m) {
      case 'hello': return { version: 1, app: '0.2.0', haptics: true, state: { state: state(), log: app.log } };
      case 'audio.has': return !!app.files[a.id]?.done;
      case 'audio.put': { const f = a.offset ? app.files[a.id] : (app.files[a.id] = { n: 0 }); f.n += atob(a.data).length; f.done = f.n === a.size; return f.done; }
      case 'audio.load': app.cur = a.item; app.playing = false; app.pos = a.at || 0; return { duration: 30 };
      case 'audio.play': app.playing = true; app.at = Date.now(); return state();
      case 'audio.pause': app.pos = pos(); app.playing = false; return state();
      case 'audio.seek': app.pos = a.to; app.at = Date.now(); return state();
      case 'audio.unload': app.cur = null; app.playing = false; return null;
      case 'audio.window': app.window = a.window; return null;
      case 'audio.state': return { state: state(), log: app.log };
      case 'audio.ack': app.log = app.log.filter((x) => x.n > a.n); return null;
      case 'audio.eq': app.eq = a.eq; return null;
      case 'haptics.set': app.haptics = a.on; return a.on;
      case 'haptics.kicks': app.kicks = a; return null;
      case 'models.profiles': return [{ id: 'p1', name: 'Prueba', host: 'api.prueba.mx', model: 'lab/modelo-uno', hasKey: true }];
      case 'models.list': return ['lab/modelo-uno', 'lab/modelo-dos'];
      case 'fetch.get': return { url: a.url, status: 200, type: 'text/html', text: '<title>Gira</title><body><script>x</script><p>Zoé toca el 5 de mayo.</p></body>' };
      case 'llm.start': { app.request = a.request; const lines = app.script.shift() || []; setTimeout(() => { window.__isyNative({ type: 'llm', id: a.stream, lines }); window.__isyNative({ type: 'llm', id: a.stream, done: true }); }, 60); return null; }
      default: return null;
    }
  };
  // La app pasa sola a la canción `steps` lugares adelante, como con la pantalla bloqueada.
  app.advance = (steps) => {
    for (let k = 0; k < steps; k++) { app.log.push({ n: ++app.n, id: app.cur.id, qi: app.cur.qi, rev: app.window.rev, listened: 29, completed: true, at: Date.now() }); app.cur = app.window.items[app.window.items.findIndex((x) => x.qi === app.cur.qi) + 1]; }
    app.playing = true; app.pos = 2; app.at = Date.now();
    return window.__isyNative({ type: 'advance', log: app.log, state: state() });
  };
  window.webkit = { ...(window.webkit || {}), messageHandlers: { isymusic: { postMessage: ({ m, a }) => run(m, structuredClone(a)) } } };
  // Reproductor oficial de YouTube, de mentira.
  window.__YT_LOAD_API = async () => ({ Player: class {
    constructor(el, o) { this.o = o; this.t = 0; const f = document.createElement('iframe'); f.title = 'YouTube'; el.replaceWith(f); this.f = f; window.__yt = this; setTimeout(() => o.events.onReady(), 20); }
    set(n) { this.s = n; this.o.events.onStateChange({ data: n }); } playVideo() { setTimeout(() => this.set(1), 10); } pauseVideo() { this.set(2); } seekTo(t) { this.t = t; }
    getIframe() { return this.f; } getCurrentTime() { return this.t; } getDuration() { return 200; } getPlayerState() { return this.s ?? -1; } destroy() { this.f.remove(); }
  } });
}

export async function testNativa(browser, appURL, dir, check, out) {
  mkdirSync(dir, { recursive: true });
  // Bombo en 0, 1, 2…, caja en los medios: para comprobar que se separan en el navegador de verdad.
  const beat = "0.8*sin(2*PI*(50*mod(t\\,1)+2.7*(1-exp(-mod(t\\,1)*40))))*exp(-mod(t\\,1)*9)+0.15*(random(0)*2-1)*exp(-mod(t\\,1)*250)+0.35*(random(1)*2-1)*exp(-mod(t+0.5\\,1)*22)";
  const files = ['Uno', 'Dos', 'Tres'].map((title, i) => {
    const path = join(dir, title + '.m4a');
    execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', i ? `sine=f=${220 + i * 80}:d=30` : `aevalsrc=${beat}:d=30:s=44100`, '-metadata', 'title=' + title, '-metadata', 'artist=Banda', path]);
    return path;
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  await ctx.addInitScript(fakePhone);
  await ctx.route(/ytimg\.com|googleapis\.com/, (r) => r.abort());
  const page = await ctx.newPage(); page.setDefaultTimeout(12000);
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  const shot = (n) => out && page.screenshot({ path: join(out, n + '.png') });
  const app = (fn, a) => page.evaluate(`(${fn})(window.__app,${JSON.stringify(a ?? null)})`);
  const say = (content) => JSON.stringify({ choices: [{ delta: { content } }] });
  const tool = (name, args) => JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name, arguments: JSON.stringify(args) } }] } }] });
  try {
    await page.goto(appURL); await page.waitForFunction(() => window.ISyMusicDebug && document.querySelector('#splash.out'));
    await page.setInputFiles('#picker', files);
    await page.waitForFunction(() => ISyMusicDebug.tracks() === 3 && !document.querySelector('.importing'));
    await page.click('[data-tab=library]'); await page.click('.rows .row:has-text("Dos") .rowhit');
    await page.waitForFunction(() => __app.playing && ISyMusicDebug.loaded().title === 'Dos');
    check('app: la canción suena en el audio del iPhone y el <audio> de la página se queda callado', await page.evaluate(() => document.querySelector('#audio').paused && !document.querySelector('#audio').src && ISyMusicDebug.engine().startsWith('App de iPhone')));
    await page.waitForFunction(() => __app.window?.items.length === 3 && Object.values(__app.files).filter((f) => f.done).length >= 2);
    check('app: recibe la cola y deja lista la siguiente antes de que haga falta', true);

    // Con la pantalla bloqueada: pasa dos canciones sola y la página se pone al día.
    const names = await app((a) => a.window.items.map((x) => x.title)), start = names.indexOf('Dos');
    await app((a, n) => a.advance(n), 2 - start);
    const last = names[2];
    await page.waitForFunction((t) => ISyMusicDebug.loaded().title === t && document.querySelector('#mini .t').textContent === t, last);
    const loads = await app((a) => a.calls.filter((c) => c.m === 'audio.load').length);
    check('app: al volver de la pantalla bloqueada muestra la que suena, sin reiniciarla', loads === 1 && await app((a) => a.playing), `cargas ${loads}`);
    check('app: las escuchadas cuentan en tus estadísticas y se confirma el registro', await page.evaluate(async () => { const { db } = await import('./db.js'); await new Promise((r) => setTimeout(r, 300)); return (await db.all('tracks')).some((t) => t.title === 'Dos' && t.plays === 1) && __app.log.length === 0; }));

    // Ajustes: ecualizador y vibración.
    await page.click('[data-tab=settings]'); await page.click('[data-pref=playback]');
    const haptic = page.locator('[data-act=hapticsToggle]');
    check('vibración: apagada de fábrica y el motor no se prende', await haptic.getAttribute('aria-checked') === 'false' && !(await app((a) => a.calls.some((c) => c.m.startsWith('haptics')))));
    await page.click('[data-act=eqToggle]'); await page.click('[data-eqp="Bajos"]');
    await page.waitForFunction(() => __app.eq?.on && __app.eq.gains[0] === 6);
    check('ecualizador: encender y elegir «Bajos» llega al audio del iPhone', true); await shot('30-ecualizador');
    await haptic.click(); await page.waitForFunction(() => __app.haptics === true);

    // Cada sonido por separado, analizado en el navegador.
    await page.click('[data-tab=library]'); await page.click('.rows .row:has-text("Uno") .rowhit'); await page.click('#mini .mini-open');
    await page.waitForFunction(() => ISyMusicDebug.visual().choreo?.kick >= 20, null, { timeout: 30000 });
    const c = await page.evaluate(() => ISyMusicDebug.visual().choreo);
    check('ritmo: separa el bombo y la caja de la canción', c.kick >= 27 && c.kick <= 32 && c.snare >= 25 && c.snare <= 33, JSON.stringify(c));
    await page.waitForFunction(() => __app.kicks?.kicks.length >= 20);
    const off = await app((a) => a.kicks.kicks.slice(1, 10).map(([t]) => Math.abs(t - Math.round(t))));
    check('vibración: recibe los bombos en su segundo exacto', Math.max(...off) < 0.05, `desvío máximo ${Math.round(1000 * Math.max(...off))} ms`);
    await page.click('[data-act=pMenu]');
    check('reproductor: el ecualizador está en su menú', await page.locator('[data-p-eq]').isVisible()); await page.keyboard.press('Escape');
    await page.evaluate(() => document.querySelector('#player.open') && document.querySelector('[data-p-eq]').click());

    // Chat con otro modelo.
    await page.click('[data-tab=chat]'); await page.click('.chat-note button:has-text("Usar otro modelo")');
    await page.waitForSelector('#music-chat dialog[open] .model-choice'); await shot('31-modelos');
    await page.click('.model-choice:has-text("modelo-uno")');
    await page.waitForFunction(() => document.querySelector('#music-chat .chat-model b').textContent === 'modelo-uno');
    await app((a, s) => { a.script = s; }, [[tool('fetch_page', { url: 'https://zoe.example/gira' })], [say('Tocan el '), say('**5 de mayo**.')]]);
    await page.fill('#music-chat footer textarea', '¿Cuándo toca Zoé?'); await page.click('.submit-message');
    await page.waitForSelector('#music-chat dialog[open] .consent-url'); await shot('32-permiso');
    check('chat: un sitio que no nombraste enseña su dirección y espera', await page.locator('.consent-url').textContent() === 'https://zoe.example/gira' && !(await app((a) => a.calls.some((x) => x.m === 'fetch.get'))));
    await page.click('#music-chat dialog button:has-text("Abrir esta vez")');
    await page.waitForFunction(() => /5 de mayo/.test(document.querySelector('#music-chat .dialogue').textContent) && !document.querySelector('.live-reply'));
    const seen = await app((a) => JSON.stringify(a.request.messages.at(-1)));
    check('chat: contesta con lo que leyó, sin guiones de la página', /Zoé toca/.test(seen) && !/<script|>x</.test(seen)); await shot('33-chat');

    // YouTube en la biblioteca.
    await page.click('[data-tab=search]'); await page.click('[data-search-src=youtube]');
    await page.fill('#q', 'https://music.youtube.com/watch?v=dQw4w9WgXcQ'); await page.keyboard.press('Enter');
    await page.waitForSelector('.yt-card [data-yt=save]'); await page.click('.yt-card [data-yt=save]');
    await page.waitForFunction(() => ISyMusicDebug.tracks() === 4);
    await page.click('[data-tab=library]'); await page.waitForSelector('.row:has-text("dQw4w9WgXcQ") .yt-logo');
    await page.click('.row:has-text("dQw4w9WgXcQ") .rowhit');
    await page.waitForFunction(() => window.__yt?.s === 1 && !__app.playing);
    const big = () => page.locator('#yt-stage').boundingBox();
    const dock = await big(); await shot('34-youtube-ventana');
    await page.click('[data-tab=chat]'); await page.waitForTimeout(700); await shot('37-youtube-chat');
    const inChat = await big(), box = await page.locator('#music-chat footer').boundingBox(), top = await page.locator('#music-chat .chat-top').boundingBox();
    check('YouTube: en el chat la ventana no tapa la caja de escribir ni el mini', inChat.y + inChat.height <= box.y && inChat.y >= top.y + top.height, JSON.stringify([inChat, box, top]));
    await page.click('#music-chat .chat-now'); await page.waitForTimeout(900);
    const full = await big(), art = await page.locator('.p-art').boundingBox(); await shot('35-youtube-video');
    check('YouTube: suena con su video siempre a la vista, de 200×200 o más', dock.width >= 200 && dock.height >= 200 && full.width >= 200 && full.height >= 200 && Math.abs(full.x - art.x) < 2, JSON.stringify([dock, full]));
    check('YouTube: nada se encima al video', await page.evaluate(() => { const r = document.querySelector('#yt-stage').getBoundingClientRect(); return [[.5, .5], [.05, .05], [.95, .95], [.05, .95], [.95, .05]].every(([x, y]) => document.elementFromPoint(r.x + r.width * x, r.y + r.height * y)?.closest('#yt-stage')); }));
    await page.click('[data-yt-view=cover]'); await page.waitForTimeout(700); const small = await big(); await shot('36-youtube-portada');
    check('YouTube: en «Portada» el video baja a la esquina', small.width === 200 && small.height === 200);
    await page.click('#player [data-act=repeat]'); // toda la cola: esta es la última
    await page.evaluate(() => window.__yt.set(0)); // termina: sigue la cola
    await page.waitForFunction(() => document.querySelector('#yt-stage').hidden);
    check('YouTube: al terminar sigue la cola y su ventana se va', await page.locator('#yt-stage iframe').count() === 0);
    await ctx.setOffline(true); await page.evaluate(() => dispatchEvent(new Event('offline')));
    await page.evaluate(() => document.querySelector('[data-tab=library]').click()); await page.waitForSelector('.row.off:has-text("dQw4w9WgXcQ")', { state: 'attached' });
    check('YouTube: sin internet la canción se ve apagada; las guardadas no', await page.locator('.row.off').count() === 1);
    check('app: sin errores de página', !errors.length, errors.slice(0, 2).join(' | '));
  } catch (e) {
    const seen = await page.evaluate(() => JSON.stringify({ calls: __app.calls.slice(-14).map((c) => c.m), loaded: ISyMusicDebug.loaded(), playing: __app.playing })).catch(() => '');
    check('app nativa simulada', false, [String(e).slice(0, 300), String(e.stack).match(/nativa\.mjs:\d+/)?.[0], seen, ...errors.slice(0, 2)].join(' · ')); await shot('39-nativa-fallo'); }
  finally { await ctx.close(); }
}
