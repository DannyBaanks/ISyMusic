import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARTWORK_MAX_EDGE, REMOTE_ARTWORK_MAX_BYTES, STORED_ARTWORK_MAX_BYTES,
  inspectArtworkBlob, readBoundedArtworkResponse, sanitizeRemoteArtwork,
} from '../web/cover-safety.js';

function png(width, height, size = 1200) {
  const bytes = new Uint8Array(size);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  new DataView(bytes.buffer).setUint32(8, 13);
  bytes.set([73, 72, 68, 82], 12);
  new DataView(bytes.buffer).setUint32(16, width); new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
}

test('respuesta de portada se corta al superar el límite durante el stream', async () => {
  let pulls = 0, cancelled = false;
  const body = new ReadableStream({
    pull(controller) { pulls++; controller.enqueue(new Uint8Array(6)); },
    cancel() { cancelled = true; },
  });
  const response = new Response(body, { headers: { 'Content-Type': 'image/jpeg' } });
  assert.equal(await readBoundedArtworkResponse(response, { maxBytes: 8, minBytes: 1 }), null);
  assert.ok(pulls >= 2); assert.equal(cancelled, true);
});

test('respuesta de portada solo acepta MIME exacto y un cuerpo acotado legítimo', async () => {
  const svg = new Response(new Uint8Array(1200), { headers: { 'Content-Type': 'image/svg+xml' } });
  assert.equal(await readBoundedArtworkResponse(svg), null);
  const declaredHuge = new Response(new Uint8Array(1), {
    headers: { 'Content-Type': 'image/png', 'Content-Length': String(REMOTE_ARTWORK_MAX_BYTES + 1) },
  });
  assert.equal(await readBoundedArtworkResponse(declaredHuge), null);
  const jpeg = await readBoundedArtworkResponse(new Response(new Uint8Array(1200), { headers: { 'Content-Type': 'image/jpeg' } }));
  assert.equal(jpeg.type, 'image/jpeg'); assert.equal(jpeg.size, 1200);
});

test('inspección rechaza firmas falsas y dimensiones excesivas antes de decodificar', async () => {
  assert.deepEqual(await inspectArtworkBlob(new Blob([png(600, 600)], { type: 'image/png' })), {
    type: 'image/png', width: 600, height: 600,
  });
  assert.equal(await inspectArtworkBlob(new Blob([png(ARTWORK_MAX_EDGE + 1, 600)], { type: 'image/png' })), null);
  assert.equal(await inspectArtworkBlob(new Blob([png(600, 600)], { type: 'image/jpeg' })), null);
});

test('saneamiento re-encoda una portada válida al tamaño persistible', async () => {
  const previousBitmap = globalThis.createImageBitmap, previousDocument = globalThis.document;
  let closed = false, drawn = false;
  globalThis.createImageBitmap = async () => ({ width: 600, height: 600, close: () => { closed = true; } });
  globalThis.document = { createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({ drawImage: () => { drawn = true; } }),
    toBlob: (done) => done(new Blob([png(600, 600)], { type: 'image/png' })),
  }) };
  try {
    const output = await sanitizeRemoteArtwork(new Blob([png(600, 600)], { type: 'image/png' }));
    assert.ok(output.size <= STORED_ARTWORK_MAX_BYTES); assert.equal(output.type, 'image/png');
    assert.equal(drawn, true); assert.equal(closed, true);
  } finally {
    if (previousBitmap === undefined) delete globalThis.createImageBitmap; else globalThis.createImageBitmap = previousBitmap;
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
  }
});
