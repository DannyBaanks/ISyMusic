import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';

window.mountCard = async (frame, html, args, result) => {
  const bridge = new AppBridge(null, { name: 'ISyChat test', version: '0.1' }, {},
    { hostContext: { theme: 'dark', displayMode: 'inline', platform: 'mobile' } });
  bridge.oninitialized = async () => {
    await bridge.sendToolInput({ arguments: args });
    await bridge.sendToolResult(result);
  };
  const ready = bridge.connect(new PostMessageTransport(frame.contentWindow, frame.contentWindow));
  frame.srcdoc = html;
  await ready;
};

window.mountAlbum = async (html, track) => {
  const player = { kind: 'isymusic', page: {items:[]}, tab: 'album', asOf: new Date().toISOString(), online: false,
    album: { albumId: 'fixture', album: track.album, artist: track.artist,
      tracks: [{ ...track, trackId: 'local-test', duration: 173 }] } };
  return window.mountCard(document.querySelector('iframe'), html, { album: track.album }, { content: [], _meta: { player } });
};
