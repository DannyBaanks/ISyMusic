// Canciones de YouTube en la biblioteca: solo la referencia (videoId, título, canal y la dirección de la
// miniatura oficial), nunca la canción. Viven junto a las demás, con su logo, en playlists, cola y favoritos.
// Suenan con el reproductor oficial a la vista (media-router.js) y solo con internet: no se descarga nada,
// no se cachea el contenido y no suenan en segundo plano.
import { isVideoId, isChannelId, parseVideoId, PROVIDER } from './youtube-official.js';

export const YT_STORAGE = 'youtube';
export const YT_URL = 'isyyt:';
export const REFRESH_MS = 25 * 86400e3; // los datos del API se renuevan antes de los 30 días que da YouTube
const clip = (s, n) => String(s ?? '').slice(0, n);

export const isYouTube = (t) => t?.storage === YT_STORAGE;
/** Lo que recibe el reproductor en vez de un archivo; null si la canción sí está guardada. */
export const remoteURL = (t) => (isYouTube(t) && isVideoId(t.videoId) ? YT_URL + t.videoId : null);

/** Miniatura solo si viene de los servidores oficiales de YouTube. */
export function officialThumb(url) {
  try {
    const u = new URL(String(url || ''));
    return u.protocol === 'https:' && /(^|\.)ytimg\.com$/.test(u.hostname) ? u.href : null;
  } catch { return null; }
}

/** De un resultado de búsqueda a una canción de la biblioteca; null si no es un video válido. */
export function toSavedReference(track, now = Date.now()) {
  const videoId = isVideoId(track?.videoId) ? track.videoId : parseVideoId(track?.canonicalUrl || '');
  if (!videoId) return null;
  // Los canales automáticos de música se llaman «Artista - Topic»; los de disquera, «ArtistaVEVO».
  const channel = clip(track.channel?.title || track.artist || '', 200), artworkUrl = officialThumb(track.artworkUrl);
  return {
    id: `${PROVIDER}:${videoId}`, videoId, storage: YT_STORAGE, source_type: 'external', onlineOnly: true,
    title: clip(track.title || 'Video de YouTube', 300), artist: channel.replace(/ - Topic$/, '').replace(/VEVO$/, '').trim(), album: '', genre: '', year: '',
    channel: { id: isChannelId(track.channel?.id) ? track.channel.id : null, title: channel },
    duration: Number.isFinite(track.duration) ? track.duration : 0, format: 'youtube', mime: '', size: 0, folder: 'YouTube',
    hasCover: !!artworkUrl, artworkUrl, fetchedAt: now, addedAt: now, fav: false, plays: 0, lastPlayed: 0,
  };
}
/** Ficha renovada, conservando lo tuyo (favorito, escuchas, fecha). Sin `meta`: YouTube ya no la tiene. */
export function refreshed(saved, meta, now = Date.now()) {
  if (!meta) return { ...saved, gone: true, fetchedAt: now };
  const next = toSavedReference(meta, now);
  return { ...saved, title: next.title, artist: next.artist, channel: next.channel, duration: next.duration || saved.duration, artworkUrl: next.artworkUrl, hasCover: next.hasCover, fetchedAt: now, gone: false };
}
