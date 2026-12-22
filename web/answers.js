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
  const art = song.hasCover ? song : player.list().find(t=>
    t.hasCover && t.album===song.album && t.artist===song.artist);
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
  if (art && player.albumArt && !signal.aborted) {
    try { album.jpeg = await player.albumArt(art); }
    catch { /* A missing or unreadable thumbnail should not hide the track list. */ }
  }
  mountPlayer(container,html,{tab:'album',album},signal);
}

// Only the packaged player may receive a card. No model-provided URL, HTML,
// tool invocation or postMessage can authorize a change to the local library.
export async function showCover(container, card, signal) {
  const img = element('img');
  img.alt = 'Portada propuesta';
  img.src = 'data:image/jpeg;base64,'+card.jpeg;
  const info = element('div');
  info.append(element('b',card.title),element('small',card.artist));
  container.replaceChildren(img,info);
  try {
    const res = await fetch('./vendor/isymcp-album.html',{signal});
    if (!res.ok) return;
    const html = await res.text();
    if (!html.includes('id="hero"')) return;
    const style = `<style>
      body>:not(#hero),#mode,#facts,#coverAction button{display:none!important}
      #hero{grid-template-columns:88px minmax(0,1fr);gap:14px;padding:6px 0}
      #title{font-size:18px}#coverAction{pointer-events:none}#coverAction small{font-size:0}
      #coverAction small::after{content:"Portada propuesta";font-size:12px;color:var(--signal)}
    </style>`;
    mountPlayer(container,html.replace('</head>',style+'</head>'),{
      tab:'player',current:{id:card.track,title:card.title,artist:card.artist,revision:card.revision},
      suggestions:{[card.track]:card.jpeg}, proofs:{[card.track]:card.digest}
    },signal);
  } catch { /* Keep the local image when the offline template is missing. */ }
}

function mountPlayer(container,html,state,signal) {
  if (signal.aborted) return;
  const frame = document.createElement('iframe');
  const cover = state.tab==='player';
  frame.title = cover ? 'Portada propuesta' : 'Álbum de tu biblioteca';
  frame.setAttribute('sandbox','allow-scripts');
  const send = payload=>frame.contentWindow.postMessage({jsonrpc:'2.0',...payload},'*');
  window.addEventListener('message',({source,data})=>{
    if (!frame.contentWindow || source !== frame.contentWindow || data?.jsonrpc !== '2.0') return;
    if (data.method === 'ui/initialize') {
      send({id:data.id,result:{protocolVersion:'2026-01-26',hostInfo:{name:'ISyMusic',version:'1'},
        hostCapabilities:{},hostContext:{theme:'dark',displayMode:'inline'}}});
    } else if (data.method === 'ui/notifications/initialized') {
      send({method:'ui/notifications/tool-result',params:{content:[],
        _meta:{player:{kind:'isymusic',page:{items:[]},online:false,asOf:new Date().toISOString(),...state}}}});
    } else if (!cover && data.method === 'ui/notifications/size-changed' && Number.isFinite(data.params?.height)) {
      frame.height = Math.min(640,Math.max(260,data.params.height));
    }
  },{signal});
  frame.srcdoc = html;
  container.replaceChildren(frame);
}
