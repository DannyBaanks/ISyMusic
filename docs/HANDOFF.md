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
