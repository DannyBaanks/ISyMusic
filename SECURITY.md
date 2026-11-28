# Seguridad

- La PWA no tiene backend, cuentas ni telemetría. Todo el audio y el catálogo viven en el dispositivo (OPFS / IndexedDB).
- **Origen compartido:** GitHub Pages sirve todos los repos de `dannybaanks.github.io` bajo el mismo origen. Otro proyecto
  publicado ahí podría, en teoría, leer el IndexedDB/OPFS de ISyMusic. Mitigación actual: claves con prefijo `isymusic`
  y el SW solo borra cachés `isymusic-shell-*`. Mitigación real: dominio propio dedicado (pendiente).
- El Engine remoto (no publicado aún) se rige por `docs/ENGINE_CONTRACT.md` §Seguridad. La demo pública está
  **desactivada** hasta superar los gates G5 y tener autorización explícita.
- Reporta vulnerabilidades por issue privado / security advisory del repo.
