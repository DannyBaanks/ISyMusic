import {diagnose} from './chat-fault.js';
import {albumCard, viewCard} from './album-card.js';
import {answer, localSong, matchingSong, showAlbum, showCover} from './answers.js';

const icon = paths => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths+'"/></svg>';
const solid = paths => icon(paths).replace('<path','<path fill="currentColor"');
const play = icon('M7 4l13 8-13 8z'), pause = icon('M7 5h3v14H7zM15 5h3v14h-3z');
const plus = icon('M5 12h14M12 5v14'), close = icon('M6 6l12 12M6 18L18 6');

// Names come only from service events. Never infer a tool call from Markdown.
const activityLabels = new Map([
  ['isymcp_ask','Consultar a Sol'],
  ['music_attachment','Ficha de canción adjunta'],
  ['library_query','Leer la ficha de la canción'],
  ['music_get_currently_playing','Ver qué está sonando'],
  ['music_library','Buscar en tu biblioteca'],
  ['music_metadata','Leer fichas de canciones'],
  ['music_match_tracks','Preparar álbum'],
  ['music_import_status','Revisar la descarga'],
  ['music_suggest_cover','Preparar portada'],
  ['music_open_player','Abrir reproductor'],
  ['music_preview_metadata','Proponer cambios de ficha'],
  ['music_play_track','Reproducir canción'],
  ['music_control','Controlar la reproducción'],
  ['music_get_devices','Consultar dispositivos'],
  ['music_dj_generate_set','Preparar mezcla'],
  ['tube_resolve_source','Buscar versiones'],
  ['isymcp_find_files','Buscar archivos'],
  ['isymcp_file_page','Buscar archivos'],
  ['isymcp_file_preview','Leer un archivo'],
  ['isymcp_read_selection','Leer el fragmento elegido'],
  ['isymcp_open_editing_folder','Abrir carpeta de edición'],
  ['isymcp_save_to_editing','Guardar en edición'],
  ['isymcp_read_edit_selection','Ver la selección de edición'],
  ['isymcp_open_video_demo','Explorar fotogramas'],
  ['isymcp_read_video_selection','Ver los fotogramas elegidos'],
  ['isymcp_open_control_center','Abrir el centro de control'],
  ['isymcp_get_overview','Revisar el estado de la computadora'],
  ['shell_exec','Ejecutar un comando'],
  ['library_search','Buscar en tu biblioteca'],
  ['now_playing','Ver qué está sonando'],
  ['play_song','Reproducir canción'],
  ['playback','Controlar la reproducción'],
  ['fetch_page','Leer una página'],
  ['isymem_recall','Buscar en ISyMem'],
  ['isymem_save','Guardar en ISyMem'],
]);
// Other ISyMCP tools are named by family. The exact name stays in the tooltip.
const families = [[/^iphone_/,'Usar el iPhone'],[/^github_/,'Consultar GitHub'],[/^memory_/,'Consultar la memoria'],
  [/^(media|video|audio)_/,'Revisar audio y video'],[/^(comfyui|creative)_/,'Crear una imagen'],[/^figma_/,'Trabajar en Figma'],
  [/^codex_/,'Trabajar con Codex'],[/^tablero_/,'Consultar el tablero'],[/^disk_/,'Consultar el disco']];
const labelOf = tool => activityLabels.get(tool) || families.find(([name])=>name.test(tool))?.[1] ||
  tool.replace(/^(music_|isymcp_)/,'').replaceAll('_',' ');
// Every ISyMCP tool that opens a ui:// card in ChatGPT, by the name of its card.
const cardTools = new Map([
  ['music_match_tracks','Álbum'],
  ['music_suggest_cover','Portada propuesta'],
  ['music_open_player','Reproductor de ISyMusic'],
  ['music_preview_metadata','Cambios propuestos'],
  ['isymcp_find_files','Archivos de tu computadora'],
  ['isymcp_open_editing_folder','Carpeta de edición'],
  ['isymcp_save_to_editing','Carpeta de edición'],
  ['isymcp_open_video_demo','Fotogramas de Altura'],
  ['isymcp_open_control_center','Centro de control'],
]);
// Las que usan los modelos dentro de la app: las atiende ISyMusic, no ISyMCP.
const ownTools = new Set(['library_query','music_attachment','library_search','now_playing','play_song','playback','fetch_page','isymem_recall','isymem_save']);
const musicMark = '<img src="icons/icon.svg" alt="">';
const mcpMark = '<img src="icons/isymcp.webp" alt="">';
const check = icon('M5 12l4 4L19 6');

// Repeated calls, such as following a download, share one row with a count.
function grouped(items) {
  const rows = [];
  for (const {tool,state} of items) {
    const same = rows.find(r=>labelOf(r.tool)===labelOf(tool) && r.state===state);
    if (same) same.count++;
    else rows.push({tool,state,count:1});
  }
  return rows;
}
function activityRow({tool,state,count}) {
  const row = document.createElement('div');
  // ISyMusic reads its own song sheet. Everything else goes through ISyMCP.
  const music = ownTools.has(tool);
  row.className = 'tool-step ' + (music?'music':'mcp');
  row.dataset.state = state;
  row.innerHTML = '<span class="tool-brand">'+(music?musicMark:mcpMark)+
    (music?'ISyMusic':'ISyMCP')+'</span><span></span><i></i>';
  row.children[1].textContent = labelOf(tool)+(count>1 ? ' ×'+count : '');
  row.title = tool;
  const mark = row.lastElementChild;
  mark.setAttribute('aria-label',state==='ok'?'Listo':state==='running'?'En curso':'Falló');
  if (state==='ok') mark.innerHTML = check;
  if (state==='failed') mark.textContent = '!';
  return row;
}

function activityLog(items) {
  const details = document.createElement('details');
  details.className = 'chat-activity';
  const summary = document.createElement('summary');
  const brands = new Set();
  for (const item of grouped(items)) {
    const row = activityRow(item);
    const label = row.firstElementChild;
    if (!brands.has(label.textContent)) {
      const badge = label.cloneNode(true);
      badge.classList.add(row.classList[1]);
      summary.append(badge);
      brands.add(label.textContent);
    }
    details.append(row);
  }
  summary.append(items.some(i=>i.state==='failed')?'Revisar actividad':'Ver actividad');
  summary.insertAdjacentHTML('beforeend',icon('M6 9l6 6 6-6'));
  details.prepend(summary);
  return details;
}

function liveReply(log) {
  const box = document.createElement('div');
  box.className = 'live-reply';
  box.innerHTML = '<div class="steps"></div><div class="live-copy"></div><div class="waiting" role="status">'+
    '<i></i><i></i><i></i><span>Esperando respuesta</span></div>';
  log.append(box);
  const [steps,copy,waiting] = box.children;
  const direct = [];
  let reported = [], lastSteps = '', lastText = '';
  const following = () => log.scrollHeight - log.scrollTop - log.clientHeight < 68;
  const valid = item => typeof item?.tool==='string' && /^[a-zA-Z0-9_-]{1,80}$/.test(item.tool) &&
    ['running','ok','failed'].includes(item.state);
  function update(event) {
    const follow = following();
    if (event.type==='tool' && valid(event)) {
      const running = direct.find(item=>item.tool===event.tool && item.state==='running');
      if (running) running.state = event.state;
      else if (direct.length<24) direct.push({tool:event.tool,state:event.state});
    }
    if (Array.isArray(event.tools)) reported = event.tools.filter(valid).slice(0,24);
    const items = [...direct,...reported];
    const signature = JSON.stringify(items);
    if (signature!==lastSteps) {
      steps.replaceChildren(...grouped(items).map(activityRow));
      lastSteps = signature;
    }
    if (event.phase==='thinking') waiting.lastElementChild.textContent='Pensando';
    if (typeof event.text==='string' && event.text && event.text!==lastText) {
      lastText = event.text;
      waiting.hidden = true;
      copy.replaceChildren(answer(lastText,true));
    }
    if (follow) log.scrollTop = log.scrollHeight;
  }
  return {update,following,finish() {
    box.remove();
    return [...direct,...reported].filter(item=>item.state!=='running');
  }};
}

export function createChatPage(player) {
  const root = document.createElement('section');
  root.id = 'music-chat';
  root.setAttribute('aria-label','Chat de ISyMusic');
  root.innerHTML = `
    <header>
      <button class="ic" aria-label="Conversaciones">${icon('M3 6h18M3 12h13M3 18h8')}</button>
      <div class="chat-top">
        <button class="chat-model" aria-label="Opciones de chat"><span class="chat-cat" aria-hidden="true"></span><b>ISyChat</b> ${icon('M6 9l6 6 6-6')}</button>
        <div class="chat-player" role="group" aria-label="Lo que suena">
          <button class="chat-now"><i></i><span><b class="t"></b><small class="a"></small></span></button>
          <button class="ic" data-act="prev" aria-label="Anterior">${solid('M6 5v14M19 5 9 12l10 7z')}</button>
          <button class="ic" data-act="toggle"></button>
          <button class="ic" data-act="next" aria-label="Siguiente">${solid('M18 5v14M5 5l10 7-10 7z')}</button>
        </div>
      </div>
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
  const [historyButton, newButton] = root.querySelectorAll(':scope>header>.ic'), modelButton = $('.chat-model');
  const dialog = $('dialog'), options = $('.options'), link = document.createElement('a');
  link.textContent = 'Abrir en ChatGPT';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  let active = false, busy = false, connected = false, web = false, thread = null, attached, timer, albumLife;
  let turns = [], revision = 0, connecting;
  // Quién contesta: un modelo elegido en la app, o Sol por la computadora vinculada.
  const local = () => player.models?.active() || null;
  const talk = (action, data, onEvent) => local() ? player.models.chat.request(action,{...data,profile:local()},onEvent) : player.request(action,data,onEvent);
  const nameOf = profile => (profile.model.split('/').pop() || profile.name).slice(0,34);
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
    const send = $('.submit-message'), stopping = busy && !!local();
    if (send.classList.toggle('stop',stopping) !== (send.dataset.stop==='1')) {
      send.dataset.stop = stopping ? '1' : '';
      send.innerHTML = stopping ? solid('M7 7h10v10H7z') : icon('M12 20V4M5 11l7-7 7 7');
      send.setAttribute('aria-label',stopping ? 'Detener la respuesta' : 'Enviar mensaje');
    }
    send.disabled = !stopping && (busy || !connected || thread?.unavailable || !input.value.trim());
    $('.choose-song').disabled = busy;
    input.readOnly = busy;
  }
  // In an installed iOS app innerHeight can shrink along with visualViewport.
  // Keep the unfocused height for this orientation while the keyboard animates.
  let fullHeight = 0, width = 0, settle;
  function resize() {
    if (!active) return;
    const v = window.visualViewport;
    const focused = document.activeElement === input;
    if (!focused || width!==innerWidth) {
      width = innerWidth;
      fullHeight = Math.max(innerHeight,document.documentElement.clientHeight);
    }
    const typing = focused && v && v.height < Math.max(fullHeight,innerHeight)-100;
    root.style.setProperty('--chat-height',typing ? v.height+'px' : 'var(--app-h,100dvh)');
    root.style.setProperty('--chat-top',typing ? Math.max(0,v.offsetTop)+'px' : '0px');
    root.classList.toggle('typing',!!typing);
  }
  function settleKeyboard() {
    resize();
    clearTimeout(settle);
    settle = setTimeout(resize,350);
  }
  input.addEventListener('focus',settleKeyboard);
  input.addEventListener('blur',settleKeyboard);
  function compose() {
    input.style.height = 'auto';
    input.style.height = Math.min(110,input.scrollHeight)+'px';
    controls();
  }
  input.oninput = () => {
    compose();
    settleKeyboard();
  };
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
  let cardLife = new AbortController();
  function coverView(card) {
    const box = document.createElement('section');
    box.className = 'chat-cover';
    const feedback = document.createElement('small');
    feedback.setAttribute('role','status');
    if (card.omitted || card.unavailable) {
      feedback.textContent = card.omitted ? 'Vista previa omitida por tamaño.' :
        'Esta tarjeta ya no está disponible. Pídela de nuevo.';
      box.append(feedback);
      return box;
    }
    if (card.kind==='album') return albumCard(card,
      {...player,hydrate:node=>{player.hydrate(node);paint();}},trackRow,cardLife.signal);
    if (card.kind==='view') return viewCard(card,
      {...player,hydrate:node=>{player.hydrate(node);paint();}},trackRow,chatLink());
    if (card.uri!=='ui://isymcp/music-player-v3-1.html' || !card.jpeg?.startsWith('/9j/')) return elsewhere(card.tool);
    const art = document.createElement('div');
    showCover(art,card,cardLife.signal);
    box.append(art,feedback);
    const song = player.list().find(t=>t.id===card.track);
    const missing = player.missingCoverPermission?.();
    if (!song) feedback.textContent='Esta canción no está en este dispositivo.';
    else if (song.hasCover) feedback.textContent='Esta canción ya tiene portada.';
    else if (missing) {
      feedback.textContent='Para guardar, activa «'+missing+'».';
      box.append(button('Abrir ajustes',player.coverSettings));
    } else {
      const save = button('Guardar portada',async()=>{
        save.disabled = true;
        feedback.textContent='Comprobando la propuesta…';
        try {
          await player.saveChatCover(card,thread?.id);
          feedback.textContent='Portada guardada en tu biblioteca.';
          save.remove();
        } catch (e) {
          feedback.textContent = ['expired','conflict','permission'].includes(e.message) ?
            'Revisa la canción y los permisos antes de pedir otra portada.' :
            'No se guardó. Comprueba la conexión con tu computadora.';
          save.disabled = false;
        }
      });
      box.append(save);
    }
    return box;
  }
  function chatLink() {
    if (!/^https:\/\/chatgpt\.com\/c\/[a-zA-Z0-9_-]+$/.test(thread?.url)) return;
    const go = document.createElement('a');
    go.textContent = 'Verla en ChatGPT';
    go.href = thread.url;
    go.target = '_blank';
    go.rel = 'noopener noreferrer';
    return go;
  }
  // Say so when Sol opened a card that this page did not receive or cannot show.
  function elsewhere(tool) {
    const box = document.createElement('section'), info = document.createElement('div');
    const name = document.createElement('b'), line = document.createElement('small');
    box.className = 'card-elsewhere';
    box.innerHTML = mcpMark;
    name.textContent = cardTools.get(tool) || 'Tarjeta de ISyMCP';
    line.textContent = 'Sol abrió esta tarjeta en ChatGPT.';
    info.append(name,line);
    box.append(info,chatLink() ?? '');
    return box;
  }
  function message({role,text,activity,card,retryCover}) {
    if (role === 'user') {
      const bubble = document.createElement('div');
      bubble.className = 'bubble';
      bubble.textContent = text;
      log.append(bubble);
    } else {
      const node = answer(text);
      if (activity?.length) node.prepend(activityLog(activity));
      if (card) node.append(coverView(card));
      else if (!retryCover) {
        const opened = activity?.findLast(t=>t.state==='ok' && cardTools.has(t.tool));
        if (opened) node.append(elsewhere(opened.tool));
      }
      if (card) node.classList.add('with-card');
      for (const pre of node.querySelectorAll('pre')) {
        const box = document.createElement('div'), copyCode = button('Copiar',async()=>{
          try { await navigator.clipboard.writeText(pre.textContent); copyCode.textContent='Copiado'; }
          catch { note.textContent='Selecciona el código para copiarlo.'; }
        });
        box.className = 'answer-code';
        pre.replaceWith(box);
        box.append(pre.dataset.lang || 'Código',copyCode,pre);
      }
      let playable = false;
      for (const named of card ? [] : node.querySelectorAll('.answer-song')) {
        const song = localSong(named.children[0].textContent,named.children[1].textContent,player);
        if (!song) continue;
        named.replaceChildren(trackRow(song));
        playable = true;
      }
      if (retryCover) {
        const candidates = player.list().filter(t=>t.title===retryCover.title && t.artist===retryCover.artist);
        if (candidates.length===1 && !candidates[0].hasCover) {
          const song = candidates[0];
          const retry = button('Pedir otra portada · '+song.title,()=>{
            if (busy || input.value.trim() || attached) {
              note.textContent='Termina tu mensaje actual antes de preparar otra petición.';
              return;
            }
            attach(song);
            input.value='Muéstrame una propuesta de portada para esta canción sin guardarla.';
            compose();
            input.focus();
          });
          retry.className='request-cover';
          node.append(retry);
        }
      }
      const match = !card && !playable && matchingSong(text,player);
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
  let drawn;
  const signature = () => JSON.stringify([thread?.id,connected,turns]);
  function draw(keep) {
    drawn = signature();
    cardLife.abort();
    cardLife = new AbortController();
    log.replaceChildren();
    if (!turns.length) empty();
    for (const turn of turns) message(turn);
    player.hydrate(log);
    paint();
    if (keep===undefined) bottom();
    else log.scrollTop = keep;
    controls();
  }
  // A dropped connection does not mean the message was lost. When the thread
  // comes back with a new answer to it, the draft must not invite a second send.
  let unconfirmed;
  const asked = (list, text) => list.filter((t,i)=>
    t.role==='user' && t.text===text && list[i+1]?.role==='assistant').length;
  function settleDraft() {
    if (!unconfirmed || asked(turns,unconfirmed.text) <= unconfirmed.answered) return;
    if (input.value.trim()===unconfirmed.prompt) {
      input.value='';
      attach(null);
      compose();
    }
    unconfirmed = undefined;
  }
  // While polling, leave an unchanged thread alone and respect a reader who scrolled up.
  function showThread(data, polling) {
    const keep = polling && log.scrollHeight-log.scrollTop-log.clientHeight >= 68 ? log.scrollTop : undefined;
    thread = data;
    turns = data?.messages || [];
    settleDraft();
    note.textContent = data?.unavailable ? 'Este chat ya no está disponible. Elige otra conversación o crea una nueva.' : '';
    if (polling && signature()===drawn) controls();
    else draw(keep);
  }
  async function switchThread(id) {
    if (busy || !connected) return;
    dialog.close();
    busy = true;
    controls();
    try {
      const data = web ? await talk('thread',{id}) : {};
      input.value = '';
      attach(null);
      unconfirmed = undefined;
      showThread(data.thread);
      return;
    } catch { /* The status check below names the cause. */ }
    finally { busy = false; compose(); }
    await connect();
    if (connected) note.textContent = 'No se pudo abrir esa conversación. Inténtalo otra vez.';
  }
  newButton.onclick = ()=>switchThread(null);
  historyButton.onclick = ()=>{
    sheet('Conversaciones');
    if (!thread?.entries.length) options.textContent = local() ? 'Aquí aparecerán tus conversaciones con otros modelos.' : 'Aquí aparecerán tus conversaciones con Sol.';
    for (const entry of thread?.entries || []) {
      const item = button(entry.title,()=>switchThread(entry.id));
      item.setAttribute('aria-current',String(entry.id===thread.id));
      options.append(item);
    }
    options.append(button('Opciones del chat',()=>modelButton.onclick()));
  };
  // ---------- quién contesta ----------
  const say = text => { const p = document.createElement('p'); p.textContent = text; return p; };
  const heading = text => { const h = document.createElement('h4'); h.textContent = text; return h; };
  function choice(title, detail, on, act) {
    const b = button('',act), t = document.createElement('b'), d = document.createElement('small');
    t.textContent = title; d.textContent = detail;
    b.className = 'model-choice';
    b.setAttribute('aria-pressed',String(on));
    b.append(t,d);
    return b;
  }
  async function choose(id) {
    if (busy) return;
    player.models.choose(id);
    dialog.close();
    attach(null);
    thread = null;
    await connect();
  }
  async function addModel(id) {
    try {
      const saved = await player.models.edit(id);
      if (!saved) return modelButton.onclick();
      const profile = player.models.profiles().find(p=>p.id===saved);
      if (!profile?.model) return pickModel(profile);
      await choose(saved);
    } catch (e) { note.textContent = e.message; }
  }
  async function pickModel(profile) {
    sheet('Modelo de '+profile.name);
    const status = say('Buscando sus modelos…'), search = document.createElement('input'), list = document.createElement('div');
    search.type = 'search';
    search.placeholder = 'Buscar o escribir el nombre';
    search.autocapitalize = 'off';
    search.spellcheck = false;
    options.append(search,status,list);
    let ids = [];
    const use = async model => {
      try { await player.models.pick(profile.id,model); await choose(profile.id); }
      catch (e) { status.textContent = e.message; }
    };
    const fill = () => {
      const q = search.value.trim().toLowerCase(), found = ids.filter(id=>id.toLowerCase().includes(q)).slice(0,60);
      list.replaceChildren(...found.map(id=>{
        const b = button(id,()=>use(id));
        b.setAttribute('aria-current',String(id===profile.model));
        return b;
      }));
      if (q && !ids.includes(search.value.trim())) list.append(button('Usar «'+search.value.trim()+'»',()=>use(search.value.trim())));
    };
    search.oninput = fill;
    try {
      ids = await player.models.list(profile.id);
      status.textContent = ids.length ? '' : 'No dio una lista. Escribe el nombre del modelo.';
    } catch (e) { status.textContent = e.message+'. También puedes escribir el nombre del modelo.'; }
    fill();
  }
  async function phoneNotes() {
    sheet('Notas de ISyMem');
    const notes = await player.models.memory.all();
    options.append(say(notes.length ? 'Lo que pediste recordar. Vive solo en este iPhone.' : 'Aún no hay notas. Pide en el chat que recuerde algo.'));
    for (const n of notes) {
      const row = document.createElement('div');
      row.className = 'isymem-note';
      row.append(heading(n.topic),say(n.text),button('Borrar',async()=>{ await player.models.memory.remove(n.id); row.remove(); }));
      options.append(row);
    }
  }
  function modelOptions() {
    const profiles = player.models.profiles(), on = local();
    options.append(heading('Quién contesta'),
      choice('Sol, de ChatGPT','Usa la cuenta de tu computadora',!on,()=>choose(null)),
      ...profiles.map(p=>choice(p.model ? nameOf(p) : 'Falta elegir modelo',p.name+' · '+p.host,on?.id===p.id,()=>p.model ? choose(p.id) : pickModel(p))),
      button('Agregar un modelo',()=>addModel()));
    if (!on) return;
    options.append(heading('Opciones de '+nameOf(on)),button('Cambiar de modelo',()=>pickModel(on)),button('Editar conexión',()=>addModel(on.id)),
      button('Quitar de la lista',async()=>{ await player.models.remove(on.id); await choose(null); }));
    const read = button('',async()=>{
      const next = read.getAttribute('aria-checked')!=='true';
      await player.models.chat.setPcMemory(next);
      read.setAttribute('aria-checked',String(next));
    });
    if (player.linked()) {
      read.className = 'model-switch';
      read.setAttribute('role','switch');
      read.setAttribute('aria-checked','false');
      read.innerHTML = '<span><b>Leer el ISyMem de mi computadora</b><small></small></span><i></i>';
      read.querySelector('small').textContent = 'Solo en este chat. Lo que encuentre se envía a '+on.name+'.';
      player.models.chat.options().then(o=>read.setAttribute('aria-checked',String(o.pcMemory)));
      options.append(read);
    }
    options.append(button('Notas de ISyMem en este iPhone',phoneNotes),
      say('Tus mensajes y lo que consulte van a '+on.host+'. Puede buscar en tu biblioteca, controlar la reproducción y leer páginas; no descarga ni edita música.'));
  }
  // Un sitio que no nombraste: se enseña completo antes de abrirlo.
  if (player.models) player.models.onConsent = ({host,url}) => new Promise(resolve=>{
    sheet('¿Abrir '+host+'?');
    let answer = false;
    const done = value => { answer = value; dialog.close(); };
    const address = say(url);
    address.className = 'consent-url';
    options.append(say(nameOf(local() || {model:'',name:'El modelo'})+' quiere leer esta página para contestarte:'),address,
      button('Abrir esta vez',()=>done('once')),button('Siempre en este chat',()=>done('always')),button('No abrir',()=>done(false)));
    dialog.addEventListener('close',()=>resolve(answer),{once:true});
  });
  modelButton.onclick = ()=>{
    sheet('ISyChat');
    if (player.models) { modelOptions(); if (local()) return options.append(...musicOptions()); options.append(heading('Sol')); }
    const desc = document.createElement('p');
    desc.textContent = web ? 'Sol 6.2 Instantánea usa la cuenta de ChatGPT de tu computadora. Tus mensajes quedan en ese chat.' :
      'Las canciones se reproducen aquí. Tú eliges qué ficha compartir.';
    options.append(desc);
    if (thread?.url && /^https:\/\/chatgpt\.com\/c\/[a-zA-Z0-9_-]+$/.test(thread.url)) {
      link.href = thread.url;
      options.append(link);
    }
    options.append(...musicOptions());
    if (connected && !busy) options.append(button('Cerrar sesión de ChatGPT',()=>{
      dialog.close(); attach(null); input.value=''; showThread(null); connect('logout');
    }));
    if (!player.models) options.append(say('En la app instalada puedes conversar también con otros modelos.'));
  };
  function musicOptions() {
    const explore = button('Explorar en Discovery',()=>dialog.close());
    explore.dataset.tabJump = 'discovery';
    return [explore,button('Mis dispositivos',()=>{dialog.close();player.setup();})];
  }
  let fault;
  function showFault(found) {
    if (fault!==found.code) {
      fault = found.code;
      const box = document.createElement('div');
      box.className = 'chat-fault';
      for (const [tag,text] of [['b',found.title],['p',found.text],['small','Código: '+found.code]]) {
        const line = document.createElement(tag);
        line.textContent = text;
        box.append(line);
      }
      box.append(found.setup ? button('Vincular de nuevo',player.setup) : button('Reintentar',()=>connect()));
      note.replaceChildren(box);
    }
    if (!found.setup) timer = setTimeout(retry,8000);
  }
  function retry() {
    if (active && fault && !busy && !document.hidden) connect('status',true);
  }
  // A phone without Tailscale leaves requests hanging. After a few seconds, look
  // for the computer and give up early only if none of its private ports answer.
  async function request(action) {
    let probe, late;
    const look = () => probe ??= Promise.resolve(player.reach?.() ?? {});
    const lost = new Promise((_,reject)=>{
      if (player.reach) late = setTimeout(async()=>{
        const found = await look();
        if (!found.chat && !found.sync) reject(Error('UNREACHABLE'));
      },3000);
    });
    try { return await Promise.race([player.request(action),lost]); }
    catch (e) {
      const known = /^(\d{3}|PAIR)$/.test(e.message);
      throw Object.assign(Error(e.message),{fault:diagnose(e.message,navigator.onLine,known ? {} : await look())});
    } finally { clearTimeout(late); }
  }
  async function connect(action='status', polling=false) {
    const token = ++revision;
    clearTimeout(timer);
    connected = false;
    controls();
    if (local()) {
      const data = await talk('status',{});
      if (token!==revision || !active) return;
      fault = undefined;
      web = connected = true;
      $('header b').textContent = nameOf(local());
      showThread(data.thread,polling);
      controls();
      return;
    }
    if (!player.linked()) {
      web=false;
      $('header b').textContent='ISyChat';
      showThread(null);
      note.replaceChildren(button('Vincula tu computadora para conversar',player.setup),...(player.models ? [button('Usar otro modelo',()=>modelButton.onclick())] : []));
      return;
    }
    if (!polling) {
      fault = undefined;
      note.textContent = 'Conectando…';
    }
    try {
      const data = await request(action);
      if (token!==revision || !active) return;
      fault = undefined;
      const accountState = data.state;
      web = !!data.web;
      connected = accountState === 'connected';
      $('header b').textContent = connected ? (web?'Sol 6.2 Instantánea':'ChatGPT') : 'ISyChat';
      if (connected && action !== 'status') return connect();
      if (connected) {
        if (web) showThread(data.thread,polling);
        else { note.textContent=''; draw(); }
        if (data.busy) {
          connected=false;
          note.textContent='Esperando respuesta…';
          timer=setTimeout(()=>connect('status',true),2200);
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
      if (token!==revision || !active) return;
      if (e.message==='401') {
        attach(null);
        showThread(null);
      }
      showFault(e.fault || diagnose('',navigator.onLine,{chat:true}));
    }
    controls();
  }
  form.onsubmit = async e=>{
    e.preventDefault();
    if (busy && local()) return player.models.chat.stop();
    const prompt = input.value.trim();
    if (!prompt || !connected || busy || thread?.unavailable) return;
    const song = attached && {title:attached.title,artist:attached.artist,album:attached.album};
    const history = web ? [] : turns.slice(-8).map(t=>({role:t.role,content:t.text.slice(0,3000)}));
    // The computer stores the message without the optional /sol prefix.
    const text = prompt.replace(/^\/sol(?:\s+|$)/iu,'');
    unconfirmed = {prompt,text,answered:asked(turns,text)};
    busy = true;
    controls();
    log.querySelector('.chat-start')?.remove();
    message({role:'user',text:prompt});
    input.value='';
    compose();
    note.textContent = '';
    const live = liveReply(log);
    bottom();
    try {
      const result = await talk('ask',{prompt,history,song,threadId:thread?.id},live.update);
      if (!result.text) throw Error(result.state);
      unconfirmed = undefined;
      if (web) {
        const entries = thread.entries.filter(e=>e.id!==result.threadId);
        const title = thread.entries.find(e=>e.id===result.threadId)?.title || prompt.slice(0,70);
        entries.unshift({id:result.threadId,title});
        thread={id:result.threadId,entries,url:result.url};
      }
      const follow = live.following();
      const activity = live.finish();
      turns.push({role:'user',text:prompt},{role:'assistant',text:result.text,
        activity:result.activity ?? activity,card:result.card,retryCover:result.retryCover});
      message(turns.at(-1));
      attach(null);
      player.hydrate(log);
      paint();
      note.textContent='';
      if (follow) bottom();
    } catch (err) {
      input.value=prompt;
      draw();
      if (err.explained) {
        note.textContent = err.code==='stopped' ? 'Detuviste la respuesta.' : err.message;
        if (['key','model'].includes(err.code)) note.append(' ',button('Abrir Modelos',()=>modelButton.onclick()));
      } else if (err.message==='429') note.textContent='Alcanzaste el límite de uso de tu plan.';
      else {
        connected = false;
        const text = document.createElement('p');
        text.textContent = 'No llegó la respuesta. Puede que Sol sí haya recibido tu mensaje.';
        note.replaceChildren(text,button('Revisar el chat antes de reenviar',()=>connect()));
      }
    } finally {busy=false;compose();}
  };
  // Arriba: mientras suena, un minirreproductor; en silencio, el modelo con el gatito.
  // Las opciones del chat también están en Conversaciones, para llegar a ellas mientras suena.
  // Al pausar espera un momento, para poder reanudar ahí mismo y no parpadear entre canciones.
  let quiet;
  function sounding(now = false) {
    const song = player.cur?.(), on = !!song && !player.audio.paused && !player.audio.ended;
    clearTimeout(quiet);
    if (on || now) root.classList.toggle('sounding',on);
    else if (root.classList.contains('sounding')) quiet = setTimeout(()=>
      root.querySelector('.chat-player :focus-visible') ? sounding() : root.classList.remove('sounding'),5000);
    if (!song) return;
    const label = $('.chat-now');
    const art = [song.id,song.hasCover,song.coverStamp].join();
    if (label.dataset.art !== art) {
      label.dataset.art = art;
      label.firstElementChild.innerHTML = player.coverHTML(song);
      player.hydrate(label);
    }
    label.querySelector('.t').textContent = song.title;
    label.querySelector('.a').textContent = song.artist || 'Artista desconocido';
    label.setAttribute('aria-label','Abrir reproductor, '+song.title);
    const toggle = $('.chat-player [data-act=toggle]');
    toggle.innerHTML = solid(on ? 'M8 6h1.2v12H8zM14.8 6H16v12h-1.2z' : 'M7 4l13 8-13 8z');
    toggle.setAttribute('aria-label',on ? 'Pausar' : 'Reproducir');
  }
  $('.chat-now').onclick = ()=>player.open();
  for (const event of ['playing','pause','ended','emptied','error']) player.audio.addEventListener(event,()=>{paint();sounding();});
  function askSong(song, open) {
    const sheet = document.createElement('dialog');
    sheet.className = 'ask-song';
    sheet.setAttribute('aria-label','Preguntar sobre esta canción');
    sheet.innerHTML = `<header><strong></strong><button class="ic" aria-label="Cerrar">${close}</button></header>
      <div class="song-inline">${player.coverHTML(song)}<span><b></b><small></small></span></div>
      <div class="ideas"></div>
      <form><textarea rows="2" maxlength="2000" placeholder="Escribe tu pregunta…" aria-label="Pregunta sobre la canción"></textarea>
      <button class="submit-message" aria-label="Enviar pregunta" disabled>${icon('M12 20V4M5 11l7-7 7 7')}</button></form>
      <small>Se adjuntan título, artista y álbum al chat actual.</small>`;
    const get = s=>sheet.querySelector(s);
    get('header strong').textContent = 'Preguntar a '+(local() ? nameOf(local()) : 'ChatGPT');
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
        sounding(true);
        active=true;
        window.addEventListener('resize',resize);
        window.addEventListener('online',retry);
        document.addEventListener('visibilitychange',retry);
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
      clearTimeout(settle);
      window.removeEventListener('resize',resize);
      window.removeEventListener('online',retry);
      document.removeEventListener('visibilitychange',retry);
      window.visualViewport?.removeEventListener('resize',resize);
      window.visualViewport?.removeEventListener('scroll',resize);
    }
  };
}
