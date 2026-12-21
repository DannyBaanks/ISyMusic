import test from 'node:test';
import assert from 'node:assert/strict';
import { readMeta, genreIndex, normalizeGenre } from '../web/meta.js';
import { buildDiscoveryConstellation } from '../web/visual-identity.js';
import { layoutConstellation3D } from '../web/constellation3d.js';

test('un MP3 con varios géneros conserva todos los valores TCON y los códigos ID3', async () => {
  const body = Buffer.from('\x03House\0Techno');
  const bytes = [Buffer.from('ID3\x04\0\0\0\0\0'), Buffer.from([10 + body.length]),
    Buffer.from('TCON\0\0\0'), Buffer.from([body.length, 0, 0]), body];
  assert.equal((await readMeta(new File(bytes, 'test.mp3'))).genre, 'House, Techno');
  assert.equal(normalizeGenre('(17)(13)'), 'Rock, Pop');
  const tail = new Uint8Array(128);
  tail.set(Buffer.from('TAG')); tail[127] = 17;
  assert.equal((await readMeta(new File([tail], 'old.mp3'))).genre, 'Rock');
  assert.equal((await readMeta(new File([...bytes, tail], 'new.mp3'))).genre, 'House, Techno');
});

test('la cobertura cuenta canciones una vez y conserva nombres compuestos', () => {
  const tracks = [{ genre: 'Electrónica; House | HOUSE' }, { genre: 'electronica, Pop/Funk' }, { genre: '  ' }];
  const { groups, missing } = genreIndex(tracks);
  assert.deepEqual([...groups.values()].map((g) => [g.name, g.tracks.length]), [['Electrónica', 2], ['House', 1], ['Pop/Funk', 1]]);
  assert.deepEqual(missing, [tracks[2]]);
});

test('los límites del dibujo no esconden el total ni dejan géneros sin artistas', () => {
  const tracks = Array.from({ length: 20 }, (_, i) => ({ id: String(i), artist: 'A' + i, genre: 'G' + i, plays: i }));
  const current = tracks[7];
  const graph = buildDiscoveryConstellation({ tracks, current });
  assert.equal(graph.stats.libraryGenres, 20);
  assert.equal(graph.stats.libraryArtists, 20);
  assert.equal(graph.stats.visibleGenres, 6);
  assert.equal(graph.stats.visibleArtists, 14);
  for (const g of graph.nodes.filter((n) => n.kind === 'genre')) {
    assert.ok(graph.edges.some((e) => e.from === g.id && e.relation === 'genre_membership'));
  }
  const links = layoutConstellation3D(graph).edges.filter((e) => e.from === 'core');
  assert.deepEqual(links.map((e) => e.to).sort(), ['artist:A7', 'genre:G7']);
});

test('el filtro no mezcla géneros de un mismo artista ni variantes del nombre', () => {
  const tracks = [{ genre: 'Jazz, House', artist: 'Ana' }, { genre: 'HOUSE', artist: 'Beto' }];
  const graph = buildDiscoveryConstellation({ tracks, filterGenre: 'House' });
  assert.deepEqual(graph.edges.map((e) => e.from), ['genre:House', 'genre:House']);
});
