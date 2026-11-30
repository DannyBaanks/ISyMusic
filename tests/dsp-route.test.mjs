// Ruta del Modo DSP: la reproducción en segundo plano nunca depende del AudioContext.
// Dobles de prueba con eventos asíncronos (como en un navegador). NO equivale a un iPhone físico.
import test from 'node:test';
import assert from 'node:assert/strict';
import { routeTarget, createDspRoute } from '../web/dsp-route.js';

const later = (f) => setTimeout(f, 0);
const flush = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };

class FakeMedia extends EventTarget {
  constructor(name) { super(); Object.assign(this, { name, paused: true, ended: false, seeking: false, readyState: 0, muted: false, playbackRate: 1, src: '', currentSrc: '', allowPlay: true, plays: 0, _t: 0, removed: false }); }
  emit(t) { later(() => this.dispatchEvent(new Event(t))); }
  get currentTime() { return this._t; }
  set currentTime(v) { this._t = v; if (this.readyState) { this.seeking = true; this.emit('seeking'); later(() => { this.seeking = false; this.dispatchEvent(new Event('seeked')); }); } }
  play() {
    this.plays++;
    if (!this.allowPlay) return Promise.reject(Object.assign(new Error('gesture required'), { name: 'NotAllowedError' }));
    if (!this.paused) return Promise.resolve();
    this.paused = false; this.emit('play');
    return new Promise((r) => later(() => { if (this.paused) return r(); this.readyState = 4; this.dispatchEvent(new Event('playing')); r(); }));
  }
  pause() { if (this.paused) return; this.paused = true; this.emit('pause'); }
  load() { this.currentSrc = this.src; this.readyState = this.src ? 1 : 0; this._t = 0; this.emit('emptied'); if (this.src) later(() => { this.readyState = 4; this.dispatchEvent(new Event('canplay')); }); }
  getAttribute(k) { return k === 'src' ? this.src : null; }
  removeAttribute(k) { if (k === 'src') { this.src = ''; this.currentSrc = ''; } }
  remove() { this.removed = true; }
}
class FakeCtx extends EventTarget {
  constructor() { super(); this.state = 'suspended'; this.canResume = true; this.gains = []; this.resumes = 0; this.destination = { connect() {} }; this.captured = []; }
  resume() { this.resumes++; if (this.canResume && this.state !== 'running') later(() => { this.state = 'running'; this.dispatchEvent(new Event('statechange')); }); return Promise.resolve(); }
  setState(s) { this.state = s; this.dispatchEvent(new Event('statechange')); }
  createMediaElementSource(el) { this.captured.push(el); return { connect() {} }; }
  createGain() { const g = { gain: { value: 1 }, connect() {} }; this.gains.push(g); return g; }
  close() { this.state = 'closed'; return Promise.resolve(); }
}

function setup({ visible = true } = {}) {
  const main = new FakeMedia('main'); main.src = main.currentSrc = 'blob:a'; main.readyState = 4;
  const doc = Object.assign(new EventTarget(), { hidden: !visible });
  const win = new EventTarget();
  let shadow, ctx;
  const route = createDspRoute({ main, doc, win, createShadow: () => (shadow = new FakeMedia('shadow')), createContext: () => (ctx = new FakeCtx()), buildGraph: (c, src) => src });
  route.enable();
  const gate = () => ctx.gains.at(-1);
  // Lo que se oye: el principal sin mute, o la sombra con la compuerta abierta y el contexto corriendo.
  const audible = () => !main.muted || (gate().gain.value === 1 && !shadow.paused && ctx.state === 'running');
  const doubled = () => !main.muted && gate().gain.value === 1;
  const playMain = async () => { main.paused = false; main.dispatchEvent(new Event('play')); main.dispatchEvent(new Event('playing')); await flush(); };
  const setHidden = (h) => { doc.hidden = h; doc.dispatchEvent(new Event('visibilitychange')); };
  return { main, doc, win, route, get shadow() { return shadow; }, get ctx() { return ctx; }, gate, audible, doubled, playMain, setHidden };
}

test('routeTarget: solo hay ruta ecualizada con todas las condiciones a la vez', () => {
  const ok = { enabled: true, visible: true, mainPlaying: true, shadowReady: true, contextRunning: true, inSync: true };
  assert.equal(routeTarget(ok), 'dsp');
  for (const k of Object.keys(ok)) assert.equal(routeTarget({ ...ok, [k]: false }), 'direct', k);
});

test('el <audio> principal nunca se conecta a Web Audio; solo la sombra', () => {
  const s = setup();
  assert.deepEqual(s.ctx.captured, [s.shadow]);
  assert.notEqual(s.ctx.captured[0], s.main);
});

test('al reproducir con la app visible pasa a ruta ecualizada (principal en mute, compuerta abierta)', async () => {
  const s = setup();
  assert.equal(s.route.route, 'direct'); assert.equal(s.main.muted, false);
  await s.playMain();
  assert.equal(s.shadow.src, 'blob:a');
  assert.equal(s.route.route, 'dsp'); assert.equal(s.main.muted, true); assert.equal(s.gate().gain.value, 1);
  assert.ok(s.audible()); assert.ok(!s.doubled());
});

test('REGRESIÓN iPhone: al salir de la app el principal vuelve a sonar en el mismo evento y no se pausa', async () => {
  const s = setup(); await s.playMain(); assert.equal(s.route.route, 'dsp');
  s.setHidden(true);
  // Síncrono: antes de que WebKit suspenda el contexto el principal ya está sin mute.
  assert.equal(s.main.muted, false); assert.equal(s.gate().gain.value, 0); assert.equal(s.route.route, 'direct');
  s.ctx.setState('suspended'); // lo que hace iOS en segundo plano
  await flush();
  assert.equal(s.main.paused, false, 'la reproducción principal nunca se pausa por el DSP');
  assert.equal(s.shadow.paused, true, 'la sombra se pausa en segundo plano (ahorra batería)');
  assert.ok(s.audible());
});

test('al volver a la app se resincroniza la sombra y se reanuda el ecualizador', async () => {
  const s = setup(); await s.playMain(); s.setHidden(true); s.ctx.setState('suspended'); await flush();
  s.main.currentTime = 95; // siguió sonando en segundo plano
  s.setHidden(false);
  assert.equal(s.main.muted, false, 'no se mutea el principal hasta que la sombra está lista');
  await flush(10);
  assert.ok(Math.abs(s.shadow.currentTime - 95) < 0.01, `sombra en ${s.shadow.currentTime}`);
  assert.equal(s.ctx.state, 'running');
  assert.equal(s.route.route, 'dsp'); assert.equal(s.main.muted, true);
});

test('contexto suspendido o interrumpido en primer plano (llamada, Siri): vuelve al directo al instante', async () => {
  const s = setup(); await s.playMain();
  s.ctx.canResume = false;
  s.ctx.setState('interrupted');
  assert.equal(s.route.route, 'direct'); assert.equal(s.main.muted, false); assert.ok(s.audible());
  s.ctx.canResume = true; s.ctx.setState('running'); await flush();
  assert.equal(s.route.route, 'dsp');
});

test('si iOS rechaza play() de la sombra sin gesto: suena en directo, sin bucle de reintentos, y un toque lo recupera', async () => {
  const s = setup();
  s.shadow.allowPlay = false;
  await s.playMain(); await flush(20);
  assert.equal(s.route.route, 'direct'); assert.equal(s.main.muted, false); assert.ok(s.audible());
  assert.ok(s.shadow.plays <= 2, `reintentos: ${s.shadow.plays}`);
  assert.match(s.route.state().lastError, /NotAllowedError/);
  s.shadow.allowPlay = true;
  s.doc.dispatchEvent(new Event('touchend'));
  await flush(10);
  assert.equal(s.route.route, 'dsp');
});

test('desfase entre principal y sombra: vuelve al directo, resincroniza y regresa', async () => {
  const s = setup(); await s.playMain();
  s.main.currentTime = 12; s.main.dispatchEvent(new Event('timeupdate'));
  assert.equal(s.route.route, 'direct'); assert.equal(s.main.muted, false);
  await flush(10);
  assert.ok(Math.abs(s.shadow.currentTime - 12) < 0.01);
  assert.equal(s.route.route, 'dsp');
});

test('pausa externa de la sombra (el sistema): directo de inmediato, el principal sigue sonando', async () => {
  const s = setup(); await s.playMain();
  s.shadow.pause(); await flush();
  assert.equal(s.route.route, 'direct'); assert.equal(s.main.muted, false); assert.equal(s.main.paused, false);
});

test('pagehide y pausa del usuario dejan el principal sin mute', async () => {
  const s = setup(); await s.playMain();
  s.win.dispatchEvent(new Event('pagehide'));
  assert.equal(s.main.muted, false);
  s.win.dispatchEvent(new Event('pageshow')); await flush(10); assert.equal(s.route.route, 'dsp');
  s.main.paused = true; s.main.dispatchEvent(new Event('pause'));
  assert.equal(s.main.muted, false); await flush(); assert.equal(s.shadow.paused, true);
  // reanudar desde la pantalla de bloqueo (página oculta): suena en directo
  s.setHidden(true); s.main.paused = false; s.main.dispatchEvent(new Event('play')); await flush();
  assert.equal(s.route.route, 'direct'); assert.equal(s.main.muted, false); assert.equal(s.shadow.paused, true);
});

test('cambio de pista: la sombra sigue la nueva fuente y el ecualizador continúa', async () => {
  const s = setup(); await s.playMain();
  s.main.src = s.main.currentSrc = 'blob:b'; s.main.currentTime = 0; s.main.dispatchEvent(new Event('loadstart'));
  assert.equal(s.shadow.src, 'blob:b'); assert.equal(s.main.muted, false);
  await flush(10);
  assert.equal(s.route.route, 'dsp');
});

test('desactivar el DSP: directo, contexto cerrado, sombra retirada y sin listeners colgando', async () => {
  const s = setup(); await s.playMain();
  const { shadow, ctx } = s;
  s.route.disable();
  assert.equal(s.main.muted, false); assert.equal(ctx.state, 'closed'); assert.equal(shadow.removed, true); assert.equal(s.route.enabled, false);
  s.main.muted = true; // centinela: nadie debe tocarlo ya
  s.setHidden(true); s.setHidden(false); s.main.dispatchEvent(new Event('play')); await flush();
  assert.equal(s.main.muted, true);
  s.main.muted = false;
  s.route.enable(); await s.playMain(); s.main.dispatchEvent(new Event('playing')); await flush(10);
  assert.equal(s.route.route, 'dsp', 'se puede volver a activar sin recargar');
});

test('invariante con eventos aleatorios: si el principal suena, siempre se oye algo y nunca doble', async () => {
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let run = 0; run < 15; run++) {
    const s = setup();
    const acts = [
      () => s.setHidden(!s.doc.hidden),
      () => s.ctx.setState(['running', 'suspended', 'interrupted'][Math.floor(rnd() * 3)]),
      () => { s.main.paused = !s.main.paused; s.main.dispatchEvent(new Event(s.main.paused ? 'pause' : 'play')); },
      () => { s.main.currentTime += rnd() * 3; s.main.dispatchEvent(new Event('timeupdate')); },
      () => s.shadow.pause(),
      () => { s.shadow.allowPlay = rnd() > 0.3; },
      () => s.doc.dispatchEvent(new Event('touchend')),
      () => s.win.dispatchEvent(new Event(rnd() > 0.5 ? 'pagehide' : 'pageshow')),
      () => { s.main.src = s.main.currentSrc = 'blob:' + Math.floor(rnd() * 3); s.main.dispatchEvent(new Event('loadstart')); },
    ];
    for (let i = 0; i < 60; i++) {
      const k = Math.floor(rnd() * acts.length); acts[k]();
      for (const settle of [false, true]) {
        if (settle) await flush(2);
        assert.ok(!s.doubled(), `doble salida (run ${run}, paso ${i})`);
        // Una pausa EXTERNA de la sombra solo se conoce cuando llega su evento (siguiente tarea):
        // para esa acción el invariante se exige tras procesar eventos.
        if (!s.main.paused && (settle || k !== 4)) assert.ok(s.audible(), `silencio con el principal sonando (run ${run}, paso ${i}, acción ${k}, settle ${settle}) ${JSON.stringify(s.route.state())}`);
        if (s.doc.hidden) assert.equal(s.main.muted, false, 'en segundo plano el principal nunca está en mute');
      }
    }
    s.route.disable();
  }
});
