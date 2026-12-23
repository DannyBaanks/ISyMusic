import { describeTrack, thumbnail, applyEdit } from './catalog-sync.js';
import { scanPair } from './pair-camera.js';

// Only metadata explicitly selected below leaves the PWA. Audio, paths,
// covers and external API credentials stay on the phone. ISyChat uses a separate opt-in request.
const settingsKey = 'musicSync.v1';
const deviceKey = 'musicSync.device';
const eventPrefix = 'musicPlay|';
const trim = v => String(v || '').slice(0, 180);
export function metadata(t) {
  return { id: t.id, title: trim(t.title).trim() || 'Sin título', artist: trim(t.artist), addedAt: Number.isSafeInteger(t.addedAt) ? t.addedAt : 0 };
}
export function parsePair(text) {
  const match = /^(https:\/\/[a-z0-9.-]+\.ts\.net:10443)\s+([a-f0-9]{64})$/.exec(text.trim());
  return match && { url: match[1], key: match[2] };
}

// Decode complete UTF-8 records across arbitrary network chunk boundaries.
export async function chatResponse(res, notify, current = () => true) {
  if (!res.ok || !current()) throw Error(String(res.status));
  if (!res.headers.get('content-type')?.startsWith('application/x-ndjson')) return res.json();
  const reader = res.body.getReader(), decoder = new TextDecoder();
  let pending = '';
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (!current()) throw Error('PAIR');
      if (done) throw Error('INTERRUPTED');
      pending += decoder.decode(value,{stream:true});
      let end;
      while ((end = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0,end);
        pending = pending.slice(end+1);
        if (!line) continue;
        const event = JSON.parse(line);
        if (event.type === 'end') {
          if (event.code !== 200) throw Error(String(event.code));
          return event.data;
        }
        if (event.type === 'progress' || event.type === 'tool') notify?.(event);
      }
      if (pending.length > 1024*1024) throw Error('INVALID');
    }
  } finally { await reader.cancel().catch(()=>{}); }
}

// La PC entrega el audio en tramos: 46 MB en una sola respuesta base64 ocupan más de 100 MB de memoria
// y un corte obliga a empezar de cero. Lo ya recibido se conserva en `part` para seguir desde ahí.
export const AUDIO_CHUNK = 2 * 1024 * 1024, MAX_AUDIO = 64 * 1024 * 1024;
export async function fetchAudio({ url, headers, delivery, part, allowed, signal, tries = 3, wait = 800, timeout = 30000 }) {
  const { id, bytes } = delivery;
  if (!/^[0-9a-f-]{36}$/.test(id) || !Number.isSafeInteger(bytes) || bytes < 8 || bytes > MAX_AUDIO) return null;
  while (part.size < bytes) {
    const end = Math.min(part.size + AUDIO_CHUNK, bytes) - 1;
    for (let n = 1; ; n++) {
      if (!allowed() || signal?.aborted) throw Error('PAUSED');
      const request = new AbortController(), stop = () => request.abort(), timer = setTimeout(stop, timeout);
      signal?.addEventListener('abort', stop);
      try {
        const res = await fetch(url + '/audio/' + id, { signal: request.signal, credentials: 'omit', redirect: 'error',
          cache: 'no-store', referrerPolicy: 'no-referrer', headers: { ...headers, Range: `bytes=${part.size}-${end}` } });
        if (res.status === 404) throw Error('GONE');
        if (res.status !== 206) throw Error(String(res.status));
        const chunk = await res.blob();
        if (chunk.size !== end - part.size + 1) throw Error('SHORT');
        part.chunks.push(chunk); part.size += chunk.size;
        break;
      } catch (e) {
        if (e.message === 'GONE' || n >= tries) throw e;
      } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
      await new Promise((r) => setTimeout(r, wait * n));
    }
  }
  return new Blob(part.chunks, { type: 'audio/mp4' });
}

export function createMusicSync({ db, tracks, current, stats, execute, notify, details, queue, edit, receive }) {
  let config, pending, timer, lastCatalog, lastScan = 0, lastSuccess, failure, ack;
  let importAck, editAck, photos = [];
  let audioParts = false, part;
  let dataVersion = 0, revision = 0, initialized = false;
  const status = () => failure || (lastSuccess ? 'Sincronizado a las ' + lastSuccess.toLocaleTimeString() : 'Conectando…');
  function paint() {
    const line = document.querySelector('[data-sync-status]');
    if (line) line.textContent = status();
  }
  function schedule(delay = 0) {
    clearTimeout(timer);
    if (config && !pending) timer = setTimeout(pump, delay);
  }
  function dirty() { revision++; lastScan = 0; schedule(); }
  async function pump() {
    if (!config || pending) return;
    const cfg = config, scan = revision;
    const request = new AbortController();
    pending = request;
    const timeout = setTimeout(() => request.abort(), 12000);
    let bodyTimer;
    let delay = (cfg.control || cfg.write || cfg.imports) && !document.hidden ? 3000 : 9000;
    try {
      const plays = stats() ? await db.pendingPlays() : [];
      const body = { device: cfg.device, current: current(), control: cfg.control && !document.hidden,
        stats: stats(), plays, ack };
      if (dataVersion >= 3) Object.assign(body, { albumPlayer:true, imports:!!cfg.imports && !document.hidden, importAck,
        ...(audioParts && { audioParts:true }) });
      if (cfg.extended) Object.assign(body, { extended:true, write:!!cfg.write, queue:queue(), editAck, photos });
      let serialized;
      if (!lastScan || Date.now() - lastScan > 60000) {
        const catalog = tracks().map(t => {
          const base = metadata(t);
          if (cfg.extended) {
            const { pulse, candidates } = details(t);
            base.details = describeTrack(t, pulse, candidates, dataVersion);
          }
          return base;
        });
        if (catalog.length > 10000) throw new Error('limit');
        serialized = JSON.stringify(catalog);
        if (serialized !== lastCatalog) body.tracks = catalog;
      }
      if (config !== cfg) return;
      const start = performance.now();
      const response = await fetch(cfg.url + '/sync', {
        method: 'POST', signal: request.signal, credentials: 'omit', redirect: 'error',
        cache: 'no-store', referrerPolicy: 'no-referrer',
        headers: { Authorization: 'Bearer ' + cfg.key, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      clearTimeout(timeout);
      // La entrega de un audio grande (base64) puede tardar más que la propia petición.
      bodyTimer = setTimeout(() => request.abort(), 90000);
      if (!response.ok) {
        if (response.status === 400 && dataVersion) { dataVersion = 0; audioParts = false; lastScan = 0; }
        throw new Error(String(response.status));
      }
      const data = await response.json();
      clearTimeout(bodyTimer);
      if (config !== cfg) return;
      audioParts = data.audioParts === true;
      const version = data.protocol >= 4 ? 4 : data.protocol >= 3 ? 3 : 0;
      const received = new Set(data.received);
      await db.ackPlays(plays.filter(e => received.has(e.event)).map(e => e.event));
      if (config !== cfg) return;
      if (serialized && revision === scan) { lastCatalog = serialized; lastScan = Date.now(); }
      if (version !== dataVersion) {
        dataVersion = version;
        lastScan = 0;
        delay = 0;
      }
      if (data.needTracks) { lastCatalog = undefined; lastScan = 0; }
      failure = ''; lastSuccess = new Date(); ack = undefined;
      if (plays.length === 100 || data.needTracks || revision !== scan) delay = 0;
      photos = [];
      editAck = undefined;
      importAck = undefined;
      if (data.delivery && cfg.imports && !document.hidden) {
        const delivery = data.delivery;
        const allowed = () => cfg === config && cfg.imports && !document.hidden;
        let ok = false, later = false;
        try {
          if (delivery.bytes && !delivery.audio) {
            if (part?.id !== delivery.id) part = { id:delivery.id, chunks:[], size:0 };
            try { delivery.blob = await fetchAudio({ url:cfg.url, headers:{ Authorization:'Bearer ' + cfg.key }, delivery, part, allowed, signal:request.signal }); }
            catch { later = true; }
          }
          if (!later) {
            ok = await receive(delivery, allowed);
            if (ok || allowed()) part = undefined;
          }
        } catch { part = undefined; notify('No se pudo importar la pista de ISyTube.'); }
        if (config !== cfg) return;
        // Un corte o salir de la app no es un rechazo: la PC la conserva y se sigue en la próxima sincronización.
        if (later || (!ok && !allowed())) delay = 20000;
        else {
          importAck = { id:delivery.id, ok:!!ok };
          lastCatalog = undefined;
          lastScan = 0;
          delay = 0;
        }
      }
      if (cfg.extended && cfg.write && data.edit) {
        let ok = false;
        try {
          ok = !!(await edit(() => applyEdit(db, data.edit, () => cfg === config && cfg.write)));
        } catch { notify('Conflicto de edición. Revisa la selección.'); }
        if (config !== cfg) return;
        editAck = { id:data.edit.id, ok };
        lastScan = 0;
        lastCatalog = undefined;
        delay = 0;
      }
      const cmd = data.command;
      if (cmd) {
        let ok = false;
        const sameTrack = cmd.action === 'play'
          ? dataVersion >= 3 && (current()?.id ?? null) === cmd.from
          : current()?.id === cmd.trackId;
        if (cfg.control && !document.hidden && performance.now() - start < cmd.ttl && sameTrack) {
          try { ok = await execute(cmd); } catch { /* autoplay can require a gesture */ }
        }
        if (config !== cfg) return;
        ack = { id: cmd.id, ok: !!ok };
        delay = 0;
      } else if (cfg.extended && !data.edit && data.wants?.length) {
        const library = new Map(tracks().map(t => [t.id, t]));
        const images = [];
        for (const id of data.wants.slice(0,3)) {
          const image = await thumbnail(db, library.get(id)).catch(() => null);
          if (image) images.push(image);
        }
        if (config !== cfg) return;
        photos = images;
        if (photos.length) delay = 0;
      }
    } catch (e) {
      if (config !== cfg) return;
      failure = ({ '401': 'Clave incorrecta', '409': 'Otra instalación está vinculada', limit: 'Máximo de 10 000 canciones',
        '400': 'Revisa el catálogo y la versión del servidor' })[e.message] || 'Sin conexión · Reintento automático';
      delay = 20000;
    } finally {
      clearTimeout(timeout);
      clearTimeout(bodyTimer);
      pending = null;
      paint();
      schedule(config !== cfg ? 0 : delay);
    }
  }
  async function change(next) {
    if (next) await db.put('kv', next, settingsKey);
    else await db.dropMusicSync();
    if (!next || next.url !== config?.url) { dataVersion = 0; audioParts = false; }
    config = next;
    importAck = undefined; editAck = undefined; photos = []; part = undefined;
    pending?.abort();
    lastCatalog = lastSuccess = ack = undefined;
    failure = '';
    dirty();
  }
  async function action(name, input) {
    if (name === 'connect' || name === 'scan') {
      if (config) return;
      let pair;
      if (name === 'scan') {
        try { pair = await scanPair(parsePair); }
        catch (e) { notify(e.message); return; }
        if (!pair || config) return;
      } else pair = parsePair(input || '');
      if (!pair) return notify('Pega la línea completa de Vincular.txt');
      const device = await db.get('kv', deviceKey) || crypto.randomUUID();
      await db.put('kv', device, deviceKey);
      await change({ ...pair, device, control: false });
    } else if (name === 'disconnect') await change(null);
    else if (name === 'extended' && config) await change({ ...config, extended: !config.extended, write:false });
    else if (name === 'write' && config?.extended) await change({ ...config, write: !config.write });
    else if (name === 'imports' && config) await change({ ...config, imports: !config.imports });
    else if (name === 'control' && config) await change({ ...config, control: !config.control });
    else if (name === 'retry') dirty();
  }
  function section(page = 'sync') {
    if (!initialized) return '<p>La biblioteca todavía no está disponible. Vuelve a abrir la app.</p>';
    const link = '<button class="it" data-pref="sync"><b>Conectar mi computadora</b><span>Vincular ›</span></button>';
    const option = (id,label,note) => `<button class="it pref-switch" role="switch" aria-checked="${!!config[id]}" data-sync="${id}"><div><b>${label}</b><small>${note}</small></div><i aria-hidden="true"></i></button>`;
    if (page === 'downloads') return `<div class="group">
      ${config ? option('imports','Recibir canciones nuevas','Añade a tu biblioteca las descargas de ISyTube que confirmes en ChatGPT.') : link}
      <div class="it"><b>Guardar en</b><span>Mi biblioteca · Este dispositivo</span></div></div>
      <p>Mantén ISyMusic abierta en pantalla mientras llegan las canciones. Las descargas usan datos y espacio del dispositivo.</p>
      <p>Si ves «Copia web disponible», la canción ya está en tu computadora. Al activar esta opción también recibirás las copias pendientes.</p>`;
    if (page === 'assistant') return `<div class="gtitle">ChatGPT</div><div class="group">
      ${config ? option('control','Permitir que ChatGPT controle mi música','Reproduce, pausa o adelanta canciones mientras ISyMusic esté en pantalla.') +
      option('extended','Compartir detalles y portadas','Envía álbumes, duración, favoritos, cola y portadas a tu PC. Con el control activo también puedes cambiar de pista y marcar favoritos.') +
      (config.extended ? option('write','Permitir cambios en mi biblioteca','Aplica los cambios de títulos y portadas que confirmes en ChatGPT. Conserva los archivos originales.') :
      '<p>Para editar títulos y portadas desde el chat, primero comparte los detalles de tu música.</p>') : link}
      </div>${config ? '' : '<p>Vincula la computadora para elegir si ChatGPT puede controlar la reproducción, ver portadas o editar tu biblioteca.</p>'}`;
    if (page === 'privacy') return `<div class="gtitle">Acceso desde tu computadora</div><div class="group">${config ?
      '<button class="it" data-pref="assistant"><b>ChatGPT</b><span>Revisar permisos ›</span></button><button class="it" data-pref="downloads"><b>Descargas</b><span>Revisar permiso ›</span></button><button class="it" data-pref="sync"><b>Mi computadora</b><span>Gestionar vínculo ›</span></button>'
      : '<div class="it">No hay ninguna computadora vinculada.</div>'}</div>`;
    const disclosure = '<p>Al vincular, compartes con tu PC y la cuenta de ChatGPT conectada los títulos, artistas, fechas de incorporación, lo que suena y las nuevas escuchas si las registras. El audio permanece aquí.</p>';
    if (!config) return `<div class="group"><div class="pref-intro"><b>Conectar mi computadora</b>
      <p>Abre el código QR de ISyMCP en tu computadora. Conecta los dos dispositivos a la misma red de Tailscale.</p>
      <button class="btn" data-sync="scan">Escanear QR</button></div></div>
      <div class="gtitle">También puedes usar un código</div><div class="group">
      <label class="pref-intro"><b>Código de conexión</b><small>Copia la primera línea de Vincular.txt. Guárdala en privado.</small>
      <input type="password" autocomplete="off" spellcheck="false" data-sync-key placeholder="Pega el código aquí"></label>
      <div class="btnrow"><button class="btn ghost" data-sync="connect">Vincular mi PC</button></div></div>${disclosure}`;
    return `<div class="group"><div class="pref-intro"><b>Mi computadora</b><small data-sync-status>${status()}</small>
      <button class="btn" data-sync="retry">Sincronizar ahora</button></div></div>
      <div class="gtitle">Qué puedo hacer</div><div class="group">
      <button class="it" data-pref="downloads"><b>Recibir canciones</b><span>${config.imports?'Activado':'Desactivado'} ›</span></button>
      <button class="it" data-pref="assistant"><b>Control desde ChatGPT</b><span>${config.control?'Activado':'Desactivado'} ›</span></button></div>
      ${disclosure}<div class="group"><button class="it danger" data-sync="disconnect">Desvincular mi computadora</button></div>
      <p>Se descartan las escuchas pendientes. Los datos enviados se conservan en la computadora.</p>`;
  }
  async function start() {
    config = await db.get('kv', settingsKey);
    initialized = true;
    window.addEventListener('online', dirty);
    window.addEventListener('pageshow', dirty);
    document.addEventListener('visibilitychange', dirty);
    schedule();
  }
  function played(t) {
    if (!config || !stats()) return;
    const event = crypto.randomUUID();
    db.put('kv', { event, at: Date.now(), track: metadata(t) }, eventPrefix + event)
      .then(() => schedule()).catch(() => notify('No se pudo guardar la escucha pendiente'));
  }
  async function chat(action, data = {}, onEvent) {
    const cfg = config;
    if (!cfg || !parsePair(cfg.url + ' ' + cfg.key)) throw Error('PAIR');
    const bytes = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', bytes.encode(cfg.key),
      { name:'HMAC', hash:'SHA-256' }, false, ['sign']);
    const signed = await crypto.subtle.sign('HMAC', key, bytes.encode('ISyChat/v1/' + cfg.device));
    const token = Array.from(new Uint8Array(signed), b => b.toString(16).padStart(2,'0')).join('');
    const endpoint = new URL(cfg.url);
    endpoint.port = '10444';
    endpoint.pathname = '/' + action;
    if (config !== cfg) throw Error('PAIR');
    const res = await fetch(endpoint, {
      method:'POST', credentials:'omit', redirect:'error', cache:'no-store', referrerPolicy:'no-referrer',
      signal: AbortSignal.timeout(action === 'ask' ? 110000 : 15000),
      headers:{ Authorization:'Bearer ' + token, 'Content-Type':'application/json',
        ...(action==='ask' && onEvent && {Accept:'application/x-ndjson'}) },
      body:JSON.stringify(data),
    });
    return chatResponse(res,onEvent,()=>config===cfg);
  }
  // Album cards live next to the library on the computer, behind the same pairing key.
  async function card(data) {
    const cfg = config;
    if (!cfg || !parsePair(cfg.url + ' ' + cfg.key)) throw Error('PAIR');
    const res = await fetch(cfg.url + '/card', {
      method:'POST', credentials:'omit', redirect:'error', cache:'no-store', referrerPolicy:'no-referrer',
      signal:AbortSignal.timeout(25000),
      headers:{ Authorization:'Bearer ' + cfg.key, 'Content-Type':'application/json' },
      body:JSON.stringify(data),
    });
    if (config !== cfg) throw Error('PAIR');
    if (res.status === 422) throw Object.assign(Error('CARD'), { card:String((await res.json()).error).slice(0,300) });
    if (!res.ok) throw Error(String(res.status));
    return res.json();
  }
  // An opaque response is enough to know that an address answered. The open port
  // is Tailscale Funnel: it works without Tailscale on the phone, if enabled.
  async function reach() {
    const url = config && parsePair(config.url + ' ' + config.key) ? new URL(config.url) : null;
    const answers = (target, options) => fetch(target, { method:'HEAD', cache:'no-store', credentials:'omit',
      referrerPolicy:'no-referrer', signal:AbortSignal.timeout(5000), ...options }).then(() => true, () => false);
    const port = n => {
      if (!url) return false;
      const target = new URL('/', url);
      target.port = n;
      return answers(target, { mode:'no-cors' });
    };
    const [chat, sync, open, web] = await Promise.all([port('10444'), port('10443'), port('10000'),
      answers('./build.json?probe=' + Date.now(), { method:'GET' })]);
    return { chat, sync, open, web };
  }
  const missingCoverPermission = () => !config?.extended ? 'Compartir detalles y portadas' :
    !config.write ? 'Permitir cambios en mi biblioteca' : '';
  async function saveChatCover(card, threadId) {
    const cfg = config;
    const allowed = () => config===cfg && !missingCoverPermission() && card.expires>Date.now();
    if (!threadId || !allowed()) throw Error('permission');
    const {thread} = await chat('status');
    if (thread?.id!==threadId || !thread.messages.some(({card:c})=>c &&
        ['track','revision','digest','jpeg','stamp','uri','expires'].every(k=>c[k]===card[k]))) throw Error('expired');
    const track = await db.get('tracks',card.track);
    if (!track || track.hasCover) throw Error('conflict');
    const {tags,stamp} = describeTrack(track);
    if (tags.title!==card.title || tags.artist!==card.artist || stamp!==card.stamp) throw Error('conflict');
    const bytes = Uint8Array.from(atob(card.jpeg), c=>c.charCodeAt(0));
    const hash = await crypto.subtle.digest('SHA-256',bytes);
    const digest = Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
    const change = {id:crypto.randomUUID(),items:[{id:card.track,before:tags,stamp,patch:{},cover:'',
      coverFrom:'proposal:'+digest,digest,jpeg:card.jpeg}]};
    await edit(()=>applyEdit(db,change,allowed));
    dirty();
  }
  return { start, section, chat, card, reach, saveChatCover, missingCoverPermission, linked: () => !!config, action, played, dirty, wake: () => schedule() };
}
