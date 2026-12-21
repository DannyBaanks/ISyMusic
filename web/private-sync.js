import { describeTrack, thumbnail, applyEdit } from './catalog-sync.js';
import { scanPair } from './pair-camera.js';

// Only metadata explicitly selected below leaves the PWA. Audio, paths,
// covers, external API credentials and discovery prompts stay on the phone.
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

export function createMusicSync({ db, tracks, current, stats, execute, notify, details, queue, edit, receive }) {
  let config, pending, timer, lastCatalog, lastScan = 0, lastSuccess, failure, ack;
  let importAck, editAck, photos = [];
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
    let delay = (cfg.control || cfg.write || cfg.imports) && !document.hidden ? 3000 : 9000;
    try {
      const plays = stats() ? await db.pendingPlays() : [];
      const body = { device: cfg.device, current: current(), control: cfg.control && !document.hidden,
        stats: stats(), plays, ack };
      if (dataVersion >= 3) Object.assign(body, { albumPlayer:true, imports:!!cfg.imports && !document.hidden, importAck });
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
      if (!response.ok) {
        if (response.status === 400 && dataVersion) { dataVersion = 0; lastScan = 0; }
        throw new Error(String(response.status));
      }
      const data = await response.json();
      if (config !== cfg) return;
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
        let ok = false;
        try { ok = await receive(delivery, () => cfg === config && cfg.imports && !document.hidden); }
        catch { notify('No se pudo importar la pista de ISyTube.'); }
        if (config !== cfg) return;
        importAck = { id:delivery.id, ok:!!ok };
        lastCatalog = undefined;
        lastScan = 0;
        delay = 0;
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
      pending = null;
      paint();
      schedule(config !== cfg ? 0 : delay);
    }
  }
  async function change(next) {
    if (next) await db.put('kv', next, settingsKey);
    else await db.dropMusicSync();
    if (!next || next.url !== config?.url) dataVersion = 0;
    config = next;
    importAck = undefined; editAck = undefined; photos = [];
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
  function section() {
    if (!initialized) return '<div class="gtitle">Mi servidor · Biblioteca no disponible</div>';
    return `<div class="gtitle">Mi servidor · ISyMCP</div><div class="group">
      <div class="it" style="display:block;color:var(--tx2);font-size:.85rem">Comparte títulos, artistas, fechas de alta, escuchas nuevas y reproductor con tu PC y la cuenta vinculada a ISyMCP. El audio permanece aquí.</div>
      ${config ? `<div class="it"><b data-sync-status>${status()}</b></div>
        <button class="it" data-sync="extended" aria-pressed="${!!config.extended}"><b>Ficha musical y portadas</b><span>${config.extended ? 'Activada' : 'Desactivada'}</span></button>
        <div class="it" style="display:block;color:var(--tx2);font-size:.85rem">Comparte con tu PC metadatos, favoritos, próximas canciones y miniaturas locales a petición. Requiere el servidor actualizado.</div>
        ${config.extended ? `<button class="it" data-sync="write" aria-pressed="${!!config.write}"><b>Editar metadatos</b><span>${config.write ? 'Activado' : 'Desactivado'}</span></button>
        <div class="it" style="display:block;color:var(--tx2);font-size:.85rem">Permite aplicar cambios del catálogo confirmados en la tarjeta, sin modificar archivos de audio.</div>` : ''}
        <button class="it" data-sync="imports" aria-pressed="${!!config.imports}"><b>Recibir de ISyTube</b><span>${config.imports ? 'Activado' : 'Desactivado'}</span></button>
        <div class="it" style="display:block;color:var(--tx2);font-size:.85rem">Importa las pistas que confirmes en la tarjeta mientras la app esté visible. Usa datos y espacio del teléfono.</div>
        <button class="it" data-sync="control" aria-pressed="${config.control}"><b>Control desde ChatGPT</b><span>${config.control ? 'Activado' : 'Desactivado'}</span></button>
        <div class="it" style="display:block;color:var(--tx2);font-size:.85rem">Permite controlar la reproducción con la app visible. Con la ficha activa también permite cambiar de pista y marcar favoritos. Desvincular descarta escuchas pendientes y conserva los datos ya enviados en tu PC.</div>
        <div class="btnrow"><button class="btn" data-sync="retry">Sincronizar</button><button class="btn ghost" data-sync="disconnect">Desvincular</button></div>`
        : `<label class="it"><input type="password" style="width:100%;font-size:16px" autocomplete="off" spellcheck="false" data-sync-key placeholder="Pega la línea de Vincular.txt" aria-label="Configuración privada de ISyMCP"></label>
          <div class="btnrow"><button class="btn ghost" data-sync="scan">Escanear QR</button><button class="btn" data-sync="connect">Vincular mi PC</button></div>`}
    </div>`;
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
  return { start, section, action, played, dirty, wake: () => schedule() };
}
