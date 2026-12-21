// Local ISyChat preview. The sandbox receives only this fixture, never the user's library.
import { discoveryReader } from './discovery.js';

const sample = { title: 'In The Zone', album: 'Mr. Foolish', artist: 'Airbird & Napolian' };

export function openChatDemo() {
  const existing = document.getElementById('isychat');
  if (existing) return existing.showModal();
  const dialog = document.createElement('dialog');
  dialog.id = 'isychat';
  dialog.setAttribute('aria-labelledby', 'isychat-title');
  dialog.innerHTML = `<header><strong id="isychat-title">ISyChat</strong><span>Demo local</span>
    <button type="button" class="ic" aria-label="Cerrar ISyChat">
      <svg viewBox="0 0 24 24"><path d="M6 6l12 12M6 18L18 6"/></svg>
    </button></header>
    <div class="chat-scroll">
      <p>Prueba la tarjeta con una canción de ejemplo. Tu biblioteca es privada y GPT está desconectado.</p>
      <button type="button" class="chat-prompt">¿De qué álbum es In The Zone? <span aria-hidden="true">↑</span></button>
      <p role="status"></p>
    </div>`;
  document.body.append(dialog);
  const prompt = dialog.querySelector('.chat-prompt');
  const status = dialog.querySelector('[role=status]');
  dialog.querySelector('.ic').onclick = () => dialog.close();
  dialog.showModal();
  prompt.onclick = async () => {
    prompt.disabled = true;
    status.textContent = 'Abriendo el álbum…';
    const frame = document.createElement('iframe');
    frame.height = 280;
    frame.title = 'Álbum de ejemplo';
    frame.setAttribute('sandbox', 'allow-scripts');
    const controller = new AbortController();
    const fail = () => {
      controller.abort();
      frame.remove();
      prompt.disabled = false;
      status.textContent = 'La tarjeta no se pudo abrir. Toca la pregunta para reintentar.';
    };
    const timer = setTimeout(fail, 10000);
    try {
      const reader = discoveryReader({ tracks: [sample], consent: { library: true } });
      const { items: [song] } = await reader.call('library_query', { group_by: 'track', query: sample.title });
      const res = await fetch('./vendor/isymcp-album.html', { signal: controller.signal });
      if (!res.ok) throw Error('album');
      const html = await res.text();
      if (controller.signal.aborted) return;
      const album = { albumId: 'fixture', artist: song.artist, album: song.album,
        tracks: [{ ...song, trackId: 'fixture', duration: 173 }] };
      // Only the MCP Apps initialization and resize messages are handled here.
      // Do not forward tools, external links or messages from other frames.
      const send = payload => frame.contentWindow.postMessage({ jsonrpc: '2.0', ...payload }, '*');
      window.addEventListener('message', ({ source, data }) => {
        if (source !== frame.contentWindow || data?.jsonrpc !== '2.0') return;
        if (data.method === 'ui/initialize') {
          send({ id: data.id, result: { protocolVersion: '2026-01-26',
            hostInfo: { name: 'ISyChat', version: '0.1' }, hostCapabilities: {},
            hostContext: { theme: 'dark', displayMode: 'inline' } } });
        } else if (data.method === 'ui/notifications/initialized') {
          clearTimeout(timer);
          send({ method: 'ui/notifications/tool-input', params: { arguments: { album: song.album } } });
          send({ method: 'ui/notifications/tool-result', params: { content: [],
            _meta: { player: { tab: 'album', online: false, asOf: new Date().toISOString(), album } } } });
          status.textContent = 'Cambia entre iPhone y Reproductor web para probar los controles. La demo no reproduce audio.';
        } else if (data.method === 'ui/notifications/size-changed' && Number.isFinite(data.params?.height)) {
          frame.height = Math.min(900, Math.max(280, data.params.height));
        }
      }, { signal: controller.signal });
      frame.srcdoc = html;
      status.before(frame);
    } catch {
      clearTimeout(timer);
      fail();
    }
  };
}
