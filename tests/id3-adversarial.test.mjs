import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeID3, readSyncsafe } from '../web/tag-write.js';
import { readMeta } from '../web/meta.js';

function makeFile(bytes, name = 'test.mp3') {
  const b = new Blob([bytes], { type: 'audio/mpeg' });
  b.name = name;
  return b;
}

function wSync(v) {
  return [(v >>> 21) & 127, (v >>> 14) & 127, (v >>> 7) & 127, v & 127];
}

test('B01/B02: readSyncsafe valida 28-bit sin signo y rechaza bits altos y truncamientos', () => {
  assert.equal(readSyncsafe(new Uint8Array([0, 0, 0, 0]), 0), 0);
  assert.equal(readSyncsafe(new Uint8Array([0x7f, 0x7f, 0x7f, 0x7f]), 0), 0x0fffffff);
  // Referencia independiente: base-128 big-endian
  const sample = new Uint8Array([0x01, 0x02, 0x03, 0x04]);
  const expected = 1 * 128 ** 3 + 2 * 128 ** 2 + 3 * 128 + 4;
  assert.equal(readSyncsafe(sample, 0), expected);
  // Bit 7 encendido en cualquier byte => -1 (fail-closed)
  assert.equal(readSyncsafe(new Uint8Array([0x80, 0, 0, 0]), 0), -1);
  assert.equal(readSyncsafe(new Uint8Array([0, 0x80, 0, 0]), 0), -1);
  assert.equal(readSyncsafe(new Uint8Array([0, 0, 0x80, 0]), 0), -1);
  assert.equal(readSyncsafe(new Uint8Array([0, 0, 0, 0x80]), 0), -1);
  // Truncado / offset negativo
  assert.equal(readSyncsafe(new Uint8Array([0, 0, 0]), 0), -1);
  assert.equal(readSyncsafe(new Uint8Array([0, 0, 0, 0]), -1), -1);
});

test('B04: corpus adversarial ID3 en writeID3 y readMeta falla cerrado sin corromper', async () => {
  const cases = [
    // Cabecera incompleta (< 10 bytes)
    { name: 'header_truncated', bytes: new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0]), expectSkip: /truncada/ },
    // Bits altos inválidos en tamaño de cabecera
    { name: 'header_high_bit', bytes: new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0x01, 0x80, 0, 0, 0, 0]), expectSkip: /syncsafe/ },
    // Tamaño declarado superior al archivo (máximo 28-bit)
    { name: 'header_exceeds_file', bytes: new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0x7f, 0x7f, 0x7f, 0x7f, 0xff, 0xfb]), expectSkip: /truncada/ },
    // Versión no soportada (ID3v2.2)
    { name: 'unsupported_v22', bytes: new Uint8Array([0x49, 0x44, 0x33, 2, 0, 0, 0, 0, 0, 0]), expectSkip: /no soportado/ },
    // Versión no soportada (ID3v2.5)
    { name: 'unsupported_v25', bytes: new Uint8Array([0x49, 0x44, 0x33, 5, 0, 0, 0, 0, 0, 0]), expectSkip: /no soportado/ },
    // ID3v2.4 con trama cuyo tamaño tiene bit 7 encendido (u32 no syncsafe)
    {
      name: 'v24_frame_high_bit',
      bytes: new Uint8Array([
        0x49, 0x44, 0x33, 4, 0, 0, ...wSync(20),
        0x54, 0x49, 0x54, 0x32, 0x00, 0x00, 0x00, 0x80, 0x00, 0x00,
        0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      ]),
      expectSkip: /syncsafe/,
    },
    // Trama truncada (declara 50 bytes en body de 12)
    {
      name: 'frame_truncated',
      bytes: new Uint8Array([
        0x49, 0x44, 0x33, 3, 0, 0, ...wSync(12),
        0x54, 0x49, 0x54, 0x32, 0x00, 0x00, 0x00, 50, 0x00, 0x00,
        0x03, 0x41,
      ]),
      expectSkip: /corrupta/,
    },
  ];

  for (const c of cases) {
    const f = makeFile(c.bytes, `${c.name}.mp3`);
    const w = await writeID3(f, { title: 'Nuevo' });
    assert.ok(w.skip, `${c.name}: debe devolver skip`);
    assert.match(w.skip, c.expectSkip, `${c.name}: motivo inesperado (${w.skip})`);
    // readMeta tampoco debe lanzar
    const m = await readMeta(f);
    assert.equal(typeof m.title, 'string');
  }

  // Tamaño 0 válido + padding: debe poder escribir y preservar el audio posterior byte a byte
  const audioPayload = new Uint8Array([0xff, 0xfb, 0x90, 0x64, 1, 2, 3, 4, 5, 6, 7, 8]);
  const zeroTag = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, ...audioPayload]);
  const res = await writeID3(makeFile(zeroTag, 'zero.mp3'), { title: 'Hola', artist: 'Mundo' });
  assert.ok(res.blob, 'etiqueta tamaño 0 válida debe poder actualizarse');
  const outBytes = new Uint8Array(await res.blob.arrayBuffer());
  const newSize = readSyncsafe(outBytes, 6);
  assert.ok(newSize > 0);
  assert.deepEqual(outBytes.subarray(10 + newSize), audioPayload, 'audio debe quedar byte-idéntico');
});

test('B04: fuzzing reproducible (200 entradas ID3 mutadas) termina acotado y sin excepciones', async () => {
  let seed = 0x15a4e35;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed; };
  for (let i = 0; i < 200; i++) {
    const len = (rnd() % 180) + 1;
    const buf = new Uint8Array(len);
    for (let j = 0; j < len; j++) buf[j] = rnd() & 255;
    if (len >= 3) { buf[0] = 0x49; buf[1] = 0x44; buf[2] = 0x33; } // 'ID3'
    if (len >= 4) buf[3] = [2, 3, 4, 5][rnd() % 4];
    if (len >= 6) buf[5] = [0, 0, 0, 0x10, 0x40, 0x80][rnd() % 6];
    const f = makeFile(buf, `fuzz_${i}.mp3`);
    const w = await writeID3(f, { title: 'Fuzz' });
    assert.ok(w.skip || w.blob instanceof Blob);
    const m = await readMeta(f);
    assert.equal(typeof m.title, 'string');
  }
});
