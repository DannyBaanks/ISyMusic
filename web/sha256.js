// SHA-256 incremental para archivos locales. Cada lectura se mantiene acotada y el
// cálculo real vive en hash-worker.js para no bloquear el hilo de la interfaz.

export const MEDIA_LIMITS = Object.freeze({
  maxBytes: 2 * 1024 * 1024 * 1024,
  hashChunkBytes: 1024 * 1024,
});

const K = new Uint32Array([
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2,
]);
const INITIAL = new Uint32Array([
  0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19,
]);
const rotr = (x, n) => (x >>> n) | (x << (32 - n));

export class Sha256 {
  constructor() {
    this.state = new Uint32Array(INITIAL);
    this.words = new Uint32Array(64);
    this.buffer = new Uint8Array(64);
    this.bufferLength = 0;
    this.bytesHashed = 0;
    this.result = null;
  }

  update(input) {
    if (this.result) throw new Error('SHA-256 ya finalizado');
    const data = input instanceof Uint8Array ? input : new Uint8Array(input);
    this.bytesHashed += data.byteLength;
    if (!Number.isSafeInteger(this.bytesHashed)) throw new Error('Entrada SHA-256 demasiado grande');
    let pos = 0;
    if (this.bufferLength) {
      const take = Math.min(64 - this.bufferLength, data.byteLength);
      this.buffer.set(data.subarray(0, take), this.bufferLength);
      this.bufferLength += take; pos += take;
      if (this.bufferLength === 64) { this.process(this.buffer); this.bufferLength = 0; }
    }
    while (pos + 64 <= data.byteLength) {
      this.process(data.subarray(pos, pos + 64));
      pos += 64;
    }
    if (pos < data.byteLength) {
      this.buffer.set(data.subarray(pos), 0);
      this.bufferLength = data.byteLength - pos;
    }
    return this;
  }

  process(chunk) {
    const w = this.words;
    for (let i = 0; i < 16; i++) {
      const o = i * 4;
      w[i] = ((chunk[o] << 24) | (chunk[o + 1] << 16) | (chunk[o + 2] << 8) | chunk[o + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15], y = w[i - 2];
      const s0 = rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3);
      const s1 = rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a,b,c,d,e,f,g,h] = this.state;
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + s1 + ch + K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    this.state[0] = (this.state[0] + a) >>> 0;
    this.state[1] = (this.state[1] + b) >>> 0;
    this.state[2] = (this.state[2] + c) >>> 0;
    this.state[3] = (this.state[3] + d) >>> 0;
    this.state[4] = (this.state[4] + e) >>> 0;
    this.state[5] = (this.state[5] + f) >>> 0;
    this.state[6] = (this.state[6] + g) >>> 0;
    this.state[7] = (this.state[7] + h) >>> 0;
  }

  digest() {
    if (this.result) return this.result.slice();
    let n = this.bufferLength;
    this.buffer[n++] = 0x80;
    if (n > 56) {
      this.buffer.fill(0, n);
      this.process(this.buffer);
      n = 0;
    }
    this.buffer.fill(0, n, 56);
    const high = Math.floor(this.bytesHashed / 0x20000000) >>> 0;
    const low = (this.bytesHashed * 8) >>> 0;
    for (let i = 0; i < 4; i++) {
      this.buffer[56 + i] = high >>> (24 - i * 8);
      this.buffer[60 + i] = low >>> (24 - i * 8);
    }
    this.process(this.buffer);
    const out = new Uint8Array(32);
    for (let i = 0; i < 8; i++) {
      const word = this.state[i], o = i * 4;
      out[o] = word >>> 24; out[o + 1] = word >>> 16; out[o + 2] = word >>> 8; out[o + 3] = word;
    }
    this.result = out;
    return out.slice();
  }

  hex() {
    return [...this.digest()].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
}

export function assertMediaFile(file) {
  if (!file || !Number.isSafeInteger(file.size) || file.size < 0 || typeof file.slice !== 'function') {
    throw new Error('Archivo de audio inválido');
  }
  if (file.size > MEDIA_LIMITS.maxBytes) throw new Error('Archivo demasiado grande (máximo 2 GB)');
}

function request(worker, message, transfer = []) {
  return new Promise((resolve, reject) => {
    const cleanup = () => { worker.onmessage = null; worker.onerror = null; };
    worker.onmessage = ({ data }) => {
      cleanup();
      if (data?.type === 'error') reject(new Error(data.message || 'Error al calcular SHA-256'));
      else resolve(data);
    };
    worker.onerror = (event) => {
      event?.preventDefault?.(); cleanup(); reject(new Error(event?.message || 'No se pudo iniciar el cálculo SHA-256'));
    };
    worker.postMessage(message, transfer);
  });
}

export async function sha256File(file, { WorkerClass = globalThis.Worker } = {}) {
  assertMediaFile(file); // La cota se aplica antes de crear el worker o leer un solo byte.
  if (typeof WorkerClass !== 'function') throw new Error('Este navegador no permite importar audio de forma segura');
  const worker = new WorkerClass(new URL('./hash-worker.js', import.meta.url), { type: 'module' });
  try {
    if ((await request(worker, { type: 'start' }))?.type !== 'ready') throw new Error('No se pudo iniciar el cálculo SHA-256');
    for (let offset = 0; offset < file.size; offset += MEDIA_LIMITS.hashChunkBytes) {
      const end = Math.min(file.size, offset + MEDIA_LIMITS.hashChunkBytes);
      const chunk = await file.slice(offset, end).arrayBuffer();
      if (chunk.byteLength !== end - offset) throw new Error('No se pudo leer el archivo completo');
      if ((await request(worker, { type: 'chunk', chunk }, [chunk]))?.type !== 'accepted') {
        throw new Error('No se pudo calcular SHA-256');
      }
    }
    const answer = await request(worker, { type: 'digest' });
    if (answer?.type !== 'digest' || !/^[a-f0-9]{64}$/.test(answer.hex)) throw new Error('SHA-256 inválido');
    return answer.hex;
  } finally {
    worker.terminate();
  }
}
