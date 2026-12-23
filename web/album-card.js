// Native view of an ISyMCP album or download card. The computer keeps the card;
// the phone only names its key and a track number, never a URL or a thread.
const states = {starting:'Preparando la descarga…',downloading:'Descargando en tu computadora…',
  failed:'La descarga falló. Puedes reintentar.',rejected:'Este dispositivo no aceptó la copia.'};
const clock = s => s ? Math.floor(Math.round(s)/60)+':'+String(Math.round(s)%60).padStart(2,'0') : '';
const make = (tag,text,name) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (name) node.className = name;
  return node;
};
const press = (text,fn,name) => {
  const b = make('button',text,name);
  b.type = 'button';
  b.onclick = fn;
  return b;
};

// Any other view of the ISyMCP player: what Sol showed, playable from this device.
const views = {player:'Reproductor',library:'Biblioteca',queue:'Cola',favorites:'Favoritos',today:'Escuchado hoy',
  missing:'Fichas incompletas',dj:'Para mezclar',review:'Cambios propuestos'};
const fields = {title:'Título',artist:'Artista',album:'Álbum',date:'Fecha',genre:'Género',remix:'Remix',
  collaborators:'Colaboradores',mood:'Ambiente',energy:'Energía',cover:'Portada'};
const outcome = {preview:'Todavía no se aplica nada. Confírmalo en la tarjeta de ChatGPT.',pending:'Esperando a que tu iPhone lo aplique.',
  applied:'Aplicado en tu biblioteca.',reverted:'Cambio revertido.',expired:'La propuesta caducó sin aplicarse.',conflict:'No se aplicó: la canción cambió mientras tanto.'};
export function viewCard(card, player, trackRow, open) {
  const box = make('section','','chat-album chat-view');
  const head = make('header'), info = make('div'), list = make('div');
  const total = card.total ?? card.items.length;
  info.append(make('b',(views[card.tab] || 'ISyMusic')+(card.query ? ' · '+card.query : '')));
  if (card.tab!=='player') info.append(make('small',total===1 ? '1 canción' : total+' canciones'));
  head.append(info);
  for (const t of card.items) {
    const song = player.list().find(s=>s.id===t.trackId);
    let row = song && trackRow(song);
    if (!row) {
      const text = make('div');
      row = make('div','','track');
      text.append(make('b',t.title),make('small',t.artist));
      row.append(text);
    }
    list.append(row);
    if (!t.changes) continue;
    const changes = make('dl','','changes');
    for (const {field,before,after} of t.changes) {
      const line = make('div'), value = make('dd');
      if (before) value.append(make('del',before),' ');
      value.append(make('ins',after));
      line.append(make('dt',fields[field] || field),value);
      changes.append(line);
    }
    list.append(changes);
  }
  box.append(head,list);
  if (!card.items.length) box.append(make('small',card.tab==='player' ? 'No había ninguna canción activa.' : 'No había canciones en esta vista.'));
  else if (total>card.items.length) box.append(make('small','Y '+(total-card.items.length)+' más.'));
  if (outcome[card.status]) box.append(make('small',outcome[card.status]));
  if (card.status==='preview' && open) box.append(open);
  player.hydrate(list);
  return box;
}

export function albumCard(card, player, trackRow, signal) {
  const box = make('section','','chat-album');
  const head = make('header'), info = make('div');
  if (card.jpeg?.startsWith('/9j/')) {
    const img = make('img');
    img.alt = 'Portada de '+card.album;
    img.src = 'data:image/jpeg;base64,'+card.jpeg;
    head.append(img);
  }
  info.append(make('b',card.album),make('small',[card.artist,card.year].filter(Boolean).join(' · ')));
  head.append(info);
  const list = make('div'), note = make('small');
  note.setAttribute('role','status');
  const help = make('div');
  box.append(head,list,help,note);
  let view, open, timer, drawn, busy = false;

  async function call(data) {
    const result = await player.card({...data,key:card.id});
    if (signal.aborted) throw Error('GONE');
    return result;
  }
  const explain = e => {
    if (e.message!=='GONE') note.textContent = e.card || 'Sin conexión con tu computadora. Activa Tailscale y vuelve a intentarlo.';
  };
  async function refresh() {
    clearTimeout(timer);
    try {
      view = await call({op:'view'});
      note.textContent = '';
      paint();
    } catch (e) {
      explain(e);
      if (!signal.aborted && !view) help.replaceChildren(press('Reintentar',refresh));
    }
    follow();
  }
  // Follow a download until the song is in this library. Nothing else is polled.
  function follow() {
    clearTimeout(timer);
    const pending = view?.tracks.some(t=>['starting','downloading'].includes(t.status) || t.status==='web' && view.imports && !local(t));
    if (pending && !signal.aborted) timer = setTimeout(()=>document.hidden ? follow() : refresh(),2500);
  }
  signal.addEventListener('abort',()=>clearTimeout(timer));
  const local = t => player.list().find(s=>s.id===t.trackId || t.hash && s.id===t.hash);

  function confirm(area, t, index, version) {
    const label = make('label'), check = make('input');
    check.type = 'checkbox';
    label.append(check,'Tengo autorización para descargar esta versión.');
    const link = make('a','Ver en YouTube');
    link.href = 'https://www.youtube.com/watch?v='+version.id;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const send = press('Descargar',async()=>{
      if (busy || !check.checked) return;
      busy = true;
      send.disabled = true;
      note.textContent = 'Preparando la descarga…';
      try {
        view = await call({op:'import',index,videoId:version.id,rightsConfirmed:true});
        open = undefined;
        note.textContent = '';
        paint();
        follow();
      } catch (e) {
        explain(e);
        send.disabled = false;
      } finally { busy = false; }
    },'primary');
    send.disabled = true;
    check.onchange = ()=>{ send.disabled = !check.checked; };
    const title = make('p',version.title || t.title);
    if (version.channel) title.append(make('small',[version.channel,clock(version.duration)].filter(Boolean).join(' · ')));
    area.replaceChildren(title,link,label,send);
  }
  async function versions(t, index) {
    open = {index,area:make('div','','versions')};
    paint(true);
    const {area} = open;
    if (t.videoId) return confirm(area,t,index,{id:t.videoId});
    area.append(make('small','Buscando versiones…'));
    try {
      const {entries} = await call({op:'search',index});
      area.replaceChildren(...entries.map(v=>{
        const b = press(v.title,()=>confirm(area,t,index,v));
        b.append(make('small',[v.channel,clock(v.duration)].filter(Boolean).join(' · ')));
        return b;
      }));
      if (!entries.length) area.append(make('small','No hay versiones disponibles.'));
    } catch (e) {
      if (signal.aborted) return;
      area.replaceChildren(make('small',e.card || 'No se pudo buscar.'),press('Reintentar',()=>versions(t,index)));
    }
  }
  function paint(force) {
    const tracks = view?.tracks ?? card.tracks;
    const state = JSON.stringify([view,tracks.map(t=>local(t)?.id),open?.index]);
    if (state===drawn && !force) return;
    drawn = state;
    list.replaceChildren(...tracks.map((t,index)=>{
      const song = view && local(t);
      if (song) return trackRow(song);
      const row = make('div','','track'), text = make('div');
      text.append(make('b',t.title),make('small',[t.artist!==card.artist && t.artist,clock(t.duration)].filter(Boolean).join(' · ')));
      row.append(text);
      const status = !view ? '' : t.trackId ? 'En tu biblioteca. Sincroniza este dispositivo.' : t.ambiguous ? 'Ya tienes canciones parecidas. Revisa tu biblioteca.' :
        ['web','saved'].includes(t.status) ? view.imports ? 'Pasando a este dispositivo…' : 'Lista en tu computadora.' : states[t.status];
      if (status) text.append(make('small',status,'state'));
      if (view && !t.trackId && !t.ambiguous && (!t.status || t.status==='failed') && open?.index!==index) {
        const b = press(t.status ? 'Reintentar' : 'Descargar',()=>versions(t,index));
        b.setAttribute('aria-label',b.textContent+' · '+t.title);
        row.append(b);
      }
      if (open?.index===index) row.append(open.area);
      return row;
    }));
    help.replaceChildren();
    if (view && !view.imports && tracks.some(t=>['starting','downloading','web'].includes(t.status) && !local(t)))
      help.append(make('small','Para recibirla aquí, activa «Recibir canciones nuevas».'),press('Abrir ajustes',player.downloadSettings));
    player.hydrate(list);
  }
  paint();
  refresh();
  return box;
}
