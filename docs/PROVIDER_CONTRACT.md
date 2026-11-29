# Contrato de proveedor multimedia — reconciliación `music-provider.v1`

Estado: **INFERRED** (derivado de código en disco, no de ejecución en dispositivo).
Fecha: 2026-11-29. Fuentes verificadas:
`ISyWebKit/Core/Bridge/ProviderBridge.swift`, `ISyWebKit/Core/Bridge/ProviderEvent.swift`,
`ISyWebKit/Tests/ISyWebKitCoreTests/Fixtures/expected_contract.json`,
`ISyMusic/web/app.js` (track local), `ISyMusic/web/db.js` (almacenes).

## 1. Por qué no se propone un contrato nuevo

`music-provider.v1` **ya está implementado** en ISyWebKit y ya tiene fixture de contrato
(`expected_contract.json`, 33/33 tests en Linux). Crear otro sería duplicar. Lo que falta es
**reconciliar** ese contrato con la forma real del track de ISyMusic, que hoy asume archivo local.

## 2. Forma real del track local (ISyMusic)

Tal como se construye al importar (`web/app.js`, importador):

```js
{
  id, title, artist, album, albumArtist, genre, year,
  duration, format, mime, size, fileName, folder,
  hasCover, addedAt, storage,   // storage: 'opfs' | 'idb'
  fav, plays, lastPlayed, sourceId
}
```

Clave: `id` es **siempre** una clave de `tracks` en IndexedDB, y `storage` dice de dónde sale
el audio. `loadAudio(t)` resuelve OPFS o Blob. **No existe hoy ningún campo que distinga
"canción local" de "canción externa"**, y `loadTrack()` hace `await loadAudio(t)` sin condición.

## 3. Punto mínimo de divergencia (§5 del COMPOSE)

Un único punto asume "todo es archivo local": `loadTrack()` en `web/app.js`.

```
if (loadedId !== t.id) {
  const f = await loadAudio(t);        // <-- asume archivo
  if (!f) throw new Error('El archivo ya no está en el almacenamiento de la app');
  ...
}
```

La modificación mínima es **una rama por `owner`**, no una reescritura:

- `owner === 'local'` → ruta actual intacta (offline preservado, §10)
- `owner === 'external_provider'` → no se toca `audio.src`; el estado lo emite el proveedor

## 4. Contrato reconciliado

Se conserva `schema`, `provider`, `playback`, `capabilities` del contrato existente de
ISyWebKit. Se añade `source_type` (ya presente en el JSON del COMPOSE) y se alinea `track`
con los nombres reales de ISyMusic para que la conversión sea directa, sin traducción.

```json
{
  "schema": "music-provider.v1",
  "provider": "youtube_music",
  "source_type": "external",
  "track": {
    "id": null,
    "title": null,
    "artist": null,
    "album": null,
    "artwork_url": null,
    "canonical_url": null,
    "duration_ms": null
  },
  "playback": {
    "owner": "external_provider",
    "state": "unknown",
    "position_ms": null
  },
  "capabilities": {
    "search": true,
    "metadata": true,
    "play": false,
    "pause": false,
    "seek": false,
    "next": false,
    "previous": false,
    "offline": false,
    "audio_analysis": false
  }
}
```

### 4.1 Mapeo track externo → track ISyMusic

| Contrato | Track ISyMusic | Nota |
|---|---|---|
| `track.id` | `id` | externo: prefijo `ytm:` para no colisionar con claves de IndexedDB |
| `track.title` | `title` | directo |
| `track.artist` | `artist` | directo |
| `track.album` | `album` | directo |
| `track.artwork_url` | `hasCover` + portada | externo guarda URL, no blob |
| `track.duration_ms` | `duration` | **ms → segundos** (ISyMusic usa segundos) |
| `track.canonical_url` | — | nuevo, solo externo |
| `playback.owner` | — | nuevo: `local` \| `external_provider` |
| `source_type` | `storage` | `local`↔`opfs`/`idb`, `external`↔nuevo |

`id` con prefijo es deliberado: evita que un `put('tracks', …)` externo sobrescriba una
canción local cuyo id coincida.

### 4.2 Capacidades: verificadas, no deseadas (§6)

Las del fixture real de ISyWebKit: `search: true`, `metadata: true`, el resto `false`.
`play/pause/seek/next/previous` siguen en `false` porque **no hay control verificado
del reproductor de YouTube Music** desde el contenedor. `offline` es `false` por definición
del proveedor. `audio_analysis` es `false`: no hay muestras de audio autorizadas (§10).

Cualquier `true` nuevo exige evidencia en dispositivo. Una compilación no lo demuestra (§14).

## 5. Eventos (ya existen en ISyWebKit)

`Core/Bridge/ProviderEvent.swift` ya define, con `seq` y `timestampMS`:

```
provider.ready · provider.error · track.changed
metadata.updated · playback.changed · capabilities.changed
```

Falta `search.results` (el COMPOSE lo pide). Es el único evento por añadir. `seq` permite
detectar pérdidas; conviene conservarlo en el lado JS.

## 6. Invariantes que la integración no puede romper (§10)

1. Reproducción local offline: la rama `local` no cambia ni un byte.
2. `playList/next/prev/toggle` siguen operando sobre `S.queue` de ids locales.
3. `Media Session` sigue reflejando solo la canción local activa, salvo que se decida lo
   contrario con evidencia (hoy `setMediaSession(t)` asume track local con portada blob).
4. Nunca dos reproducciones simultáneas: al pasar a `external_provider`, `audio.pause()`.
5. DSP/EQ no se aplica a audio externo (no hay muestras autorizadas).
6. La PWA sigue funcionando sin bridge nativo (§9).

## 7. Lo que este documento NO afirma

- No afirma que YouTube Music funcione en el dispositivo: **NOT_DEMONSTRATED** (§12/§14).
- No afirma que `search`/`metadata` funcionen contra el sitio real: los selectores de
  `PageScript.swift` no se han validado contra `music.youtube.com` (Fase C pendiente).
- No propone el empaquetador PWA→IPA: es infraestructura de otro responsable (§8).

Evidencia en disco: `swift test` → 33/33 en `ISyWebKit` (2026-11-29).
