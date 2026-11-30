// Ruta de audio del Modo DSP (ecualizador + visualizador) que nunca deja la reproducción muda.
//
// Problema: en iOS, al salir de la app o bloquear la pantalla, WebKit suspende el AudioContext.
// Si el <audio> principal pasa por createMediaElementSource, su salida depende de ese contexto
// y la música se corta. Una vez capturado, un elemento no puede volver a la salida directa.
//
// Solución: el <audio> principal (único dueño de la reproducción, cola, Media Session y 'ended')
// NUNCA se captura. Un <audio> "sombra" reproduce la misma fuente, sincronizado, y es el único que
// pasa por el grafo Web Audio. Solo uno de los dos es audible a la vez:
//   'dsp'    → principal muted, compuerta del grafo abierta (se oye la sombra ecualizada)
//   'direct' → principal audible, compuerta cerrada y sombra en pausa
// Se pasa a 'dsp' solo cuando TODO está listo (visible, contexto running, sombra sonando y en
// sincronía); ante cualquier duda se vuelve a 'direct' quitando el mute del principal PRIMERO.
// En segundo plano el EQ y el visualizador se pausan; la música sigue en modo directo.

/** Ruta que corresponde al estado observado. Pura: es la regla que protegen las pruebas. */
export function routeTarget({ enabled, visible, mainPlaying, shadowReady, contextRunning, inSync }) {
  return enabled && visible && mainPlaying && shadowReady && contextRunning && inSync ? 'dsp' : 'direct';
}

const MAIN_EVENTS = ['loadstart', 'emptied', 'play', 'playing', 'pause', 'ended', 'seeked', 'ratechange', 'timeupdate'];
const SHADOW_EVENTS = ['playing', 'canplay', 'seeked', 'pause', 'waiting', 'seeking', 'error', 'emptied', 'loadedmetadata'];
const GESTURES = ['touchend', 'click', 'keydown'];

/**
 * @param {object} o
 * @param {HTMLMediaElement} o.main            <audio> principal (nunca se captura)
 * @param {() => HTMLMediaElement} o.createShadow
 * @param {() => AudioContext} o.createContext
 * @param {(ctx: AudioContext, source: AudioNode) => AudioNode} o.buildGraph  devuelve el último nodo del EQ
 * @param {Document} [o.doc]
 * @param {Window} [o.win]
 * @param {number} [o.driftMax] segundos tolerados entre principal y sombra antes de resincronizar
 */
export function createDspRoute({ main, createShadow, createContext, buildGraph, doc = globalThis.document, win = globalThis.window, driftMax = 0.25, onChange = () => {} }) {
  let enabled = false, ctx = null, shadow = null, gate = null, route = 'direct', unlocked = false, pendingPlay = false, expectPause = 0, blocked = false;
  const stats = { toDsp: 0, toDirect: 0, lastReason: '', lastError: '' };

  const visible = () => !doc?.hidden;
  const mainPlaying = () => !main.paused && !main.ended;
  const shadowReady = () => !!shadow && !shadow.paused && !shadow.seeking && shadow.readyState >= 3;
  const inSync = () => !!shadow && Math.abs((shadow.currentTime || 0) - (main.currentTime || 0)) <= driftMax;
  const srcOf = (el) => el.currentSrc || el.getAttribute?.('src') || el.src || '';

  function setRoute(next, reason) {
    if (next === 'direct') {
      // El orden importa: primero se oye el principal, después se cierra la compuerta.
      main.muted = false;
      if (gate) gate.gain.value = 0;
    } else {
      gate.gain.value = 1;
      main.muted = true;
    }
    if (route === next) return;
    route = next; stats.lastReason = reason;
    next === 'dsp' ? stats.toDsp++ : stats.toDirect++;
    onChange(route, reason);
  }
  function pauseShadow() {
    if (!shadow || shadow.paused) return;
    // El evento 'pause' llega después (en otra tarea): se cuenta para no confundirlo con uno externo.
    expectPause++;
    shadow.pause();
  }
  function syncSource() {
    if (!shadow) return;
    const s = srcOf(main);
    if (!s) { if (srcOf(shadow)) { pauseShadow(); shadow.removeAttribute('src'); shadow.load?.(); } return; }
    if (srcOf(shadow) !== s) { pauseShadow(); shadow.src = s; shadow.load?.(); }
  }
  function startShadow() {
    if (!shadow || pendingPlay || !shadow.paused) return;
    syncSource();
    if (shadow.readyState >= 1 && !inSync()) shadow.currentTime = main.currentTime;
    pendingPlay = true;
    let p;
    try { p = shadow.play(); } catch (e) { p = Promise.reject(e); }
    // Un rechazo (sin gesto del usuario) no se reintenta en bucle: espera a un gesto o a un cambio real.
    Promise.resolve(p).then(() => { unlocked = true; blocked = false; }, (e) => { blocked = true; stats.lastError = `${e?.name || 'Error'}: ${e?.message || e}`; })
      .finally(() => { pendingPlay = false; evaluate('shadow-play'); });
  }
  function evaluate(reason = 'evaluate') {
    if (!enabled) return setRoute('direct', 'disabled');
    if (!visible() || !mainPlaying()) {
      setRoute('direct', !visible() ? 'hidden' : 'main-paused');
      pauseShadow();
      return;
    }
    // Visible y sonando: preparar todo lo necesario para el modo DSP sin quitar todavía el directo.
    if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume?.().catch?.(() => {});
    if (shadow.paused && !blocked) startShadow();
    else if (!shadow.seeking && shadow.readyState >= 1 && !inSync()) shadow.currentTime = main.currentTime;
    setRoute(routeTarget({ enabled, visible: true, mainPlaying: true, shadowReady: shadowReady(), contextRunning: ctx.state === 'running', inSync: inSync() }), reason);
  }

  const onMain = (e) => {
    switch (e.type) {
      case 'loadstart': case 'emptied': blocked = false; syncSource(); return evaluate(e.type);
      case 'play': blocked = false; return evaluate('play');
      case 'ratechange': if (shadow) shadow.playbackRate = main.playbackRate; return;
      case 'seeked': if (shadow && shadow.readyState >= 1) shadow.currentTime = main.currentTime; return evaluate('seek');
      case 'timeupdate': if (route === 'dsp' && !inSync()) evaluate('drift'); return;
      default: return evaluate(e.type);
    }
  };
  const onShadow = (e) => {
    // Pausa externa de la sombra (el sistema puede pausarla al pasar a segundo plano antes de que
    // llegue visibilitychange): se vuelve al directo de inmediato y la música sigue. Nunca se pausa
    // el principal por algo que le pase a la sombra.
    if (e.type === 'pause') {
      if (expectPause > 0) expectPause--;
      else { setRoute('direct', 'shadow-external-pause'); blocked = true; return; }
    }
    evaluate('shadow-' + e.type);
  };
  const onContext = () => evaluate('context-' + ctx?.state);
  const onVisibility = () => { if (visible()) blocked = false; evaluate(visible() ? 'visible' : 'hidden'); };
  const onPageHide = () => { setRoute('direct', 'pagehide'); pauseShadow(); };
  const onPageShow = () => { blocked = false; evaluate('pageshow'); };
  const onGesture = () => {
    // iOS solo deja reproducir un <audio> o reanudar un AudioContext dentro de un gesto del usuario.
    if (!enabled) return;
    blocked = false;
    if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume?.().catch?.(() => {});
    if (mainPlaying() && visible()) return evaluate('gesture');
    if (unlocked || pendingPlay || !shadow.paused || !srcOf(shadow)) return;
    pendingPlay = true;
    let p;
    try { p = shadow.play(); } catch (e) { p = Promise.reject(e); }
    Promise.resolve(p).then(() => { unlocked = true; }, () => {}).finally(() => { pendingPlay = false; evaluate('unlock'); });
  };

  function enable() {
    if (enabled) return api;
    shadow = createShadow();
    shadow.preload = 'auto';
    if ('playsInline' in shadow) shadow.playsInline = true;
    ctx = createContext();
    const source = ctx.createMediaElementSource(shadow);
    const tail = buildGraph(ctx, source);
    gate = ctx.createGain();
    gate.gain.value = 0;
    tail.connect(gate); gate.connect(ctx.destination);
    enabled = true;
    for (const t of MAIN_EVENTS) main.addEventListener(t, onMain);
    for (const t of SHADOW_EVENTS) shadow.addEventListener(t, onShadow);
    ctx.addEventListener?.('statechange', onContext);
    doc?.addEventListener('visibilitychange', onVisibility);
    win?.addEventListener('pagehide', onPageHide);
    win?.addEventListener('pageshow', onPageShow);
    for (const t of GESTURES) doc?.addEventListener(t, onGesture, true);
    syncSource();
    evaluate('enable');
    return api;
  }
  function disable() {
    if (!enabled) return api;
    enabled = false;
    setRoute('direct', 'disabled');
    for (const t of MAIN_EVENTS) main.removeEventListener(t, onMain);
    for (const t of SHADOW_EVENTS) shadow.removeEventListener(t, onShadow);
    ctx.removeEventListener?.('statechange', onContext);
    doc?.removeEventListener('visibilitychange', onVisibility);
    win?.removeEventListener('pagehide', onPageHide);
    win?.removeEventListener('pageshow', onPageShow);
    for (const t of GESTURES) doc?.removeEventListener(t, onGesture, true);
    pauseShadow();
    shadow.removeAttribute('src'); shadow.load?.(); shadow.remove?.();
    ctx.close?.().catch?.(() => {});
    shadow = null; ctx = null; gate = null; unlocked = false; pendingPlay = false; blocked = false; expectPause = 0;
    return api;
  }

  const api = {
    enable, disable, evaluate,
    get enabled() { return enabled; },
    get route() { return route; },
    get context() { return ctx; },
    get shadow() { return shadow; },
    state() {
      return { enabled, route, context: ctx?.state || 'none', unlocked, blocked, shadowPaused: shadow ? shadow.paused : null,
        drift: shadow ? +Math.abs((shadow.currentTime || 0) - (main.currentTime || 0)).toFixed(3) : null, ...stats };
    },
  };
  return api;
}
