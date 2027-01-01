import { Sha256 } from './sha256.js';

let hash = null;
self.onmessage = ({ data }) => {
  try {
    if (data?.type === 'start') {
      hash = new Sha256();
      self.postMessage({ type: 'ready' });
    } else if (data?.type === 'chunk' && hash && data.chunk instanceof ArrayBuffer) {
      hash.update(new Uint8Array(data.chunk));
      self.postMessage({ type: 'accepted' });
    } else if (data?.type === 'digest' && hash) {
      const hex = hash.hex();
      hash = null;
      self.postMessage({ type: 'digest', hex });
    } else {
      throw new Error('Secuencia SHA-256 inválida');
    }
  } catch (error) {
    hash = null;
    self.postMessage({ type: 'error', message: error?.message || String(error) });
  }
};
