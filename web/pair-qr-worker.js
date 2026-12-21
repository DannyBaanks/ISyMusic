// Camera pixels stay in this worker. Decode one frame at a time off the audio UI thread.
importScripts('./vendor/jsQR.js');
self.onmessage = ({ data }) => {
  const code = self.jsQR(data.data, data.width, data.height, { inversionAttempts: 'dontInvert' });
  self.postMessage(code?.data || '');
};
