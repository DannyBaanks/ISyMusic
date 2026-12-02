# ISyMusic

Reproductor de música offline, instalable como PWA en iPhone. Gratis, sin anuncios, sin cuentas, sin servidores imprescindibles.

**Abrir:** https://dannybaanks.github.io/ISyMusic/ → Safari → Compartir → *Añadir a pantalla de inicio*.

Nació como frontend de [iLoader Music](https://github.com/nab138/iloader) (que lleva las canciones al iPhone), pero no lo necesita:
importa cualquier audio desde Archivos.

Stack: HTML + CSS + JS vanilla (módulos ES), cero dependencias de runtime. Único paso de build: estampar la identidad (`scripts/stamp-build.mjs`) en GitHub Actions.

| Archivo | Qué hace |
|---|---|
| `web/index.html` / `app.css` | Shell, tabs (Inicio · Biblioteca · Buscar · Ajustes), minirreproductor y reproductor completo |
| `web/app.js` | Estado, vistas, cola/aleatorio/repetir, favoritos, playlists, Media Session, import, respaldo |
| `web/meta.js` | Lector de tags MP4/M4A (iTunes `ilst`, `covr`, `mvhd`) e ID3v2 (MP3, `APIC`); limpia `[id]`, `(1)` del nombre |
| `web/db.js` | Catálogo en IndexedDB; audio en OPFS si Safari permite escribir, si no Blob en IndexedDB (nunca en ambos) |
| `web/sw.js` | Una caché por build (`isymusic-shell-<versión>-<sha>`), con SHA-256 por recurso en builds publicados; solo intercepta su scope; nunca toca el audio |
| `web/build-info.js` · `build.json` | Identidad del build (versión, SHA, fecha, caché). En el repo vale `dev`; CI la estampa con el SHA publicado |
| `web/update.js` | Ciclo de actualización push-based: build activo / en espera / publicado, aplicación segura |
| `web/playback.js` | Cargador con generaciones (la última intención gana), errores tipados, detección de contenedor, diagnóstico |
| `web/orb.js` | Visualizador "Bola" V2: consume el `AnalyserNode` del DSP, ≤30 Hz, sin asignaciones por frame |
| `web/enrich.js` · `itunes.js` · `sources.js` | Metadatos y portadas: MusicBrainz + Cover Art Archive primero; si no hay coincidencia clara o falta portada, iTunes Search API (Apple, desactivable en Ajustes → Metadatos). Solo envía título, artista y duración |
| `web/importer.js` · `mb-cache.js` | Importación exclusiva con reversión; caché persistente de MusicBrainz (TTL + límite) |

## Desarrollo local / probar con tu propio HTTPS

Safari exige **HTTPS** (contexto seguro) para Service Worker, OPFS y `crypto.subtle`. Una IP local por HTTP no sirve.
Opción sin servicios nuevos (Tailscale ya está en el iPhone):

```bash
cd web
python3 -m http.server 8642 --bind 127.0.0.1
tailscale serve --bg 8642          # https://<máquina>.<tailnet>.ts.net  (solo tu tailnet)
```

En el iPhone: abrir esa URL en Safari → Compartir → **Añadir a pantalla de inicio** → abrir desde el icono →
Ajustes → Importar música → en Archivos, carpeta `Música` → Seleccionar → todo.

> ⚠ El almacenamiento va ligado al **origen** (la URL). Si cambias de dominio/puerto, la biblioteca no se ve
> desde el nuevo. Decide la URL definitiva antes de importar las 180 canciones.

Una vez importadas, la app funciona sin red y sin que la PC esté encendida.

## Integración con iOS (lo que da la web)
- **DSP, ecualizador y visualizador están deshabilitados en la PWA** (`FEATURES.dsp = false`) por problemas de audio al volver a la app en iPhone. Su código y ajustes se conservan para trabajo futuro; no hay botón para activarlos en la PWA publicada.
- Media Session: título, artista, álbum y portada en pantalla de bloqueo / Centro de control; play, pausa,
  anterior, siguiente, barra de posición (`setPositionState`).
- Standalone, status bar translúcida, safe areas, `prefers-reduced-motion`.
- Lo que NO da una PWA: aparecer dentro de la app Música, Siri, CarPlay, widgets. Eso exige app nativa.

## V2 — Estabilidad, diagnóstico y observabilidad (2026-11-30)
- **Ajustes → App**: versión, SHA corto, fecha del build, caché activa, estado del Service Worker, instalación, almacenamiento (OPFS/IndexedDB) y motor de audio real (HTMLAudioElement directo o Web Audio DSP). Botones *Buscar actualizaciones* y *Copiar diagnóstico*; historial local de errores (máx. 30).
- **Actualizaciones**: el SW nuevo queda en espera; aviso discreto *Versión nueva lista · Aplicar*. Al aplicar se guardan cola, pista, posición y si sonaba; IndexedDB y OPFS no se tocan. Al abrir la app (sin reproducción ni importación) se aplica sola. Desde v1..v7 se migra automáticamente.
- **Errores de reproducción tipados** con panel discreto: mensaje humano, detalles técnicos plegables, *Reintentar*, *Probar en modo directo* (si DSP), *Copiar diagnóstico*.
- **Concurrencia**: generaciones de carga; audio, portada, metadatos, Media Session, estadísticas y restauración de posición pertenecen a la misma pista vigente.
- **Bola V2 / DSP**: código conservado, pero deshabilitado en la PWA; las capturas históricas pueden mostrar opciones que ya no están disponibles.
- Informe completo: `docs/V2-REPORT.md`. Capturas: `docs/v2/`.

## Estado de evidencia (2026-11-29)
| Punto | Estado |
|---|---|
| Parser M4A (tags + portada + duración) y MP3 (ID3) con archivos generados por ffmpeg | DEMONSTRATED (node) |
| Bola reactiva FFT (consume el DSP existente, sin otro AudioContext) | DEMONSTRATED (6 tests puros); UI física en iPhone NOT_DEMONSTRATED |
| Sintaxis de todos los módulos | DEMONSTRATED (`node --check`) |
| UI en navegador de escritorio | NOT_DEMONSTRATED (no se abrió aún) |
| Instalación, import, reproducción, bloqueo, controles de pantalla de bloqueo, modo avión en iPhone físico | NOT_DEMONSTRATED — checklist §13 del compose pendiente |
| Reproducción en segundo plano y salto automático a la siguiente con pantalla bloqueada | NOT_DEMONSTRATED (iOS suele permitirlo en PWA con `<audio>`; hay que probarlo) |

## Decisiones
- Identidad = SHA-256 del archivo → reimportar lo mismo no duplica. Remix/live/remaster tienen otro archivo y otro
  título: nunca se fusionan. "Posibles duplicados" (mismo título+artista, archivo distinto) solo se muestran.
- El nombre visible sale de los tags; si no hay, del nombre físico sin `[id]`, hashes ni sufijos de colisión.
- Sin portada → portada generada (color estable por álbum/artista + iniciales en monospace). No inventa metadatos.
- El respaldo JSON incluye registros del catálogo, playlists e historial, pero **no audio ni imágenes de portada**. La restauración actual es parcial: para pistas ya importadas aplica favorito y máximo de reproducciones; añade playlists con ID nuevo y combina historial. No restaura ediciones ni el resto de estadísticas, no fusiona playlists existentes y no aplica automáticamente pistas faltantes. Importa primero los archivos originales y después restaura; conserva el respaldo y los archivos originales. No es una copia completa de la biblioteca.
- Hash: lee el archivo completo en memoria una vez por import (uno a la vez). Para archivos muy grandes sería mejor un hash incremental.

## Pendiente
- Portada Viva tras ~50 reproducciones: pendiente. El contador `plays` ya registra sesiones (30 s de escucha real o pista terminada), pero aún no hay disparador de generación. El relay actual solo reenvía `POST /v1/chat/completions`; no ofrece generación de imagen/vídeo. No se simula esa capacidad.
- Validación física pendiente: segundo plano/bloqueo largo y modo avión en iPhone. EQ DSP y bola están deshabilitados en PWA.
- P2: sync directa con iLoader (emparejamiento por QR, HTTPS, diferencial por SHA-256). Contrato no implementado.
- Listas largas se renderizan incrementalmente en bloques; falta validar rendimiento en dispositivos físicos y bibliotecas muy grandes.

## Discovery y seguridad
Discovery es opcional: requiere conexión, clave NVIDIA y un relay HTTPS propio (ver `relay/README.md` y la guía ilustrada). El relay recibe la clave; úsalo solo si confías en él. La clave solo se guarda si se elige recordarla. Los metadatos y estadísticas se comparten según los permisos concedidos. El reproductor local no necesita Discovery ni red.

Los hashes del shell detectan archivos incompatibles con el service worker publicado, **no** autentican un servidor completamente comprometido. GitHub Pages comparte origen con otros proyectos del mismo usuario; consulta `SECURITY.md`. OPFS e IndexedDB no forman una transacción común y todavía hay escenarios de interrupción y concurrencia entre pestañas pendientes de validación.

## Tests
Requisitos: Node 22, npm y FFmpeg en `PATH`. Instala las dependencias de desarrollo fijadas con `npm ci`.

```bash
npm test                         # unitarias e integración simulada; algunas necesitan FFmpeg
npx playwright install chromium  # y dependencias de sistema indicadas por Playwright
npm run e2e                      # Chromium, viewport móvil, FFmpeg; salida en tests/e2e/out/
```

CI ejecuta las pruebas Node y un job E2E Chromium; el fixture de migración v7 está versionado. WebKit automatizado **no** se ejecuta todavía, y ni Chromium ni WebKit automatizado equivalen a validación física en iPhone. Valida por separado instalación, importación, reproducción en segundo plano, pantalla bloqueada, Media Session y modo avión en hardware real.

## Engine (opcional, en diseño)
Ver `docs/ENGINE_CONTRACT.md` y `docs/HANDOFF.md`. La app no depende de ningún motor.

## Rollback
GitHub Pages publica `web/` de `main`: `git revert <commit>` y push. Cada build tiene su caché `isymusic-shell-<versión>-<sha>`, así que un revert también es un build nuevo
que el iPhone detecta y aplica igual. La biblioteca (IndexedDB `isymusic` + OPFS `isymusic-audio`) no se toca en actualizaciones.

Licencia MIT.
