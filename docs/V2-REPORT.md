# ISyMusic V2 — Estabilidad, diagnóstico y observabilidad

Informe técnico para revisión cruzada. Fecha: 2026-11-30. Ejecutor: Claude (sesión en contenedor cloud, clon de `DannyBaanks/ISyMusic`).

Clasificación: **DEMONSTRATED** (evidencia directa reproducible) · **INFERRED** (evidencia indirecta suficiente) · **NOT_DEMONSTRATED** · **BLOCKED**.
Nada de lo marcado DEMONSTRATED aquí está demostrado en un iPhone físico salvo que se diga explícitamente.

## 1. Estado de partida y de llegada

| | |
|---|---|
| SHA inicial (`origin/main`) | `2a02dfc` *Fix playback and artwork race conditions* (encima de `1d9cc7e`, el baseline de GPT) |
| Pruebas iniciales | 30/30 PASS (`node --test`), verificado localmente |
| Pages inicial | desplegado `2a02dfc` (API de deployments: environment `github-pages`, 2026-11-29T23:22Z) |
| Commits V2 | `6847b25` identidad + SW · `934b7f3` errores tipados + generaciones · `5569637` Bola V2 · `287ceb7` importación + caché MB · `2479087` integración en app · `6edf010` E2E + capturas · commit de documentación (este archivo) |
| Push | sin force, `2a02dfc..6edf010` sobre `main` |
| GitHub Actions | run `46334961817` sobre `6edf010`: job `test` (66/66) y `deploy` en verde |
| Pages | `https://dannybaanks.github.io/ISyMusic/build.json` servía `sha 6edf0108…`, `cache isymusic-shell-2.0.0-6edf010`, idéntico al `const BUILD` de `sw.js` publicado (lectura HTTP 200 tras el deploy). Este commit de documentación genera un deploy más; su SHA se verifica igual |
| Working tree | limpio tras el commit de documentación |
| Pruebas finales | **66/66** unitarias (antes 30) · **29/29** checks E2E en Chromium móvil |

`2a02dfc` (hecho por otro agente/Danny) ya añadía `loadEpoch` en `loadTrack()` y epochs de `paintCover()`. V2 lo conserva como idea y lo
reemplaza por un cargador testeable (`createLoader`) que además cubre Object URLs, `play()` interrumpido, errores obsoletos, estadísticas,
duración e historial.

## 2. Bola ausente en el iPhone: diagnóstico

Hechos verificados en el código publicado en `1d9cc7e`/`2a02dfc`:
- `index.html` siempre contiene `.orb-toggle` (visible incluso sin DSP, como «Bola (DSP)» deshabilitado). Ningún CSS lo oculta.
- Si se sirviera `app.js` nuevo con `index.html` viejo, `createOrbVisualizer` lanzaría `TypeError` y la app no arrancaría; la captura de Danny
  muestra la app funcionando, así que ese mix concreto no ocurrió.
- El SW v1..v7 usaba *stale-while-revalidate* con `ignoreSearch` sobre todo el origen y `c.addAll()` sin `cache: 'reload'`: el precache podía
  llenarse desde la caché HTTP (GitHub Pages: `max-age=600`) y servir el shell anterior en la siguiente apertura.

Conclusión: **INFERRED** — el iPhone estaba ejecutando un shell anterior a `1d9cc7e` (DSP existe desde v4, la Bola desde v7). No es
demostrable a posteriori porque la versión 0.1.0 no identificaba el build. Ese es justamente el hueco que cierra V2: ahora Ajustes → App
muestra el SHA del artefacto realmente publicado y el del Service Worker que controla la página.

## 3. Capacidades

### Fase 1 — Identidad y observabilidad
| Capacidad | Estado | Evidencia |
|---|---|---|
| SHA, fecha y caché estampados por CI con `GITHUB_SHA` del artefacto publicado | DEMONSTRATED (CI) | `scripts/stamp-build.mjs`; paso `stamp-build` antes de `upload-pages-artifact` en `pages.yml`; log de `cat web/build.json` en el run; test `stamp-build: …` |
| Ajustes → App: versión, SHA, fecha, caché, SW, instalación, almacenamiento, motor de audio | DEMONSTRATED (Chromium) | E2E «Ajustes muestra SHA, caché, SW…»; `docs/v2/01-ajustes-build.png` |
| Etiqueta «Motor de audio: IndexedDB» corregida (ahora «Almacenamiento de audio» y «Almacenamiento»; el motor es `HTMLAudioElement directo` o `Web Audio DSP (estado)`) | DEMONSTRATED (Chromium) | E2E «etiqueta corregida» |
| Buscar actualizaciones / Copiar diagnóstico / build activo vs disponible | DEMONSTRATED (Chromium) | E2E A→B; `06-actualizacion-disponible.png` |
| Visible en iPhone | NOT_DEMONSTRATED | requiere protocolo §8 |

El build activo sale de `build-info.js` (precacheado en la misma caché que el resto del shell). El «build publicado» es un sondeo
`build.json?probe=…` que el SW deja pasar a red; nunca se presenta como build activo.

### Fase 2 — Service Worker y actualización segura
| Capacidad | Estado | Evidencia |
|---|---|---|
| Una caché por build (`isymusic-shell-<versión>-<sha7>`), precache completo con `cache:'reload'` | DEMONSTRATED (node vm + Chromium) | tests `SW install …`; E2E «caché por build» |
| Rechazo de build mixto (servidor sirve otro SHA durante la propagación) | DEMONSTRATED (node vm) | test `SW install: rechaza un build mixto` |
| Solo intercepta su scope; no toca `/Otro/` del mismo origen ni recursos externos ni POST | DEMONSTRATED | test `SW fetch …`; E2E `/Other/` sin cachear |
| Solo borra cachés `isymusic-shell-*`; nunca IndexedDB/OPFS | DEMONSTRATED | test `SW activate …` (+ el SW no contiene `indexedDB`, `getDirectory` ni `removeEntry`) |
| Sin recarga automática mientras suena; aplicar persiste cola/pista/posición/estado | DEMONSTRATED (Chromium) | E2E: B detectado mientras sonaba sin recargar; tras aplicar, misma pista, posición 12.7 s → 13.7 s, 4 → 4 pistas en IndexedDB |
| Bloqueo durante importación o edición | DEMONSTRATED (unit) | test `updater: no aplica si hay trabajo en curso…` |
| Migración desde v7 real (`2a02dfc`) sin perder biblioteca | DEMONSTRATED (Chromium) | E2E «migración v7 → V2»: 2 pistas importadas en v7 siguen tras pasar a V2; caché `v7` eliminada |
| Mismo comportamiento en Safari/WebKit iOS | NOT_DEMONSTRATED | WebKit no instalado en el entorno (prohibido reinstalar Playwright); iPhone físico pendiente |

Política: install no hace `skipWaiting`; la página lo pide (botón *Aplicar*, o automáticamente al abrir la app si no hay reproducción,
importación ni edición, un intento por sesión). Excepción: si existen cachés `isymusic-shell-vN` (v1..v7), el SW nuevo se activa solo,
porque esas versiones no tienen UI de actualización; su propio código ya recarga al cambiar de controlador solo cuando el audio está en pausa.

### Fase 3 — Diagnóstico de reproducción
| Capacidad | Estado | Evidencia |
|---|---|---|
| Códigos: `MEDIA_ERR_ABORTED/NETWORK/DECODE/SRC_NOT_SUPPORTED`, `AUTOPLAY_BLOCKED`, `FILE_MISSING`, `STORAGE_ERROR`, `AUDIO_CONTEXT`, `SUPERSEDED`, `UNKNOWN` | DEMONSTRATED (unit) | `tests/playback.test.mjs` |
| Diagnóstico con código/mensaje nativo, pista, archivo, MIME declarado, contenedor detectado, MIME del Blob, tamaño, backend, readyState, networkState, AudioContext, modo, build, timestamp (solo lo que existe) | DEMONSTRATED | test `diagnóstico …`; E2E con archivo dañado: `MEDIA_ERR_SRC_NOT_SUPPORTED native=4 container=unknown rs=0 ns=3` |
| Panel: mensaje humano, detalles plegables, Reintentar, Probar en modo directo (solo con DSP), Copiar | DEMONSTRATED (Chromium) | `04-diagnostico-error.png` |
| Errores obsoletos nunca se muestran; un fallo = un registro | DEMONSTRATED (Chromium) | E2E «error obsoleto desaparece», «un fallo = un registro» |
| Historial local acotado (30), sin subir audio a ningún servidor | DEMONSTRATED | test `historial …`; no hay red en el camino de error |
| Causa real de «Testarudo Y Al Rescate» | NOT_DEMONSTRATED | requiere copiar el diagnóstico desde el iPhone (§8) |

Hipótesis concreta (INFERRED, sin confirmar): los archivos en OPFS se leen sin `type`; la versión anterior creaba el Blob con
`t.mime || 'audio/mp4'`. Si el picker de iOS entregó `type` vacío para un MP3, WebKit recibía un MP3 declarado como `audio/mp4`, lo que
encaja con `MEDIA_ERR_SRC_NOT_SUPPORTED`. V2 detecta el contenedor por firma (`ftyp`, `ID3`/frame sync, `fLaC`, `OggS`, `RIFF/WAVE`,
ADTS, `caff`) y usa su MIME. Si el diagnóstico físico muestra otra cosa, esta hipótesis se descarta.

### Fase 4 — Concurrencia y propietario de reproducción
| Invariante | Estado | Evidencia |
|---|---|---|
| La última intención válida gana | DEMONSTRATED | tests deterministas fuera de orden (A lento/B rápido, ráfaga de 50 con orden aleatorio); E2E ráfaga de 5 toques reales |
| Una carga obsoleta no crea Object URL ni cambia `src` ni llama `play()` | DEMONSTRATED (unit) | `created.length === 1` en ráfaga de 50 |
| `play()` interrumpido (`AbortError`) = obsoleto, no error | DEMONSTRATED (unit) | test `play() interrumpido …` |
| Audio, portada, metadatos y Media Session de la misma pista | DEMONSTRATED (Chromium) | E2E: `loaded.id === cur.id`, mini y `mediaSession.metadata.title` coinciden |
| Restauración de posición solo sobre su fuente | DEMONSTRATED (unit) | test `restaurar posición …` |
| Estadísticas, duración e historial del audio realmente cargado | INFERRED | código usa `loader.loadedId` + `loader.owns()`; sin test de navegador dedicado |
| Object URLs de portadas: uno por portada, revocado al reemplazar | INFERRED | `getCoverURL` con promesa en vuelo y `dropCover()`; sin test dedicado |
| Un único propietario del `<audio>` (app.js) | DEMONSTRATED (inspección) | `playback.js` no crea elementos; el visualizador no conecta nada a `destination` |

### Fase 5 — Bola bailarina V2
| Capacidad | Estado | Evidencia |
|---|---|---|
| Botón *Visualizador* siempre visible; sin DSP explica y permite activarlo | DEMONSTRATED (Chromium) | `03-visualizador-requiere-dsp.png` |
| Mismo `AudioContext`, sin segundo propietario | DEMONSTRATED | test sin DSP no crea `AudioContext`; `attach()` reutiliza el analizador del DSP |
| Graves / medios / agudos reales | DEMONSTRATED (unit) | tests de bandas con espectro sintético |
| FFT y pintura ≤ 30 Hz | DEMONSTRATED | test 60/120 Hz → ≤30; E2E: 151 muestras en 5,01 s = 30,1 Hz |
| Sin asignaciones por frame | DEMONSTRATED (unit) | `createBandReader().read()` reescribe el mismo objeto; bins precalculados |
| Se detiene cerrado, en pausa, oculto, con movimiento reducido o AudioContext suspendido | DEMONSTRATED | test de ciclo de vida (sin rAF pendiente); E2E pausa/cerrado |
| Alternar portada ↔ visualizador, preferencia recordada | DEMONSTRATED (Chromium) | `05-visualizador.png` |
| Compatibilidad modo directo | DEMONSTRATED (Chromium) | modo directo reproduce; el botón no altera la ruta de audio |
| Funcionamiento y coste en iPhone | NOT_DEMONSTRATED | |

Métricas (Chromium headless en contenedor Linux, audio sintético, 5 s por medición; **no extrapolar a iPhone ni a batería**):

| | Visualizador oculto | Visualizador visible |
|---|---|---|
| CPU de hilo principal (`TaskDuration`) por 5 s | 0,107 s | 0,202 s |
| Frame time p50 / p95 / máx (ms) | 16,7 / 16,7 / 16,8 | 16,7 / 16,8 / 16,8 |
| Trabajo por muestra (FFT + bandas + pintura) | — | media 0,16 ms, máx 0,4 ms |

No se reportan porcentajes de ahorro energético: no hay medición física.

### Fase 6 — Importación y Metadata Engine
| Capacidad | Estado | Evidencia |
|---|---|---|
| Exclusión de importaciones simultáneas | DEMONSTRATED (unit) | test `exclusión mutua`; la segunda selección avisa en vez de correr en paralelo |
| Consistencia audio → portada → catálogo con reversión ante fallo parcial | DEMONSTRATED (unit) | test con fallo inyectado en cada paso: sin audio huérfano |
| Reimportar no duplica (SHA-256) | DEMONSTRATED (Chromium) | E2E |
| Caché persistente de MusicBrainz: clave normalizada, TTL (90/14/7 días), límite LRU 1500, errores no cacheados | DEMONSTRATED (unit) | `tests/library.test.mjs` |
| 1 petición/s, `Retry-After` en 503/429, espera cancelable | DEMONSTRATED (unit) | tests con `fetch` inyectado |
| Cancelación sin escrituras a medias | INFERRED | `applyMatch` trabaja sobre copia y comprueba `signal.aborted` antes de escribir |
| Tags del archivo y portada del usuario preservados (incluso forzando) | DEMONSTRATED (unit) | test `mergeMatch` |
| Renderizado incremental de listas largas | DEMONSTRATED (Chromium) | 5004 pistas: V2 48 ms / 240 filas vs `2a02dfc` 831 ms / 5004 filas |
| Edición manual de texto de tags | NOT_DEMONSTRATED | no existe UI de edición; `mergeMatch` respeta `userEdited` para cuando exista |

## 4. Archivos

Nuevos: `package.json`, `.gitignore`, `scripts/stamp-build.mjs`, `web/build-info.js`, `web/build.json`, `web/update.js`, `web/playback.js`,
`web/importer.js`, `web/mb-cache.js`, `tests/update.test.mjs`, `tests/playback.test.mjs`, `tests/library.test.mjs`, `tests/e2e/run.mjs`,
`docs/v2/*.png`, `docs/v2/results.json`, `docs/V2-REPORT.md`.
Modificados: `.github/workflows/pages.yml`, `web/sw.js`, `web/app.js`, `web/app.css`, `web/index.html`, `web/orb.js`, `web/enrich.js`,
`web/db.js` (solo añade `removeAudio`), `tests/orb.test.mjs` (añade casos), `README.md`, `docs/HANDOFF.md`.
Sin tocar: esquema IndexedDB (versión 1), OPFS, `discovery.js`, `provider-bridge.js`, `ipa/`, `ipa-link.js`, `relay/`.

## 5. Pruebas

| Suite | Antes | Después |
|---|---|---|
| `node --test tests/*.test.mjs` | 30/30 | 66/66 (CI: job `test` verde en el run del push) |
| E2E Chromium (iPhone 13 viewport, DPR 2) | no existía | 29/29 (`docs/v2/results.json`) |
| WebKit Playwright | — | BLOCKED (navegador no instalado; reinstalar Playwright está prohibido en este entorno) |
| iPhone físico | — | NOT_DEMONSTRATED (protocolo §8) |

## 6. Limitaciones y riesgos

- `navigator.serviceWorker` en iOS standalone tiene particularidades (eventos `controllerchange`, actualización al abrir). La lógica se probó en Chromium.
- El aplicado automático al abrir provoca una recarga visible al arrancar cuando hay un build en espera. Es deliberado (punto seguro), pero se nota.
- La primera transición v7 → V2 en el iPhone la gobierna el código v7 que ya tiene instalado: recarga cuando el audio está en pausa. Si queda sonando, la recarga espera a la siguiente pausa.
- `AUDIO_CONTEXT` se diagnostica si el contexto sigue sin estar `running` 1,8 s después de `play`; en iOS el estado `interrupted` (llamadas, Siri) también lo activa, lo cual es correcto pero puede aparecer tras una interrupción breve.
- El historial de errores y la caché de MusicBrainz viven en el store `kv` existente (no se subió la versión de IndexedDB a propósito: el `onupgradeneeded` actual no es incremental).
- `window.ISyMusicDebug` expone una superficie de solo lectura para QA (sin red ni escritura).

## 7. Reversión

- Revertir el código: `git revert 6847b25^..6edf010` (o por commit) y push; Pages despliega y el iPhone lo trata como build nuevo. La biblioteca no se toca en ninguna dirección.
- Si el SW V2 diera problemas en iOS: revertir solo `web/sw.js` a un SW mínimo de red-primero mantiene la app funcionando; nunca usar el borrado de datos de Safari.
- Condiciones para revertir: el iPhone no llega a mostrar un build estampado tras dos aperturas con red; pérdida de cola/posición tras aplicar; cualquier pérdida de pistas (no observada en ninguna prueba).

## 8. Protocolo de validación en iPhone (Danny)

1. Con red, abre ISyMusic desde el icono. Si aparece «Versión nueva lista», pulsa *Aplicar*. Ciérrala del todo y vuelve a abrirla una vez.
2. Ajustes → App: anota *Build*, *Fecha del build*, *Caché activa*, *Service Worker* y *Motor de audio*. El Build debe coincidir con el SHA publicado que te paso. Captura.
3. Comprueba que *Canciones* tiene el mismo número que antes.
4. Abre el reproductor: debe verse el botón *Visualizador* en la esquina de la portada. Sin DSP, tócalo: explica y ofrece activarlo. Actívalo y comprueba que la bola reacciona a la música. Captura.
5. Reproduce «Testarudo Y Al Rescate». Si falla, abre *Detalles técnicos*, pulsa *Copiar diagnóstico* y pégamelo. Si el DSP está activo, prueba *Probar en modo directo* y dime si suena.
6. Con música sonando, ve a Ajustes → *Buscar actualizaciones*: debe decir «Al día» sin recargar la app.
7. Pon una canción a mitad, bloquea la pantalla 1 minuto y desbloquea: anota si siguió sonando (con DSP y sin DSP).
8. Ajustes → *Copiar diagnóstico* y pégalo en el chat.
