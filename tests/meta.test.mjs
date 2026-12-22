// node --test tests/*.test.mjs  — requiere ffmpeg para generar fixtures sintéticos (tono senoidal, sin música real).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, openAsBlob, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readMeta, parseFileName, normalizeGenre, albumGroups, albumOf } from '../web/meta.js';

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
  for (const label of ['Instrumental','Acoustic','Remastered']) {
    assert.equal(parseFileName('01 - A - Song ['+label+'].mp3').title,'Song ['+label+']');
  }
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
  const base = new URL('https://dannybaanks.github.io/ISyMusic/manifest.webmanifest');
  assert.equal(new URL(m.id, base.origin).href, new URL(m.start_url, base).href);
  assert.equal(m.start_url, './'); assert.equal(m.scope, './'); assert.equal(m.name, 'ISyMusic');
});

test('Género: ID3 y M4A con texto, y códigos numéricos de ID3v1', async () => {
  const mp3 = join(dir, 'g.mp3');
  ff('-f', 'lavfi', '-i', 'sine=d=1', '-metadata', 'title=Con género', '-metadata', 'genre=Cumbia', mp3);
  assert.equal((await readMeta(await file(mp3, 'g.mp3'))).genre, 'Cumbia');
  const num = join(dir, 'g17.mp3');
  ff('-f', 'lavfi', '-i', 'sine=d=1', '-metadata', 'title=Numérico', '-metadata', 'genre=(17)', num);
  assert.equal((await readMeta(await file(num, 'g17.mp3'))).genre, 'Rock');
  const m4a = join(dir, 'g.m4a');
  ff('-f', 'lavfi', '-i', 'sine=d=1', '-c:a', 'aac', '-metadata', 'title=M4A', '-metadata', 'genre=Reggaeton', m4a);
  assert.equal((await readMeta(await file(m4a, 'g.m4a'))).genre, 'Reggaeton');
});

test('normalizeGenre: formas de TCON', () => {
  assert.equal(normalizeGenre('(17)'), 'Rock');
  assert.equal(normalizeGenre('17'), 'Rock');
  assert.equal(normalizeGenre('(17)Indie'), 'Indie');
  assert.equal(normalizeGenre('RX'), 'Remix');
  assert.equal(normalizeGenre('Rock\u0000Pop'), 'Rock, Pop');
  assert.equal(normalizeGenre(' Cumbia '), 'Cumbia');
  assert.equal(normalizeGenre('(999)'), '');
  assert.equal(normalizeGenre(''), '');
});

test('MP3 sin etiquetas o con etiquetas genéricas recupera el crédito sin el índice', async () => {
  for (const junk of [false,true]) {
    const p = join(dir, 'numbered-' + junk + '.mp3');
    ff('-f','lavfi','-i','sine=d=1','-map_metadata','-1',
      ...(junk ? ['-metadata','title=Track 04','-metadata','artist=Unknown Artist'] : []), p);
    const m = await readMeta(await file(p,'04 - Airbird & Napolian - In The Zone.mp3'));
    assert.equal(m.title,'In The Zone');
    assert.equal(m.artist,'Airbird & Napolian');
    assert.equal(m.filenameFallback,true);
  }
});
test('M4A con nombre numérico conserva las etiquetas y el artista de álbum', async () => {
  const p = join(dir,'numbered.m4a');
  ff('-f','lavfi','-i','sine=d=1','-metadata','title=Special','-metadata','artist=Example',
    '-metadata','album_artist=Various Artists',p);
  const m = await readMeta(await file(p,'01.m4a'));
  assert.equal(m.title,'Special');
  assert.equal(m.artist,'Example');
  assert.equal(m.albumArtist,'Various Artists');
  assert.ok(!m.filenameFallback);
});

test('Número de pista y de disco en MP3 y M4A', async () => {
  for (const ext of ['mp3','m4a']) {
    const p = join(dir,'pista.'+ext);
    ff('-f','lavfi','-i','anullsrc','-t','1','-metadata','title=T','-metadata','track=7/12','-metadata','disc=2/2',p);
    const m = await readMeta(await file(p,'pista.'+ext));
    assert.deepEqual([m.trackNo,m.discNo],[7,2],ext);
  }
  const p = join(dir,'sin-pista.mp3');
  ff('-f','lavfi','-i','anullsrc','-t','1','-metadata','title=T',p);
  assert.equal((await readMeta(await file(p,'sin-pista.mp3'))).trackNo,0);
});

const song = (title,artist,album,trackNo,extra) => ({id:title,title,artist,album,trackNo,...extra});
const shape = (tracks) => albumGroups(tracks).map((a) => [a.artist,a.tracks.map((t) => t.title).join()]);
test('Un álbum sigue el orden de disco y pista; sin número, el del nombre del archivo', () => {
  assert.deepEqual(shape([song('D','B','X',1,{discNo:2}),song('C','B','X',10),song('B','B','X',2),song('A','B','X',1,{discNo:1})]),[['B','A,B,C,D']]);
  assert.deepEqual(shape([song('Z','B','X',0,{fileName:'2 Z.mp3'}),song('A','B','X',undefined,{fileName:'10 A.mp3'}),song('M','B','X',5)]),[['B','M,Z,A']]);
});
test('Dos álbumes con el mismo título no se mezclan; colaboraciones y recopilatorios siguen juntos', () => {
  const ana = song('a','Ana','Greatest Hits',1), beto = song('b','Beto','Greatest Hits',1);
  assert.deepEqual(shape([ana,beto]),[['Ana','a'],['Beto','b']]);
  assert.deepEqual(shape([{...ana,trackNo:0},{...beto,trackNo:0}]),[['Ana','a'],['Beto','b']]);
  assert.equal(albumOf([ana,beto],beto).tracks[0],beto);
  assert.deepEqual(shape([song('2','Banda feat. Ana','Mixto',2),song('1','Banda','Mixto',1)]),[['Banda','1,2']]);
  assert.deepEqual(shape([song('2','Banda','Mixto',2),song('1','Otro','Mixto',1,{albumArtist:'Banda'})]),[['Banda','1,2']]);
  assert.deepEqual(shape([song('3','C','Verano',3),song('1','A','Verano',1),song('2','B','Verano',2)]),[['Varios artistas','1,2,3']]);
  assert.deepEqual(shape([song('1','A','Éxitos',1),song('2','','Éxitos',2)]),[['A','1,2']]);
  assert.equal(albumOf([ana],song('s','Ana','')),undefined);
});
