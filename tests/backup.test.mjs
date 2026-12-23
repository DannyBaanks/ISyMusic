import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateCatalogBackup, isValidBackupId } from '../web/backup.js';

test('backup válido v1 (exportCatalog) pasa y preserva pistas, playlists e historial', () => {
  const sample = JSON.stringify({
    app: 'isymusic',
    version: 1,
    exportedAt: '2026-12-01T12:00:00.000Z',
    tracks: [
      { id: 'a'.repeat(64), title: 'Canción', artist: 'Artista', fav: true, plays: 12 },
      { id: 'youtube_music:abc_123', title: 'Externa', fav: false, plays: 0 },
    ],
    playlists: [
      { id: 'pl_m1a2b3', name: 'Favoritas <3', trackIds: ['a'.repeat(64), 'a'.repeat(64)], createdAt: 1700000000000 },
    ],
    history: ['a'.repeat(64)],
  });
  const out = validateCatalogBackup(sample);
  assert.equal(out.version, 1);
  assert.equal(out.tracks.length, 2);
  assert.equal(out.tracks[0].fav, true);
  assert.equal(out.tracks[0].plays, 12);
  assert.equal(out.playlists.length, 1);
  assert.deepEqual(out.playlists[0].trackIds, ['a'.repeat(64)]); // deduplicado
  assert.equal(out.playlists[0].name, 'Favoritas <3');
});

test('A01: vector XSS en playlist.id es rechazado fail-closed', () => {
  const payload = JSON.stringify({
    app: 'isymusic',
    version: 1,
    tracks: [],
    playlists: [{ id: '"><img src=x onerror=window.__xss=1>', name: 'Normal', trackIds: [] }],
    history: [],
  });
  assert.throws(() => validateCatalogBackup(payload), /Identificador de playlist inválido/);
});

test('A02: rechaza duplicados, claves peligrosas, profundidad excesiva y tipos inválidos', () => {
  // Duplicado de playlist
  assert.throws(() => validateCatalogBackup(JSON.stringify({
    app: 'isymusic', version: 1,
    playlists: [
      { id: 'pl_1', name: 'A', trackIds: [] },
      { id: 'pl_1', name: 'B', trackIds: [] },
    ],
  })), /duplicado/);

  // Duplicado de track
  assert.throws(() => validateCatalogBackup(JSON.stringify({
    app: 'isymusic', version: 1,
    tracks: [{ id: 't1', fav: true, plays: 1 }, { id: 't1', fav: false, plays: 2 }],
  })), /duplicado/);

  // Clave peligrosa __proto__
  assert.throws(() => validateCatalogBackup('{"app":"isymusic","__proto__":{"polluted":true}}'), /Clave peligrosa/);

  // Profundidad excesiva
  let deep = { a: 1 };
  for (let i = 0; i < 12; i++) deep = { nested: deep };
  assert.throws(() => validateCatalogBackup(JSON.stringify({ app: 'isymusic', extra: deep })), /profundo/);

  // Versión incompatible
  assert.throws(() => validateCatalogBackup(JSON.stringify({ app: 'isymusic', version: 99 })), /no compatible/);

  // trackIds no es array
  assert.throws(() => validateCatalogBackup(JSON.stringify({
    app: 'isymusic', playlists: [{ id: 'pl_1', name: 'X', trackIds: 'no-array' }],
  })), /Lista de pistas/);

  // plays negativo
  assert.throws(() => validateCatalogBackup(JSON.stringify({
    app: 'isymusic', tracks: [{ id: 't1', plays: -5 }],
  })), /plays inválido/);
});

test('A04: rechaza respaldos con secretos o credenciales embebidas', () => {
  assert.throws(() => validateCatalogBackup(JSON.stringify({
    app: 'isymusic', apiKey: 'nvapi-1234567890abcdef',
  })), /campo sensible/);

  assert.throws(() => validateCatalogBackup(JSON.stringify({
    app: 'isymusic', playlists: [{ id: 'pl_1', name: 'nvapi-1234567890abcdef', trackIds: [] }],
  })), /credencial/);
});

test('A03: app.js escapa p.id y t.id en todos los atributos data-*', () => {
  const src = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.ok(!src.includes('data-key="${p.id}"'), 'p.id sin escapar en data-key');
  assert.ok(!src.includes('data-key="${key}"'), 'key sin escapar en data-key');
  assert.ok(!src.includes('data-p="${p.id}"'), 'p.id sin escapar en data-p');
  assert.ok(!src.includes('data-play="${t.id}"'), 't.id sin escapar en data-play');
  assert.ok(!src.includes('data-ddel="${t.id}"'), 't.id sin escapar en data-ddel');
  assert.ok(!src.includes('data-dmenu="${t.id}"'), 't.id sin escapar en data-dmenu');
  assert.equal(isValidBackupId('pl_12345'), true);
  assert.equal(isValidBackupId('"><script>'), false);
});

test('el color del reproductor elegido a mano viaja en el respaldo; uno roto se ignora sin invalidarlo', () => {
  const good = { colors: [{ hex: '#C9A227', weight: 0.6 }, { hex: '#2F5D3A', weight: 0.3 }], roles: ['#C9A227', '#2F5D3A', '#101510'], selected: '#2F5D3A', manual: true, artworkHash: 'ab12', version: 1 };
  const wrap = (palette) => JSON.stringify({ app: 'isymusic', version: 1, tracks: [{ id: 't1', fav: false, plays: 0, palette }] });
  assert.deepEqual(validateCatalogBackup(wrap(good)).tracks[0].palette, good);
  for (const bad of [null, 'x', { ...good, manual: false }, { ...good, selected: 'red;}' }, { ...good, roles: ['#000000'] }, { ...good, colors: [{ hex: '"><img>', weight: 1 }] }, { ...good, colors: [{ hex: '#000000', weight: 9 }] }]) {
    const t = validateCatalogBackup(wrap(bad)).tracks[0];
    assert.equal(t.id, 't1'); assert.equal('palette' in t, false);
  }
});
