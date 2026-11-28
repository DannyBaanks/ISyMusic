// node --test tests/*.test.mjs  — requiere ffmpeg para generar fixtures sintéticos (tono senoidal, sin música real).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, openAsBlob, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readMeta, parseFileName } from '../web/meta.js';

const dir = mkdtempSync(join(tmpdir(), 'isymusic-'));
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);
const file = async (p, n) => new File([await openAsBlob(p)], n);

test('M4A: tags, portada y duración', async () => {
  const p = join(dir, 'a.m4a');
  ff('-f', 'lavfi', '-i', 'sine=d=3', '-i', 'web/icons/icon-180.png', '-map', '0', '-map', '1', '-c:a', 'aac', '-c:v', 'png',
    '-disposition:v', 'attached_pic', '-metadata', 'title=HIS Heart', '-metadata', 'artist=Kensuke Ushio', '-metadata', 'album=Álbum', p);
  const m = await readMeta(await file(p, 'Kensuke Ushio - HIS Heart [dQw4w9WgXcQ] (1).m4a'));
  assert.equal(m.title, 'HIS Heart'); assert.equal(m.artist, 'Kensuke Ushio'); assert.equal(m.album, 'Álbum');
  assert.ok(Math.abs(m.duration - 3) < 0.2); assert.ok(m.cover && m.cover.size > 1000);
});

test('MP3: ID3v2', async () => {
  const p = join(dir, 'b.mp3');
  ff('-f', 'lavfi', '-i', 'sine=d=1', '-metadata', 'title=Wildcat', '-metadata', 'artist=Ratatat', p);
  const m = await readMeta(await file(p, 'b.mp3'));
  assert.equal(m.title, 'Wildcat'); assert.equal(m.artist, 'Ratatat');
});

test('Sin tags: nombre físico limpio', async () => {
  const p = join(dir, 'c.m4a');
  ff('-f', 'lavfi', '-i', 'sine=d=1', '-c:a', 'aac', '-map_metadata', '-1', p);
  const m = await readMeta(await file(p, 'Tino el Pingüino - Caravana [abcDEF123_x] (2).m4a'));
  assert.equal(m.title, 'Caravana'); assert.equal(m.artist, 'Tino el Pingüino');
});

test('parseFileName conserva versiones distintas', () => {
  assert.equal(parseFileName('A - Song (Live).m4a').title, 'Song (Live)');
  assert.equal(parseFileName('A - Song (Remix) [xYz123456].mp3').title, 'Song (Remix)');
});

test('Claves de almacenamiento con prefijo propio (mismo origen github.io)', () => {
  const db = readFileSync('web/db.js', 'utf8'), sw = readFileSync('web/sw.js', 'utf8');
  assert.match(db, /const DB = 'isymusic'/); assert.match(db, /'isymusic-audio'/);
  assert.match(sw, /k\.startsWith\(P\)/);
});

test('Manifest relativo al base path de Pages', () => {
  const m = JSON.parse(readFileSync('web/manifest.webmanifest', 'utf8'));
  assert.equal(m.start_url, './'); assert.equal(m.scope, './'); assert.equal(m.name, 'ISyMusic');
});
