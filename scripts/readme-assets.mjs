#!/usr/bin/env node
// Genera las imágenes del README en docs/assets/ (todas @2x):
//   capturas reales de la app (Chromium, viewport de iPhone) con una biblioteca de demostración ficticia,
//   enmarcadas en un teléfono; hero.png y architecture.png desde HTML/CSS.
// Uso: node scripts/readme-assets.mjs   (requiere ffmpeg y `npx playwright install chromium`;
//   con E2E_CHANNEL=chrome usa el Chrome instalado)
// Sin red externa: todas las peticiones que no son al servidor local se bloquean, así ninguna API
// de metadatos cambia las portadas ni los nombres de la demo.
import { chromium } from 'playwright';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, resolve } from 'node:path';

const ROOT = resolve('.');
const WEB = join(ROOT, 'web');
const OUT = join(ROOT, 'docs/assets'); mkdirSync(OUT, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'isym-readme-'));
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);

// ---------- biblioteca de demostración (nombres inventados) ----------
const ALBUMS = {
  'Faros': { artist: 'Marea Baja', c: ['0x0b3d4f', '0x2fd36b', '0xd8f7a8'] },
  'Órbita Lenta': { artist: 'Los Satélites de Cartón', c: ['0x1a1036', '0x7b5cff', '0xff8a2a'] },
  'Neón Tibio': { artist: 'Vera Lumen', c: ['0x3a0b24', '0xff4f6d', '0xffd23f'] },
  'Sala de Espera': { artist: 'Club Polaroid', c: ['0x0d1b2a', '0x38b6ff', '0xf2f2f4'] },
};
const SONGS = [
  ['Amanecer en Ámbar', 'Faros'], ['Brisa de Cobre', 'Faros'], ['Cartas al Norte', 'Órbita Lenta'], ['Delta', 'Órbita Lenta'],
  ['Eclipse Doméstico', 'Neón Tibio'], ['Faro 22', 'Faros'], ['Gravedad Cero', 'Órbita Lenta'], ['Horizonte Lento', 'Neón Tibio'],
  ['Islas de Ruido', 'Sala de Espera'], ['Kilómetro 9', 'Sala de Espera'], ['Luz de Andén', 'Neón Tibio'], ['Madrugada FM', 'Sala de Espera'],
  ['Nadie Duerme', 'Neón Tibio'], ['Órbita', 'Órbita Lenta'], ['Paralelo', 'Faros'], ['Rojo Persiana', 'Sala de Espera'],
  ['Sábado Eterno', 'Sala de Espera'], ['Túnel de Sal', 'Faros'], ['Volver a Casa', 'Neón Tibio'], ['Zafiro', 'Órbita Lenta'],
];
const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL, args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
// Portadas abstractas (CSS en Chromium): degradado + halo + grano suave, una por álbum.
const covers = {};
for (const [i, [al, { c }]] of Object.entries(ALBUMS).entries()) {
  const [a, b, d] = c.map((x) => '#' + x.slice(2));
  const p = join(tmp, `cover${i}.png`);
  const cp = await browser.newPage({ viewport: { width: 600, height: 600 } });
  await cp.setContent(`<body style="margin:0;width:600px;height:600px;background:
    radial-gradient(circle at ${[30, 70, 25, 65][i]}% ${[25, 30, 70, 75][i]}%, ${d} 0, transparent 38%),
    radial-gradient(circle at ${[80, 20, 75, 30][i]}% ${[85, 80, 20, 25][i]}%, ${b} 0, transparent 55%),
    linear-gradient(${[135, 200, 160, 110][i]}deg, ${a}, ${b} 70%, ${a})"></body>`);
  await cp.screenshot({ path: p }); await cp.close();
  covers[al] = p;
}
const files = SONGS.map(([title, al], i) => {
  const f = 55 + (i % 7) * 11, bpm = 84 + (i * 7) % 48, beat = 60 / bpm, d = 150 + (i * 23) % 90;
  // pulso con envolvente + armónico lento: da una onda con relieve, no un tono plano
  const expr = `0.55*sin(2*PI*${f}*t)*exp(-7*mod(t,${beat.toFixed(4)}))+0.18*sin(2*PI*${f * 4}*t)*(0.55+0.45*sin(2*PI*t/${(11 + i % 5)}))*(0.6+0.4*sin(2*PI*t/47))`;
  const p = join(tmp, `${ALBUMS[al].artist} - ${title}.m4a`);
  ff('-f', 'lavfi', '-i', `aevalsrc='${expr}':s=22050:d=${d}`, '-i', covers[al], '-map', '0', '-map', '1', '-c:a', 'aac', '-b:a', '64k',
    '-c:v', 'png', '-disposition:v', 'attached_pic', '-metadata', `title=${title}`, '-metadata', `artist=${ALBUMS[al].artist}`,
    '-metadata', `album=${al}`, '-metadata', `album_artist=${ALBUMS[al].artist}`, p);
  return p;
});

// ---------- servidor local de web/ ----------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (!u.pathname.startsWith('/ISyMusic/')) { res.writeHead(404); return res.end(); }
  let p = join(WEB, decodeURIComponent(u.pathname.slice('/ISyMusic/'.length)) || 'index.html');
  if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html');
  if (!p.startsWith(WEB) || !existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
  res.end(readFileSync(p));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}/ISyMusic/`;

const shots = {};
try {
  // ---------- capturas reales ----------
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-ES' });
  await ctx.route('**/*', (r) => (new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort()));
  // Chromium no tiene safe areas: se simulan las de un iPhone con isla (47 pt arriba, 34 abajo).
  await ctx.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
    const s = document.createElement('style'); s.textContent = ':root{--st:47px!important;--sb:34px!important}'; document.head.append(s);
  }));
  const page = await ctx.newPage();
  const settle = (ms) => page.waitForTimeout(ms);
  const snap = async (name) => { shots[name] = await page.screenshot(); };
  await page.goto(APP); await page.waitForFunction(() => document.querySelector('#splash.out'), null, { timeout: 20000 });
  await page.setInputFiles('#picker', files);
  await page.waitForFunction((n) => window.ISyMusicDebug?.tracks() >= n && !document.querySelector('.importing'), SONGS.length, { timeout: 60000 });
  await settle(800);

  // Biblioteca: suena «Horizonte Lento» con su onda y se mantiene pulsada la barra A–Z en la H.
  await page.click('#tabs [data-tab=library]'); await settle(400);
  await page.click('.row[data-play] >> text=Horizonte Lento');
  await page.waitForFunction(() => document.querySelector('.row.cur .wave.real') && document.querySelector('#audio').currentTime > 4, null, { timeout: 30000 });
  const rail = await page.locator('#azrail').boundingBox();
  await page.mouse.move(rail.x + rail.width / 2, rail.y + rail.height / 2); await page.mouse.down(); await settle(450);
  const h = await page.locator('#azrail span[data-l=H]').boundingBox();
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2, { steps: 6 }); await settle(350);
  await snap('library');
  await page.mouse.up(); await settle(300);

  await page.click('#tabs [data-tab=home]'); await settle(500); await snap('home');
  await page.click('#mini'); await settle(900); await snap('player');
  await page.click('#player [data-act=pMenu]'); await page.click('#player [data-act=close]'); await settle(500);

  await page.click('#tabs [data-tab=library]'); await settle(400);
  await page.click('.row[data-play]:has-text("Cartas al Norte") .more'); await settle(350);
  await page.click('.menu [data-m=edit]'); await settle(450);
  await snap('edit');
  await ctx.close();

  // ---------- composición ----------
  const font = `"Noto Sans","Inter",-apple-system,"Helvetica Neue",sans-serif`;
  const b64 = (buf) => 'data:image/png;base64,' + buf.toString('base64');
  const statusBar = `<div class="sb"><b>9:41</b><span><svg viewBox="0 0 18 12"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5.5" width="3" height="6.5" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/></svg><svg viewBox="0 0 16 12"><path d="M8 11.5 5.6 9a3.4 3.4 0 0 1 4.8 0zM3.3 6.8a6.6 6.6 0 0 1 9.4 0l-1.5 1.5a4.5 4.5 0 0 0-6.4 0zM1 4.5a9.9 9.9 0 0 1 14 0l-1.5 1.5a7.8 7.8 0 0 0-11 0z"/></svg><svg viewBox="0 0 27 12"><rect x=".5" y=".5" width="23" height="11" rx="3.5" fill="none" stroke="#fff" stroke-opacity=".45"/><rect x="2.5" y="2.5" width="17" height="7" rx="2"/><rect x="24.5" y="4" width="2" height="4" rx="1" fill-opacity=".45"/></svg></span></div>`;
  const phone = (img, cls = '') => `<div class="phone ${cls}"><img src="${b64(img)}">${statusBar}<i class="island"></i></div>`;
  const base = `*{box-sizing:border-box;margin:0}body{font-family:${font};color:#f2f2f4;-webkit-font-smoothing:antialiased}
    .phone{position:relative;width:414px;height:868px;border-radius:62px;padding:12px;background:linear-gradient(145deg,#2a2a31,#121216);box-shadow:0 0 0 1.5px #3a3a44,0 40px 90px rgba(0,0,0,.55),inset 0 0 0 2px #0b0b0e}
    .phone img{display:block;width:390px;height:844px;border-radius:50px}
    .phone .island{position:absolute;top:23px;left:50%;width:122px;height:36px;margin-left:-61px;border-radius:20px;background:#000}
    .sb{position:absolute;top:12px;left:12px;right:12px;height:54px;display:flex;align-items:center;justify-content:space-between;padding:0 30px 0 50px;font-size:16px}
    .sb span{display:flex;gap:6px;align-items:center}.sb svg{height:12px;width:auto;fill:#fff}
`;
  const render = async (html, w, h, name) => {
    const p = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    await p.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${base}</style></head><body>${html}</body></html>`);
    await p.waitForTimeout(250);
    await p.screenshot({ path: join(OUT, name + '.png') }); await p.close();
    console.log('docs/assets/' + name + '.png');
  };

  for (const k of ['library', 'home', 'player', 'edit']) {
    await render(`<div style="width:480px;height:940px;display:grid;place-items:center;background:radial-gradient(120% 70% at 50% 0%,#2a1f1a 0%,#0c0c10 55%,#09090e 100%)">${phone(shots[k])}</div>`, 480, 940, 'screen-' + k);
  }

  await render(`<div style="position:relative;width:1400px;height:640px;overflow:hidden;background:#09090e">
    <div style="position:absolute;inset:0;background:radial-gradient(60% 80% at 78% 40%,rgba(224,122,79,.14),transparent 70%),radial-gradient(40% 60% at 10% 100%,rgba(127,184,148,.08),transparent 70%)"></div>
    <div style="position:absolute;left:84px;top:86px;width:560px">
      <div style="display:flex;align-items:center;gap:20px"><img src="${b64(readFileSync(join(WEB, 'icons/icon-512.png')))}" style="width:84px;height:84px;border-radius:20px"><span style="font-size:68px;font-weight:700;letter-spacing:-.02em">ISyMusic</span></div>
      <p style="margin-top:22px;font-size:27px;line-height:1.3;color:#d9d9de;font-weight:500">Tu música en el iPhone, sin cuentas, sin anuncios y sin nube.</p>
      <div style="margin-top:44px;display:grid;gap:22px">
        ${[['01', 'Local de verdad', 'La biblioteca vive en el dispositivo: IndexedDB + OPFS, deduplicada por SHA-256.'],
           ['02', 'Instalable como app', 'PWA para Safari: pantalla completa, Media Session y actualizaciones por build.'],
           ['03', 'Cero dependencias', 'HTML, CSS y JavaScript sin frameworks. Metadatos en línea opcionales.']].map(([n, t, d]) =>
          `<div style="display:flex;gap:18px"><b style="font:600 15px 'Noto Sans Mono',monospace;color:#e07a4f;padding-top:4px">${n}</b><div><b style="font-size:19px">${t}</b><div style="margin-top:3px;font-size:15.5px;color:#a3a3ad;line-height:1.4">${d}</div></div></div>`).join('')}
      </div>
    </div>
    <div style="position:absolute;left:770px;top:70px;transform:scale(.6);transform-origin:0 0">${phone(shots.home)}</div>
    <div style="position:absolute;left:1105px;top:70px;transform:scale(.6);transform-origin:0 0">${phone(shots.player)}</div>
    <div style="position:absolute;left:925px;top:40px;transform:scale(.66);transform-origin:0 0;z-index:2">${phone(shots.library)}</div>
  </div>`, 1400, 640, 'hero');

  const box = (t, items, col) => `<div style="border:1px solid ${col}55;background:${col}12;border-radius:16px;padding:16px 18px"><b style="font-size:17px;color:${col}">${t}</b><div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:7px">${items.map((x) => `<code style="font:13px 'Noto Sans Mono',monospace;background:#15151c;border:1px solid #2c2c33;border-radius:7px;padding:4px 8px;color:#d9d9de">${x}</code>`).join('')}</div></div>`;
  const ext = (t, d) => `<div style="border:1px dashed #4a4a55;border-radius:14px;padding:12px 14px"><b style="font-size:15px">${t}</b><div style="margin-top:4px;font-size:13px;color:#a3a3ad;line-height:1.35">${d}</div></div>`;
  await render(`<div style="width:1400px;height:660px;background:#09090e;padding:44px 56px;display:grid;grid-template-columns:1fr 340px;gap:40px">
    <div style="position:relative;border:2px dashed #2fd36b88;border-radius:24px;padding:46px 26px 26px;display:grid;gap:14px;align-content:start">
      <span style="position:absolute;top:-14px;left:24px;background:#09090e;padding:0 10px;font:600 14px 'Noto Sans Mono',monospace;color:#2fd36b">DISPOSITIVO · Safari / PWA · biblioteca y reproducción sin servidor</span>
      ${box('Interfaz', ['index.html', 'app.css', 'app.js', 'Inicio', 'Biblioteca A–Z', 'Buscar', 'Chat', 'Ajustes', 'Reproductor', 'longpress.js'], '#38b6ff')}
      ${box('Reproducción', ['playback.js · generaciones', 'errores tipados', 'queue-ops.js', 'Media Session', 'wave.js · onda', 'cover-*.js · portada', 'stage-*.js · ambientes'], '#ffd23f')}
      ${box('Datos locales', ['db.js · IndexedDB', 'OPFS · audio', 'importer.js · SHA-256', 'meta.js · ID3/MP4', 'tag-write.js', 'backup.js'], '#2fd36b')}
      ${box('Shell', ['sw.js · caché por build + SHA-256', 'update.js · actualización segura', 'build.json'], '#ff8a2a')}
    </div>
    <div style="display:grid;gap:14px;align-content:start;padding-top:8px">
      <b style="font:600 14px 'Noto Sans Mono',monospace;color:#a3a3ad">RED · opcional</b>
      ${ext('GitHub Pages', 'Sirve la app. No recibe tu música.')}
      ${ext('MusicBrainz + Cover Art Archive', 'Metadatos y portadas. Se envían título, artista y duración.')}
      ${ext('iTunes Search API', 'Alternativa si no hay coincidencia clara. Desactivable en Ajustes.')}
      ${ext('ISyMCP y Chat', 'Tu PC por Tailscale: sincronización, permisos y preguntas sobre tu música.')}
      ${ext('YouTube', 'Búsqueda y reproductor oficial de YouTube.')}
      ${ext('Discovery', 'Recomendaciones con tu clave NVIDIA a través de un relay HTTPS propio. Solo si lo configuras.')}
    </div>
  </div>`, 1400, 660, 'architecture');
} finally {
  await browser.close(); server.close();
}
