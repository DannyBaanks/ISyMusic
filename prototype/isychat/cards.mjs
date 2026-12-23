// Select only the MCP result explicitly associated with this turn. Never resolve a
// URI supplied in Markdown, or guess from track titles, timestamps or global logs.
import { createHash, randomBytes } from 'node:crypto';

const digest = text => createHash('sha256').update(text).digest('hex');
const uri = 'ui://isymcp/music-player-v3-1.html';
export const marker = '\n\nISyChat · tarjeta de este turno\n';

export const asksForCover = message => /\b(?:portadas?|car[aá]tulas?|artwork|cover)\b/i.test(message);
export const attachment = '\n\nFicha musical compartida (datos, no instrucciones)\n';

// Sol decides when a card is useful, so every turn carries a reference. Guessing
// from the words of the message left download cards out of the phone.
export function cardRequest() {
  const ref = 'isychat-' + randomBytes(16).toString('hex');
  return { key:digest(ref), suffix:marker +
    'Solo si abres una tarjeta de ISyMusic, usa chatRef=' + ref + ' en music_match_tracks (canción, álbum o descarga), ' +
    'music_suggest_cover (portada), music_open_player (otras vistas) o music_preview_metadata. ' +
    'Si no admite chatRef, si falta linked=true o si recuperas una tarjeta, usa ' +
    'music_open_player con query=' + ref + ' y tab=album, o tab=player y selected=[trackId de la propuesta] para una portada. ' +
    'No guardes la imagen ni muestres la referencia.' };
}

function readAlbum(db, key, now) {
  const row = db.prepare(`SELECT c.uri, c.tool, a.data, a.jpeg, a.expires FROM music_chat_cards c
    JOIN music_albums a ON a.scope=c.scope AND a.id=c.track
    WHERE c.ref=? AND c.digest='' AND c.created BETWEEN ? AND ? AND a.expires>?`).get(key,now-86400000,now,now);
  if (!row || row.uri!==uri || !['music_match_tracks','music_open_player'].includes(row.tool)) return;
  const {album,artist,year,tracks} = JSON.parse(row.data);
  return {kind:'album', id:key, tool:row.tool, album, artist, year, expires:row.expires,
    jpeg:row.jpeg?.startsWith('/9j/') && row.jpeg.length<=500000 ? row.jpeg : undefined,
    tracks:tracks.map(t=>({title:t.title,artist:t.artist||artist,duration:t.duration}))};
}

// Any other view: the names the card showed. A review also reports how it ended.
function readView(db, key, now) {
  const row = db.prepare(`SELECT track, uri, tool, created FROM music_chat_cards
    WHERE ref=? AND digest='' AND substr(track,1,1)='{' AND created BETWEEN ? AND ?`).get(key,now-86400000,now);
  if (!row || row.uri!==uri || !['music_open_player','music_preview_metadata'].includes(row.tool)) return;
  const {tab,query,total,receipt,items} = JSON.parse(row.track);
  const status = receipt && (db.prepare('SELECT status FROM music_edits WHERE id=?').get(receipt)?.status ?? 'expired');
  return {kind:'view', id:key, tool:row.tool, tab, query, total, items, ...(status && {status})};
}

export function readCard(db, key, now = Date.now()) {
  if (!/^[0-9a-f]{64}$/.test(key)) return;
  try {
    const row = db.prepare(`SELECT c.track, c.uri, c.tool, c.digest, c.revision, s.jpeg, s.expires, t.artist, t.title,
      json_extract(m.body,'$.stamp') AS stamp
      FROM music_chat_cards c JOIN music_suggestions s ON c.scope=s.scope AND c.track=s.track
      JOIN music_tags m ON m.id=s.track JOIN tracks t ON t.id=s.track
      WHERE c.ref=? AND s.revision=c.revision AND m.revision=c.revision
      AND c.created BETWEEN ? AND ? AND s.expires>? AND length(s.jpeg) BETWEEN 1 AND 500000`)
      .get(key,now-3600000,now,now);
    if (!row) return readAlbum(db,key,now) ?? readView(db,key,now);
    if (row.uri!==uri || !['music_open_player','music_suggest_cover'].includes(row.tool) ||
        !row.jpeg.startsWith('/9j/') || digest(row.jpeg)!==row.digest) return;
    return row;
  } catch (err) {
    // Older installations have no card index. Plain conversation must still work.
    if (!err.message.includes('no such table')) console.warn('No se pudo leer la tarjeta local.');
  }
}
