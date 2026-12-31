// Lector mínimo de metadatos: MP4/M4A (átomos iTunes) e ID3v2 (MP3).
// Lee sólo los trozos necesarios del File (no carga el audio entero).

const td = (enc) => new TextDecoder(enc);
const latin1 = (u8) => td('latin1').decode(u8);

export const META_LIMITS = Object.freeze({
  maxAtomOrTagBytes: 16 * 1024 * 1024,
  maxArtworkBytes: 8 * 1024 * 1024,
  maxAtomsOrFrames: 4096,
});
class MetadataLimitError extends Error {}

async function slice(file, a, b) {
  return new Uint8Array(await file.slice(a, b).arrayBuffer());
}
const u32 = (u8, o) => ((u8[o] << 24) | (u8[o + 1] << 16) | (u8[o + 2] << 8) | u8[o + 3]) >>> 0;

// ---------- MP4 ----------
async function findTopAtom(file, name) {
  let off = 0, atoms = 0;
  while (off + 8 <= file.size) {
    if (++atoms > META_LIMITS.maxAtomsOrFrames) throw new MetadataLimitError('Demasiados átomos MP4');
    const h = await slice(file, off, off + 16);
    let size = u32(h, 0);
    const type = latin1(h.subarray(4, 8));
    let hdr = 8;
    if (size === 1) { size = u32(h, 8) * 2 ** 32 + u32(h, 12); hdr = 16; }
    else if (size === 0) size = file.size - off;
    if (!Number.isSafeInteger(size) || size < hdr || size > file.size - off) return null;
    if (type === name) return { off, size, hdr };
    off += size;
  }
  return null;
}

function* children(u8, start, end) {
  let o = start, atoms = 0;
  while (o + 8 <= end) {
    if (++atoms > META_LIMITS.maxAtomsOrFrames) throw new MetadataLimitError('Demasiados átomos MP4');
    const size = u32(u8, o);
    const type = latin1(u8.subarray(o + 4, o + 8));
    if (size < 8 || o + size > end) return;
    yield { type, start: o + 8, end: o + size };
    o += size;
  }
}
function child(u8, start, end, type) {
  for (const c of children(u8, start, end)) if (c.type === type) return c;
  return null;
}

async function readMP4(file) {
  const moovH = await findTopAtom(file, 'moov');
  if (!moovH) return null;
  if (moovH.size > META_LIMITS.maxAtomOrTagBytes) throw new MetadataLimitError('Metadatos MP4 demasiado grandes');
  const u8 = await slice(file, moovH.off, moovH.off + moovH.size);
  const out = {};
  const s = moovH.hdr, e = u8.length;
  const mvhd = child(u8, s, e, 'mvhd');
  if (mvhd) {
    const v = u8[mvhd.start];
    if (v === 1) {
      const ts = u32(u8, mvhd.start + 20);
      const dur = u32(u8, mvhd.start + 24) * 2 ** 32 + u32(u8, mvhd.start + 28);
      if (ts) out.duration = dur / ts;
    } else {
      const ts = u32(u8, mvhd.start + 12);
      const dur = u32(u8, mvhd.start + 16);
      if (ts) out.duration = dur / ts;
    }
  }
  const udta = child(u8, s, e, 'udta');
  const meta = udta && child(u8, udta.start, udta.end, 'meta');
  const ilst = meta && child(u8, meta.start + 4, meta.end, 'ilst');
  if (ilst) {
    const keys = { '\xa9nam': 'title', '\xa9ART': 'artist', '\xa9alb': 'album', aART: 'albumArtist', '\xa9gen': 'genre', '\xa9day': 'year' };
    for (const item of children(u8, ilst.start, ilst.end)) {
      const data = child(u8, item.start, item.end, 'data');
      if (!data) continue;
      const kind = u32(u8, data.start) & 0xffffff;
      const payload = u8.subarray(data.start + 8, data.end);
      if (item.type === 'covr') {
        if (payload.byteLength > META_LIMITS.maxArtworkBytes) throw new MetadataLimitError('Portada incrustada demasiado grande');
        out.cover = new Blob([payload.slice()], { type: kind === 14 ? 'image/png' : 'image/jpeg' });
      } else if (item.type === '\xa9gen') {
        for (const d of children(u8, item.start, item.end)) {
          if (d.type !== 'data') continue;
          const text = td('utf-8').decode(u8.subarray(d.start + 8, d.end)).trim();
          if (text) out.genre = out.genre ? out.genre + ', ' + text : text;
        }
      } else if (item.type === 'gnre' && payload.length >= 2) {
        // Género numérico de MP4: índice ID3v1 + 1.
        out.numericGenre = ID3V1_GENRES[((payload[0] << 8) | payload[1]) - 1];
      } else if ((item.type === 'trkn' || item.type === 'disk') && payload.length >= 4) {
        out[item.type === 'trkn' ? 'trackNo' : 'discNo'] = (payload[2] << 8) | payload[3];
      } else if (keys[item.type]) {
        out[keys[item.type]] = td('utf-8').decode(payload).trim();
      }
    }
  }
  if (!out.genre) out.genre = out.numericGenre;
  return out;
}

// ---------- ID3v2 ----------
const readSyncsafe = (u8, o) => {
  if (!u8 || o < 0 || o + 4 > u8.length) return -1;
  const b0 = u8[o], b1 = u8[o + 1], b2 = u8[o + 2], b3 = u8[o + 3];
  if ((b0 | b1 | b2 | b3) & 0x80) return -1;
  return ((b0 << 21) | (b1 << 14) | (b2 << 7) | b3) >>> 0;
};

// Géneros numéricos de ID3v1 (con las ampliaciones de Winamp), que muchos archivos aún guardan
// en TCON como "(17)" o "17", y en MP4 en el átomo gnre.
const ID3V1_GENRES = [
  'Blues','Classic Rock','Country','Dance','Disco','Funk','Grunge','Hip-Hop',
  'Jazz','Metal','New Age','Oldies','Other','Pop','R&B','Rap',
  'Reggae','Rock','Techno','Industrial','Alternative','Ska','Death Metal','Pranks',
  'Soundtrack','Euro-Techno','Ambient','Trip-Hop','Vocal','Jazz+Funk','Fusion','Trance',
  'Classical','Instrumental','Acid','House','Game','Sound Clip','Gospel','Noise',
  'Alternative Rock','Bass','Soul','Punk','Space','Meditative','Instrumental Pop','Instrumental Rock',
  'Ethnic','Gothic','Darkwave','Techno-Industrial','Electronic','Pop-Folk','Eurodance','Dream',
  'Southern Rock','Comedy','Cult','Gangsta','Top 40','Christian Rap','Pop/Funk','Jungle',
  'Native American','Cabaret','New Wave','Psychedelic','Rave','Showtunes','Trailer','Lo-Fi',
  'Tribal','Acid Punk','Acid Jazz','Polka','Retro','Musical','Rock & Roll','Hard Rock',
  'Folk','Folk-Rock','National Folk','Swing','Fast Fusion','Bebop','Latin','Revival',
  'Celtic','Bluegrass','Avantgarde','Gothic Rock','Progressive Rock','Psychedelic Rock','Symphonic Rock','Slow Rock',
  'Big Band','Chorus','Easy Listening','Acoustic','Humour','Speech','Chanson','Opera',
  'Chamber Music','Sonata','Symphony','Booty Bass','Primus','Porn Groove','Satire','Slow Jam',
  'Club','Tango','Samba','Folklore','Ballad','Power Ballad','Rhythmic Soul','Freestyle',
  'Duet','Punk Rock','Drum Solo','A Cappella','Euro-House','Dance Hall','Goa','Drum & Bass',
  'Club-House','Hardcore','Terror','Indie','Britpop','Punk','Polsk Punk','Beat',
  'Christian Gangsta Rap','Heavy Metal','Black Metal','Crossover','Contemporary Christian','Christian Rock','Merengue','Salsa',
  'Thrash Metal','Anime','J-Pop','Synthpop',
];

/** Convierte un género de etiqueta a texto: "(17)" → "Rock", "(17)Indie" → "Indie", "RX" → "Remix". */
export function normalizeGenre(raw) {
  const parts = String(raw || '').split('\u0000').map((x) => x.trim()).filter(Boolean);
  const names = [];
  for (let part of parts) {
    let refined = '';
    const m = /^((?:\(\d+\)|\(RX\)|\(CR\))+)(.*)$/.exec(part);
    if (m) {
      refined = m[2].replace(/^\(\(/, '(').trim();
      if (!refined) {
        for (const [, code] of m[1].matchAll(/\((\d+|RX|CR)\)/g)) {
          const label = normalizeGenre(code);
          if (label && !names.includes(label)) names.push(label);
        }
        continue;
      }
    }
    const name = refined || (part === 'RX' ? 'Remix' : part === 'CR' ? 'Cover' : /^\d+$/.test(part) ? ID3V1_GENRES[Number(part)] || '' : part);
    if (name && !names.includes(name)) names.push(name);
  }
  return names.join(', ');
}

// Unificar etiquetas para Discovery sin cambiar la ortografía que muestra la biblioteca.
export const genreKey = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export function genreNames(raw) {
  const unique = new Map();
  for (const part of String(raw || '').split(/[\0,;|]|\s+\/\s+/)) {
    const name = part.trim().replace(/\s+/g, ' ');
    const key = genreKey(name);
    if (key && !unique.has(key)) unique.set(key, name);
  }
  return [...unique.values()];
}

export function genreIndex(tracks) {
  const groups = new Map(), missing = [];
  for (const t of tracks) {
    const names = genreNames(t.genre);
    if (!names.length) missing.push(t);
    for (const name of names) {
      const key = genreKey(name);
      if (!groups.has(key)) groups.set(key, { key, name, tracks: [] });
      groups.get(key).tracks.push(t);
    }
  }
  return { groups, missing };
}

function decText(enc, u8, multiple = false) {
  let s;
  if (enc === 0) s = latin1(u8);
  else if (enc === 1) s = td('utf-16').decode(u8);
  else if (enc === 2) s = td('utf-16be').decode(u8);
  else s = td('utf-8').decode(u8);
  return (multiple ? s : s.split('\0')[0]).replace(/\0+$/, '').trim();
}

async function readID3(file) {
  if (file.size < 10) return null;
  const h = await slice(file, 0, 10);
  if (h.length < 10 || latin1(h.subarray(0, 3)) !== 'ID3') return null;
  const ver = h[3];
  if (ver !== 3 && ver !== 4) return null;
  const size = readSyncsafe(h, 6);
  if (size < 0 || 10 + size > file.size) return null;
  if (size > META_LIMITS.maxAtomOrTagBytes) throw new MetadataLimitError('Etiqueta ID3 demasiado grande');
  const u8 = await slice(file, 10, 10 + size);
  const out = {};
  const map = { TIT2: 'title', TPE1: 'artist', TALB: 'album', TPE2: 'albumArtist', TCON: 'genre', TYER: 'year', TDRC: 'year', TRCK: 'trackNo', TPOS: 'discNo' };
  let o = 0, frames = 0;
  while (o + 10 <= u8.length) {
    if (++frames > META_LIMITS.maxAtomsOrFrames) throw new MetadataLimitError('Demasiadas tramas ID3');
    const id = latin1(u8.subarray(o, o + 4));
    if (!/^[A-Z0-9]{4}$/.test(id)) break;
    const fs = ver === 4 ? readSyncsafe(u8, o + 4) : u32(u8, o + 4);
    if (fs < 0) break;
    const next = o + 10 + fs;
    if (next <= o || next > u8.length) break;
    const body = u8.subarray(o + 10, next);
    if (id === 'TCON' && body.length) {
      const genre = decText(body[0], body.subarray(1), true);
      out.genre = out.genre ? out.genre + '\0' + genre : genre;
    } else if (map[id] && body.length > 0) out[map[id]] = decText(body[0], body.subarray(1));
    else if (id === 'APIC' && !out.cover && body.length > 4) {
      const enc = body[0];
      let p = 1; while (p < body.length && body[p] !== 0) p++;
      const mime = latin1(body.subarray(1, p)) || 'image/jpeg';
      p += 2; // \0 + picture type
      if (enc === 1 || enc === 2) { while (p + 1 < body.length && !(body[p] === 0 && body[p + 1] === 0)) p += 2; p += 2; }
      else { while (p < body.length && body[p] !== 0) p++; p++; }
      if (p < body.length) {
        if (body.length - p > META_LIMITS.maxArtworkBytes) throw new MetadataLimitError('Portada incrustada demasiado grande');
        out.cover = new Blob([body.slice(p)], { type: mime.includes('/') ? mime : 'image/' + mime.toLowerCase() });
      }
    }
    o = next;
  }
  if (out.genre) out.genre = normalizeGenre(out.genre) || undefined;
  return out;
}

// ---------- Nombre físico -> presentación ----------
// Strip identifiers, but keep version labels such as [Instrumental] and [Acoustic].
const bracketId = /\s*\[(?:(?=[a-zA-Z0-9_-]*[0-9_-])[a-zA-Z0-9_-]{6,}|[a-zA-Z0-9_-]{11}|[0-9a-fA-F]{12,})\]/g;
// "Kensuke Ushio - HIS Heart [dQw4w9WgXcQ] (1).m4a" -> {artist, title}
export function parseFileName(name) {
  let base = name.replace(/\.[a-z0-9]{2,4}$/i, '');
  base = base
    .replace(bracketId, '')       // [id youtube / fingerprint]
    .replace(/\s*\{[0-9a-f]{6,}\}/gi, '')
    .replace(/\s*[_-]?[0-9a-f]{12,}$/i, '')          // sufijo hash
    .replace(/\s*\((\d{1,2})\)$/, '')                // sufijo colisión (1)
    .replace(/\s*~\d{1,2}$/, '')
    .replace(/_/g, ' ')
    .trim();
  // A numeric prefix is an index only when an artist/title pair follows.
  base = base.replace(/^\d{1,3}\s+[-–—]\s+(?=.+?\s+[-–—]\s+.+)/, '');
  const m = base.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  return m ? { artist: m[1].trim(), title: m[2].trim() } : { title: base };
}

export function cleanTitle(s) {
  return s ? s.replace(bracketId, '').trim() : s;
}

// Only infer a credit from a complete pair. Never mix conflicting artists or titles.
export function filenameCredit(t) {
  if (t.userEdited || !t.fileName || /[\\/]/.test(t.fileName)) return;
  const pair = parseFileName(t.fileName);
  if (!pair.artist || !pair.title) return;
  const title = t.title?.trim(), artist = t.artist?.trim();
  const legacy = /^\d{1,3}$/.test(artist) && t.fileName.startsWith(artist + ' ') &&
    title === pair.artist + ' - ' + pair.title;
  const weakTitle = !title || /^(?:track\s*\d+|pista\s*\d+|sin título|unknown title)$/i.test(title);
  const weakArtist = !artist || /^(?:unknown(?: artist)?|artista desconocido|desconocido)$/i.test(artist);
  if (legacy || ((weakTitle || weakArtist) && (weakArtist || artist === pair.artist) &&
      (weakTitle || title === pair.title))) return pair;
}

// "3/12" -> 3. Zero means the file was read and carries no usable number.
const position = (v) => { const n = parseInt(v, 10); return n > 0 && n < 10000 ? n : 0; };

// ---------- Álbumes ----------
const NAMES = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
export function albumOrder(a, b) {
  return (a.discNo || 1) - (b.discNo || 1) || (a.trackNo || Infinity) - (b.trackNo || Infinity) ||
    NAMES.compare(a.fileName || '', b.fileName || '') || NAMES.compare(a.title || '', b.title || '');
}
// Only used to compare credits: "Banda feat. Ana" belongs to the album by "Banda".
const leadArtist = (t) => genreKey((t.albumArtist || t.artist || '').trim())
  .split(/\s*(?:[,;/&]|[([]?\b(?:feat|ft|featuring)\b\.?|\sx\s)\s*/)[0].trim();

// Without an album artist tag, a compilation looks like several albums with one
// title. Track numbers tell them apart: a compilation does not repeat positions.
function isCompilation(groups) {
  const tracks = groups.flat(), seen = new Set();
  let numbered = true;
  for (const t of tracks) {
    if (!t.trackNo) { numbered = false; continue; }
    const place = (t.discNo || 1) + '/' + t.trackNo;
    if (seen.has(place)) return false;
    seen.add(place);
  }
  return groups.length > 2 || (numbered && new Set(tracks.map((t) => t.year).filter(Boolean)).size < 2);
}

/** Álbumes de la biblioteca, con sus pistas en orden: [{ key, name, artist, tracks }]. */
export function albumGroups(tracks) {
  const titles = new Map();
  for (const t of tracks) {
    if (!t.album) continue;
    if (!titles.has(t.album)) titles.set(t.album, new Map());
    const leads = titles.get(t.album), lead = leadArtist(t);
    if (!leads.has(lead)) leads.set(lead, []);
    leads.get(lead).push(t);
  }
  const albums = [];
  for (const [name, leads] of titles) {
    const unknown = leads.get('');
    if (unknown && leads.size === 2) {
      leads.delete('');
      leads.values().next().value.push(...unknown);
    }
    const loose = [...leads].filter(([, ts]) => !ts.some((t) => t.albumArtist));
    if (loose.length > 1 && isCompilation(loose.map(([, ts]) => ts))) {
      for (const [lead] of loose) leads.delete(lead);
      leads.set('*', loose.flatMap(([, ts]) => ts));
    }
    for (const [lead, ts] of leads) {
      ts.sort(albumOrder);
      const credit = ts.find((t) => t.albumArtist)?.albumArtist || ts.find((t) => genreKey(t.artist || '') === lead)?.artist || ts[0].artist;
      albums.push({ key: JSON.stringify([name, lead]), name, artist: lead === '*' ? 'Varios artistas' : credit || '', tracks: ts });
    }
  }
  return albums.sort((a, b) => NAMES.compare(a.name, b.name) || NAMES.compare(a.artist, b.artist));
}

/** Álbum al que pertenece una pista, o undefined. */
export const albumOf = (tracks, song) => song.album ? albumGroups(tracks.filter((t) => t.album === song.album))
  .find((g) => g.tracks.some((t) => t === song || (t.id !== undefined && t.id === song.id))) : undefined;

export async function readMeta(file) {
  let tags = null;
  try {
    tags = (await readID3(file)) || (/\.(m4a|mp4|m4b|aac|alac|mov)$/i.test(file.name) || /mp4|m4a/.test(file.type) ? await readMP4(file) : null);
  } catch (e) { if (e instanceof MetadataLimitError) throw e; tags = null; }
  tags = tags || {};
  if (!tags.genre && file.size >= 128 && /\.mp3$/i.test(file.name)) {
    const tail = await slice(file, file.size - 128, file.size).catch(() => null);
    if (tail && latin1(tail.subarray(0, 3)) === 'TAG') tags.genre = ID3V1_GENRES[tail[127]];
  }
  const fromName = parseFileName(file.name);
  const credit = filenameCredit({ ...tags, fileName:file.name });
  return {
    title: credit?.title || cleanTitle(tags.title) || fromName.title || file.name,
    artist: credit?.artist || tags.artist?.trim() || fromName.artist || '',
    filenameFallback: !!credit,
    album: tags.album || '',
    albumArtist: tags.albumArtist || '',
    genre: genreNames(tags.genre).join(', '),
    year: tags.year || '',
    duration: tags.duration || 0,
    cover: tags.cover && tags.cover.size > 100 ? tags.cover : null,
    trackNo: position(tags.trackNo),
    discNo: position(tags.discNo),
    tagged: !!(tags.title || tags.artist),
  };
}

/** Ejecuta el lector acotado fuera del hilo de la interfaz para archivos recién seleccionados. */
export function readMetaInWorker(file, { WorkerClass = globalThis.Worker } = {}) {
  if (typeof WorkerClass !== 'function') return Promise.reject(new Error('Este navegador no permite leer metadatos de forma segura'));
  const worker = new WorkerClass(new URL('./meta-worker.js', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (value, error) => {
      if (done) return;
      done = true;
      worker.terminate();
      if (error) reject(new Error(error)); else resolve(value);
    };
    worker.onmessage = ({ data }) => data?.error ? finish(null, data.error) : finish(data?.meta);
    worker.onerror = (event) => { event?.preventDefault?.(); finish(null, event?.message || 'No se pudieron leer los metadatos'); };
    try { worker.postMessage({ file }); }
    catch (error) { finish(null, error?.message || String(error)); }
  });
}
