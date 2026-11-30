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
| `web/sw.js` | Una caché atómica por build (`isymusic-shell-<versión>-<sha>`), verificada contra `build.json`; solo intercepta su scope; nunca toca el audio |
| `web/build-info.js` · `build.json` | Identidad del build (versión, SHA, fecha, caché). En el repo vale `dev`; CI la estampa con el SHA publicado |
| `web/update.js` | Ciclo de actualización push-based: build activo / en espera / publicado, aplicación segura |
| `web/playback.js` | Cargador con generaciones (la última intención gana), errores tipados, detección de contenedor, diagnóstico |
| `web/orb.js` | Visualizador "Bola" V2: consume el `AnalyserNode` del DSP, ≤30 Hz, sin asignaciones por frame |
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
- Bola reactiva: overlay visual opcional que consume el `AnalyserNode` del modo DSP existente; no crea un segundo `AudioContext`. Requiere activar Modo DSP (experimental) y se detiene al pausar, cerrar el reproductor, ocultar la página o usar movimiento reducido.
- Media Session: título, artista, álbum y portada en pantalla de bloqueo / Centro de control; play, pausa,
  anterior, siguiente, barra de posición (`setPositionState`).
- Standalone, status bar translúcida, safe areas, `prefers-reduced-motion`.
- Lo que NO da una PWA: aparecer dentro de la app Música, Siri, CarPlay, widgets. Eso exige app nativa.

## V2 — Estabilidad, diagnóstico y observabilidad (2026-11-30)
- **Ajustes → App**: versión, SHA corto, fecha del build, caché activa, estado del Service Worker, instalación, almacenamiento (OPFS/IndexedDB) y motor de audio real (HTMLAudioElement directo o Web Audio DSP). Botones *Buscar actualizaciones* y *Copiar diagnóstico*; historial local de errores (máx. 30).
- **Actualizaciones**: el SW nuevo queda en espera; aviso discreto *Versión nueva lista · Aplicar*. Al aplicar se guardan cola, pista, posición y si sonaba; IndexedDB y OPFS no se tocan. Al abrir la app (sin reproducción ni importación) se aplica sola. Desde v1..v7 se migra automáticamente.
- **Errores de reproducción tipados** con panel discreto: mensaje humano, detalles técnicos plegables, *Reintentar*, *Probar en modo directo* (si DSP), *Copiar diagnóstico*.
- **Concurrencia**: generaciones de carga; audio, portada, metadatos, Media Session, estadísticas y restauración de posición pertenecen a la misma pista vigente.
- **Bola V2**: botón *Visualizador* siempre visible; si falta DSP explica cómo activarlo.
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
- Respaldo = JSON con catálogo, favoritos, playlists, historial (sin audio).
- Hash: lee el archivo completo en memoria una vez por import (uno a la vez). Para archivos muy grandes sería mejor un hash incremental.

## Pendiente
- Portada Viva tras ~50 reproducciones: pendiente. El contador `plays` ya registra sesiones (30 s de escucha real o pista terminada), pero aún no hay disparador de generación. El relay actual solo reenvía `POST /v1/chat/completions`; no ofrece generación de imagen/vídeo. No se simula esa capacidad.
- Validación física pendiente: segundo plano/bloqueo largo, modo avión, EQ DSP y bola reactiva en iPhone.
- P2: sync directa con iLoader (emparejamiento por QR, HTTPS, diferencial por SHA-256). Contrato no implementado.
- Listas virtualizadas (hoy renderiza todo; bien para ~cientos, no para decenas de miles).

## Tests
`node --test tests/*.test.mjs` (requiere ffmpeg; fixtures sintéticos, sin música real). CI corre lo mismo antes de publicar.
E2E en navegador (local, no en CI): `node tests/e2e/run.mjs` (Playwright/Chromium con viewport de iPhone; capturas en `tests/e2e/out/`).
Última corrida local (2026-11-30): **66/66 PASS** unitarias, **29/29** checks E2E en Chromium. WebKit no disponible en el entorno; nada de esto equivale a validación física en iPhone.

## Engine (opcional, en diseño)
Ver `docs/ENGINE_CONTRACT.md` y `docs/HANDOFF.md`. La app no depende de ningún motor.

## Rollback
GitHub Pages publica `web/` de `main`: `git revert <commit>` y push. Cada build tiene su caché `isymusic-shell-<versión>-<sha>`, así que un revert también es un build nuevo
que el iPhone detecta y aplica igual. La biblioteca (IndexedDB `isymusic` + OPFS `isymusic-audio`) no se toca en actualizaciones.

Licencia MIT.
