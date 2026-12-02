// ISyMusic — alto real de la app instalada en iPhone.
//
// iOS 26 (PWA en pantalla completa, status bar `black-translucent` + `viewport-fit=cover`) a veces
// dimensiona la web view más corta que la pantalla, aprox. el alto de la barra de estado (47 pt en
// un iPhone de 844). En ese estado iOS NO pinta nada por debajo: ni siquiera un `position:fixed;
// bottom:0` llega al borde (WebKit bug 301108). Empujar la barra hacia abajo solo la recorta, y en
// el estado normal (que iOS alterna sin avisar) la deja demasiado baja.
//
// Por eso aquí no se empuja nada: se MIDE dónde termina de verdad la capa fija (una sonda
// `position:fixed; top:0; bottom:0`) y:
//   - --app-h = ese alto (el reproductor a pantalla completa cabe entero en lo que se pinta);
//   - html.ios-gap cuando falta el borde inferior: el indicador de inicio ya no tapa contenido, así
//     que el CSS quita el relleno de safe area de abajo y la barra queda pegada a lo pintado.

/** Estado del viewport a partir de medidas. Pura: testeable sin navegador. */
export function viewportState({ paintH, innerHeight, innerWidth, screenWidth, screenHeight, iosStandalone }) {
  const h = paintH > 0 ? paintH : innerHeight;
  if (!iosStandalone || !screenWidth || !screenHeight) return { h, gap: 0 };
  const portrait = innerHeight >= innerWidth;
  const full = portrait ? Math.max(screenWidth, screenHeight) : Math.min(screenWidth, screenHeight);
  const miss = full - h;
  // Solo el déficit típico (barra de estado: 20-62 pt); el teclado u otras rarezas no cuentan.
  return { h, gap: portrait && miss >= 16 && miss <= 100 ? miss : 0 };
}

export function installViewportFix(win = window) {
  const doc = win.document, root = doc.documentElement;
  let probe = null;
  try {
    probe = doc.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:fixed;top:0;left:0;bottom:0;width:1px;visibility:hidden;pointer-events:none;z-index:-1';
    doc.body.append(probe);
  } catch { probe = null; }
  const apply = () => {
    let paintH = 0;
    try { paintH = probe?.isConnected ? probe.getBoundingClientRect().bottom : 0; } catch {}
    const st = viewportState({ paintH, innerHeight: win.innerHeight, innerWidth: win.innerWidth, screenWidth: win.screen?.width, screenHeight: win.screen?.height, iosStandalone: win.navigator.standalone === true });
    root.style.setProperty('--app-h', Math.round(st.h) + 'px');
    root.classList?.toggle('ios-gap', st.gap > 0);
    win.__isyViewport = { ...st, paintH: Math.round(paintH), innerHeight: win.innerHeight, screenHeight: win.screen?.height };
    return st.h;
  };
  // iOS cambia de estado sin 'resize' a veces: la sonda avisa cuando su caja cambia.
  try { if (probe && win.ResizeObserver) new win.ResizeObserver(() => apply()).observe(probe); } catch {}
  win.addEventListener('resize', apply);
  win.addEventListener('pageshow', apply);
  win.addEventListener('orientationchange', () => setTimeout(apply, 250));
  doc.addEventListener?.('visibilitychange', () => { if (doc.visibilityState === 'visible') setTimeout(apply, 60); });
  return apply();
}
