// The dialog owns the stream, including permission requests that resolve after cancel.
export function scanPair(parsePair) {
  if (!navigator.mediaDevices?.getUserMedia || !window.Worker) {
    throw new Error('Cámara no disponible. Pega la línea de Vincular.txt.');
  }
  return new Promise((resolve, reject) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'pair-camera';
    dialog.setAttribute('aria-labelledby', 'pair-title');
    dialog.innerHTML = `
      <h2 id="pair-title">Escanear QR</h2>
      <video playsinline muted autoplay aria-hidden="true"></video>
      <p role="status">Centra el QR de tu PC en el recuadro.</p>
      <div class="btnrow">
        <button class="btn ghost" type="button">Cancelar</button>
        <button class="btn" type="button" hidden>Vincular mi PC</button>
      </div>`;
    const video = dialog.querySelector('video');
    const message = dialog.querySelector('p');
    const [cancel, accept] = dialog.querySelectorAll('button');
    let stream, worker, timer, timeout, done = false;
    function stopCamera() {
      clearTimeout(timer);
      clearTimeout(timeout);
      worker?.terminate();
      worker = null;
      stream?.getTracks().forEach(track => track.stop());
      stream = null;
      video.srcObject = null;
    }
    function finish(value, error) {
      if (done) return;
      done = true;
      stopCamera();
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', close);
      dialog.remove();
      if (error) reject(new Error(error));
      else resolve(value);
    }
    const close = () => finish(null);
    const visibility = () => { if (document.hidden) close(); };
    const fail = () => finish(null, 'No se pudo escanear. Pega la línea de Vincular.txt.');
    cancel.onclick = close;
    dialog.oncancel = close;
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', close);
    document.body.append(dialog);
    async function start() {
      dialog.showModal();
      const camera = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
      });
      if (done) { camera.getTracks().forEach(track => track.stop()); return; }
      stream = camera;
      video.muted = true;
      video.srcObject = stream;
      timeout = setTimeout(() => finish(null, 'Se cerró la cámara. Vuelve a intentar o pega la línea.'), 60000);
      await video.play();
      if (done) return;
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      worker = new Worker(new URL('./pair-qr-worker.js', import.meta.url));
      worker.onerror = fail;
      function frame() {
        if (!worker) return;
        const w = video.videoWidth, h = video.videoHeight, side = Math.min(w, h);
        if (video.readyState < 2 || !side) { timer = setTimeout(frame, 180); return; }
        try {
          const size = Math.min(side, 640);
          if (canvas.width !== size || canvas.height !== size) canvas.width = canvas.height = size;
          ctx.drawImage(video, (w-side)/2, (h-side)/2, side, side, 0, 0, size, size);
          const image = ctx.getImageData(0, 0, size, size);
          worker.postMessage(image, [image.data.buffer]);
        } catch { fail(); }
      }
      worker.onmessage = ({ data }) => {
        if (!worker) return;
        const pair = parsePair(data);
        if (!pair) {
          if (data) message.textContent = 'Ese QR no es de ISyMCP. Prueba con el de tu PC.';
          timer = setTimeout(frame, 180);
          return;
        }
        stopCamera();
        video.remove();
        dialog.querySelector('h2').textContent = 'Verifica tu servidor';
        message.textContent = 'Comparte tu biblioteca solo si reconoces este equipo.\n' + new URL(pair.url).hostname;
        accept.hidden = false;
        accept.onclick = () => finish(pair);
      };
      frame();
    }
    start().catch(err => err.name === 'NotAllowedError'
      ? finish(null, 'Sin permiso de cámara. Pega la línea de Vincular.txt.') : fail());
  });
}
