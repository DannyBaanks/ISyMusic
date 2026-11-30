// ISyMusic — alto real de la app instalada en iPhone.
// En algunas versiones de iOS la PWA en pantalla completa (status bar translúcida) informa un
// innerHeight / 100vh más corto que la pantalla (aprox. el alto de la barra de estado), y los
// elementos `position:fixed; inset:0` se quedan cortos por abajo. En modo standalone la app ocupa
// toda la pantalla, así que el alto correcto es el de la pantalla en la orientación actual.

/** Alto (px CSS) que debe ocupar una capa a pantalla completa. Pura: testeable sin navegador. */
export function appHeight({ innerHeight, innerWidth, screenWidth, screenHeight, iosStandalone }) {
  if (!iosStandalone || !screenWidth || !screenHeight) return innerHeight;
  const portrait = innerHeight >= innerWidth;
  const full = portrait ? Math.max(screenWidth, screenHeight) : Math.min(screenWidth, screenHeight);
  // Solo corrige el déficit típico (barra de estado / home indicator); nunca encoge ni inventa alto
  // con teclado abierto u otras situaciones raras.
  return full > innerHeight && full - innerHeight <= 100 ? full : innerHeight;
}

export function installViewportFix(win = window) {
  const root = win.document.documentElement;
  const apply = () => {
    const h = appHeight({ innerHeight: win.innerHeight, innerWidth: win.innerWidth, screenWidth: win.screen?.width, screenHeight: win.screen?.height, iosStandalone: win.navigator.standalone === true });
    root.style.setProperty('--app-h', h + 'px');
    root.style.setProperty('--app-dy', Math.max(0, h - win.innerHeight) + 'px');
    return h;
  };
  win.addEventListener('resize', apply);
  win.addEventListener('orientationchange', () => setTimeout(apply, 250));
  return apply();
}
