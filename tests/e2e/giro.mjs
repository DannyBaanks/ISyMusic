// Matriz de giro: cada ambiente × vista normal/pantalla completa × vertical/horizontal × cambio de canción.
// Cada canción lleva una portada de un solo tono (roja, verde, azul 16:9 y una sin portada): si al girar o
// cambiar de canción queda en pantalla el tono de otra, hay un «render fantasma». Además se mide que cada
// lienzo coincida con su caja, que el fondo nazca del centro de la portada y que no corran dos bucles.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const ENVS = ['cover_wall', 'liquid_crystal', 'obsidian', 'plasma', 'procedural_smoke', 'deep_space', 'chrome', 'sound_spectrum', 'editorial_minimal'];
const P = { width: 390, height: 844 }, L = { width: 844, height: 390 };
const SONGS = [
  { title: 'Roja', hue: 'r', size: '600x600', colors: ['0xff1010', '0x780000'] },
  { title: 'Verde', hue: 'g', size: '600x600', colors: ['0x10ff10', '0x007800'] },
  { title: 'Azul', hue: 'b', size: '960x540', colors: ['0x1010ff', '0x000078'] },
  { title: 'Muda', hue: null },
];

function makeSongs(dir) {
  mkdirSync(dir, { recursive: true });
  const ff = (...a) => execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...a]);
  return SONGS.map((s, i) => {
    const out = join(dir, s.title + '.mp3'), png = join(dir, s.title + '.png');
    const audio = ['-f', 'lavfi', '-i', `aevalsrc=0.25*sin(2*PI*${110 + i * 40}*t)+0.75*exp(-mod(t\\,0.5)*14)*sin(2*PI*55*t):d=240:s=22050`];
    const tags = ['-metadata', 'title=' + s.title, '-metadata', 'artist=Giro', '-metadata', 'album=Disco ' + s.title];
    if (!s.colors) { ff(...audio, '-c:a', 'libmp3lame', '-b:a', '48k', ...tags, out); return out; }
    const [w, h] = s.size.split('x').map(Number);
    // Mitad clara y mitad oscura del mismo tono, con una franja: da bordes que los efectos usan.
    ff('-f', 'lavfi', '-i', `color=c=${s.colors[0]}:s=${s.size}`, '-frames:v', '1', '-vf', `drawbox=x=0:y=${h / 2}:w=${w}:h=${h / 2}:color=${s.colors[1]}:t=fill,drawbox=x=${w / 2 - 20}:y=0:w=40:h=${h}:color=${s.colors[1]}:t=fill`, png);
    ff(...audio, '-i', png, '-map', '0:a', '-map', '1:v', '-c:a', 'libmp3lame', '-b:a', '48k', '-c:v', 'png', '-id3v2_version', '3', '-metadata:s:v', 'comment=Cover (front)', ...tags, out);
    return out;
  });
}

// Antes de la app: cuenta bucles duplicados (la misma función pedida dos veces para el mismo cuadro).
const RAF_PROBE = () => {
  const raf = requestAnimationFrame.bind(window), caf = cancelAnimationFrame.bind(window), pending = new Map(), ids = new Map();
  window.__dupLoops = {};
  window.requestAnimationFrame = (fn) => {
    const n = (pending.get(fn) || 0) + 1; pending.set(fn, n);
    if (n > 1) window.__dupLoops[fn.name || '?'] = (window.__dupLoops[fn.name || '?'] || 0) + 1;
    const id = raf((t) => { ids.delete(id); pending.set(fn, pending.get(fn) - 1); fn(t); }); ids.set(id, fn); return id;
  };
  window.cancelAnimationFrame = (id) => { const fn = ids.get(id); if (fn) { ids.delete(id); pending.set(fn, pending.get(fn) - 1); } caf(id); };
};

// Estado geométrico: devuelve la lista de lo que no cuadra.
const GEOMETRY = () => {
  const bad = [], $ = (s) => document.querySelector('#player ' + s), near = (a, b, e = 1.5) => Math.abs(a - b) <= e;
  const v = ISyMusicDebug.visual(), W = innerWidth, H = document.querySelector('#player').clientHeight;
  const rect = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  const full = (name, r) => { if (!near(r.x, 0) || !near(r.y, 0) || !near(r.w, W) || !near(r.h, H)) bad.push(`${name} mide ${r.w.toFixed(0)}×${r.h.toFixed(0)} en ${W}×${H}`); };
  full('escenario', rect($('.p-stage')));
  const fx = $('.p-cover-fx'), fr = rect(fx), S = v.coverFx.surface, relief = $('.p-cover-relief'), mode = v.coverFx.mode;
  let center = null;
  if (mode) {
    full('lienzo de portada', fr);
    // El mismo factor en los dos ejes: si no, la imagen está estirada.
    const kx = fx.width / fr.w, ky = fx.height / fr.h;
    if (Math.abs(kx - ky) > 0.02) bad.push(`lienzo estirado ${fx.width}×${fx.height} en ${fr.w.toFixed(0)}×${fr.h.toFixed(0)}`);
    if (!near(S.width, W) || !near(S.height, H)) bad.push(`motor cree ${S.width}×${S.height}`);
    if (!near(S.side, W) || !near(S.x, 0)) bad.push(`portada de ${S.side} en x=${S.x}`);
    center = [S.x + S.side / 2, S.y + S.side / 2];
  }
  const gl = mode === 'water' || mode === 'mercury', shown = !!relief && !relief.hidden;
  if (gl && v.coverFx.relief === 'gl' && !shown) bad.push('falta la malla de agua');
  if (!gl && shown) bad.push('malla de agua o mercurio encima de otro efecto');
  if (shown) {
    const r = rect(relief);
    if (!near(r.w, S.side) || !near(r.h, S.side) || !near(r.y, S.y)) bad.push(`malla ${r.w.toFixed(0)}×${r.h.toFixed(0)} en y=${r.y.toFixed(0)}, portada ${S.side.toFixed(0)} en y=${S.y.toFixed(0)}`);
    if (Math.abs(relief.width - S.side * fx.width / fr.w) > 2) bad.push(`malla con ${relief.width} px`);
  }
  // Fondo del modo Portada: cubre la pantalla con la proporción real de la imagen.
  if (v.environment === 'cover_wall') {
    const cs = getComputedStyle($('.p-bg')), [bw, bh] = cs.backgroundSize.split(' ').map(parseFloat), img = $('.p-cover img');
    const ratio = img ? img.naturalWidth / img.naturalHeight : 1;
    if (Math.abs(bw / bh - ratio) > 0.02) bad.push(`fondo deformado ${bw}×${bh}, imagen ${ratio.toFixed(2)}`);
    if (!near(Math.max(W / bw, H / bh), 1, 0.01)) bad.push(`fondo ${bw}×${bh} para ${W}×${H}`);
  } else if (center) {
    // El fondo nace del centro de la portada: si no, se ve otra portada corrida detrás.
    const cw = 420, k = Math.max(W, H) / cw, ox = (W - cw * k) / 2 + v.origin[0] * cw * k, oy = (H - cw * k) / 2 + v.origin[1] * cw * k;
    if (!near(ox, center[0], 4) || !near(oy, center[1], 4)) bad.push(`fondo nace en ${ox.toFixed(0)},${oy.toFixed(0)} y la portada en ${center.map((c) => c.toFixed(0))}`);
  }
  // Un solo escenario visible.
  const op = (s) => +getComputedStyle($(s)).opacity;
  if (op('.p-stage-gl') > 0.02 && op('.p-stage-2d') > 0.02) bad.push('dos fondos visibles a la vez');
  const rib = $('.ribbon-canvas'), rr = rect(rib), d = Math.min(2, devicePixelRatio);
  if (rr.w && (!near(rib.width, rr.w * d, 2) || !near(rib.height, rr.h * d, 2))) bad.push(`cuerda ${rib.width}×${rib.height} en ${rr.w.toFixed(0)}×${rr.h.toFixed(0)}`);
  return bad;
};

export async function openGiro(browser, app, dir, { context = {}, quality = 'dynamic', init = null } = {}) {
  const files = makeSongs(dir);
  const ctx = await browser.newContext({ viewport: P, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-ES', serviceWorkers: 'block', ...context });
  const page = await ctx.newPage(); page.setDefaultTimeout(30000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(RAF_PROBE);
  if (init) await page.addInitScript(init);
  await page.addInitScript((q) => { try { localStorage.setItem('isy.vis.quality.v1', q); } catch {} }, quality);
  const ready = () => page.waitForFunction(() => window.ISyMusicDebug && document.querySelector('#splash.out'));
  await page.goto(app); await ready();
  await page.setInputFiles('#picker', files);
  await page.waitForFunction((n) => ISyMusicDebug.tracks() === n && !document.querySelector('.importing'), files.length, { timeout: 60000 });
  await page.evaluate(`(async()=>{const {db}=await import('./db.js');const id=Object.fromEntries((await db.all('tracks')).map((t)=>[t.title,t.id]));const queue=${JSON.stringify(SONGS.map((s) => s.title))}.map((n)=>id[n]);await db.put('kv',{queue,qi:0,trackId:queue[0],history:[],repeat:'all'},'state')})()`);
  await page.goto('about:blank'); await page.goto(app); await ready();
  await page.click('#mini .mini-open');
  // Solo el dibujo: texto y botones fuera de la captura, para que cada color venga de un motor.
  await page.addStyleTag({ content: 'body.solo #player header,body.solo #player .p-main,body.solo #upd,body.solo .toast{visibility:hidden!important}body.solo #player::after,body.solo #player .p-stage-vignette{display:none!important}' });
  const lab = await ctx.newPage(); // cuenta colores sin tocar la página de prueba
  await page.bringToFront();

  const api = {
    page, ctx, errors,
    wait: (ms) => page.waitForTimeout(ms),
    env: (id) => page.evaluate((e) => document.querySelector(`[data-vis-env=${e}]`).click(), id),
    full: (on) => page.evaluate((want) => { const p = document.querySelector('#player'); if (p.classList.contains('immersive') !== want) p.querySelector('[data-act=immersive]').click(); }, on),
    // Lo que se mide es lo pintado: sin un cuadro nuevo los observadores todavía no corren. En CI, con la
    // máquina cargada, medio segundo puede pasar sin ninguno y se medía el dibujo de antes del giro.
    turn: async (landscape) => { await page.setViewportSize(landscape ? L : P); await page.evaluate(() => new Promise((done) => { window.dispatchEvent(new Event('orientationchange')); requestAnimationFrame(() => requestAnimationFrame(done)); })); },
    press: (act) => page.evaluate((a) => document.querySelector(`#player .controls [data-act=${a}]`).click(), act),
    title: () => page.evaluate(() => ISyMusicDebug.loaded().title),
    async song(title) {
      for (let i = 0; i < SONGS.length && await api.title() !== title; i++) {
        const before = await api.title(); await api.press('next');
        await page.waitForFunction((t) => ISyMusicDebug.loaded().title !== t && ISyMusicDebug.loaded().id === ISyMusicDebug.loaded().cur, before);
      }
      return title;
    },
    async next() { const before = await api.title(); await api.press('next'); await page.waitForFunction((t) => ISyMusicDebug.loaded().title !== t && ISyMusicDebug.loaded().id === ISyMusicDebug.loaded().cur, before); return api.title(); },
    geometry: () => page.evaluate(GEOMETRY),
    dupLoops: () => page.evaluate(() => { const d = window.__dupLoops; window.__dupLoops = {}; return Object.keys(d); }),
    async shot(path = null) {
      await page.evaluate(() => document.body.classList.add('solo'));
      const buf = await page.screenshot({ type: 'png', path: path || undefined, scale: 'css' });
      await page.evaluate(() => document.body.classList.remove('solo'));
      return buf;
    },
    /** Parte de la pantalla (0..1) con cada tono dominante. */
    hues: (buf) => lab.evaluate(async (b64) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = Object.assign(document.createElement('canvas'), { width: img.width >> 1, height: img.height >> 1 }), x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height);
      const d = x.getImageData(0, 0, c.width, c.height).data, n = { r: 0, g: 0, b: 0 }, total = d.length / 4;
      for (let i = 0; i < d.length; i += 4) { const [r, g, b] = [d[i], d[i + 1], d[i + 2]]; if (r > g + 6 && r > b + 6) n.r++; else if (g > r + 6 && g > b + 6) n.g++; else if (b > r + 6 && b > g + 6) n.b++; }
      return { r: n.r / total, g: n.g / total, b: n.b / total };
    }, buf.toString('base64')),
    /** Diferencia entre dos capturas en una rejilla gruesa: [media, peor celda] en niveles 0..255. */
    diff: (a, b) => lab.evaluate(async ([A, B]) => {
      const grid = async (s) => { const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode(); const w = i.width > i.height ? 26 : 12, h = i.width > i.height ? 12 : 26; const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(i, 0, 0, w, h); return x.getImageData(0, 0, w, h).data; };
      const [p, q] = [await grid(A), await grid(B)]; let sum = 0, max = 0;
      for (let i = 0; i < p.length; i += 4) { const d = (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2])) / 3; sum += d; if (d > max) max = d; }
      return [+(sum / (p.length / 4)).toFixed(1), +max.toFixed(1)];
    }, [a.toString('base64'), b.toString('base64')]),
    /** Tono ajeno a la canción que suena, en % de pantalla; null si la canción no tiene tono. */
    async ghost(buf, title) { const h = SONGS.find((s) => s.title === title).hue; if (!h) return null; const n = await api.hues(buf); const others = Object.entries(n).filter(([k]) => k !== h).reduce((s, [, v]) => s + v, 0); return { ghost: +(others * 100).toFixed(2), own: +(n[h] * 100).toFixed(1) }; },
    close: () => ctx.close(),
  };
  return api;
}

/** Batería para CI: la matriz completa y los casos feos. Un `check` por ambiente y otro por caso. */
export async function testGiro(browser, app, dir, check, { envs = ENVS, out = null } = {}) {
  const shotAt = (id) => (out ? join(out, id + '.png') : null);
  if (out) mkdirSync(out, { recursive: true });
  const show = (list) => list.slice(0, 4).join(' · ') + (list.length > 4 ? ` (+${list.length - 4})` : '');
  // El fondo cruza en .35s y el reproductor entra animado: medir a media transición acusa «dos fondos»
  // o el escenario corrido sin que haya fantasma (con la PC cargada pasa seguido). Se espera a que
  // asiente, con tope: si nunca asienta, la medición de verdad lo reporta igual.
  const geometriaEstable = async (api) => {
    const deadline = Date.now() + 10000;
    let stable = 0;
    for (;;) {
      const wrong = await api.geometry();
      const transient = wrong.some(w => w.startsWith('dos fondos') || w.startsWith('escenario mide'));
      stable = transient ? 0 : stable + 1;
      // Devuelve la misma medición que se validó, incluso al vencer el plazo.
      if (stable >= 2 || Date.now() >= deadline) return wrong;
      await api.wait(120);
    }
  };
  const G = await openGiro(browser, app, join(dir, 'a'));
  const { page } = G;
  try {
    await G.press('toggle'); await page.waitForFunction(() => !document.querySelector('#audio').paused);
    // Vigila lo que se pinta en cada cambio de tamaño: corre después de los observadores de la app, en el mismo cuadro.
    await page.evaluate(() => {
      window.__stretched = [];
      new ResizeObserver(() => requestAnimationFrame(() => {
        const c = document.querySelector('#player .p-cover-fx'), v = ISyMusicDebug.visual().coverFx; if (!v.mode) return;
        const r = c.getBoundingClientRect(), kx = c.width / r.width, ky = c.height / r.height;
        if (Math.abs(kx - ky) > 0.02) window.__stretched.push(`${c.width}×${c.height} en ${r.width}×${r.height}`);
      })).observe(document.querySelector('#player .p-stage'));
    });

    // ---- 1. matriz: ambiente × vista × orientación × cambio de canción
    for (const env of envs) {
      const bad = [];
      for (const full of [false, true]) {
        await G.turn(false); await G.full(full); await G.env(env); await G.wait(500);
        let step = 0;
        const look = async (what) => {
          const id = `${env}-${full ? 'completa' : 'normal'}-${++step}-${what}`, title = await G.title();
          const wrong = await geometriaEstable(G), g = await G.ghost(await G.shot(shotAt(id)), title);
          if (g && g.ghost > 0.3) wrong.push(`${g.ghost}% del color de otra canción`);
          if (g && g.own < 15) wrong.push(`solo ${g.own}% con la portada de ${title}`);
          wrong.push(...(await G.dupLoops()).map((n) => `dos bucles ${n}`));
          bad.push(...wrong.map((w) => `${full ? 'completa' : 'normal'}/${what}: ${w}`));
        };
        await look('vertical');
        await G.turn(true); await G.wait(500); await look('girada');
        await G.next(); await G.wait(1400); await look('girada y otra canción');
        await G.turn(false); await G.wait(500); await look('de vuelta');
        await G.next(); await G.wait(1400); await look('de vuelta y otra canción');
      }
      check(`giro ${env}: normal y pantalla completa, voltear y cambiar de canción`, !bad.length, show(bad));
    }

    // ---- 2. ningún cuadro estirado mientras se voltea
    await page.evaluate(() => { window.__stretched = []; });
    for (const env of ['obsidian', 'procedural_smoke']) { await G.env(env); await G.wait(300); for (let i = 0; i < 6; i++) { await G.turn(i % 2 === 0); await G.wait(180); } }
    const stretched = await page.evaluate(() => window.__stretched);
    check('giro: ningún cuadro con la portada estirada al voltear', !stretched.length, `${stretched.length} de 12 · ${show(stretched)}`);

    // ---- 3. casos feos
    const settled = async (name, ms = 1500) => {
      await G.wait(ms); const title = await G.title(), wrong = await geometriaEstable(G), g = await G.ghost(await G.shot(shotAt('caso-' + name)), title);
      if (g && g.ghost > 0.3) wrong.push(`${g.ghost}% del color de otra canción`);
      if (g && g.own < 15) wrong.push(`solo ${g.own}% con la portada de ${title}`);
      return wrong;
    };
    const cases = { 'dos giros seguidos': [], 'girar a medio cambio de canción': [], 'salir, girar y volver': [], 'girar en pausa': [], 'pantalla completa sin girar': [] };
    for (const env of ['cover_wall', 'liquid_crystal', 'plasma', 'deep_space', 'sound_spectrum']) {
      const add = (k, w) => cases[k].push(...w.map((x) => `${env}: ${x}`));
      await G.full(false); await G.turn(false); await G.env(env); await G.wait(400);
      await page.setViewportSize(L); await page.setViewportSize(P); await page.setViewportSize(L); add('dos giros seguidos', await settled('doble-' + env));
      await G.press('next'); await G.turn(false); add('girar a medio cambio de canción', await settled('medio-' + env));
      await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
      await G.press('next'); await G.turn(true); await G.wait(300);
      await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
      add('salir, girar y volver', await settled('volver-' + env));
      await G.press('toggle'); await G.turn(false); add('girar en pausa', await settled('pausa-' + env, 800)); await G.press('toggle');
      await G.full(true); add('pantalla completa sin girar', await settled('completa-' + env, 600));
    }
    for (const [name, bad] of Object.entries(cases)) check(`giro: ${name}`, !bad.length, show(bad));

    // iOS 26 corrige el alto de la app un momento después de girar, sin avisar con 'resize'.
    const late = [];
    for (const env of ['cover_wall', 'deep_space']) {
      await G.full(true); await G.turn(false); await G.env(env); await G.wait(500);
      for (const h of [797, 844]) { await page.evaluate((v) => document.documentElement.style.setProperty('--app-h', v + 'px'), h); await G.wait(400); late.push(...(await geometriaEstable(G)).map((w) => `${env} a ${h}: ${w}`)); }
    }
    check('giro: el alto que iOS corrige tarde también acomoda el dibujo', !late.length, show(late));

    // Portada no cuadrada: ningún cuadro con la imagen nueva y la proporción de la anterior.
    await G.env('cover_wall'); await G.song('Verde'); await G.wait(1200);
    await page.evaluate(() => {
      const bg = document.querySelector('#player .p-bg'), first = bg.style.backgroundImage; window.__warped = [];
      const tick = () => {
        const cs = getComputedStyle(bg), url = bg.style.backgroundImage, [w, h] = cs.backgroundSize.split(' ').map(parseFloat);
        if (url !== first && Math.abs(w / h - 960 / 540) > 0.02) window.__warped.push(`${w}×${h}`);
        if (window.__warped) window.__t = requestAnimationFrame(tick);
      }; tick();
    });
    await G.next(); await G.wait(1200);
    const warped = await page.evaluate(() => { const w = window.__warped; window.__warped = null; return w; });
    check('giro: una portada 16:9 no aparece deformada al entrar', !warped.length, `${warped.length} cuadros · ${show(warped)}`);

    // La portada de la canción anterior llega tarde, cuando ya suena otra.
    await G.env('obsidian'); await G.song('Roja'); await G.wait(1200);
    await page.evaluate(`(async()=>{const {db}=await import('./db.js');const get=db.get;let n=0;db.get=async(s,k)=>{if(s==='covers'&&n++<1)await new Promise((f)=>setTimeout(f,900));return get(s,k)}})()`);
    await G.press('next'); await G.wait(60); await G.press('next');
    await page.waitForFunction(() => ISyMusicDebug.loaded().title === 'Azul');
    const lateCover = await settled('tarde', 2600);
    check('giro: una portada que llega tarde no cae sobre la canción nueva', !lateCover.length, show(lateCover));

    // Cerrar, cambiar de canción, girar y volver a abrir: el primer cuadro ya es de la nueva.
    const reopen = [];
    for (const env of ['liquid_crystal', 'sound_spectrum']) {
      await G.full(false); await G.turn(false); await G.env(env); await G.song('Roja'); await G.wait(1300);
      await page.evaluate(() => document.querySelector('#player [data-act=close]').click()); await G.wait(500);
      await page.evaluate(() => document.querySelector('#mini [data-act=next]').click());
      await page.waitForFunction(() => ISyMusicDebug.loaded().title === 'Verde'); await G.turn(true); await G.wait(1500);
      const old = await page.evaluate(() => {
        document.querySelector('#mini .mini-open').click();
        const out = [];
        for (const s of ['.p-cover-fx', '.p-cover-relief', '.p-stage-2d']) {
          const el = document.querySelector('#player ' + s); if (!el || el.hidden || +getComputedStyle(el).opacity === 0) continue;
          const c = Object.assign(document.createElement('canvas'), { width: 24, height: 24 }), x = c.getContext('2d'); x.drawImage(el, 0, 0, 24, 24);
          const d = x.getImageData(0, 0, 24, 24).data; let red = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 40 && d[i] > d[i + 1] + 12) red++;
          if (red > 6) out.push(`${s} con ${red} celdas de la anterior`);
        }
        return out;
      });
      reopen.push(...old.map((w) => `${env}: ${w}`)); await G.wait(500);
    }
    check('giro: al reabrir no asoma la canción anterior', !reopen.length, show(reopen));

    // Pantalla grande (iPad, PC): el lienzo tiene menos píxeles que CSS y antes quedaba una franja sin borrar.
    await page.setViewportSize({ width: 1280, height: 900 }); await G.env('obsidian'); await G.wait(700); await G.env('cover_wall'); await G.wait(200);
    const left = await page.evaluate(() => { const c = document.querySelector('#player .p-cover-fx'), t = Object.assign(document.createElement('canvas'), { width: 40, height: 40 }), x = t.getContext('2d'); x.drawImage(c, 0, 0, 40, 40); let n = 0; const d = x.getImageData(0, 0, 40, 40).data; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return +(n / 16).toFixed(1); });
    check('giro: al pasar a Portada en pantalla grande no queda nada del efecto', left === 0, `${left}% del lienzo sin borrar`);
    check('giro: sin errores de JavaScript', !G.errors.length, show(G.errors));
  } finally { await G.close(); }

  // ---- 4. movimiento reducido y calidad mínima: un solo cuadro fijo, que también tiene que seguir el giro
  for (const [name, opts] of [['movimiento reducido', { context: { reducedMotion: 'reduce' } }], ['calidad Minimalista', { quality: 'minimal' }]]) {
    const S = await openGiro(browser, app, join(dir, 'b'), opts), bad = [];
    try {
      for (const env of ['liquid_crystal', 'plasma', 'editorial_minimal', 'cover_wall']) {
        await S.turn(false); await S.env(env); await S.wait(500);
        await S.turn(true); await S.wait(500); bad.push(...(await geometriaEstable(S)).map((w) => `${env}: ${w}`));
        await S.next(); await S.wait(900); const title = await S.title(), g = await S.ghost(await S.shot(shotAt(`fijo-${name.split(' ')[0]}-${env}`)), title);
        if (g && g.ghost > 0.3) bad.push(`${env}: ${g.ghost}% del color de otra canción`);
        await S.turn(false); await S.full(true); await S.wait(500); bad.push(...(await geometriaEstable(S)).map((w) => `${env} completa: ${w}`)); await S.full(false);
      }
    } finally { await S.close(); }
    check(`giro con ${name}: el cuadro fijo también se acomoda`, !bad.length, show(bad));
  }
}
