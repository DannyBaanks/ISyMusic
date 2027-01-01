// Límites comunes para portadas que llegan de servicios remotos. La respuesta se limita antes de
// formar un Blob y la imagen se inspecciona antes de entregarla al decodificador del navegador.
export const REMOTE_ARTWORK_MAX_BYTES = 4 * 1024 * 1024;
export const STORED_ARTWORK_MAX_BYTES = 2 * 1024 * 1024;
export const ARTWORK_MAX_EDGE = 2048;
export const ARTWORK_MAX_PIXELS = 4 * 1024 * 1024;
export const STORED_ARTWORK_MAX_EDGE = 600;

const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const mime = (value) => String(value || '').split(';', 1)[0].trim().toLowerCase();
const abortError = () => new DOMException('Aborted', 'AbortError');
const checkAbort = (signal) => { if (signal?.aborted) throw abortError(); };

async function discard(response, reason = 'artwork rejected') {
  try { await response?.body?.cancel?.(reason); } catch {}
}

/** Lee una respuesta de imagen sin permitir que el navegador la almacene completa sin límite. */
export async function readBoundedArtworkResponse(response, {
  signal, maxBytes = REMOTE_ARTWORK_MAX_BYTES, minBytes = 1000,
} = {}) {
  if (!response?.ok) { await discard(response); return null; }
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) { await discard(response); return null; }
  const type = mime(response.headers?.get?.('Content-Type'));
  if (!TYPES.has(type)) { await discard(response); return null; }
  const lengthValue = String(response.headers?.get?.('Content-Length') || '').trim();
  if (/^\d+$/.test(lengthValue)) {
    const declared = Number(lengthValue);
    if (!Number.isSafeInteger(declared) || declared > maxBytes) { await discard(response); return null; }
  }
  const body = response.body;
  if (!body || typeof body.getReader !== 'function') { await discard(response); return null; }
  const reader = body.getReader(), chunks = [];
  let total = 0;
  try {
    while (true) {
      checkAbort(signal);
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) { await reader.cancel('invalid artwork chunk'); return null; }
      total += value.byteLength;
      if (total > maxBytes) { await reader.cancel('artwork byte limit'); return null; }
      chunks.push(value);
    }
  } catch (e) {
    try { await reader.cancel(); } catch {}
    if (e?.name === 'AbortError' || signal?.aborted) throw abortError();
    return null;
  } finally {
    reader.releaseLock();
  }
  checkAbort(signal);
  if (total < minBytes) return null;
  return new Blob(chunks, { type });
}

const u16be = (b, p) => b[p] * 256 + b[p + 1];
const u16le = (b, p) => b[p] + b[p + 1] * 256;
const u24le = (b, p) => b[p] + b[p + 1] * 256 + b[p + 2] * 65536;
const u32be = (b, p) => b[p] * 0x1000000 + b[p + 1] * 0x10000 + b[p + 2] * 0x100 + b[p + 3];
const u32le = (b, p) => b[p] + b[p + 1] * 0x100 + b[p + 2] * 0x10000 + b[p + 3] * 0x1000000;
const ascii = (b, p, text) => [...text].every((c, i) => b[p + i] === c.charCodeAt(0));

function pngDimensions(b) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (b.length < 33 || !sig.every((v, i) => b[i] === v)
      || u32be(b, 8) !== 13 || !ascii(b, 12, 'IHDR')) return null;
  return { width: u32be(b, 16), height: u32be(b, 20) };
}

function jpegDimensions(b) {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  const sof = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  let p = 2, found = null;
  while (p + 3 < b.length) {
    if (b[p] !== 0xff) return null;
    while (p < b.length && b[p] === 0xff) p++;
    const marker = b[p++];
    if (marker === 0xd9 || marker == null) return null;
    if (marker === 0xda) return found;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (p + 1 >= b.length) return null;
    const length = u16be(b, p);
    if (length < 2 || p + length > b.length) return null;
    if (sof.has(marker)) {
      if (length < 7 || found) return null;
      found = { width: u16be(b, p + 5), height: u16be(b, p + 3) };
    }
    p += length;
  }
  return null;
}

function webpDimensions(b) {
  if (b.length < 30 || !ascii(b, 0, 'RIFF') || !ascii(b, 8, 'WEBP') || u32le(b, 4) + 8 !== b.length) return null;
  const chunkSize = u32le(b, 16);
  if (chunkSize > b.length - 20) return null;
  if (ascii(b, 12, 'VP8X')) {
    if (chunkSize !== 10 || (b[20] & 0x02)) return null; // una portada canónica no necesita animación
    return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
  }
  if (ascii(b, 12, 'VP8 ') && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
    if (chunkSize < 10) return null;
    return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
  }
  if (ascii(b, 12, 'VP8L') && b[20] === 0x2f) {
    if (chunkSize < 5) return null;
    const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  return null;
}

const dimensions = (type, bytes) => type === 'image/png' ? pngDimensions(bytes)
  : type === 'image/jpeg' ? jpegDimensions(bytes) : webpDimensions(bytes);
const safeDimensions = (d, maxEdge, maxPixels) => d && Number.isInteger(d.width) && Number.isInteger(d.height)
  && d.width > 0 && d.height > 0 && d.width <= maxEdge && d.height <= maxEdge
  && d.width <= Math.floor(maxPixels / d.height);

/** Comprueba firma, tipo, bytes y píxeles sin invocar ningún decodificador de imágenes. */
export async function inspectArtworkBlob(blob, {
  maxBytes = REMOTE_ARTWORK_MAX_BYTES, maxEdge = ARTWORK_MAX_EDGE, maxPixels = ARTWORK_MAX_PIXELS,
} = {}) {
  const type = mime(blob?.type);
  if (!blob || typeof blob.arrayBuffer !== 'function' || !TYPES.has(type)
      || !Number.isSafeInteger(blob.size) || blob.size < 1 || blob.size > maxBytes) return null;
  let bytes;
  try { bytes = new Uint8Array(await blob.arrayBuffer()); } catch { return null; }
  const d = dimensions(type, bytes);
  return safeDimensions(d, maxEdge, maxPixels) ? { type, width: d.width, height: d.height } : null;
}

async function decode(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      const image = await createImageBitmap(blob);
      return { image, width: image.width, height: image.height, close: () => image.close?.() };
    } catch {}
  }
  if (typeof document === 'undefined' || typeof Image !== 'function' || !URL?.createObjectURL) return null;
  const url = URL.createObjectURL(blob), image = new Image();
  try {
    image.src = url;
    if (image.decode) await image.decode();
    else await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; });
    return { image, width: image.naturalWidth, height: image.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    return null;
  }
}

function canvasFor(width, height) {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(width, height);
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  return canvas;
}

async function encode(canvas, type) {
  if (typeof canvas.convertToBlob === 'function') return canvas.convertToBlob({ type, quality: 0.88 });
  if (typeof canvas.toBlob !== 'function') return null;
  return new Promise((resolve) => canvas.toBlob(resolve, type, 0.88));
}

/** Devuelve únicamente una portada redimensionada y re-encodificada, apta para persistir y analizar. */
export async function sanitizeRemoteArtwork(blob, signal) {
  try {
    checkAbort(signal);
    const encoded = await inspectArtworkBlob(blob);
    if (!encoded) return null;
    checkAbort(signal);
    const decoded = await decode(blob);
    if (!decoded) return null;
    try {
      const decodedShape = { width: decoded.width, height: decoded.height };
      const sameShape = (decoded.width === encoded.width && decoded.height === encoded.height)
        || (decoded.width === encoded.height && decoded.height === encoded.width);
      if (!sameShape || !safeDimensions(decodedShape, ARTWORK_MAX_EDGE, ARTWORK_MAX_PIXELS)) return null;
      const scale = Math.min(1, STORED_ARTWORK_MAX_EDGE / decoded.width, STORED_ARTWORK_MAX_EDGE / decoded.height);
      const width = Math.max(1, Math.round(decoded.width * scale));
      const height = Math.max(1, Math.round(decoded.height * scale));
      const canvas = canvasFor(width, height), ctx = canvas?.getContext?.('2d');
      if (!ctx) return null;
      ctx.drawImage(decoded.image, 0, 0, width, height);
      checkAbort(signal);
      const output = await encode(canvas, encoded.type);
      checkAbort(signal);
      const checked = await inspectArtworkBlob(output, {
        maxBytes: STORED_ARTWORK_MAX_BYTES,
        maxEdge: STORED_ARTWORK_MAX_EDGE,
        maxPixels: STORED_ARTWORK_MAX_EDGE * STORED_ARTWORK_MAX_EDGE,
      });
      return checked && checked.width === width && checked.height === height ? output : null;
    } finally {
      decoded.close();
    }
  } catch (e) {
    if (e?.name === 'AbortError' || signal?.aborted) throw abortError();
    return null;
  }
}
