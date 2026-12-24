// Biblioteca de YouTube guardada: solo la referencia, nunca la canción.
// Se guarda videoId + metadatos oficiales (título, canal, miniatura) marcados como
// YouTube/en línea. Reproducir exige conexión y lo hace el reproductor oficial visible
// (IFrame API) en primer plano: no se descarga audio ni video, no se cachea el
// contenido y no suena en segundo plano. Sin conexión, la ficha lo dice tal cual.
import { isVideoId, isChannelId, parseVideoId, PROVIDER } from './youtube-official.js';

export const YT_LIBRARY_KEY = 'youtubeLibrary.v1';
export const YT_OFFLINE_MESSAGE = 'Esta canción de YouTube necesita conexión: no está descargada. Tu biblioteca local sí suena sin internet.';
const MAX_SAVED = 500;
const clip = (s, n) => String(s ?? '').slice(0, n);

/** Miniatura solo si viene de los servidores oficiales de YouTube. */
function officialThumb(url) {
  try {
    const u = new URL(String(url || ''));
    return u.protocol === 'https:' && /(^|\.)ytimg\.com$/.test(u.hostname) ? u.href : null;
  } catch { return null; }
}

/** Referencia guardable de una pista de YouTube; null si no es un video válido. */
export function toSavedReference(track, at = new Date().toISOString()) {
  const videoId = isVideoId(track?.videoId) ? track.videoId : parseVideoId(track?.canonicalUrl || '');
  if (!videoId) return null;
  return {
    id: `${PROVIDER}:${videoId}`,
    videoId,
    title: clip(track.title || '(sin título)', 300),
    artist: clip(track.channel?.title || track.artist || '', 200),
    album: '',
    channel: { id: isChannelId(track.channel?.id) ? track.channel.id : null, title: clip(track.channel?.title || track.artist || '', 200) },
    duration: Number.isFinite(track.duration) ? track.duration : 0,
    source_type: 'external',
    owner: 'external_provider',
    storage: null,               // sin archivo: nada descargado
    onlineOnly: true,            // solo con conexión, por el reproductor oficial
    hasCover: !!officialThumb(track.artworkUrl),
    artworkUrl: officialThumb(track.artworkUrl),
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
    savedAt: at,
  };
}

/** ¿Se puede reproducir ahora? Solo en línea; sin conexión se explica, no se intenta. */
export function youtubePlaybackState(online) {
  return online === false ? { ok: false, code: 'OFFLINE', message: YT_OFFLINE_MESSAGE } : { ok: true };
}

export function createYoutubeLibrary(db) {
  const all = async () => {
    const v = await db.get('kv', YT_LIBRARY_KEY).catch(() => null);
    return (Array.isArray(v) ? v : []).map((t) => toSavedReference(t, t?.savedAt)).filter(Boolean);
  };
  return {
    list: all,
    async has(videoId) { return (await all()).some((t) => t.videoId === videoId); },
    /** Guarda (o refresca) la referencia. Devuelve la ficha guardada o null si no es válida. */
    async save(track) {
      const ref = toSavedReference(track);
      if (!ref) return null;
      const rest = (await all()).filter((t) => t.videoId !== ref.videoId);
      await db.put('kv', [ref, ...rest].slice(0, MAX_SAVED), YT_LIBRARY_KEY);
      return ref;
    },
    async remove(videoId) {
      const rest = (await all()).filter((t) => t.videoId !== videoId);
      await db.put('kv', rest, YT_LIBRARY_KEY);
      return rest;
    },
  };
}
