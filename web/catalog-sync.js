import { filenameCredit } from './meta.js';
// Catalogue projection. Keep IDB keys, filenames, credentials and audio out of the wire format.
const clean = v => String(v ?? '').slice(0, 180);
const uuid = v => typeof v === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v) ? v : null;
const positive = n => Number.isFinite(n) && n > 0 ? n : null;
const columns = { title:'title', artist:'artist', album:'album', date:'year', genre:'genre',
  remix:'remix', collaborators:'collaborators', mood:'mood', energy:'energy' };
export function coverTag(t) {
  if (!t.hasCover) return '';
  if (t.coverSource === 'user') return 'user' + (t.coverStamp ? '-' + t.coverStamp : '');
  if (/^coverartarchive:release(-group)?\/[a-f0-9-]{36}$/i.test(t.coverSource)) return t.coverSource;
  return t.coverSource ? 'external' : 'embedded';
}
export function describeTrack(t, pulse, candidates = [], protocol = 3) {
  const tags = {};
  let truncated = false;
  for (const [name, key] of Object.entries(columns)) {
    tags[name] = clean(t[key]);
    if (tags[name] !== String(t[key] ?? '')) truncated = true;
  }
  tags.title = tags.title.trim() || 'Sin título';
  const matchHint = {};
  if (protocol >= 4) {
    if (t.albumArtist) matchHint.albumArtist = clean(t.albumArtist);
    const pair = filenameCredit(t);
    if (pair && pair.title.length <= 180 && pair.artist.length <= 180) {
      matchHint.title = pair.title;
      matchHint.artist = pair.artist;
    }
    if (pair || (t.filenameFallback && !t.userEdited)) matchHint.filenameFallback = true;
  }
  const bpm = pulse?.bpm;
  return { tags, ...(Object.keys(matchHint).length ? {matchHint} : {}), stamp: uuid(t.catalogStamp) || '', cover: coverTag(t), duration: positive(t.duration),
    bpm: bpm >= 40 && bpm <= 240 ? Math.round(bpm) : null, favorite: !!t.fav, edited: !!t.userEdited,
    recordingId: uuid(t.mb?.recordingId), releaseId: uuid(t.mb?.releaseId), fetchedAt: positive(t.mb?.fetchedAt),
    candidates: candidates.filter(c => uuid(c.id)).slice(0,5).map(c => ({ id:c.id, title:clean(c.title),
      artist:clean(c.artist), album:clean(c.album), duration:positive(c.length / 1000) })), truncated };
}
async function digest(blob) {
  if (!blob || blob.size > 8 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/.test(blob.type)) throw Error('cover');
  const bytes = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}
export async function thumbnail(db, track) {
  if (!track?.hasCover) return;
  const blob = await db.get('covers', track.id), hash = await digest(blob);
  const bmp = await createImageBitmap(blob);
  try {
    if (bmp.width * bmp.height > 24000000) return;
    const c = document.createElement('canvas');
    c.width = c.height = 224;
    const size = Math.min(bmp.width, bmp.height);
    c.getContext('2d').drawImage(bmp, (bmp.width-size)/2, (bmp.height-size)/2, size, size, 0, 0, 224, 224);
    const jpeg = c.toDataURL('image/jpeg', .82).split(',')[1];
    if (jpeg.length < 80000) return { id:track.id, cover:coverTag(track), digest:hash, jpeg };
  } finally { bmp.close(); }
}
export async function applyEdit(db, edit, allowed) {
  if (!allowed() || !uuid(edit.id) || (edit.undo && !uuid(edit.undo)) || !Array.isArray(edit.items) ||
      !edit.items.length || edit.items.length > 12 || new Set(edit.items.map(i=>i.id)).size !== edit.items.length) throw Error('selection');
  const saved = await db.get('kv', 'catalogEdit|' + edit.id);
  if (saved) return [];
  const original = edit.undo ? await db.get('kv','catalogEdit|' + edit.undo) : null;
  const prepared = [];
  for (const item of edit.items) {
    const {id, patch, before} = item;
    if (typeof id !== 'string' || !id || !before || !patch || (!item.coverFrom && !Object.keys(patch).length)) throw Error('patch');
    const old = original?.find(entry => entry.id === id);
    if (edit.undo && (!old || item.stamp !== edit.undo)) throw Error('receipt');
    const values = {};
    for (const [name, value] of Object.entries(patch)) {
      if (!Object.hasOwn(columns, name) || typeof value !== 'string' || value.length > 180 || (!edit.undo && !value.trim())) throw Error('field');
      const key = columns[name];
      if (edit.undo && !Object.hasOwn(old.values, key)) throw Error('receipt');
      values[key] = edit.undo ? old.values[key] : value;
    }
    let cover, previous;
    if (item.coverFrom) {
      previous = await db.get('covers', id);
      if (previous ? await digest(previous) !== (edit.undo ? item.digest : item.originalDigest) : !!item.cover) throw Error('cover changed');
      if (edit.undo) {
        cover = old.cover ?? null;
      } else {
        if (item.coverFrom === 'proposal:' + item.digest && item.jpeg) {
          if (previous || item.cover || typeof item.jpeg !== 'string' || item.jpeg.length > 500000) throw Error('cover');
          cover = new Blob([Uint8Array.from(atob(item.jpeg), c => c.charCodeAt(0))], { type:'image/jpeg' });
        } else {
          const source = await db.get('tracks', item.coverFrom);
          if (source?.coverSource !== 'user') throw Error('cover source');
          cover = await db.get('covers', item.coverFrom);
        }
        if (await digest(cover) !== item.digest) throw Error('cover changed');
        const bitmap = await createImageBitmap(cover);
        bitmap.close();
      }
    }
    prepared.push({id,cover,previous,change(t) {
      const d = describeTrack(t);
      if (!allowed() || d.truncated || d.stamp !== item.stamp || d.cover !== item.cover ||
          Object.keys(d.tags).some(k=>d.tags[k] !== before[k])) throw Error('conflict');
      const backup = {id,values:{},userEdited:t.userEdited};
      for (const [key,v] of Object.entries(values)) {
        backup.values[key] = t[key];
        if (v === undefined) delete t[key]; else t[key] = v;
      }
      if (item.coverFrom) {
        Object.assign(backup, {cover:previous,coverSource:t.coverSource,coverStamp:t.coverStamp});
        t.hasCover = !!cover;
        t.coverSource = edit.undo ? old.coverSource : 'user';
        t.coverStamp = edit.undo ? old.coverStamp : edit.id;
      }
      if (Object.keys(values).length) t.userEdited = edit.undo ? old.userEdited : true;
      t.catalogStamp = edit.id;
      return backup;
    }});
  }
  return db.commitCatalogEdit(edit.id, prepared, allowed);
}
