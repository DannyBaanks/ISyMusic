import {answer, matchingSong, showAlbum} from './answers.js';

const icon = paths => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths+'"/></svg>';
const play = icon('M7 4l13 8-13 8z'), pause = icon('M7 5h3v14H7zM15 5h3v14h-3z');
const plus = icon('M5 12h14M12 5v14'), close = icon('M6 6l12 12M6 18L18 6');

export function createChatPage(player) {
  const root = document.createElement('section');
  root.id = 'music-chat';
  root.setAttribute('aria-label','Chat de ISyMusic');
  root.innerHTML = `
    <header>
      <button class="ic" aria-label="Conversaciones">${icon('M3 6h18M3 12h13M3 18h8')}</button>
      <button class="chat-model" aria-label="Opciones de chat"><b>ISyChat</b> ${icon('M6 9l6 6 6-6')}</button>
      <button class="ic" aria-label="Nuevo chat">${icon('M20 13v5a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h6 M10 11l9-9 3 3-9 9-4 1z')}</button>
    </header>
    <div class="dialogue" role="log" aria-live="polite"></div>
    <footer>
      <div class="chat-note" role="status"></div>
      <div class="attached" hidden></div>
      <form>
        <button type="button" class="ic choose-song" aria-label="Adjuntar canción">${plus}</button>
        <textarea rows="1" maxlength="2000" placeholder="Pregunta sobre tu música" aria-label="Mensaje"></textarea>
        <button class="submit-message" aria-label="Enviar mensaje" disabled>${icon('M12 20V4M5 11l7-7 7 7')}</button>
      </form>
    </footer>
    <dialog><header><strong></strong><button class="ic" aria-label="Cerrar">${close}</button></header><div class="options"></div></dialog>`;
  const $ = sel => root.querySelector(sel);
  const log = $('.dialogue'), input = $('textarea'), note = $('.chat-note'), form = $('form');
  const [historyButton, modelButton, newButton] = $('header').querySelectorAll('button');
  const dialog = $('dialog'), options = $('.options'), link = document.createElement('a');
  link.textContent = 'Abrir en ChatGPT';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  let active = false, busy = false, connected = false, web = false, thread = null, attached, timer, albumLife;
  let turns = [], revision = 0, connecting;
  const button = (label, fn) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.onclick = fn;
    return b;
  };
  function sheet(title) {
    albumLife?.abort();
    $('dialog strong').textContent = title;
    options.replaceChildren();
    if (!dialog.open) dialog.showModal();
  }
  $('dialog .ic').onclick = () => dialog.close();
  dialog.onclose = () => albumLife?.abort();
  function controls() {
    newButton.disabled = busy || !connected;
    historyButton.disabled = busy;
    $('.submit-message').disabled = busy || !connected || thread?.unavailable || !input.value.trim();
    $('.choose-song').disabled = busy;
    input.readOnly = busy;
  }
  function resize() {
    if (!active) return;
    const v = window.visualViewport;
    const typing = v && v.height < innerHeight - 100;
    root.style.setProperty('--chat-height',typing ? v.height+'px' : 'var(--app-h,100dvh)');
    root.style.setProperty('--chat-top',typing ? v.offsetTop+'px' : '0px');
    root.classList.toggle('typing',!!typing);
  }
  function compose() {
    input.style.height = 'auto';
    input.style.height = Math.min(110,input.scrollHeight)+'px';
    controls();
  }
  input.oninput = compose;
  input.onkeydown = e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !matchMedia('(pointer:coarse)').matches) {
      e.preventDefault();
      form.requestSubmit();
    }
  };
  const bottom = () => {log.scrollTop = log.scrollHeight;};
  function paint() {
    for (const b of root.querySelectorAll('.track-control')) {
      const playing = player.playing(b.track.id);
      b.innerHTML = playing ? pause : play;
      b.setAttribute('aria-label',(playing?'Pausar ':'Reproducir ')+b.track.title);
    }
  }
  function trackRow(song, onPick) {
    const row = document.createElement('div');
    row.className = 'song-inline';
    const main = button('',onPick || (()=>album(song)));
    main.className = 'song-detail';
    main.innerHTML = player.coverHTML(song)+'<span><b></b><small></small></span>';
    main.querySelector('b').textContent = song.title;
    main.querySelector('small').textContent = song.artist || song.album;
    const toggle = button('',async()=>{
      if (player.playing(song.id)) return player.audio.pause();
      toggle.disabled = true;
      try { if (!await player.play(song.id)) throw Error(); }
      catch { note.textContent = 'No se pudo reproducir. Revisa el archivo en Biblioteca.'; }
      finally { toggle.disabled = false; paint(); }
    });
    toggle.track = song;
    toggle.className = 'track-control ic';
    row.append(main,toggle);
    return row;
  }
  function album(song) {
    sheet(song.album || song.title);
    options.append(trackRow(song,()=>attach(song)),button('Adjuntar al mensaje',()=>attach(song)));
    player.hydrate(options);
    paint();
    if (!song.album) return;
    const box = document.createElement('div');
    options.append(box);
    albumLife = new AbortController();
    showAlbum(box,song,player,albumLife.signal).catch(()=>{ box.textContent='No se pudo abrir el álbum.'; });
  }
  function attach(song) {
    dialog.close();
    attached = song;
    const area = $('.attached');
    root.classList.toggle('has-attachment',!!song);
    area.hidden = !song;
    area.replaceChildren();
    if (song) {
      const clear = button('',()=>attach(null));
      clear.className = 'ic';
      clear.innerHTML = close;
      clear.setAttribute('aria-label','Quitar canción');
      const row = trackRow(song);
      row.append(clear);
      area.append(row);
      player.hydrate(area);
      paint();
    }
  }
  function pick() {
    sheet('Adjuntar canción');
    const hint = document.createElement('p');
    hint.textContent = 'Solo se envían el título, el artista y el álbum junto con tu mensaje.';
    const search = document.createElement('input');
    search.type = 'search';
    search.placeholder = 'Buscar en mi biblioteca';
    const results = document.createElement('div');
    options.append(hint,search,results);
    search.oninput = () => {
      const q = player.norm(search.value), now = player.cur();
      const songs = player.list().filter(t=>player.searchKey(t).includes(q));
      const index = now ? songs.findIndex(t=>t.id===now.id) : -1;
      if (!q && index > 0) songs.unshift(...songs.splice(index,1));
      results.replaceChildren(...songs.slice(0,30).map(t=>trackRow(t,()=>attach(t))));
      if (!songs.length) results.textContent = q ? 'Sin resultados.' : 'Importa música desde tu biblioteca.';
      player.hydrate(results);
      paint();
    };
    search.oninput();
  }
  $('.choose-song').onclick = pick;
  function empty() {
    const start = document.createElement('div');
    start.className = 'chat-start';
    start.innerHTML = `<svg viewBox="0 0 52 44" aria-hidden="true"><path d="M2 19v6M10 12v20M18 5v34M26 15v14M34 9v26M42 14v16M50 20v4"/></svg>
      <h2>¿Qué escuchamos hoy?</h2>`;
    const now = player.cur();
    if (now) start.append(trackRow(now));
    else if (!connected && player.list().length) {
      const choose = button('Elegir una canción',pick);
      choose.className = 'suggestion';
      start.append(choose);
    }
    if (connected) {
      const prompt = button(now?'Buscar canciones parecidas':'Descubrir música nueva',()=>{
        if (now) attach(now);
        input.value = now ? 'Recomiéndame tres canciones parecidas a esta.' : 'Quiero descubrir música nueva. ';
        compose();
        input.focus();
      });
      prompt.className = 'suggestion';
      start.append(prompt);
    }
    log.append(start);
  }
  function message({role,text}) {
    if (role === 'user') {
      const bubble = document.createElement('div');
      bubble.className = 'bubble';
      bubble.textContent = text;
      log.append(bubble);
    } else {
      const node = answer(text);
      const match = matchingSong(text,player);
      if (match) node.append(trackRow(match));
      const copy = button('',async()=>{
        try { await navigator.clipboard.writeText(text); note.textContent='Respuesta copiada.'; }
        catch { note.textContent='Selecciona el texto para copiarlo.'; }
      });
      copy.className = 'ic copy';
      copy.setAttribute('aria-label','Copiar respuesta');
      copy.innerHTML = icon('M8 7h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zM15 4V3H5a2 2 0 0 0-2 2v11');
      node.append(copy);
      log.append(node);
    }
  }
  function draw() {
    log.replaceChildren();
    if (!turns.length) empty();
    for (const turn of turns) message(turn);
    player.hydrate(log);
    paint();
    bottom();
    controls();
  }
  function showThread(data) {
    thread = data;
    turns = data?.messages || [];
    note.textContent = data?.unavailable ? 'Este chat ya no está disponible. Elige otra conversación o crea una nueva.' : '';
    draw();
  }
  async function switchThread(id) {
    if (busy || !connected) return;
    dialog.close();
    busy = true;
    controls();
    try {
      const data = web ? await player.request('thread',{id}) : {};
      input.value = '';
      attach(null);
      showThread(data.thread);
    } catch { note.textContent = 'No se pudo cambiar de conversación. Comprueba la conexión.'; }
    finally { busy = false; compose(); }
  }
  newButton.onclick = ()=>switchThread(null);
  historyButton.onclick = ()=>{
    sheet('Conversaciones');
    if (!thread?.entries.length) options.textContent = 'Aquí aparecerán tus conversaciones con Sol.';
    for (const entry of thread?.entries || []) {
      const item = button(entry.title,()=>switchThread(entry.id));
      item.setAttribute('aria-current',String(entry.id===thread.id));
      options.append(item);
    }
  };
  modelButton.onclick = ()=>{
    sheet('ISyChat');
    const desc = document.createElement('p');
    desc.textContent = web ? 'Sol 6.2 Instantánea usa la cuenta de ChatGPT de tu computadora. Tus mensajes quedan en ese chat.' :
      'Las canciones se reproducen aquí. Tú eliges qué ficha compartir.';
    options.append(desc);
    if (thread?.url && /^https:\/\/chatgpt\.com\/c\/[a-zA-Z0-9_-]+$/.test(thread.url)) {
      link.href = thread.url;
      options.append(link);
    }
    const explore = button('Explorar en Discovery',()=>dialog.close());
    explore.dataset.tabJump = 'discovery';
    options.append(explore,button('Mis dispositivos',()=>{dialog.close();player.setup();}));
    if (connected && !busy) options.append(button('Cerrar sesión de ChatGPT',()=>{
      dialog.close(); attach(null); input.value=''; showThread(null); connect('logout');
    }));
  };
  async function connect(action='status') {
    const token = ++revision;
    clearTimeout(timer);
    connected = false;
    controls();
    if (!player.linked()) {
      web=false;
      $('header b').textContent='ISyChat';
      showThread(null);
      note.replaceChildren(button('Vincula tu computadora para conversar',player.setup));
      return;
    }
    note.textContent = 'Conectando…';
    try {
      const data = await player.request(action);
      if (token!==revision || !active) return;
      const accountState = data.state;
      web = !!data.web;
      connected = accountState === 'connected';
      $('header b').textContent = connected ? (web?'Sol 6.2 Instantánea':'ChatGPT') : 'ISyChat';
      if (connected && action !== 'status') return connect();
      if (connected) {
        if (web) showThread(data.thread);
        else { note.textContent=''; draw(); }
        if (data.busy) {
          connected=false;
          note.textContent='Esperando respuesta…';
          timer=setTimeout(()=>connect(),2200);
        }
      } else {
        showThread(null);
        if (accountState==='pending') {
          note.textContent='Termina de iniciar sesión en tu computadora.';
          timer=setTimeout(()=>connect(),3000);
        } else {
          note.replaceChildren(button('Continuar con ChatGPT',()=>connect('login')));
        }
      }
    } catch (e) {
      if (token!==revision) return;
      if (e.message==='401') {
        attach(null);
        showThread(null);
      }
      note.replaceChildren(button('Revisar conexión con tu computadora',()=>connect()));
    }
    controls();
  }
  form.onsubmit = async e=>{
    e.preventDefault();
    const prompt = input.value.trim();
    if (!prompt || !connected || busy || thread?.unavailable) return;
    const song = attached && {title:attached.title,artist:attached.artist,album:attached.album};
    const history = web ? [] : turns.slice(-8).map(t=>({role:t.role,content:t.text.slice(0,3000)}));
    busy = true;
    controls();
    log.querySelector('.chat-start')?.remove();
    message({role:'user',text:prompt});
    input.value='';
    compose();
    note.textContent = 'Pensando…';
    bottom();
    try {
      const result = await player.request('ask',{prompt,history,song,threadId:thread?.id});
      if (!result.text) throw Error(result.state);
      if (web) {
        const entries = thread.entries.filter(e=>e.id!==result.threadId);
        const title = thread.entries.find(e=>e.id===result.threadId)?.title || prompt.slice(0,70);
        entries.unshift({id:result.threadId,title});
        thread={id:result.threadId,entries,url:result.url};
      }
      turns.push({role:'user',text:prompt},{role:'assistant',text:result.text});
      message(turns.at(-1));
      attach(null);
      player.hydrate(log);
      paint();
      note.textContent='';
      bottom();
    } catch (err) {
      input.value=prompt;
      draw();
      if (err.message==='429') note.textContent='Alcanzaste el límite de uso de tu plan.';
      else {
        connected = false;
        note.replaceChildren(button('Revisar el chat antes de reenviar',()=>connect()));
      }
    } finally {busy=false;compose();}
  };
  for (const event of ['playing','pause','ended','emptied','error']) player.audio.addEventListener(event,paint);
  function askSong(song, open) {
    const sheet = document.createElement('dialog');
    sheet.className = 'ask-song';
    sheet.setAttribute('aria-label','Preguntar sobre esta canción');
    sheet.innerHTML = `<header><strong>Preguntar a ChatGPT</strong><button class="ic" aria-label="Cerrar">${close}</button></header>
      <div class="song-inline">${player.coverHTML(song)}<span><b></b><small></small></span></div>
      <div class="ideas"></div>
      <form><textarea rows="2" maxlength="2000" placeholder="Escribe tu pregunta…" aria-label="Pregunta sobre la canción"></textarea>
      <button class="submit-message" aria-label="Enviar a ChatGPT" disabled>${icon('M12 20V4M5 11l7-7 7 7')}</button></form>
      <small>Se adjuntan título, artista y álbum al chat actual.</small>`;
    const get = s=>sheet.querySelector(s);
    get('header button').onclick=()=>sheet.close();
    get('.song-inline b').textContent=song.title;
    get('.song-inline small').textContent=song.artist;
    const field=get('textarea');
    field.oninput=()=>{
      get('.submit-message').disabled=!field.value.trim();
      field.style.height='auto';
      field.style.height=Math.min(130,Math.max(56,field.scrollHeight))+'px';
    };
    for (const [label,prompt] of [
      ['Recomiéndame algo parecido','Recomiéndame cinco canciones parecidas y dime qué tienen en común.'],
      ['Cuéntame su historia','¿Cuál es la historia de esta canción y del álbum?'],
      ['¿Con qué la mezclarías?','¿Qué canción pondrías después para hacer una transición suave y por qué?']
    ]) get('.ideas').append(button(label,()=>{field.value=prompt;field.oninput();}));
    if (input.value.trim()) {
      field.value=input.value;
      field.oninput();
    }
    get('form').onsubmit=async e=>{
      e.preventDefault();
      const text=field.value.trim();
      if (!text) return;
      if (busy) {get('form + small').textContent='Espera a que termine la respuesta anterior.';return;}
      sheet.close();
      await open();
      attach(song);
      input.value=text;
      compose();
      await connecting;
      if (active && connected && attached===song && input.value===text) form.requestSubmit();
    };
    sheet.onclose=()=>sheet.remove();
    document.body.append(sheet);
    player.hydrate(sheet);
    sheet.showModal();
    field.oninput();
  }
  return {root,askSong,
    enter() {
      if (!active) {
        active=true;
        window.visualViewport?.addEventListener('resize',resize);
        window.visualViewport?.addEventListener('scroll',resize);
        if (!busy) connecting = connect();
      }
      resize();
      compose();
      paint();
    },
    leave() {
      if (!active) return;
      active=false;
      clearTimeout(timer);
      revision++;
      dialog.close();
      window.visualViewport?.removeEventListener('resize',resize);
      window.visualViewport?.removeEventListener('scroll',resize);
    }
  };
}
