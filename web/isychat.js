// Local playback lives in the PWA. Only the empty-library demo uses the sandbox.
import { discoveryReader } from './discovery.js';

const sample = { title: 'In The Zone', album: 'Mr. Foolish', artist: 'Airbird & Napolian' };

export function openChat(player) {
  const old = document.getElementById('isychat');
  if (old?.open) return;
  if (old && (player.list().length || !old.querySelector('.chat-prompt'))) {
    old.dispatchEvent(new Event('dispose'));
    old.remove();
  }
  if (!player.list().length) return openChatDemo(player);

  const dialog = document.createElement('dialog');
  dialog.id = 'isychat';
  dialog.setAttribute('aria-labelledby','isychat-title');
  dialog.innerHTML = `<header><strong id="isychat-title">ISyChat</strong><span>Mi música</span>
    <button type="button" class="ic" aria-label="Cerrar ISyChat"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M6 18L18 6"/></svg></button></header>
    <div class="chat-scroll">
      <div class="chat-track"><div class="chat-art"></div><div class="chat-info">
        <strong></strong><span></span><small></small></div>
        <button type="button" class="chat-play"></button></div>
      <small role="status"></small>
      <details class="chat-pick"><summary>Elegir otra canción</summary>
        <input type="search" aria-label="Buscar en mi música" placeholder="Canción, artista o álbum">
        <div class="chat-results"></div></details>
      <section class="chat-account"></section>
    </div>`;
  const el = selector => dialog.querySelector(selector);
  const matches = player.list().filter(t => player.norm(t.title) === 'in the zone' &&
    player.norm(t.artist) === 'airbird napolian');
  let song = player.cur() || (matches.length === 1 && matches[0]) || player.list()[0];
  const button = el('.chat-play');
  const status = el('[role=status]');
  const life = new AbortController();
  const signal = life.signal;
  const paint = () => {
    const playing = player.playing(song.id);
    button.setAttribute('aria-label', (playing ? 'Pausar ' : 'Reproducir ') + song.title);
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
      (playing ? '<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>' : '<path d="M6 3l15 9-15 9z"/>') + '</svg>';
  };
  function select(t) {
    if (song.id !== t.id) el('.chat-account').dispatchEvent(new Event('trackchange'));
    song = t;
    el('.chat-art').innerHTML = player.coverHTML(t);
    player.hydrate(el('.chat-art'));
    el('.chat-info strong').textContent = t.title;
    el('.chat-info span').textContent = t.artist;
    el('.chat-info small').textContent = t.album || 'En tu biblioteca';
    el('details').open = false;
    status.textContent = '';
    paint();
  }
  function search() {
    const q = player.norm(el('input').value);
    const results = el('.chat-results');
    results.replaceChildren();
    for (const t of player.list().filter(t => player.searchKey(t).includes(q)).slice(0, 30)) {
      const item = document.createElement('button');
      item.textContent = [t.title, t.artist, t.album].filter(Boolean).join(' · ');
      item.onclick = () => select(t);
      results.append(item);
    }
    if (!results.childElementCount) results.textContent = 'Sin coincidencias en este dispositivo.';
  }
  el('input').oninput = search;
  el('details').ontoggle = () => { if (el('details').open) search(); };
  el('.ic').onclick = () => dialog.close();
  dialog.onclose = () => { life.abort(); dialog.remove(); };
  for (const event of ['playing','pause','ended','emptied','error'])
    player.audio.addEventListener(event, paint, { signal });
  button.onclick = async () => {
    status.textContent = '';
    if (player.playing(song.id)) return player.audio.pause();
    const selected = song;
    button.disabled = true;
    try {
      if (!await player.play(selected.id)) throw Error();
    } catch {
      if (song === selected) status.textContent = 'No se pudo iniciar el audio. Vuelve a tocar Play o elige otra canción.';
    } finally {
      button.disabled = false;
      paint();
    }
  };
  document.body.append(dialog);
  select(song);
  dialog.showModal();
  mountAccount(el('.chat-account'), player, () => song, signal);
}

function openChatDemo(player) {
  const existing = document.getElementById('isychat');
  if (existing?.querySelector('.chat-prompt')) {
    const nextLife = new AbortController();
    existing.addEventListener('close', () => nextLife.abort(), {once:true});
    existing.showModal();
    mountAccount(existing.querySelector('.chat-account'), player, () => null, nextLife.signal);
    return;
  }
  const dialog = document.createElement('dialog');
  dialog.id = 'isychat';
  dialog.setAttribute('aria-labelledby', 'isychat-title');
  dialog.innerHTML = `<header><strong id="isychat-title">ISyChat</strong><span>Demo local</span>
    <button type="button" class="ic" aria-label="Cerrar ISyChat">
      <svg viewBox="0 0 24 24"><path d="M6 6l12 12M6 18L18 6"/></svg>
    </button></header>
    <div class="chat-scroll">
      <p>Importa una canción para reproducirla aquí. También puedes explorar una tarjeta de ejemplo.</p><button type="button" class="btn" data-act="import">Importar música</button>
      <button type="button" class="chat-prompt">¿De qué álbum es In The Zone? <span aria-hidden="true">↑</span></button>
      <p role="status"></p>
    </div>`;
  document.body.append(dialog);
  dialog.querySelector('[data-act=import]').onclick = () => dialog.close();
  const account = document.createElement('section');
  account.className = 'chat-account';
  dialog.querySelector('.chat-scroll').append(account);
  const prompt = dialog.querySelector('.chat-prompt');
  const status = dialog.querySelector('[role=status]');
  dialog.querySelector('.ic').onclick = () => dialog.close();
  const accountLife = new AbortController();
  dialog.addEventListener('close', () => accountLife.abort(), {once:true});
  dialog.showModal();
  mountAccount(account, player, () => null, accountLife.signal);
  prompt.onclick = async () => {
    prompt.disabled = true;
    status.textContent = 'Abriendo el álbum…';
    const frame = document.createElement('iframe');
    frame.height = 280;
    frame.title = 'Álbum de ejemplo';
    frame.setAttribute('sandbox', 'allow-scripts');
    const controller = new AbortController();
    const fail = () => {
      controller.abort();
      frame.remove();
      prompt.disabled = false;
      status.textContent = 'La tarjeta no se pudo abrir. Toca la pregunta para reintentar.';
    };
    const timer = setTimeout(fail, 10000);
    dialog.addEventListener('dispose', () => {
      clearTimeout(timer);
      controller.abort();
    }, { once:true, signal:controller.signal });
    try {
      const reader = discoveryReader({ tracks: [sample], consent: { library: true } });
      const { items: [song] } = await reader.call('library_query', { group_by: 'track', query: sample.title });
      const res = await fetch('./vendor/isymcp-album.html', { signal: controller.signal });
      if (!res.ok) throw Error('album');
      const html = await res.text();
      if (controller.signal.aborted) return;
      const album = { albumId: 'fixture', artist: song.artist, album: song.album,
        tracks: [{ ...song, trackId: 'fixture', duration: 173 }] };
      // Only the MCP Apps initialization and resize messages are handled here.
      // Do not forward tools, external links or messages from other frames.
      const send = payload => frame.contentWindow.postMessage({ jsonrpc: '2.0', ...payload }, '*');
      window.addEventListener('message', ({ source, data }) => {
        if (source !== frame.contentWindow || data?.jsonrpc !== '2.0') return;
        if (data.method === 'ui/initialize') {
          send({ id: data.id, result: { protocolVersion: '2026-01-26',
            hostInfo: { name: 'ISyChat', version: '0.1' }, hostCapabilities: {},
            hostContext: { theme: 'dark', displayMode: 'inline' } } });
        } else if (data.method === 'ui/notifications/initialized') {
          clearTimeout(timer);
          send({ method: 'ui/notifications/tool-input', params: { arguments: { album: song.album } } });
          send({ method: 'ui/notifications/tool-result', params: { content: [],
            _meta: { player: { tab: 'album', online: false, asOf: new Date().toISOString(), album } } } });
          status.textContent = 'Álbum de ejemplo. Importa un archivo de audio para escuchar tu música.';
        } else if (data.method === 'ui/notifications/size-changed' && Number.isFinite(data.params?.height)) {
          frame.height = Math.min(900, Math.max(280, data.params.height));
        }
      }, { signal: controller.signal });
      frame.srcdoc = html;
      status.before(frame);
    } catch {
      clearTimeout(timer);
      if (!controller.signal.aborted) fail();
    }
  };
}

function mountAccount(box, player, selection, signal) {
  const $ = selector => box.querySelector(selector);
  if (!player.linked()) {
    box.textContent = 'Para conversar con ChatGPT, vincula tu computadora en Ajustes → Mis dispositivos.';
    return;
  }
  let timer;
  signal.addEventListener('abort', () => clearTimeout(timer));
  const messages = {
    idle:'Abre ChatGPT en tu computadora para permitir el uso de tu plan.',
    pending:'Termina de iniciar sesión en el navegador de tu computadora. Después vuelve aquí.',
    expired:'Tu sesión caducó. Vuelve a conectarte.',
    denied:'No se pudo autorizar la cuenta. Puedes volver a intentarlo.',
    permission:'Revisa si tu cuenta permite usar el plan con ISyMusic y concede ese permiso.',
    revoke:'Sesión local cerrada. Revisa también el acceso de ISyMusic en ChatGPT.',
    failed:'No se pudo iniciar la conexión. Comprueba internet en tu computadora.',
  };
  const usage = '<a href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener noreferrer">Gestionar uso</a>';
  async function connect(action) {
    clearTimeout(timer);
    box.textContent = 'Consultando tu computadora…';
    try {
      const { state, email } = await player.request(action);
      if (signal.aborted) return;
      if (state === 'connected') return composer(email);
      box.innerHTML = '<p></p>';
      $('p').textContent = messages[state] || messages.failed;
      if (state === 'pending') {
        timer = setTimeout(() => connect('status'), 3000);
      } else {
        box.insertAdjacentHTML('beforeend', '<button type="button" class="btn">Continuar con ChatGPT</button>');
        $('button').onclick = () => connect('login');
        if (state === 'permission' || state === 'revoke') box.insertAdjacentHTML('beforeend', usage);
      }
    } catch (e) {
      if (signal.aborted) return;
      box.innerHTML = '<p></p><button type="button" class="btn ghost">Volver a comprobar</button>';
      $('p').textContent = e.message === '401' ? 'Revisa el vínculo en Ajustes → Mis dispositivos.' :
        'Activa Tailscale y comprueba que ISyChat esté abierto en tu computadora.';
      $('button').onclick = () => connect('status');
    }
  }
  function composer(email) {
    box.innerHTML = `<small><span></span>Usando tu plan de ChatGPT · ${usage}</small>
      <div class="chat-log" aria-live="polite"></div>
      <label><input type="checkbox">Compartir título, artista y álbum con GPT</label>
      <form><input type="text" placeholder="Pregunta sobre tu música" aria-label="Mensaje" maxlength="2000" required>
      <button class="chat-send" aria-label="Enviar mensaje">↑</button></form>
      <p role="status"></p><button type="button" class="chat-end">Cerrar sesión de ChatGPT</button>`;
    if (email) $('small span').textContent = email + ' · ';
    if (!selection()) $('label').style.display = 'none';
    const history = [];
    const input = $('input[type=text]'), share = $('input[type=checkbox]'), note = $('[role=status]');
    function line(text, mine) {
      const p = document.createElement('p');
      p.className = 'chat-turn' + (mine ? ' mine' : '');
      p.textContent = text;
      $('.chat-log').append(p);
      return p;
    }
    $('.chat-end').onclick = () => {
      box.removeEventListener('trackchange', reset);
      connect('logout');
    };
    let revision = 0;
    function reset() {
      revision++;
      share.checked = false;
      history.length = 0;
      $('.chat-log').replaceChildren();
      note.textContent = 'Nueva canción. Elige si quieres compartir sus datos.';
    }
    box.addEventListener('trackchange', reset, { signal });
    share.onchange = () => {
      history.length = 0;
      note.textContent = 'Nueva conversación. Los mensajes anteriores quedan fuera de contexto.';
    };
    $('form').onsubmit = async e => {
      e.preventDefault();
      const prompt = input.value.trim();
      if (!prompt || input.disabled) return;
      const turn = revision;
      const t = selection();
      const song = share.checked && t ? {title:t.title,artist:t.artist,album:t.album} : undefined;
      const mine = line(prompt, true);
      note.textContent = 'Consultando…';
      const controls = box.querySelectorAll('input,button');
      controls.forEach(el => el.disabled = true);
      try {
        const result = await player.request('ask', {prompt, song, history:history.slice(-8)});
        if (signal.aborted || turn !== revision) return;
        if (result.state) {
          if (result.state === 'expired') {
            box.removeEventListener('trackchange', reset);
            return connect('status');
          }
          throw Error(result.state);
        }
        history.push({role:'user', content:prompt}, {role:'assistant',content:result.text.slice(0,3000)});
        line(result.text);
        input.value = '';
        note.textContent = result.model;
      } catch (error) {
        if (turn !== revision || signal.aborted) return;
        mine.remove();
        note.textContent = error.message === '429' ? 'Alcanzaste el límite. Revisa Gestionar uso.' :
          error.message === 'permission' ? messages.permission : 'No se pudo completar la consulta. Conservamos tu mensaje.';
      } finally {
        controls.forEach(el => el.disabled = false);
        if (!signal.aborted) note.scrollIntoView({block:'nearest'});
      }
    };
  }
  connect('status');
}
