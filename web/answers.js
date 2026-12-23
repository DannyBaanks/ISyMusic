import {albumOf} from './meta.js';

// Small Markdown subset. Model output is text, never HTML, frame source or a tool call.
function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}
// Links may contain balanced parentheses, as in Wikipedia titles.
function inline(parent, text) {
  const tokens = /\*\*([^*\n]+)\*\*|\x60([^\x60\n]+)\x60|\[([^\]\n]+)\]\((https:\/\/(?:[^\s()]|\((?:[^\s()]|\([^\s()]*\))*\))+)\)|\*([^*\n]+)\*|~~([^~\n]+)~~|(https:\/\/[^\s<>()[\]"'*\x60]*[^\s<>()[\]"'*\x60.,;:!?])/g;
  let start = 0;
  for (const match of text.matchAll(tokens)) {
    const [raw, bold, code, title, url, italic, struck, bare] = match;
    const href = url || bare;
    parent.append(text.slice(start,match.index));
    if (href) {
      const plain = bare?.replace(/^https:\/\/(www\.)?/,'').replace(/\/$/,'');
      const link = element('a',title ?? (plain.length>42 ? plain.slice(0,41)+'…' : plain));
      link.href = href;
      link.rel = 'noopener noreferrer';
      link.target = '_blank';
      parent.append(link);
    } else if (bold) {
      const strong = element('strong');
      inline(strong,bold);
      parent.append(strong);
    } else parent.append(element(code ? 'code' : struck ? 'del' : 'em', code || struck || italic));
    start = match.index + raw.length;
  }
  parent.append(text.slice(start));
}

// The web bridge flattens a citation to its label and a count, with no link.
const citation = /[.!?)] ([\p{Lu}\d](?:[\p{L}\d&'’ -]|\.(?=\S)){2,50}\+\d{1,2})$/u;
function cited(parent, text) {
  const label = citation.exec(text)?.[1];
  inline(parent,label ? text.slice(0,-label.length) : text);
  if (!label) return;
  const source = element('span',label);
  source.className = 'answer-source';
  parent.append(source);
}

// Read cells without splitting code spans or escaped pipes. The web bridge can
// flatten a rendered table to "a | b" rows, dropping the Markdown separator.
function cells(line) {
  if (!line?.includes('|')) return [];
  const values = [''];
  let code = false;
  let s=line.trim().replace(/^\|/,'');
  if (s.endsWith('|') && !s.endsWith('\\|')) s=s.slice(0,-1);
  for (let i=0;i<s.length;i++) {
    if (s[i]==='\\' && s[i+1]==='|') { values[values.length-1]+='|'; i++; continue; }
    if (s[i]==='`') code=!code;
    if (!code && s[i]==='|') values.push('');
    else values[values.length-1]+=s[i];
  }
  return values.map(v=>v.trim());
}

function tableAt(lines, start) {
  const head = cells(lines[start]);
  if (head.length<2 || head.length>32) return;
  const second = cells(lines[start+1]);
  if (head.length!==second.length) return;
  const markdown = second.every(c=>/^:?-{2,}:?$/.test(c));
  const right = second.map(c=>markdown && /^-+:$/.test(c));
  const labels = head.map(h=>h.replaceAll('*','').toLowerCase());
  const music = head.length===3 && /^(canción|cancion|pista|título|tema|track|song)$/.test(labels[0]) &&
    /^(artista|artistas|artist)$/.test(labels[1]) && /biblioteca|disponible|estado|library|status|resultado/.test(labels[2]);
  if (!markdown && !music && (/^(?:[-*•]|\d+[.)]) /.test(lines[start].trim()) ||
      !lines[start].includes(' | ') || (start && lines[start-1].trim()) ||
      cells(lines[start+2]).length!==head.length || head.some(c=>!c || c.length>60))) return;
  let end=start+(markdown?2:1);
  const rows=[];
  for (;end<lines.length;end++) {
    const row = cells(lines[end]);
    if (row.length!==head.length || lines[end].trim().startsWith('```')) break;
    rows.push(row);
  }
  const wrap = element('div'), table = element('table');
  wrap.className = 'answer-table'+(music?' matched-tracks':'');
  const header = table.createTHead().insertRow();
  for (const value of head) {
    const th=element('th');
    th.scope='col';
    if (right[header.cells.length]) th.className='number';
    inline(th,value);
    header.append(th);
  }
  const tbody=table.createTBody();
  for (const row of rows) {
    const tr=tbody.insertRow();
    row.forEach((value,j)=>{
      const td=tr.insertCell();
      if (right[j]) td.className='number';
      const mark=music && j===2 && /^(❌|✅|✔️?|⚠️?)\s+(.+)$/u.exec(value);
      if (mark) {
        const status=element('span');
        status.className='match-result';
        status.dataset.state=mark[1]==='❌'?'missing':mark[1].startsWith('⚠')?'review':'found';
        inline(status,mark[2]);
        td.append(status);
      } else inline(td,value);
    });
  }
  wrap.append(table);
  return {node:wrap,end:end-1};
}

function nextLine(lines,i) {
  while (i<lines.length && !lines[i].trim()) i++;
  return i;
}

// Sol sends the counts as separate headings underneath the track list.
function countsAt(lines,start) {
  const items=[];
  let i=start;
  while (i<lines.length && items.length<4) {
    const label=lines[i].trim().replaceAll('**','');
    if (!/^(coincidencias|encontrad[ao]s|no encontrad[ao]s|ambigu[ao]s|en tu biblioteca|pendientes|total)$/iu.test(label)) break;
    const j=nextLine(lines,i+1);
    const value=lines[j]?.trim().match(/^#{1,6}\s+(?:\*\*)?(\d+(?:\s*\/\s*\d+)?)(?:\*\*)?$/);
    if (!value) break;
    items.push([label,value[1]]);
    i=nextLine(lines,j+1);
  }
  if (items.length<2) return;
  const summary=element('dl');
  summary.className='answer-counts';
  for (const [label,value] of items) {
    const item=element('div');
    item.append(element('dt',label),element('dd',value));
    summary.append(item);
  }
  return {node:summary,end:i-1};
}

function recommendationAt(lines,start) {
  const title=/^\*\*(\d{1,2})[.)] (.+?) [—–-] (.+)\*\*$/.exec(lines[start].trim());
  if (!title) return;
  const description=nextLine(lines,start+1);
  const end=nextLine(lines,description+1);
  const link=lines[end]?.trim();
  if (/^(?:\*\*\d+|#|>|[-•] |```)/.test(lines[description]?.trim())) return;
  if (!/^\[(?:Escuchar|Abrir|Ver |Oír)[^\]]*\]\(https:\/\/(?:[^\s()]|\((?:[^\s()]|\([^\s()]*\))*\))+\)$/iu.test(link)) return;
  const row=element('section'), body=element('div');
  row.className='answer-pick';
  const name=element('strong'), artist=element('span'), note=element('p');
  inline(name,title[2]);
  inline(artist,title[3]);
  cited(note,lines[description].trim());
  body.append(name,artist,note);
  inline(body,link);
  row.append(element('span',title[1].padStart(2,'0')),body);
  return {node:row,end};
}

const states = new Map([...'🟢✅☑✔'].map(c=>[c,'found']).concat([...'🟡🟠⚠⏳'].map(c=>[c,'review']),[...'🔴❌✖'].map(c=>[c,'missing']),[['⚪','idle']]));
const stateOf = item => {
  const [,mark,box,text] = /^(?:(🟢|✅|☑|✔|🟡|🟠|⚠|⏳|🔴|❌|✖|⚪)\ufe0f?|\[([ xX])\])\s+(\S.*)$/u.exec(item) || [];
  return text && {state:mark ? states.get(mark) : box===' ' ? 'idle' : 'found',text};
};
const factOf = item => {
  const [,strong,plain,value] = /^(?:\*\*([^*:]{2,34})(?::\*\*|\*\*:)|([^*:[\]|\x60]{2,30}):)\s+(\S.*)$/.exec(item) || [];
  return value?.length<=110 && {label:strong ?? plain,strong:!!strong,value};
};

// Turn a flat list into a box only when every item has the same shape: a state
// ("🟢 Listo") or a short label with its value ("**BPM:** 90").
function boxAt(lines,start,live) {
  const items=[];
  let end=start;
  for (let i=start;i<lines.length;i=nextLine(lines,i)) {
    const item=/^[-*•] +(\S.*)$/.exec(lines[i].trimEnd())?.[1];
    if (!item) {
      if (/^\s+\S/.test(lines[i])) return; // It has sublists or continuation lines.
      break;
    }
    items.push(item);
    end=i++;
  }
  const kind=items.length>1 && (stateOf(items[0]) ? stateOf : factOf(items[0]) ? factOf : undefined);
  if (!kind) return;
  const read=items.map(kind);
  // While it arrives, the last item may be half written. Leave it out for now.
  if (live && end===lines.length-1 && !read.at(-1) && read.length>2) read.pop();
  if (!read.every(Boolean) || kind===factOf && read.length<3 && !read.every(f=>f.strong)) return;
  if (kind===stateOf) {
    const list=element('ul');
    list.className='answer-status';
    for (const {state,text} of read) {
      const li=element('li'), body=element('span');
      li.dataset.state=state;
      cited(body,text);
      li.append(body);
      list.append(li);
    }
    return {node:list,end};
  }
  const facts=element('dl');
  facts.className='answer-facts';
  for (const {label,value} of read) {
    const row=element('div'), dd=element('dd');
    if (value.replace(/[*\x60]/g,'').length>24) row.className='wide';
    cited(dd,value.replace(/\.$/,''));
    row.append(element('dt',label),dd);
    facts.append(row);
  }
  return {node:facts,end};
}

// Sol opens with "🎵 **Canción — Artista**", sometimes after a short remark.
function songAt(lines,start) {
  const match=/^(?:#{1,6} )?([^*]*?)\s*(🎵|🎧|🎶)?\s*\*\*([^*]+?) [—–] ([^*]+)\*\*[.:]?$/u.exec(lines[start].trim());
  if (!match) return;
  const [,lead,mark,title,artist]=match;
  if (!mark && (lead || !/^[-*•] /.test(lines[nextLine(lines,start+1)]?.trim() ?? ''))) return;
  const node=element('section');
  node.className='answer-song';
  node.append(element('b',title),element('small',artist));
  return {node,end:start,lead};
}

// Pick the list for an item. `lists` holds the open lists, outermost first.
function listFor(body, lists, tag, indent) {
  if (!lists.length || body.lastElementChild !== lists[0].node) lists.length = 0;
  while (lists.length>1 && indent<lists.at(-1).indent) lists.pop();
  const top = lists.at(-1);
  const nested = top && indent>=top.indent+2 && lists.length<6;
  if (!nested && top?.node.localName===tag) return top.node;
  if (!nested) lists.pop();
  const parent = lists.length ? lists.at(-1).node.lastElementChild : body;
  let node = parent.lastElementChild;
  if (node?.localName!==tag) parent.append(node = element(tag));
  lists.push({node,indent});
  return node;
}

export function answer(text, live) {
  const body = element('article');
  body.className = 'answer';
  const lines = text.replaceAll('\r','').split('\n');
  const lists = [];
  for (let i=0; i<lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const [,fence,lang] = /^(`{3,})\s*([\w+#.-]*)[^`]*$/.exec(line) || [];
    if (fence) {
      const code = [], indent = lines[i].search(/\S/);
      const closes = s => /^`+$/.test(s) && s.length>=fence.length;
      while (++i < lines.length && !closes(lines[i].trim()))
        code.push(lines[i].slice(Math.min(indent,Math.max(0,lines[i].search(/\S|$/)))));
      const pre = element('pre',code.join('\n'));
      if (lang) pre.dataset.lang = lang.slice(0,20);
      body.append(pre);
      continue;
    }
    if (/^([-*_])(?: ?\1){2,}$/.test(line)) {
      body.append(element('hr'));
      continue;
    }
    const block = (line.includes('|') && tableAt(lines,i)) ||
      (line.startsWith('**') && recommendationAt(lines,i)) || countsAt(lines,i) ||
      (line.includes('**') && songAt(lines,i)) || (/^[-*•] /.test(lines[i]) && boxAt(lines,i,live));
    if (block) {
      if (block.lead) {
        const lead = element('p');
        inline(lead,block.lead);
        body.append(lead);
      }
      if (block.node.className==='answer-pick') {
        if (body.lastElementChild?.className!=='answer-picks') body.append(element('div'));
        body.lastElementChild.className = 'answer-picks';
        body.lastElementChild.append(block.node);
      } else body.append(block.node);
      i=block.end;
    } else if (/^[-*•] |^\d+[.)] /.test(line)) {
      const tag = /^\d/.test(line) ? 'ol' : 'ul';
      const indent = lines[i].match(/^\s*/)[0].replaceAll('\t','    ').length;
      const list = listFor(body,lists,tag,indent);
      const li = element('li');
      if (tag==='ol') li.value=parseInt(line,10);
      cited(li,line.replace(/^([-*•]|\d+[.)])\s+/,''));
      list.append(li);
    } else {
      const quote = /^>\s?/.test(line);
      const node = element(/^#{1,2} /.test(line) ? 'h3' : /^#{3,6} /.test(line) ? 'h4' : 'p');
      cited(node,line.replace(/^(#{1,6} |>\s?)/,''));
      if (quote) {
        // Consecutive quoted lines are one quotation.
        if (body.lastElementChild?.localName!=='blockquote' || !lines[i-1]?.trim().startsWith('>')) body.append(element('blockquote'));
        if (node.hasChildNodes()) body.lastElementChild.append(node);
        continue;
      }
      body.append(node);
    }
  }
  return body;
}

// Only a unique title + artist match gets local playback controls.
export function matchingSong(text, player) {
  const heading = text.split('\n',1)[0];
  const split = heading.replace(/^(?:#{1,6}\s+)?(?:🎵|🎧)\s*/u,'').replace(/[*`]/g,'').split(/\s+[–—-]\s+/);
  if (split.length !== 2) return;
  return localSong(...split,player);
}
export function localSong(name, by, player) {
  const [title, artist] = [name,by].map(player.norm);
  if (!title || !artist) return;
  const matches = player.list().filter(t=>player.norm(t.title) === title && player.norm(t.artist) === artist);
  return matches.length === 1 ? matches[0] : undefined;
}

// Host the packaged ISyMCP template with a read-only album from this device.
// No generated script, tools/call, remote media or provider HTML enters the frame.
export async function showAlbum(container, song, player, signal) {
  const group = albumOf(player.list(),song)?.tracks ?? [song];
  const tracks = group.slice(0,100)
   .map(({title,artist,duration},i)=>({title,artist,trackId:String(i+1),duration}));
  const album = {albumId:'local',album:song.album,artist:song.artist,tracks};
  const art = song.hasCover ? song : group.find(t=>t.hasCover);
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
