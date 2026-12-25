// El audio nativo del iPhone con la forma de un <audio>: el resto de la app no sabe cuál de los dos usa.
// - Lo que iOS sabe abrir suena en la app nativa, con ecualizador y con la pantalla bloqueada.
// - Lo que no (ogg, opus, webm) suena en el <audio> de siempre, sin ecualizador.
// La biblioteca sigue viviendo en la página: a la app se le pasa una copia de lo que suena y lo que sigue.
import { sniffContainer } from './playback.js';

/** Contenedores que abre AVAudioFile y la extensión con la que se guardan. */
export const NATIVE_EXT = { m4a: 'm4a', mp4: 'm4a', mov: 'm4a', mp3: 'mp3', flac: 'flac', wav: 'wav', aac: 'aac', caf: 'caf' };
export const CHUNK = 768 * 1024; // múltiplo de 3: cada pedazo es base64 completo
const AHEAD = 25, AHEAD_BYTES = 350 * 1024 * 1024, WINDOW = 60;

const toBase64 = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).slice(String(r.result).indexOf(',') + 1));
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

/**
 * Tramo de la cola que se le deja a la app. Con «repetir cola» da la vuelta, así sigue sonando
 * aunque la página esté congelada. `playsInPage(track)`: YouTube o un formato que la app no abre.
 */
export function buildWindow({ queue, qi, repeat, track, playsInPage = () => false }) {
  if (qi < 0 || !queue.length) return { items: [], index: 0, repeat: repeat || 'off', more: false };
  const from = Math.max(0, qi - 10), items = [];
  const add = (i) => {
    const t = track(queue[i]);
    if (t) items.push({ id: t.id, qi: i, title: t.title || '', artist: t.artist || '', album: t.album || '', external: !!playsInPage(t) });
  };
  for (let i = from; i < qi; i++) add(i);
  const index = items.length;
  let i = qi;
  while (items.length - index < WINDOW) {
    add(i);
    if (++i >= queue.length) { if (repeat !== 'all') break; i = 0; }
    if (i === qi && items.length === index) break; // ninguna existe ya
  }
  return { items, index, repeat, more: i < queue.length };
}

export class NativeAudio extends EventTarget {
  #native; #web; #entries = new Map(); #src = ''; #entry = null; #web_ = false; #ready = Promise.resolve(); #gen = 0;
  #pos = 0; #at = 0; #playing = false; #paused = true; #duration = NaN; #readyState = 0; #error = null; #ended = false; #seeking = 0; #pausing = 0;
  #timer = 0; #read; #cover; #now; #uploads = new Map(); #inPage = new Set(); #windowKey = ''; #rev = 0; #ahead = []; #filling = null; #wanted = null; #alias = new Map();
  /** Segundos que tarda el sonido en llegar al oído (Bluetooth): lo usan los visuales. */
  latency = 0;
  volume = 1; muted = false; playbackRate = 1; networkState = 0;

  /**
   * @param native  puente de native.js
   * @param web     el <audio> de la página, para lo que la app no abre
   * @param read    (track) => Promise<Blob> con el audio guardado
   * @param cover   (track) => Promise<Blob|null>
   */
  constructor({ native, web, read, cover = async () => null, now = () => performance.now() }) {
    super();
    this.#native = native; this.#web = web; this.#read = read; this.#cover = cover; this.#now = now;
    for (const type of ['loadstart', 'loadedmetadata', 'durationchange', 'canplay', 'play', 'playing', 'pause', 'waiting', 'timeupdate', 'seeking', 'seeked', 'ended', 'error', 'emptied', 'ratechange']) {
      web.addEventListener(type, () => { if (this.#web_) this.#emit(type); });
    }
    native.on('state', (e) => this.#sync(e.state));
  }

  #emit(type) { this.dispatchEvent(new Event(type)); }

  // ---------------- lo que espera app.js de un <audio> ----------------
  get src() { return this.#src; }
  set src(url) { this.#open(String(url || '')); }
  get currentSrc() { return this.#src; }
  /** Con qué suena la canción actual: 'native' (con ecualizador) o 'web'. */
  get engine() { return this.#web_ ? 'web' : 'native'; }
  get paused() { return this.#web_ ? this.#web.paused : this.#paused; }
  get ended() { return this.#web_ ? this.#web.ended : this.#ended; }
  get duration() { return this.#web_ ? this.#web.duration : this.#duration; }
  get readyState() { return this.#web_ ? this.#web.readyState : this.#readyState; }
  get seeking() { return this.#web_ ? this.#web.seeking : this.#seeking > 0; }
  get error() { return this.#web_ ? this.#web.error : this.#error; }
  get currentTime() {
    if (this.#web_) return this.#web.currentTime;
    const t = this.#pos + (this.#playing ? Math.max(0, this.#now() - this.#at) / 1000 : 0);
    return Number.isFinite(this.#duration) ? Math.min(this.#duration, t) : t;
  }
  set currentTime(v) {
    if (this.#web_) { this.#web.currentTime = v; return; }
    const to = Math.max(0, Math.min(Number.isFinite(this.#duration) ? this.#duration : Infinity, +v || 0));
    this.#anchor(to); this.#ended = false; this.#seeking++;
    this.#emit('seeking');
    const gen = this.#gen;
    this.#ready.then(() => gen === this.#gen && this.#native.call('audio.seek', { to })).then((state) => { if (gen === this.#gen && state && this.#seeking === 1) this.#sync(state); }, () => {})
      .finally(() => { this.#seeking = Math.max(0, this.#seeking - 1); if (gen === this.#gen && !this.#seeking) { this.#emit('seeked'); this.#emit('timeupdate'); } });
  }
  /** El segundo que se está oyendo, descontando lo que tarda la salida. */
  get heardTime() { return this.#web_ ? this.#web.currentTime : Math.max(0, this.currentTime - (this.#playing ? this.latency : 0)); }

  removeAttribute(name) { if (name === 'src') this.#open(''); }
  setAttribute() {}
  load() {}

  async play() {
    const gen = this.#gen;
    if (!this.#src) throw Object.assign(new Error('No hay canción'), { name: 'NotSupportedError' });
    const wasPaused = this.#paused;
    this.#paused = false; this.#ended = false;
    if (wasPaused && !this.#web_) this.#emit('play');
    await this.#ready;
    if (gen !== this.#gen) throw Object.assign(new Error('Otra canción'), { name: 'AbortError' });
    if (this.#web_) return this.#web.play();
    if (this.#error) throw Object.assign(new Error(this.#error.message), { name: 'NotSupportedError' });
    if (this.#paused) throw Object.assign(new Error('En pausa'), { name: 'AbortError' });
    try { this.#sync(await this.#native.call('audio.play'), gen); }
    catch (e) {
      if (gen !== this.#gen) throw Object.assign(new Error('Otra canción'), { name: 'AbortError' });
      this.#paused = true; this.#stopClock(); this.#emit('pause');
      throw Object.assign(new Error(e.message), { name: e.code === 'SESSION' ? 'NotAllowedError' : 'Error' });
    }
  }
  pause() {
    if (this.#web_) return this.#web.pause();
    if (this.#paused) return;
    this.#anchor(this.currentTime); this.#paused = true; this.#stopClock();
    this.#emit('pause');
    const gen = this.#gen;
    this.#pausing++;
    this.#ready.then(() => gen === this.#gen && this.#paused && this.#native.call('audio.pause')).catch(() => null)
      .then((s) => { this.#pausing--; if (s) this.#sync(s, gen); });
  }

  // ---------------- fuentes ----------------
  /** Sustituye a URL.createObjectURL: recuerda qué canción es cada dirección. */
  createURL(blob, track) { const url = URL.createObjectURL(blob); this.#entries.set(url, { blob, track }); return url; }
  revokeURL(url) { if (this.#entries.delete(url)) URL.revokeObjectURL(url); }

  #reset() {
    this.#gen++; this.#stopClock();
    this.#pos = 0; this.#duration = NaN; this.#readyState = 0; this.#error = null; this.#ended = false; this.#seeking = 0;
  }
  #open(url) {
    const wasPlaying = !this.paused;
    if (this.#web_) { this.#web.pause(); this.#web.removeAttribute('src'); this.#web.load(); this.#web_ = false; }
    this.#reset(); this.#paused = true;
    this.#src = url; this.#entry = this.#entries.get(url) || null;
    if (wasPlaying) this.#emit('pause');
    if (!url) { this.#ready = this.#native.call('audio.unload').catch(() => {}); this.#emit('emptied'); return; }
    this.#emit('loadstart');
    const gen = this.#gen, entry = this.#entry;
    this.#ready = this.#prepare(gen, entry, url);
  }
  async #prepare(gen, entry, url) {
    try {
      if (!entry) throw Object.assign(new Error('Falta el archivo'), { code: 'MISSING' });
      const { track, blob } = entry;
      if (this.#inPage.has(track.id)) return this.#openInPage(gen, url);
      await this.#upload(track, blob, true);
      if (gen !== this.#gen) return;
      const r = await this.#native.call('audio.load', { item: this.#item(track), at: this.#pos });
      if (gen !== this.#gen) return;
      this.#loaded(r.duration);
    } catch (e) {
      if (gen !== this.#gen) return;
      if (e.code === 'UNSUPPORTED' && entry) { this.#inPage.add(entry.track.id); return this.#openInPage(gen, url); }
      this.#error = { code: e.code === 'MISSING' || e.code === 'FULL' ? 2 : 4, message: e.message };
      this.#paused = true; this.#emit('error');
    }
  }
  #openInPage(gen, url) {
    this.#native.call('audio.unload').catch(() => {});
    if (gen !== this.#gen) return;
    const at = this.#pos;
    this.#web_ = true; this.#web.src = url;
    if (at) this.#web.addEventListener('loadedmetadata', () => { if (gen === this.#gen) this.#web.currentTime = at; }, { once: true });
  }
  #loaded(duration) {
    this.#duration = duration; this.#readyState = 4; this.networkState = 1;
    for (const type of ['durationchange', 'loadedmetadata', 'canplay']) this.#emit(type);
  }
  #item(t) { return this.#itemOf?.(t) || { id: t.id, qi: 0, title: t.title || '', artist: t.artist || '', album: t.album || '' }; }
  #itemOf = null;
  /** Dice qué lugar tiene en la cola la canción que se carga. */
  set itemOf(fn) { this.#itemOf = fn; }

  /** La app avanzó sola: la página toma esa canción tal como va, sin volver a cargarla. */
  adopt(track, state) {
    const url = `isynative:${track.id}`;
    if (this.#web_) { this.#web.pause(); this.#web.removeAttribute('src'); this.#web_ = false; }
    this.#reset(); this.#src = url; this.#entry = null; this.#ready = Promise.resolve();
    this.#paused = !state.playing;
    return { url, start: () => { this.#loaded(state.duration); if (state.playing) this.#emit('play'); this.#sync(state); } };
  }

  // ---------------- reloj ----------------
  #anchor(pos) { this.#pos = pos; this.#at = this.#now(); }
  #startClock() {
    this.#playing = true;
    if (!this.#timer) this.#timer = setInterval(() => this.#emit('timeupdate'), 250);
  }
  #stopClock() { this.#playing = false; clearInterval(this.#timer); this.#timer = 0; }
  #sync(state, gen = this.#gen) {
    if (!state || gen !== this.#gen || this.#web_ || !this.#src) return;
    if (state.id && this.idOf(state.id) !== this.#id()) return;
    this.latency = Math.min(2, Math.max(0, state.latency || 0));
    const age = state.playing ? Math.min(5, Math.max(0, Date.now() - state.at) / 1000) : 0;
    if (!this.#seeking || !state.playing) this.#anchor(state.position + age);
    if (state.playing && !this.#playing && !this.#pausing) {
      const fromOutside = this.#paused;
      this.#paused = false; this.#ended = false; this.#startClock();
      if (fromOutside) this.#emit('play'); // desde la pantalla bloqueada o los audífonos
      this.#emit('playing');
    } else if (!state.playing && this.#playing) {
      this.#paused = true; this.#stopClock(); this.#emit('pause');
    }
  }
  #id() { return this.#entry?.track.id ?? (this.#src.startsWith('isynative:') ? this.#src.slice(10) : null); }
  get trackId() { return this.#id(); }
  /** Al editar etiquetas la canción cambia de id mientras suena; la app sigue diciendo el anterior. */
  rename(oldId, newId) { this.#alias.set(oldId, newId); if (this.#entry?.track.id === oldId) this.#entry.track = { ...this.#entry.track, id: newId }; }
  idOf(id) { return this.#alias.get(id) ?? id; }
  /** Terminó y la app no tiene más que tocar. */
  finish(state) {
    if (this.idOf(state?.id) !== this.#id() || this.#web_) return false;
    this.#stopClock(); this.#anchor(this.#duration || 0); this.#paused = true; this.#ended = true;
    this.#emit('pause'); this.#emit('ended');
    return true;
  }
  refresh(state) { this.#sync(state); }

  // ---------------- copias para la app ----------------
  playsInPage(id) { return this.#inPage.has(id); }

  #upload(track, blob, first = false, soon = first) {
    const known = this.#uploads.get(track.id);
    if (known) return known;
    const job = this.#send(track, blob, first, soon).finally(() => { if (this.#uploads.get(track.id) === job) this.#uploads.delete(track.id); });
    this.#uploads.set(track.id, job);
    return job;
  }
  async #send(track, blob, first, soon) {
    if (await this.#native.call('audio.has', { id: track.id })) return blob?.size || 0;
    const file = blob || await this.#read(track);
    if (!file) throw Object.assign(new Error('El archivo ya no está en la app'), { code: 'MISSING' });
    const ext = NATIVE_EXT[sniffContainer(new Uint8Array(await file.slice(0, 16).arrayBuffer()))];
    if (!ext) throw Object.assign(new Error('Formato sin ecualizador'), { code: 'UNSUPPORTED' });
    if (first) this.#wanted = track.id;
    try {
      for (let offset = 0; offset < file.size; offset += CHUNK) {
        // La canción que se va a tocar ya no espera a las que siguen.
        while (!first && this.#wanted) await new Promise((r) => setTimeout(r, 40));
        const data = await toBase64(file.slice(offset, offset + CHUNK));
        await this.#native.call('audio.put', { id: track.id, ext, size: file.size, offset, data, soon });
      }
    } finally { if (first && this.#wanted === track.id) this.#wanted = null; }
    Promise.resolve(track).then(this.#cover).then(async (c) => { if (c && c.size < 3_000_000) await this.#native.call('audio.cover', { id: track.id, data: await toBase64(c) }); }).catch(() => {});
    return file.size;
  }

  /** Manda el tramo de la cola si cambió y prepara lo que sigue. */
  async setWindow({ queue, qi, repeat, track, external = () => false }) {
    const w = buildWindow({ queue, qi, repeat, track, playsInPage: (t) => external(t) || this.#inPage.has(t.id) });
    const key = JSON.stringify(w);
    if (key !== this.#windowKey) {
      this.#windowKey = key;
      await this.#native.call('audio.window', { window: { rev: ++this.#rev, ...w } }).catch(() => { this.#windowKey = ''; });
    }
    const seen = new Set();
    this.#ahead = w.items.slice(w.index + 1).filter((x) => !x.external && !seen.has(x.id) && seen.add(x.id)).slice(0, AHEAD).map((x) => track(x.id)).filter(Boolean);
    this.#fill({ queue, qi, repeat, track, external });
    return this.#filling;
  }
  /** Las tres próximas, enseguida; las demás, espaciadas mientras la app está a la vista. */
  #fill(args) {
    if (this.#filling) return;
    this.#filling = (async () => {
      const done = new Set(); let bytes = 0, changed = false, n = 0;
      for (;;) {
        const t = this.#ahead.find((x) => !done.has(x.id));
        if (!t || bytes > AHEAD_BYTES) break;
        done.add(t.id);
        if (n++ >= 3 && globalThis.document && !document.hidden) await new Promise((r) => setTimeout(r, 1200));
        // Con el iPhone casi lleno solo se copian las tres que siguen.
        try { bytes += await this.#upload(t, null, false, n <= 3) || t.size || 0; }
        catch (e) {
          if (e.code === 'FULL') break;
          if (e.code === 'UNSUPPORTED' || e.code === 'MISSING' || e.name === 'NotFoundError') { this.#inPage.add(t.id); changed = true; }
        }
      }
      return changed;
    })().catch(() => false).then((changed) => { this.#filling = null; if (changed) this.#onWindow?.(); });
  }
  #onWindow = null;
  /** Una canción resultó no caber en la app: hay que volver a mandar el tramo. */
  set onWindow(fn) { this.#onWindow = fn; }

  forget(id) { this.#inPage.delete(id); return this.#native.call('audio.forget', { id }).catch(() => {}); }
  clear() { this.#inPage.clear(); this.#windowKey = ''; return this.#native.call('audio.clear').catch(() => {}); }
}
