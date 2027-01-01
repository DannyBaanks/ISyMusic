import { readMeta } from './meta.js';

self.onmessage = async ({ data }) => {
  try {
    self.postMessage({ meta: await readMeta(data?.file) });
  } catch (error) {
    self.postMessage({ error: error?.message || String(error) });
  }
};
