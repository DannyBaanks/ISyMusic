import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';

window.mountAlbum = async (html, track) => {
  const frame = document.querySelector('iframe');
  const bridge = new AppBridge(null, { name: 'ISyChat test', version: '0.1' }, {},
    { hostContext: { theme: 'dark', displayMode: 'inline', platform: 'mobile' } });
  bridge.oninitialized = async () => {
    await bridge.sendToolInput({ arguments: { album: track.album } });
    const player = { tab: 'album', asOf: new Date().toISOString(), online: false,
      album: { albumId: 'fixture', album: track.album, artist: track.artist,
        tracks: [{ ...track, trackId: 'local-test', duration: 173 }] } };
    await bridge.sendToolResult({ content: [], _meta: { player } });
  };
  const ready = bridge.connect(new PostMessageTransport(frame.contentWindow, frame.contentWindow));
  frame.srcdoc = html;
  await ready;
};
