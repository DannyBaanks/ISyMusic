// La portada sigue a la canción aunque una lectura falle, la imagen no abra o se cambie a media carga.
// Cada canción lleva una portada de un color liso; se compara el color puesto con el de la que suena.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const COLORS = { Roja: 'ff0000', Verde: '00ff00', Azul: '0000ff', Blanca: 'ffffff' };

export async function testCovers(browser, app, dir, check) {
  mkdirSync(dir, { recursive: true });
  const ff = (...a) => execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...a]);
  const names = Object.keys(COLORS), files = names.map((title, i) => {
    const png = join(dir, title + '.png'), path = join(dir, title + '.mp3');
    ff('-f', 'lavfi', '-i', `color=c=0x${COLORS[title]}:s=300x300`, '-frames:v', '1', png);
    ff('-f', 'lavfi', '-i', `sine=f=${200 + i * 90}:d=60`, '-i', png, '-map', '0:a', '-map', '1:v', '-c:a', 'libmp3lame', '-c:v', 'png', '-id3v2_version', '3',
      '-metadata:s:v', 'comment=Cover (front)', '-metadata', 'title=' + title, '-metadata', 'artist=Banda ' + i, '-metadata', 'album=Disco ' + i, path);
    return path;
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); page.setDefaultTimeout(10000);
  // Las miniaturas de Inicio dejarían las portadas ya leídas en memoria y taparían los fallos: se
  // apagan hasta que una prueba las pida con `thumbs()`.
  await page.addInitScript(() => { const on = IntersectionObserver.prototype.observe; let off = true; IntersectionObserver.prototype.observe = function (el) { if (!off) on.call(this, el); }; window.thumbs = () => { off = false; }; });
  const ready = () => page.waitForFunction(() => window.ISyMusicDebug && document.querySelector('#splash.out'));
  const idb = (fn, arg) => page.evaluate(`(async()=>{const m=await import('./db.js');return (${fn})(m,${JSON.stringify(arg ?? null)})})()`);
  const press = (act) => page.evaluate((a) => document.querySelector(`#player .controls [data-act=${a}]`).click(), act);
  const plays = (t) => page.waitForFunction((x) => ISyMusicDebug.loaded().title === x && ISyMusicDebug.loaded().id === ISyMusicDebug.loaded().cur && !document.querySelector('#audio').paused, t);
  // Abre la app con las cuatro en cola, en la primera, y con el reproductor abierto.
  const start = async () => {
    await page.goto('about:blank'); await page.goto(app); await ready();
    await idb(async ({ db }, names) => {
      const id = Object.fromEntries((await db.all('tracks')).map((t) => [t.title, t.id])), queue = names.map((n) => id[n]);
      await db.put('kv', { queue, qi: 0, trackId: queue[0], history: [], repeat: 'off' }, 'state');
    }, names);
    await page.goto('about:blank'); await page.goto(app); await ready();
    await page.click('#mini .mini-open');
    await shows('Roja');
  };
  const shown = () => page.evaluate(async () => {
    const color = async (url) => {
      if (!url) return 'sin imagen';
      const img = new Image(); img.src = url;
      try { await img.decode(); } catch { return 'no abre'; }
      const c = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }), x = c.getContext('2d'); x.drawImage(img, 0, 0, 1, 1);
      return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => (v > 127 ? 'ff' : '00')).join('');
    };
    const src = (s) => document.querySelector(s)?.src;
    return { mini: await color(src('.mini-cover img')), reproductor: await color(src('#player .p-cover img')),
      fondo: await color(document.querySelector('.p-bg').style.backgroundImage.match(/url\("(.+)"\)/)?.[1]),
      bloqueo: await color(navigator.mediaSession.metadata?.artwork[0]?.src) };
  });
  // Espera a que las cuatro coincidan; si no llega, devuelve lo que se quedó puesto.
  const shows = async (title, ms = 4000) => {
    let s; const end = Date.now() + ms;
    do { s = await shown(); if (Object.values(s).every((c) => c === COLORS[title])) return { ok: true, s: title }; await page.waitForTimeout(100); } while (Date.now() < end);
    return { ok: false, s: `suena ${title} (${COLORS[title]}): ${JSON.stringify(s)}` };
  };
  try {
    await page.goto(app); await ready();
    await page.setInputFiles('#picker', files);
    await page.waitForFunction((n) => ISyMusicDebug.tracks() === n && !document.querySelector('.importing'), files.length);

    await start(); await press('next'); await plays('Verde');
    let r = await shows('Verde'); check('portada: siguiente la cambia en el mini, el reproductor, el fondo y la pantalla bloqueada', r.ok, r.s);

    // iOS puede cortar la base de datos con la app en segundo plano: la primera lectura falla y la segunda no.
    await start();
    await idb(({ db }) => { const get = db.get; let cut = true; db.get = (s, k) => { if (s === 'covers' && cut) { cut = false; return Promise.reject(new DOMException('Connection to Indexed Database server lost', 'UnknownError')); } return get(s, k); }; });
    await press('next'); await plays('Verde');
    r = await shows('Verde'); check('portada: si una lectura falla, aparece sola sin cambiar de canción', r.ok, r.s);

    // La dirección guardada de la imagen ya no abre.
    await start();
    await page.evaluate(() => { const make = URL.createObjectURL.bind(URL); let dead = true; URL.createObjectURL = (b) => { const u = make(b); if (dead && b.type.startsWith('image/')) { dead = false; URL.revokeObjectURL(u); } return u; }; });
    await press('next'); await plays('Verde');
    r = await shows('Verde'); check('portada: si la imagen no abre, se vuelve a leer', r.ok, r.s);

    // Siguiente, anterior y siguiente antes de que carguen: la portada llega mientras está elegida la otra.
    await start();
    await idb(({ db }) => {
      const get = db.get; db.get = async (s, k) => { if (s === 'covers') await new Promise((f) => setTimeout(f, 500)); return get(s, k); };
      const file = FileSystemFileHandle.prototype.getFile; window.slowAudio = false;
      FileSystemFileHandle.prototype.getFile = async function () { if (window.slowAudio) await new Promise((f) => setTimeout(f, 1500)); return file.call(this); };
    });
    await press('next'); await plays('Verde');
    await page.evaluate(() => { window.slowAudio = true; }); await press('prev'); await page.waitForTimeout(700); await press('next'); await plays('Verde');
    r = await shows('Verde'); check('portada: ir y volver a media carga no deja la anterior', r.ok, r.s);

    // Miniaturas de la biblioteca: el mismo corte no deja el hueco.
    await page.goto('about:blank'); await page.goto(app); await ready();
    await idb(({ db }) => { const get = db.get; const cut = new Set(); db.get = (s, k) => { if (s === 'covers' && !cut.has(k)) { cut.add(k); return Promise.reject(new DOMException('Connection to Indexed Database server lost', 'UnknownError')); } return get(s, k); }; });
    await page.evaluate(() => thumbs()); await page.click('#tabs [data-tab=library]');
    const rows = await page.waitForFunction((n) => { const i = [...document.querySelectorAll('.row[data-play] [data-cover] img')]; return i.length === n && i.every((x) => x.complete && x.naturalWidth); }, names.length, { timeout: 5000 }).then(() => true, () => false);
    check('portada: las miniaturas de la biblioteca se recuperan solas', rows);
  } finally { await ctx.close(); }
}
