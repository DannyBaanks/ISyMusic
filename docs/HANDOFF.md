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
