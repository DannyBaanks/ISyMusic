# Handoff ISyMusic — 2026-11-28

Hecho (P0): repo separado, PWA en `web/`, tests `node --test tests/*.test.mjs` (6/6, requiere ffmpeg),
workflow Pages (`.github/workflows/pages.yml`: tests antes de deploy).
Origen del código: `~/Development/ISyCo Git/iloader-music-pwa` (se conserva intacto, historia incluida aquí).

Siguiente tarea concreta (P1→P2):
1. Prueba física G2 en iPhone desde la URL de Pages (checklist en README).
2. Xeon: inspeccionar entorno (podman/docker rootless, cgroups v2, PSI, ffmpeg) y reportar por bridge, sin secretos.
3. Implementar `engine/` según `docs/ENGINE_CONTRACT.md` (Python + ffmpeg), primero modo personal con Tailscale Serve.
4. UI de importación (selector LOCAL/PUBLIC/PRIVATE + progreso ASCII) en la PWA, detrás de "motor no configurado".
Demo pública: NO activar sin G5 + autorización explícita de Danny.

## 2026-11-28 (2) — Metadatos, portada desde Fotos, EQ (commit 251a26a, Pages v4)
- iPhone físico: Danny confirmó reproducción + Centro de control con título/artista/portada (captura). Segundo plano/bloqueo largo aún sin protocolo formal.
- `web/enrich.js`: MusicBrainz real probado (tests/live_mb.mjs, no CI): The Dø→Shake Shook Shaken+portada, Ratatat→A Low Hum (compilación; mejorable), Múm→Colors Nordic+portada, HIS Heart y Caravana→sin resultados (requieren revisión manual / AcoustID). MB devuelve 403 al UA "node" y limita por IP tras ráfagas.
- Media Session en iOS muestra ±10 s en vez de anterior/siguiente (captura de Danny): pendiente investigar (quitar seekbackward/forward ya se hace; quizá requiere no definir seekto).
- Pendiente P3: editar texto a mano, preferir álbum de estudio sobre compilaciones, AcoustID en Engine.
- EQ DSP: NOT_DEMONSTRATED en iPhone (bloqueo, Bluetooth).

## 2026-11-28 (3) — Recs guardadas visibles, relay en iPhone (commit 1d01d7a, Pages v6)
- `renderDiscovery` usa `dsRecsHTML(live)`: las recomendaciones guardadas se ven aunque falte clave/consentimiento; "Más como esta" sin clave solo guarda feedback.
- iPhone: la pestaña Discovery tardó en aparecer porque el SW sirvió la versión cacheada (no hay recarga en `controllerchange`). Pendiente: recargar al activarse un SW nuevo (`web/app.js`, registro en ~línea 951).
- iPhone: "Load failed" = relay apagado. `tailscale serve` ya expone `/nim -> 127.0.0.1:8797`; relay relanzado a mano (`ALLOW_ORIGIN=https://dannybaanks.github.io node relay/relay.mjs`), preflight vía ts.net = 204 + ACAO. No es servicio persistente (systemd --user no autorizado): tras reiniciar hay que relanzarlo. El iPhone necesita Tailscale conectado.
- NOT_DEMONSTRATED: una corrida Discovery completa desde el iPhone (Danny aún no había pegado la clave).
- Siguiente: recarga por SW nuevo; caché de consultas MusicBrainz en IndexedDB; Media Session ±10 s; AcoustID (fase 2); edición manual de tags.

## 2026-11-29 (4) — cierre de software local (Codex Exec)

- Base inspeccionada: `main` en `3660cad`, limpia y 7 commits por delante de `origin/main` antes de esta intervención. No se hizo commit ni push.
- Integrado `isymusic-orb.patch`: `web/orb.js`, `tests/orb.test.mjs` y cableado mínimo en `web/app.js`, `web/index.html` y `web/app.css`.
- La bola reactiva consume un `AnalyserNode` paralelo al final del DSP existente. No crea otro `AudioContext`; requiere Modo DSP activo. Se detiene al pausar, hacer seek, cerrar, ocultar la página o activar `prefers-reduced-motion`.
- Service Worker: caché `v7` incluye `orb.js`. `controllerchange` persiste cola/posición y recarga cuando el audio está pausado; si está sonando, espera al siguiente `pause`.
- Verificación local: 30/30 tests PASS; `node --check` en módulos JS y `git diff --check` PASS. FFmpeg 6.1.1 disponible.
- `plays` incrementa con 30 s de escucha continua o al terminar la pista. No existe el disparador de Portada Viva a 50 reproducciones.
- Portada Viva bloqueada por el relay actual: solo acepta `POST /v1/chat/completions`; no hay ruta de generación de imagen/vídeo. No se simuló.
- `isymem projects`: no hay `~/.config/isyco-memory/config.json` en el sandbox; no se creó banco vacío. `rtk gain`: `No tracking data yet`. `ziggrep` no está en PATH; se usó `grep`.
- No demostrados: UI de navegador real, bola/EQ en iPhone, segundo plano/bloqueo largo, modo avión ni `controllerchange` en Safari. El handoff previo reporta bloqueo USB/WDA; no se resolvió desde el sandbox.
- Pendientes: desbloqueo físico del iPhone; validar EQ/bola iOS; Portada Viva con endpoint generativo; caché MusicBrainz; controles Media Session ±10 s; sync iLoader; listas virtualizadas; relay persistente.

## 2026-11-30 (5) — V2 estabilidad, diagnóstico y observabilidad (Claude)

- Base: `origin/main` en `2a02dfc`, 30/30. Commits V2: `6847b25` `934b7f3` `5569637` `287ceb7` `2479087` `6edf010` + docs. Push sin force.
- Identidad por build estampada en CI (`scripts/stamp-build.mjs`, `GITHUB_SHA`) en `build-info.js`, `build.json` y `sw.js`. Pages verificado sirviendo `6edf010`.
- SW V2: caché por build, precache `cache:'reload'` verificado contra `build.json`, solo su scope, sin skipWaiting salvo migración v1..v7.
- Ajustes → App con SHA/caché/SW/motor; *Buscar actualizaciones*, *Aplicar*, *Copiar diagnóstico*; banner de actualización; errores tipados con panel; generaciones de carga; Bola V2 (≤30 Hz); importación exclusiva con reversión; caché MusicBrainz; listas incrementales.
- Pruebas: 66/66 unitarias; E2E `node tests/e2e/run.mjs` 29/29 en Chromium (iPhone 13 viewport). WebKit BLOCKED (no instalado). iPhone físico NOT_DEMONSTRATED.
- Bola ausente en iPhone: INFERRED shell antiguo servido por el SW v7 (SWR + precache vía caché HTTP). Sin identidad de build no se puede demostrar a posteriori.
- «Testarudo Y Al Rescate»: causa NOT_DEMONSTRATED; hipótesis INFERRED: MP3 en OPFS sin `type` declarado como `audio/mp4`. V2 usa el MIME del contenedor detectado.
- Siguiente: protocolo iPhone en `docs/V2-REPORT.md` §8; con el diagnóstico copiado, cerrar la causa del error. Luego V3 (iLoader).

## 2026-11-30 — Onboarding de la URL del relay en Discovery
- La pantalla de Discovery explicaba solo la API key. Ahora: paso 1 clave, paso 2 URL del relay con el formato
  `https://<tu-pc>.<tu-red>.ts.net/nim`, y un desplegable "Cómo poner en marcha el relay" (node relay/relay.mjs,
  tailscale serve --set-path /nim 8797, Tailscale en el teléfono, comprobación /nim/health).
- `normalizeRelay()` (web/discovery.js): quita `/v1/chat/completions`, `/v1`, `/health` y barras finales, añade https://
  si falta, rechaza http no local y la URL de NVIDIA. `relayError()` traduce 403 origin / 404 / 401 / 502 / fallo de red.
- relay/README.md reescrito como guía completa (formatos de URL, variables, problemas frecuentes).
- Tests: 68/68 unitarios, 29/29 E2E (Chromium). Copia NO validada en iPhone físico.

## 2026-11-30 (6) — EQ sin cortar la reproducción en segundo plano (Claude)

- Síntoma (Danny, iPhone): con Modo DSP activo, la música se detiene al salir de la app o bloquear la pantalla.
- Causa (INFERRED, coherente con WebKit): el `<audio>` principal pasaba por `createMediaElementSource`; iOS suspende el `AudioContext` en segundo plano y ese elemento no puede volver a la salida directa una vez capturado.
- Arreglo: `web/dsp-route.js`. El `<audio>` principal (cola, Media Session, `ended`) **nunca** se captura. Un `<audio>` sombra sincronizado pasa por el EQ/visualizador. Ruta `dsp` = principal en mute + compuerta abierta; ruta `direct` = principal audible. Se vuelve a `direct` (unmute primero) en `visibilitychange` oculto, `pagehide`, contexto no `running`, pausa externa o desfase > 0,25 s; se regresa a `dsp` solo con todo listo. Desactivar el DSP ya no recarga la app.
- Coste asumido: en segundo plano el EQ y la bola se pausan (suena sin ecualizar) y se reanudan al volver. Dos decodificaciones mientras la app está visible con DSP.
- Pruebas: 80/80 unitarias (`tests/dsp-route.test.mjs` incluye invariante aleatorio «si el principal suena, se oye algo y nunca doble»). E2E Chromium 30/31: 3 checks nuevos de ruta DSP PASS; el FAIL `page.reload ERR_ABORTED` (migración desde build antiguo) ocurre igual sin este cambio en este contenedor.
- NOT_DEMONSTRATED en iPhone: que WebKit deje sonar el principal tras el unmute en `visibilitychange`, Centro de control con el principal en mute, auriculares Bluetooth, llamadas. `ISyMusicDebug.dspRoute()` y «Motor de audio» en Ajustes muestran la ruta.

## 2026-11-30 — Guía ilustrada de Discovery (PR #1)
- Botón "Ver guía paso a paso" en el onboarding de Discovery: abre `web/guia-discovery.html` en una hoja a pantalla
  completa (iframe, no navega fuera de la app, la música sigue). 10 pasos: API key (1-4) y relay (5-9) con ilustraciones
  SVG propias (las webs de NVIDIA/Tailscale pueden cambiar; se marcan como referencia) y captura real de ISyMusic con datos
  ficticios (paso 10). Tabla de problemas frecuentes.
- PDF A4: `web/guia-discovery.pdf` (enlace "Descargar PDF" en la guía). Regenerar ambos recursos con
  `node scripts/build-guide.mjs` tras cambiar la guía o la pantalla de Discovery.
- Guía y captura en el precache del SW (offline); el PDF se cachea al abrirlo.
- Tests: 86/86 unitarios (`tests/guide.test.mjs`). E2E 30/31: el FAIL `page.reload ERR_ABORTED` se reproduce igual sin
  estos cambios en este contenedor. NOT_DEMONSTRATED en iPhone físico (iframe, descarga del PDF).

## 2026-11-30 (7) — Ecualizador y visualizador retirados de la PWA (Claude)

- Danny probó `00d0c93` en iPhone: con EQ activo, al salir y volver a la app el audio se trababa/repetía. Decisión de Danny: retirar EQ y botón Visualizador de la PWA y dejarlos para la integración nativa (isymusic.ipa). La bola nueva (PR #3) queda aparcada.
- `web/features.js`: `FEATURES.dsp = false`. Sin sección de ecualizador en Ajustes, sin botón Visualizador, sin `AudioContext` ni `<audio>` sombra aunque el ajuste `eq` guardado diga `on: true` (se conserva intacto en IndexedDB). El código de `dsp-route.js`/`orb.js` y sus pruebas siguen en el repo.
- Pruebas: 83/83 unitarias; E2E Chromium 27/27 (incluye usuario con EQ guardado activo → motor directo, y salir/volver sin saltos).
- NOT_DEMONSTRATED en iPhone hasta que Danny lo confirme.

## 2026-11-30 (8) — Editar título y artista, con escritura en el archivo y SHA nuevo (Claude)

- Menú ··· de una canción y hoja *Información* del reproductor → **Editar título y artista**.
- Siempre se guarda en la biblioteca (`applyLibraryEdit`: `orig` una sola vez, `userEdited`; MusicBrainz forzado no lo pisa; si `albumArtist` seguía al artista, lo acompaña para el agrupado). Listas, mini, reproductor, Media Session y Artistas se repintan.
- Casilla *Guardar también en el archivo* (activa por defecto en MP3/M4A/MP4): `web/tag-write.js` reescribe solo la zona de metadatos.
  - ID3v2.3/2.4 (TIT2/TPE1/TPE2), conserva el resto de tramas (portada incluida) y reutiliza el relleno si cabe; actualiza ID3v1 si existe; crea v2.3 si el MP3 no tenía. Desincronización, cabecera extendida, pie o v2.2 → no se toca.
  - MP4: `moov>udta>meta>ilst` (©nam/©ART/aART), crea la estructura si falta y desplaza `stco`/`co64` cuando el moov va antes del mdat. Fragmentado (moof/sidx) o cajas inválidas → no se toca.
  - FLAC/OGG/WAV: solo biblioteca (la hoja lo dice).
- Verificación antes de confirmar: el Blob nuevo se relee con `readMeta`; si no coincide se conserva el original. Luego SHA-256 nuevo y `rehashTrack`: marcador `kv.rehash` → audio nuevo → portada → registro nuevo → remapeo (cola, historial, playlists, cola/revisión de enriquecimiento, sesión de escucha, loader) → borrado del viejo. Fallo antes del registro nuevo = rollback; interrupción después = `resumeRehash` al arrancar. El audio viejo que está sonando se apunta en `kv.audioGC` y se borra al cambiar de fuente (no corta la reproducción). `prevIds` en la pista: reimportar el archivo original cuenta como duplicado y los catálogos exportados antes siguen casando.
- Pruebas: 94/94 unitarias (`tests/tag-write.test.mjs`, 14 nuevas: ffprobe lee las etiquetas nuevas y el PCM decodificado es idéntico bit a bit; fallos inyectados en cada paso de la migración). E2E Chromium: 9 checks nuevos PASS (edición mientras suena, Media Session, favorito/historial migrados, ID3 en OPFS, sin huérfanos, alias, agrupado). El FAIL intermitente `page.reload ERR_ABORTED` del baseline sigue apareciendo a veces.
- NOT_DEMONSTRATED en iPhone: escritura OPFS/IDB del archivo nuevo en Safari, que la reproducción siga sin corte al editar la pista que suena, teclado iOS sobre la hoja.

## 2026-11-30 (9) — Mantener presionado: menú contextual en canciones, artistas, álbumes y mini player (Claude)

- Pedido de Danny (capturas iPhone): mantener presionado una fila o tarjeta activaba la selección de texto de iOS (Copiar/Consultar/Traducir) en vez de tratar el elemento como un todo.
- `web/longpress.js`: único propietario del gesto. `createPress` (máquina de estados pura, 450 ms, 10 px de tolerancia) + `attachLongPress` con Pointer Events. `pointercancel`/scroll/movimiento cancelan (no compite con el desplazamiento). El click de soltar se suprime en fase de captura (no reproduce ni cierra el menú). `contextmenu` cubre clic derecho y Android sin doble apertura. Háptica: `navigator.vibrate` (Android) o `<input type=checkbox switch>` oculto (Safari 18+); si no hay, solo el hundimiento visual.
- Menús: canción (+ Reproducir ahora / Pausar-Reanudar si es la actual, Aleatorio del artista); grupo (`groupMenu`: artista, álbum, carpeta, playlist → Reproducir, Aleatorio, A continuación, Al final, Añadir todo a playlist, Abrir, Ir al artista, Borrar playlist); mini player (+ Abrir reproductor, Ver cola). Portada del reproductor = menú de la actual. El botón ··· sigue igual.
- `web/queue-ops.js` `queueInsert`: inserción pura en la cola sin duplicar ni mover la que suena (sustituye la lógica inline del menú).
- CSS: `user-select:none` + `-webkit-touch-callout:none` solo en filas, tarjetas, chips, mini player, tabs y menús; inputs, `pre` y `dl` de diagnóstico siguen seleccionables. `.pressing` (escala .975) tras 120 ms; `prefers-reduced-motion` respetado. `.menu>div` con `max-height:88dvh` + scroll.
- Pruebas: 93/93 unitarias (`tests/longpress.test.mjs`, 10 nuevas). E2E Chromium 39/39 (12 nuevas con toques reales por CDP). iPhone físico NOT_DEMONSTRATED (callout de iOS, háptica del switch y cancelación por scroll nativo).
- Añadido en el mismo PR: en *Ajustes → Posibles duplicados*, tocar una copia abre una confirmación «Se quita / Se conserva» (formato, tamaño, duración, archivo). `web/dupes.js`: `pickKeeper` (la más grande de las demás) y `transferRefs` (playlists, favorito, reproducciones, historial y cola pasan a la copia conservada, sin repetidos). No deja quitar la que está sonando. 98/98 unitarias; E2E 42/42 (el FAIL intermitente `page.reload ERR_ABORTED` de la migración v7 apareció en 2 de 4 ejecuciones, también conocido en main).
