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
