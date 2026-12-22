// Small Markdown subset. Model output is text, never HTML, frame source or a tool call.
function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}
function inline(parent, text) {
  const tokens = /\*\*([^*\n]+)\*\*|\x60([^\x60\n]+)\x60|\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)|\*([^*\n]+)\*/g;
  let start = 0;
  for (const match of text.matchAll(tokens)) {
    const [raw, bold, code, label, href, italic] = match;
    parent.append(text.slice(start,match.index));
    if (href) {
      const link = element('a',label);
      link.href = href;
      link.rel = 'noopener noreferrer';
      link.target = '_blank';
      parent.append(link);
    } else parent.append(element(bold ? 'strong' : code ? 'code' : 'em', bold || code || italic));
    start = match.index + raw.length;
  }
  parent.append(text.slice(start));
}
export function answer(text) {
  const body = element('article');
  body.className = 'answer';
  const lines = text.replaceAll('\r','').split('\n');
  const cells = line => line.trim().replace(/^\||\|$/g,'').split('|').map(s=>s.trim());
  for (let i=0; i<lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (line.startsWith('```')) {
      const code = [];
      while (++i < lines.length && !lines[i].startsWith('```')) code.push(lines[i]);
      body.append(element('pre',code.join('\n')));
    } else if (line.includes('|') && lines[i+1]?.includes('|') && cells(lines[i+1]).every(c=>/^:?-{2,}:?$/.test(c))) {
      const wrap = element('div'), table = element('table');
      wrap.className = 'answer-table';
      const header = i;
      do {
        const row = table.insertRow();
        for (const value of cells(lines[i])) {
          const cell = element(i === header ? 'th' : 'td');
          inline(cell,value);
          row.append(cell);
        }
        if (i === header) i++;
      } while (lines[++i]?.includes('|'));
      i--;
      wrap.append(table);
      body.append(wrap);
    } else if (/^[-*•] |^\d+[.)] /.test(line)) {
      const tag = /^\d/.test(line) ? 'ol' : 'ul';
      if (body.lastElementChild?.localName !== tag) body.append(element(tag));
      const li = element('li');
      inline(li,line.replace(/^([-*•]|\d+[.)])\s+/,''));
      body.lastElementChild.append(li);
    } else {
      const node = element(/^#{1,6} /.test(line) ? 'h3' : line.startsWith('> ') ? 'blockquote' : 'p');
      inline(node,line.replace(/^(#{1,6}|>) /,''));
      body.append(node);
    }
  }
  return body;
}

// Only a unique title + artist match gets local playback controls.
export function matchingSong(text, player) {
  const heading = text.split('\n',1)[0];
  const split = heading.replace(/[*`]/g,'').split(/\s+[–—-]\s+/);
  if (split.length !== 2) return;
  const [title, artist] = split.map(player.norm);
  if (!title || !artist) return;
  const matches = player.list().filter(t=>player.norm(t.title) === title && player.norm(t.artist) === artist);
  return matches.length === 1 ? matches[0] : undefined;
}

// Host the packaged ISyMCP template with a read-only album from this device.
// No generated script, tools/call, remote media or provider HTML enters the frame.
export async function showAlbum(container, song, player, signal) {
  const tracks = player.list().filter(t => t.album === song.album && t.artist === song.artist)
    .slice(0,100).map(({title,artist,duration},i)=>({title,artist,trackId:String(i+1),duration}));
  const album = {albumId:'local',album:song.album,artist:song.artist,tracks};
  let html;
  try {
    const res = await fetch('./vendor/isymcp-album.html',{signal});
    if (!res.ok) throw Error('album');
    html = await res.text();
  } catch {
    if (signal.aborted) return;
    // WebKit can evict a cached shell resource even while local audio is intact.
    const list = element('ol');
    for (const t of tracks) list.append(element('li',t.title));
    container.replaceChildren(element('p',song.album),list);
    return;
  }
  if (signal.aborted) return;
  const frame = document.createElement('iframe');
  frame.title = 'Álbum de tu biblioteca';
  frame.setAttribute('sandbox','allow-scripts');
  const send = payload=>frame.contentWindow.postMessage({jsonrpc:'2.0',...payload},'*');
  window.addEventListener('message',({source,data})=>{
    if (!frame.contentWindow || source !== frame.contentWindow || data?.jsonrpc !== '2.0') return;
    if (data.method === 'ui/initialize') {
      send({id:data.id,result:{protocolVersion:'2026-01-26',hostInfo:{name:'ISyMusic',version:'1'},
        hostCapabilities:{},hostContext:{theme:'dark',displayMode:'inline'}}});
    } else if (data.method === 'ui/notifications/initialized') {
      send({method:'ui/notifications/tool-result',params:{content:[],
        _meta:{player:{kind:'isymusic',tab:'album',page:{items:[]},online:false,asOf:new Date().toISOString(),album}}}});
    } else if (data.method === 'ui/notifications/size-changed' && Number.isFinite(data.params?.height)) {
      frame.height = Math.min(640,Math.max(260,data.params.height));
    }
  },{signal});
  frame.srcdoc = html;
  container.replaceChildren(frame);
}
