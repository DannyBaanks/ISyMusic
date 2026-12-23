// Entrega de canciones desde la PC: por tramos, con un corte a la mitad, y la forma antigua en base64.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export async function testDelivery(browser, app, dir, check) {
  mkdirSync(dir, { recursive: true });
  const song = (title, secs) => {
    const path = join(dir, title + '.m4a');
    execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', `anoisesrc=d=${secs}:a=0.2`, '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart', '-metadata', 'title=' + title, '-metadata', 'artist=PC', path]);
    const data = readFileSync(path); return { id: randomUUID(), data, hash: createHash('sha256').update(data).digest('hex') };
  };
  const big = song('Grande', 150), old = song('Antigua', 5);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }), page = await ctx.newPage(); page.setDefaultTimeout(20000);
  const origin = new URL(app).origin, cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization, content-type, range' };
  let parts = true, item = null, cut = false; const acks = [], ranges = [], asked = [];
  await page.route('https://pc.example.ts.net:10443/**', async (route) => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (path === '/audio/' + big.id) {
      const [, a, b] = /bytes=(\d+)-(\d+)/.exec(req.headers().range).map(Number);
      ranges.push(a);
      if (cut && a > 0) return route.abort();
      return route.fulfill({ status: 206, headers: cors, contentType: 'application/octet-stream', body: big.data.subarray(a, b + 1) });
    }
    const body = req.postDataJSON(); asked.push(body.audioParts);
    if (body.importAck) { acks.push(body.importAck); if (item && body.importAck.id === item.id) item = null; }
    const about = item && body.imports && { id: item.id, hash: item.hash, videoId: 'fixture1234' };
    await route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ protocol: 4, ...(parts && { audioParts: true }), received: [],
      ...(about && { delivery: parts ? { ...about, bytes: item.data.length } : { ...about, audio: item.data.toString('base64') } }) }) });
  });
  const until = async (ok) => { for (let i = 0; i < 200 && !ok(); i++) await page.waitForTimeout(100); };
  const saved = (s) => page.evaluate(async (id) => (await (await import('./db.js')).db.get('tracks', id))?.size, s.hash);
  try {
    await page.goto(app); await page.waitForFunction(() => window.ISyMusicDebug && document.querySelector('#splash.out'));
    await page.evaluate(async () => { const { db } = await import('./db.js');
      await db.put('kv', { url: 'https://pc.example.ts.net:10443', key: 'a'.repeat(64), device: crypto.randomUUID(), control: false, imports: true }, 'musicSync.v1'); });
    item = big; cut = true;
    await page.reload(); await page.waitForFunction(() => window.ISyMusicDebug && document.querySelector('#splash.out'));
    await until(() => ranges.length >= 4);
    await page.waitForTimeout(500);
    check('entrega cortada: no se rechaza y conserva lo recibido', acks.length === 0 && ranges[0] === 0 && ranges.slice(1).every((a) => a === ranges[1] && a > 0), JSON.stringify({ acks, ranges }));
    cut = false; await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await until(() => acks.length);
    check('entrega por tramos: sigue donde se cortó y guarda la canción intacta', ranges.filter((a) => a === 0).length === 1 && acks[0]?.ok === true && acks[0].id === big.id && (await saved(big)) === big.data.length, JSON.stringify({ acks, ranges, bytes: big.data.length }));
    check('solo pide tramos si la PC los anuncia', asked[0] === undefined && asked.includes(true));
    parts = false; item = old; await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await until(() => acks.length > 1);
    check('una PC sin tramos sigue entregando en base64', acks[1]?.ok === true && acks[1].id === old.id && (await saved(old)) === old.data.length);
  } finally { await ctx.close(); }
}
