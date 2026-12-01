// Mantener presionado: abre el menú contextual de un elemento (canción, artista, álbum, mini player…).
// Un solo propietario del gesto: este módulo decide cuándo un toque es "largo" y suprime el click
// que el navegador manda al soltar, para que el menú no se cierre ni la canción empiece a sonar.
// El núcleo (createPress) no toca el DOM y se prueba con relojes falsos.

export const LONG_PRESS_MS = 450;   // como el menú contextual de iOS (~0,5 s)
export const SLOP_PX = 10;          // más movimiento = el usuario está desplazando, no presionando
export const PRESS_VISUAL_MS = 120; // el hundimiento visual aparece tras esto (un toque rápido no parpadea)

/**
 * Máquina de estados de un toque: idle → pending → (visual) → fired | cancelled.
 * timers: { set(fn, ms) → id, clear(id) } para poder probarlo sin reloj real.
 */
export function createPress({ delay = LONG_PRESS_MS, slop = SLOP_PX, visualAt = PRESS_VISUAL_MS, timers, onVisual, onFire, onEnd } = {}) {
  let st = 'idle', x0 = 0, y0 = 0, tFire = null, tVis = null, target = null;
  const clear = () => { if (tFire != null) timers.clear(tFire); if (tVis != null) timers.clear(tVis); tFire = tVis = null; };
  const end = (why) => { const was = st, el = target; clear(); st = 'idle'; target = null; if (was !== 'idle') onEnd?.(el, why, was === 'fired'); return was === 'fired'; };
  return {
    get state() { return st; },
    get target() { return target; },
    start(el, x, y) {
      if (st !== 'idle') end('restart');
      st = 'pending'; target = el; x0 = x; y0 = y;
      tVis = timers.set(() => { tVis = null; if (st === 'pending') onVisual?.(el); }, visualAt);
      tFire = timers.set(() => { tFire = null; if (st !== 'pending') return; st = 'fired'; onFire?.(el, x0, y0); }, delay);
    },
    move(x, y) { if (st === 'pending' && Math.hypot(x - x0, y - y0) > slop) end('move'); },
    cancel(why = 'cancel') { return end(why); },
    /** Al soltar. Devuelve true si el toque disparó el menú (el click siguiente debe ignorarse). */
    up() { return end('up'); },
  };
}

/**
 * Engancha el gesto al documento.
 * resolve(el) → el elemento "artefacto" completo que se presiona (fila, tarjeta, mini player) o null.
 * open(item, ev) → abre el menú de ese elemento.
 */
export function attachLongPress(doc, { resolve, open, delay = LONG_PRESS_MS, haptic = true } = {}) {
  const win = doc.defaultView;
  let suppressUntil = 0, lastFire = 0, holding = false;
  const press = createPress({
    delay,
    timers: { set: (f, ms) => win.setTimeout(f, ms), clear: (id) => win.clearTimeout(id) },
    onVisual: (el) => el.classList.add('pressing'),
    onFire: (el) => {
      holding = true; lastFire = Date.now();
      el.classList.remove('pressing'); el.classList.add('pressed');
      if (haptic) tick(doc);
      open(el);
    },
    onEnd: (el) => { el?.classList.remove('pressing'); if (el) win.setTimeout(() => el.classList.remove('pressed'), 180); },
  });
  const primary = (e) => e.isPrimary !== false && (e.pointerType !== 'mouse' || e.button === 0);
  doc.addEventListener('pointerdown', (e) => {
    if (!primary(e)) return;
    // Los controles internos (··· , inputs) conservan su propio comportamiento.
    if (e.target.closest?.('input,textarea,select,[contenteditable],[data-menu],[data-nolp]')) return;
    const el = resolve(e.target); if (!el) return;
    press.start(el, e.clientX, e.clientY);
  }, { passive: true });
  doc.addEventListener('pointermove', (e) => press.move(e.clientX, e.clientY), { passive: true });
  const release = () => { if (press.up() || holding) { holding = false; suppressUntil = Date.now() + 450; } };
  doc.addEventListener('pointerup', release, { passive: true });
  // iOS manda pointercancel cuando el toque se convierte en scroll: nunca abrir el menú entonces.
  doc.addEventListener('pointercancel', () => { if (press.cancel('pointercancel') || holding) { holding = false; suppressUntil = Date.now() + 450; } }, { passive: true });
  doc.addEventListener('scroll', () => press.cancel('scroll'), { passive: true, capture: true });
  // El click de "soltar" tras un toque largo no debe reproducir ni cerrar el menú recién abierto.
  win.addEventListener('click', (e) => {
    if (!e.isTrusted) return;
    if (holding || Date.now() < suppressUntil) { suppressUntil = 0; e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); }
  }, true);
  // Clic derecho (escritorio) y toque largo en Android llegan como contextmenu.
  doc.addEventListener('contextmenu', (e) => {
    if (e.target.closest?.('input,textarea,select,[contenteditable]')) return;
    const el = resolve(e.target); if (!el) return;
    e.preventDefault();
    if (Date.now() - lastFire < 900) return; // ya lo abrió el temporizador
    press.cancel('contextmenu'); lastFire = Date.now(); open(el);
  });
  return press;
}

// Respuesta háptica sutil. Android: vibrate(). iPhone (Safari 18+): un <input switch> oculto vibra al
// alternarse con un click de su label. Si nada de eso existe, sólo queda el hundimiento visual.
let hapt = null;
export function tick(doc) {
  try { if (doc.defaultView.navigator.vibrate?.(8)) return; } catch {}
  try {
    if (!hapt) {
      hapt = doc.createElement('label'); hapt.setAttribute('aria-hidden', 'true'); hapt.dataset.nolp = '';
      hapt.style.cssText = 'position:fixed;left:-100px;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
      const i = doc.createElement('input'); i.type = 'checkbox'; i.setAttribute('switch', ''); i.tabIndex = -1;
      hapt.append(i); doc.body.append(hapt);
    }
    hapt.click();
  } catch {}
}

/** Qué elemento de la UI es un "artefacto" presionable y de qué tipo. Puro: recibe el elemento ya resuelto. */
export function describeItem(el) {
  if (!el) return null;
  if (el.id === 'mini') return { kind: 'current' };
  if (el.classList?.contains('p-cover')) return { kind: 'current' };
  if (el.dataset?.play) return { kind: 'track', id: el.dataset.play, ctx: el.dataset.ctx || '' };
  if (el.dataset?.open) return { kind: el.dataset.open, key: el.dataset.key };
  return null;
}
export const PRESSABLE = '.row[data-play],.tile[data-play],[data-open],#mini,#player .p-cover';
