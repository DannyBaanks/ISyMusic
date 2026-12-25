// Un solo reproductor para la biblioteca: lo guardado suena en el audio de la app (o el <audio> de la PWA)
// y las canciones de YouTube en su reproductor oficial, siempre a la vista. app.js habla con los dos igual.
//
// Reglas de YouTube que esto respeta: reproductor oficial visible de al menos 200×200 y sin nada encima,
// con sus anuncios y controles; no se guarda audio ni video; no suena en segundo plano ni con la pantalla
// bloqueada (iOS lo pausa y aquí no se le da la vuelta). Por eso el ecualizador, los visuales por sonido y
// la vibración no lo alcanzan: su sonido no pasa por ISyMusic.
import { createPlayer } from './youtube-official.js';
import { YT_URL } from './youtube-library.js';

const FORWARD = ['loadstart', 'loadedmetadata', 'durationchange', 'canplay', 'play', 'playing', 'pause', 'waiting', 'timeupdate', 'seeking', 'seeked', 'ended', 'error', 'emptied', 'ratechange'];

export class MediaRouter extends EventTarget {
  #inner; #loadApi; #stage; #yt = null; #url = ''; #paused = true; #ended = false; #duration = NaN; #error = null; #want = 0; #timer = 0; #waiting = []; #online;
  volume = 1; muted = false;

  /** @param stage { host(): Element nuevo y visible, show(), hide(), hint(text) } */
  constructor({ inner, loadApi, stage, online = () => navigator.onLine !== false }) {
    super();
    this.#inner = inner; this.#loadApi = loadApi; this.#stage = stage; this.#online = online;
    for (const type of FORWARD) inner.addEventListener(type, () => { if (!this.#url) this.dispatchEvent(new Event(type)); });
  }
  #emit(type) { this.dispatchEvent(new Event(type)); }
  get inner() { return this.#inner; }
  /** 'youtube' mientras la canción elegida es de YouTube. */
  get source() { return this.#url ? 'youtube' : 'library'; }
  get engine() { return this.#url ? 'youtube' : this.#inner.engine || 'web'; }
  get latency() { return this.#url ? 0 : this.#inner.latency || 0; }

  get src() { return this.#url || this.#inner.src; }
  set src(v) {
    const url = String(v || '');
    if (this.#url) this.#closeYT();
    if (!url.startsWith(YT_URL)) { this.#inner.src = v; return; }
    if (this.#inner.src) { this.#inner.pause(); this.#inner.removeAttribute('src'); this.#inner.load?.(); }
    this.#url = url; this.#paused = true; this.#ended = false; this.#error = null; this.#duration = NaN; this.#want = 0;
    this.#emit('loadstart');
  }
  get paused() { return this.#url ? this.#paused : this.#inner.paused; }
  get ended() { return this.#url ? this.#ended : this.#inner.ended; }
  get error() { return this.#url ? this.#error : this.#inner.error; }
  get duration() { return this.#url ? this.#duration : this.#inner.duration; }
  get readyState() { return this.#url ? (this.#yt?.ready ? 4 : 0) : this.#inner.readyState; }
  get networkState() { return this.#url ? 1 : this.#inner.networkState; }
  get seeking() { return this.#url ? false : this.#inner.seeking; }
  get playbackRate() { return this.#url ? 1 : this.#inner.playbackRate; }
  get currentTime() { return this.#url ? this.#yt?.position() ?? this.#want : this.#inner.currentTime; }
  set currentTime(v) {
    if (!this.#url) { this.#inner.currentTime = v; return; }
    this.#want = Math.max(0, +v || 0);
    if (this.#yt?.ready) this.#yt.seek(this.#want);
    this.#emit('seeking'); this.#emit('seeked'); this.#emit('timeupdate');
  }
  removeAttribute(name) { if (name !== 'src') return; if (this.#url) this.#closeYT(); else this.#inner.removeAttribute('src'); }
  load() { if (!this.#url) this.#inner.load?.(); }

  // Sin async a propósito: el play() del <audio> tiene que salir dentro del toque.
  play() { return this.#url ? this.#playYT() : this.#inner.play(); }
  pause() {
    if (!this.#url) return this.#inner.pause();
    this.#yt?.pause(); this.#settle('AbortError', 'En pausa');
    if (!this.#paused) { this.#paused = true; this.#clock(false); this.#emit('pause'); }
  }

  #playYT() {
    if (!this.#online()) return Promise.reject(Object.assign(new Error('YouTube necesita internet'), { name: 'OfflineError' }));
    this.#stage.show();
    const done = new Promise((resolve, reject) => this.#waiting.push({ resolve, reject }));
    if (this.#ended) { this.#ended = false; this.#want = 0; }
    if (this.#yt?.ready) { this.#yt.play(); this.#watch(); return done; }
    if (!this.#yt) {
      const url = this.#url;
      const p = this.#yt = createPlayer({
        loadApi: this.#loadApi, container: this.#stage.host(),
        onReady: () => { if (this.#yt !== p) return; if (this.#want > 1) p.seek(this.#want); p.play(); this.#watch(); },
        onState: (st) => { if (this.#yt === p) this.#state(st); },
        onError: (e) => { if (this.#yt === p) this.#fail(e); },
      });
      p.load(url.slice(YT_URL.length)).then((r) => { if (!r.ok && this.#yt === p) this.#fail(new Error('No se pudo abrir el reproductor de YouTube')); }, (e) => { if (this.#yt === p) this.#fail(e); });
    }
    return done;
  }
  // iOS puede exigir que el primer toque sea dentro del video: se avisa, y el video ya está ahí para tocarlo.
  #watch() {
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => { if (this.#url && this.#paused && this.#waiting.length) { this.#stage.hint('Toca el video para empezar'); this.#settle('NotAllowedError', 'Toca el video'); } }, 4000);
  }
  #settle(name, message) {
    const all = this.#waiting.splice(0);
    for (const w of all) name ? w.reject(Object.assign(new Error(message), { name })) : w.resolve();
  }
  #state(st) {
    if (st === 'playing') {
      const first = !Number.isFinite(this.#duration), d = this.#yt.duration();
      if (d > 0 && d !== this.#duration) { this.#duration = d; if (first) this.#emit('loadedmetadata'); this.#emit('durationchange'); }
      const was = this.#paused; this.#paused = false; this.#ended = false;
      if (was) this.#emit('play');
      this.#clock(true); this.#emit('playing'); this.#settle();
    } else if (st === 'paused') { if (!this.#paused) { this.#want = this.#yt.position() ?? this.#want; this.#paused = true; this.#clock(false); this.#emit('pause'); } }
    else if (st === 'buffering') this.#emit('waiting');
    else if (st === 'ended') { if (this.#ended) return; this.#paused = true; this.#ended = true; this.#clock(false); this.#emit('pause'); this.#emit('ended'); }
  }
  #fail(e) {
    this.#error = { code: 4, message: e?.message || 'YouTube no pudo reproducir el video', yt: e?.code || 'PLAYER' };
    const pending = this.#waiting.length;
    this.#paused = true; this.#clock(false);
    this.#settle(pending ? 'YouTubeError' : null, this.#error.message);
    this.#emit('error');
  }
  #clock(on) { clearInterval(this.#timer); this.#timer = on ? setInterval(() => this.#emit('timeupdate'), 500) : 0; }
  #closeYT() {
    clearTimeout(this.hintTimer); this.#clock(false);
    const p = this.#yt, playing = !this.#paused; this.#yt = null; p?.destroy();
    this.#url = ''; this.#paused = true; this.#ended = false; this.#error = null; this.#duration = NaN; this.#want = 0;
    this.#settle('AbortError', 'Otra canción'); this.#stage.hide();
    if (playing) this.#emit('pause');
  }
}

/** Dónde va el video: sobre la portada con el reproductor abierto, o en una ventanita encima de las pestañas. */
export function stageRect({ art, view, bottom = 0, cover = false }) {
  const MIN = 200, pad = 10;
  if (art && art.width >= MIN && art.height >= MIN) {
    if (cover) return { left: art.left + art.width - MIN, top: art.top + art.height - MIN, width: MIN, height: MIN, place: 'corner' };
    const width = art.width, height = Math.min(art.height, Math.max(MIN, width * 9 / 16));
    return { left: art.left, top: art.top + (art.height - height) / 2, width, height, place: 'art' };
  }
  return { left: Math.max(0, view.width - MIN - pad), top: Math.max(0, view.height - bottom - MIN - pad), width: MIN, height: MIN, place: 'dock' };
}

/** La caja fija del video. No cambia de lugar en el documento: moverla recargaría el iframe. */
export function createStage({ root, art, isOpen, bottom, cover = () => false, notify = () => {} }) {
  root.innerHTML = '<div class="yt-slot"></div>';
  let shown = false, until = 0, raf = 0, timer = 0;
  const slot = root.firstChild;
  function place() {
    const open = isOpen(), r = stageRect({ art: open ? art() : null, view: { width: innerWidth, height: innerHeight }, bottom: open ? 0 : bottom(), cover: cover() });
    root.dataset.place = r.place;
    Object.assign(root.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  }
  function follow() { raf = 0; if (!shown) return; place(); if (performance.now() < until) raf = requestAnimationFrame(follow); }
  /** Tras abrir, cerrar o girar: acompaña la animación. */
  function move(ms = 600) { if (!shown) return; until = performance.now() + ms; if (!raf) raf = requestAnimationFrame(follow); }
  addEventListener('resize', () => move());
  return {
    host() { slot.replaceChildren(document.createElement('div')); return slot.firstChild; },
    show() { if (!shown) { shown = true; root.hidden = false; clearInterval(timer); timer = setInterval(() => !document.hidden && place(), 1000); } move(); },
    hide() { shown = false; root.hidden = true; slot.replaceChildren(); clearInterval(timer); },
    hint: notify, // fuera del video: YouTube no admite nada encima
    move, get shown() { return shown; },
  };
}
