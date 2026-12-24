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
    const audio = ['-f', 'lavfi', '-i', `aevalsrc=0.25*sin(2*PI*${110 + i * 40}*t)+0.75*exp(-mod(t\\,0.5)*14)*sin(2*PI*55*t):d=600:s=22050`];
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
  const page = await ctx.newPage(); page.setDefaultTimeout(15000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(RAF_PROBE);
  if (init) await page.addInitScript(init);
  await page.addInitScript((q) => { localStorage.setItem('isy.vis.quality.v1', q); }, quality);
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
    turn: async (landscape) => { await page.setViewportSize(landscape ? L : P); await page.evaluate(() => window.dispatchEvent(new Event('orientationchange'))); },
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
