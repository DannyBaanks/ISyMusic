// Regresiones de la auditoría: formato de respuestas, lectura durante la espera, álbum en Chat, cola y permisos.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export async function testParser(page, check) {
  const r = await page.evaluate(async () => {
    const { answer } = await import('./answers.js');
    const html = (...lines) => answer(lines.join('\n')).innerHTML;
    const link = answer('Ver [Queen](https://es.wikipedia.org/wiki/Queen_(banda)) (y [otro](https://example.org/a)).');
    const pick = answer('**1. Tema — Grupo**\n\nUna nota.\n\n[Escuchar](https://example.org/T_(x))');
    return {
      hrefs: [...link.querySelectorAll('a')].map((a) => a.href).join(' '),
      text: link.textContent,
      pick: pick.querySelector('.answer-pick a')?.href,
      code: html('- Uno', '  ```js', '  if (a) {', '    b();', '  }', '  ```', 'Después'),
      longFence: html('````', '```', 'x', '````', 'Fin'),
      rule: html('Antes', '---', 'Después', '* * *', '- - -'),
      nested: html('- A', '  - B', '    - C', '  - D', '- E'),
      mixed: html('1. A', '   - B', '   - C', '2. D', '\t- E'),
      flat: html('- A', '- B', '', '1. C', '2. D'),
      facts: html('- **BPM:** 90', '- **Estado:** En *pausa*.'),
      states: html('- 🟢 Lista', '- 🟡 Pendiente', '- [ ] Falta'),
      mixedItems: html('- **BPM:** 90', '- Otra cosa'),
      live: answer('- **Uno:** 1\n- **Dos:** 2\n- **Tr', true).innerHTML,
      song: html('Va 🎵 **Uno (a) — Dos**'),
      quote: html('> a', '> b', 'c'),
      cite: html('Mucha personalidad. Otra frase. Tenement TV+1'),
      bare: html('Ve https://www.example.org/a_b.'),
      unsafe: answer('- a\n  - [x](javascript:alert(1)) <img src=x>').querySelectorAll('a,img').length,
    };
  });
  const want = {
    hrefs: 'https://es.wikipedia.org/wiki/Queen_(banda) https://example.org/a',
    text: 'Ver Queen (y otro).',
    pick: 'https://example.org/T_(x)',
    code: '<ul><li>Uno</li></ul><pre data-lang="js">if (a) {\n  b();\n}</pre><p>Después</p>',
    longFence: '<pre>```\nx</pre><p>Fin</p>',
    rule: '<p>Antes</p><hr><p>Después</p><hr><hr>',
    nested: '<ul><li>A<ul><li>B<ul><li>C</li></ul></li><li>D</li></ul></li><li>E</li></ul>',
    mixed: '<ol><li value="1">A<ul><li>B</li><li>C</li></ul></li><li value="2">D<ul><li>E</li></ul></li></ol>',
    flat: '<ul><li>A</li><li>B</li></ul><ol><li value="1">C</li><li value="2">D</li></ol>',
    facts: '<dl class="answer-facts"><div><dt>BPM</dt><dd>90</dd></div><div><dt>Estado</dt><dd>En <em>pausa</em></dd></div></dl>',
    states: '<ul class="answer-status"><li data-state="found"><span>Lista</span></li><li data-state="review"><span>Pendiente</span></li><li data-state="idle"><span>Falta</span></li></ul>',
    mixedItems: '<ul><li><strong>BPM:</strong> 90</li><li>Otra cosa</li></ul>',
    live: '<dl class="answer-facts"><div><dt>Uno</dt><dd>1</dd></div><div><dt>Dos</dt><dd>2</dd></div></dl>',
    song: '<p>Va</p><section class="answer-song"><b>Uno (a)</b><small>Dos</small></section>',
    quote: '<blockquote><p>a</p><p>b</p></blockquote><p>c</p>',
    cite: '<p>Mucha personalidad. Otra frase. <span class="answer-source">Tenement TV+1</span></p>',
    bare: '<p>Ve <a href="https://www.example.org/a_b" rel="noopener noreferrer" target="_blank">example.org/a_b</a>.</p>',
    unsafe: 0,
  };
  for (const [k, label] of Object.entries({ hrefs: 'enlaces con paréntesis', text: 'texto junto a enlaces', pick: 'enlace de recomendación con paréntesis',
    code: 'código con sangría', longFence: 'código que contiene comillas de código', rule: 'líneas separadoras', nested: 'sublistas', mixed: 'sublistas en lista numerada',
    flat: 'listas simples', facts: 'fichas de datos', states: 'listas de estado', mixedItems: 'listas mixtas sin cambiarlas', live: 'fichas a medio llegar', song: 'el título de una canción', quote: 'citas de varias líneas', cite: 'fuentes sin enlace', bare: 'direcciones sueltas', unsafe: 'sublistas sin HTML activo' })) check('Chat interpreta ' + label, r[k] === want[k], JSON.stringify(r[k]));
}

export async function testCards(page, check) {
  const r = await page.evaluate(async () => {
    const { createChatPage } = await import('./chat.js');
    const ok = (...t) => t.map((tool) => ({ tool, state: 'ok' }));
    const view = (o) => ({ kind: 'view', tool: 'music_open_player', total: o.items.length, ...o });
    const messages = [
      { role: 'assistant', text: 'Cola', activity: ok('isymcp_ask', 'music_open_player'), card: view({ tab: 'queue', total: 9, items: [{ trackId: 'a', title: 'Mía', artist: 'X' }, { trackId: 'z', title: '<img src=x>', artist: 'Y' }] }) },
      { role: 'assistant', text: 'Cambio', card: view({ tab: 'review', tool: 'music_preview_metadata', status: 'preview', items: [{ trackId: 'a', title: 'Mía', artist: 'X', changes: [{ field: 'genre', before: 'Pop', after: 'House' }] }] }) },
      { role: 'assistant', text: 'Rara', card: { kind: 'futura', tool: 'isymcp_open_control_center' } },
      { role: 'assistant', text: '🎵 **Mía — X**', activity: [...ok('library_query'), ...Array(5).fill(ok('music_import_status')[0])] },
    ];
    const songs = [{ id: 'a', title: 'Mía', artist: 'X' }];
    const c = createChatPage({ list: () => songs, cur: () => null, norm: String, searchKey: String, playing: () => false, audio: new Audio(), coverHTML: () => '', hydrate: () => {}, linked: () => true,
      request: async () => ({ state: 'connected', web: true, thread: { id: 'one', entries: [], url: 'https://chatgpt.com/c/x', messages } }) });
    document.querySelector('#view').replaceChildren(c.root);
    c.enter();
    const all = (s) => [...c.root.querySelectorAll(s)];
    for (let i = 0; all('.answer').length < 4 && i < 200; i++) await new Promise((f) => setTimeout(f, 25));
    const [queue, review] = all('.chat-view'), icon = c.root.querySelector('.tool-step.mcp img');
    await icon.decode();
    await c.root.querySelector('.tool-step.music img').decode();
    const out = { queue: queue.textContent, review: review.textContent, plays: queue.querySelectorAll('.track-control').length, images: queue.querySelectorAll('img').length,
      link: review.querySelector('a')?.href, other: c.root.querySelector('.card-elsewhere b')?.textContent, icon: icon.naturalWidth,
      steps: [...all('.answer').at(-1).querySelectorAll('.tool-step')].map((x) => x.className + x.children[1].textContent).join('|'),
      song: all('.answer').at(-1).querySelectorAll('.answer-song .track-control').length, rows: all('.answer').at(-1).querySelectorAll('.song-inline').length };
    c.leave();
    return out;
  });
  check('Chat muestra las demás vistas del reproductor y deja sonar lo que ya tienes', r.queue === 'Cola9 cancionesMíaX<img src=x>YY 7 más.' && r.plays === 1 && r.images === 0, JSON.stringify(r));
  check('Chat muestra los cambios propuestos y dónde confirmarlos', /GéneroPop House/.test(r.review) && r.link === 'https://chatgpt.com/c/x', JSON.stringify(r));
  check('Chat nombra una tarjeta que todavía no conoce', r.other === 'Centro de control', JSON.stringify(r));
  check('las llamadas a ISyMCP llevan su ícono y las repetidas se juntan', r.icon === 96 && r.steps === 'tool-step musicLeer la ficha de la canción|tool-step mcpRevisar la descarga ×5', JSON.stringify(r));
  check('Chat pone el reproductor en el título de la canción, una sola vez', r.song === 1 && r.rows === 1, JSON.stringify(r));
}

export async function testPendingScroll(page, check) {
  const r = await page.evaluate(async () => {
    const { createChatPage } = await import('./chat.js');
    const long = Array.from({ length: 80 }, (_, i) => 'Línea ' + i).join('\n\n');
    let messages = [{ role: 'user', text: 'uno' }, { role: 'assistant', text: long }], busy = true, polls = 0;
    const c = createChatPage({
      list: () => [], cur: () => null, norm: String, searchKey: String, playing: () => false,
      audio: new Audio(), coverHTML: () => '', hydrate: () => {}, linked: () => true,
      request: async () => { polls++; return { state: 'connected', web: true, busy, thread: { id: 'one', entries: [], messages } }; },
    });
    document.querySelector('#view').replaceChildren(c.root);
    c.enter();
    const log = c.root.querySelector('.dialogue');
    const until = async (ready) => {
      for (let i = 0; !ready(); i++) { if (i > 400) throw Error('Sin respuesta: ' + ready); await new Promise((f) => setTimeout(f, 25)); }
    };
    const gap = () => log.scrollHeight - log.scrollTop - log.clientHeight;
    await until(() => log.querySelector('.answer'));
    const opened = [gap(), log.scrollTop];
    const node = log.querySelector('.answer');
    log.scrollTop = 100;
    await until(() => polls >= 2 && c.root.querySelector('.chat-note').textContent === 'Esperando respuesta…');
    const waiting = log.scrollTop, same = node === log.querySelector('.answer');
    messages = [...messages, { role: 'user', text: 'dos' }, { role: 'assistant', text: long }];
    busy = false;
    await until(() => log.querySelectorAll('.answer').length === 2);
    const arrived = log.scrollTop;
    c.leave();
    return { opened, waiting, same, arrived };
  });
  check('Chat respeta tu lectura mientras espera y cuando llega la respuesta',
    r.opened[0] < 68 && r.opened[1] > 200 && r.same && r.waiting === 100 && r.arrived === 100, JSON.stringify(r));
}

export async function testChatAlbum(page, check) {
  const titles = await page.evaluate(async () => {
    const { showAlbum } = await import('./answers.js');
    const list = [
      { id: 'b', title: 'Dos', artist: 'Banda feat. Ana', album: 'Disco', trackNo: 2 },
      { id: 'a', title: 'Uno', artist: 'Banda', album: 'Disco', trackNo: 1 },
      { id: 'x', title: 'Ajena', artist: 'Otro', album: 'Disco', trackNo: 1 },
    ];
    const box = document.createElement('div'), original = window.fetch;
    // Without the template the same track list is rendered as plain text.
    window.fetch = () => Promise.reject(Error('offline'));
    try { await showAlbum(box, list[1], { list: () => list }, new AbortController().signal); }
    finally { window.fetch = original; }
    return [...box.querySelectorAll('li')].map((li) => li.textContent).join();
  });
  check('el álbum en Chat incluye las canciones con invitados', titles === 'Uno,Dos', titles);
}

export async function testShufflePlay(browser, app, dir, check) {
  mkdirSync(dir, { recursive: true });
  const files = ['Uno', 'Dos', 'Tres', 'Cuatro', 'Fuera'].map((title, i) => {
    const path = join(dir, title + '.mp3');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-t', '30', '-i', 'anullsrc', '-metadata', 'title=' + title,
      '-metadata', 'artist=Banda', '-metadata', 'album=' + (title === 'Fuera' ? 'Otro' : 'Cola'), '-metadata', 'track=' + (i + 1), path]);
    return path;
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(app);
    await page.setInputFiles('#picker', files);
    await page.waitForFunction(() => ISyMusicDebug.tracks() === 5 && !document.querySelector('.importing'));
    await page.click('#tabs [data-tab=library]');
    await page.click('[data-seg=albums]');
    await page.locator('#view [data-open=album]', { hasText: 'Cola' }).click();
    await page.click('#view [data-act=shuffleCtx]');
    await page.waitForFunction(() => ISyMusicDebug.loaded().title && !document.querySelector('#audio').paused);
    const before = await page.evaluate(() => ISyMusicDebug.queue());
    await page.click('#tabs [data-tab=chat]');
    await page.click('.choose-song');
    await page.fill('dialog[open] input[type=search]', 'Fuera');
    await page.click('dialog[open] .track-control');
    await page.waitForFunction(() => ISyMusicDebug.loaded().title === 'Fuera');
    const after = await page.evaluate(() => ISyMusicDebug.queue());
    const rest = after.ids.filter((id) => before.ids.includes(id));
    check('Play desde Chat conserva el aleatorio y el resto de la cola', before.shuffle === true && after.shuffle === true &&
      after.ids.length === 5 && after.qi === before.qi + 1 && rest.join() === before.ids.join(), JSON.stringify({ before, after }));
  } finally { await ctx.close(); }
}

export async function testDiscoveryConsent(browser, app, check) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(app);
    await page.waitForFunction(() => window.ISyMusicDebug);
    await page.evaluate(() => new Promise((resolve) => {
      const open = indexedDB.open('isymusic');
      open.onsuccess = () => {
        const tx = open.result.transaction('kv', 'readwrite');
        tx.objectStore('kv').put({ key: 'nvapi-prueba', relay: 'http://127.0.0.1:9', remember: true }, 'discovery');
        tx.oncomplete = () => { open.result.close(); resolve(); };
      };
    }));
    await page.reload();
    await page.click('#tabs [data-tab=chat]');
    await page.click('.chat-model');
    await page.click('#music-chat [data-tab-jump=discovery]');
    await page.check('#dsCStats');
    await page.click('[data-act=dsConsent]');
    await page.waitForSelector('#toast:has-text("necesita leer los metadatos")');
    await page.uncheck('#dsCStats');
    await page.check('#dsCLib');
    await page.click('[data-act=dsConsent]');
    const ready = await page.waitForSelector('[data-act=dsRun]').then(() => true, () => false);
    const stats = ready && await page.textContent('[data-act=dsShareStats] span');
    if (ready) await page.click('[data-act=dsShareStats]');
    const on = ready && await page.textContent('[data-act=dsShareStats] span');
    check('Discovery funciona solo con la biblioteca y explica qué permiso falta', ready && stats === 'No' && on === 'Sí', JSON.stringify({ ready, stats, on }));
  } finally { await ctx.close(); }
}

export async function testFaults(page, check) {
  const r = await page.evaluate(async () => {
    const { createChatPage } = await import('./chat.js');
    let mode = 'hang', calls = 0;
    const none = { chat: false, sync: false, open: false, web: true };
    const c = createChatPage({
      list: () => [], cur: () => null, norm: String, searchKey: String, playing: () => false,
      audio: new Audio(), coverHTML: () => '', hydrate: () => {}, linked: () => true, setup: () => {},
      reach: async () => ({ ...none, open: mode === 'hang' }),
      request: () => {
        calls++;
        if (mode === 'hang') return new Promise(() => {});
        if (mode === 'off') return Promise.reject(TypeError('Load failed'));
        if (mode === '503') return Promise.reject(Error('503'));
        return Promise.resolve({ state: 'connected', web: true, thread: { id: 'one', entries: [], messages: [{ role: 'assistant', text: 'hola' }] } });
      },
    });
    document.querySelector('#view').replaceChildren(c.root);
    const note = c.root.querySelector('.chat-note');
    const until = async (ready) => { for (let i = 0; !ready(); i++) { if (i > 300) throw Error('Sin aviso: ' + ready + note.textContent); await new Promise((f) => setTimeout(f, 25)); } };
    const code = () => note.querySelector('small')?.textContent.replace('Código: ', '') || '';
    const seen = [];
    c.enter();
    await until(code);
    seen.push(code());
    for (mode of ['off', '503']) {
      note.querySelector('button').click();
      await until(() => code() && code() !== seen.at(-1));
      seen.push(code());
    }
    // Coming back from the Tailscale app retries without a tap.
    mode = 'ok';
    const before = calls;
    document.dispatchEvent(new Event('visibilitychange'));
    await until(() => !note.textContent && c.root.querySelector('.answer'));
    const input = c.root.querySelector('textarea');
    input.value = 'x'; input.dispatchEvent(new Event('input'));
    const ready = !c.root.querySelector('.submit-message').disabled;
    c.leave();
    return { seen, once: calls - before, ready };
  });
  check('Chat nombra la causa exacta y se reconecta solo al volver', r.seen.join() === 'TAILSCALE_APAGADO,PC_NO_RESPONDE,CHAT_CAIDO · HTTP 503' && r.once === 1 && r.ready, JSON.stringify(r));
}

export async function testAlbumCard(page, check, shot) {
  const r = await page.evaluate(async () => {
    const { createChatPage } = await import('./chat.js');
    const songs = [{ id: 'one', title: 'Tengo', artist: 'Irma Thomas', album: 'Single' }], calls = [];
    const wanted = { title: 'Anyone Who Knows What Love Is (Will Understand) — Irma Thomas Remix', artist: 'Irma Thomas' };
    let status, fail = true, settings = 0;
    const view = () => ({ online: true, imports: status !== 'web', tracks: [{ title: 'Tengo', artist: 'Irma Thomas', trackId: 'one' }, { ...wanted, status, hash: status && 'two' }] });
    const album = { kind: 'album', id: 'k', tool: 'music_match_tracks', album: 'Single', artist: 'Irma Thomas', year: 1964, tracks: [{ title: 'Tengo' }, wanted] };
    const ok = (tool) => [{ tool, state: 'ok' }];
    const c = createChatPage({
      list: () => songs, cur: () => null, norm: String, searchKey: String, playing: () => false,
      audio: new Audio(), coverHTML: () => '', hydrate: () => {}, linked: () => true, downloadSettings: () => settings++,
      request: async () => ({ state: 'connected', web: true, thread: { id: 'one', entries: [], url: 'https://chatgpt.com/c/x', messages: [
        { role: 'assistant', text: 'Editar', activity: ok('music_preview_metadata') },
        { role: 'assistant', text: 'Ahí tienes la tarjeta', activity: ok('music_match_tracks'), card: album }] } }),
      card: async (d) => {
        calls.push(d);
        if (fail) { fail = false; throw TypeError('Load failed'); }
        if (d.op === 'search') return { entries: [{ id: 'fixture1234', title: '<img src=x> Anyone', channel: 'Irma', duration: 179.6 }] };
        if (d.op === 'import') status = 'downloading';
        else if (status === 'downloading') status = 'web';
        return view();
      },
    });
    document.querySelector('#view').replaceChildren(c.root);
    window.albumChat = c;
    c.enter();
    const $ = (s) => c.root.querySelector(s);
    const until = async (ready) => { for (let i = 0; !ready(); i++) { if (i > 300) throw Error('Sin respuesta: ' + ready + $('.chat-album')?.textContent); await new Promise((f) => setTimeout(f, 25)); } };
    const tap = (text) => [...c.root.querySelectorAll('.chat-album button')].find((b) => b.textContent.startsWith(text)).click();
    await until(() => /Sin conexión/.test($('.chat-album')?.textContent));
    const offline = $('.chat-album').textContent.includes('Anyone Who Knows');
    tap('Reintentar');
    await until(() => $('.chat-album .track > button'));
    const owned = !!$('.chat-album .song-inline .track-control svg');
    const dlg = c.root.querySelector('.dialogue'), cardEl = $('.chat-album');
    const edge = cardEl.getBoundingClientRect().right + 1;
    const fit = dlg.scrollWidth <= dlg.clientWidth && ![...cardEl.querySelectorAll('*')].some((el) => el.getBoundingClientRect().right > edge);
    tap('Descargar');
    await until(() => $('.versions button'));
    const safe = !$('.versions img') && $('.versions').textContent.includes('Irma · 3:00');
    $('.versions button').click();
    const locked = $('.versions .primary').disabled;
    $('.versions input').click();
    window.albumReady = async () => {
      tap('Descargar');
      await until(() => /Descargando en tu computadora/.test($('.chat-album').textContent));
      await until(() => /Lista en tu computadora/.test($('.chat-album').textContent));
      tap('Abrir ajustes');
      status = 'saved';
      songs.push({ id: 'two', ...wanted });
      c.leave(); c.enter();
      await until(() => c.root.querySelectorAll('.chat-album .song-inline').length === 2);
      const polls = calls.length;
      await new Promise((f) => setTimeout(f, 2800));
      const quiet = calls.length === polls;
      c.leave();
      return { settings, quiet, ops: calls.map((d) => d.op).join(), sent: JSON.stringify(calls.find((d) => d.op === 'import')) };
    };
    return { offline, owned, safe, locked, fit, other: $('.card-elsewhere a')?.href, notes: c.root.querySelectorAll('.card-elsewhere').length };
  });
  await shot?.(page);
  const end = await page.evaluate(() => window.albumReady());
  check('Chat muestra la tarjeta de descarga y conserva la lista sin conexión', r.offline && r.owned && r.safe && r.locked && r.fit, JSON.stringify(r));
  check('Chat avisa de una tarjeta que no puede mostrar', r.notes === 1 && r.other === 'https://chatgpt.com/c/x', JSON.stringify(r));
  check('la tarjeta descarga con permiso, sigue el progreso y termina en la biblioteca', end.settings === 1 && end.quiet &&
    end.sent === '{"op":"import","index":1,"videoId":"fixture1234","rightsConfirmed":true,"key":"k"}', JSON.stringify(end));
}
