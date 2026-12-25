# Seguridad

- La PWA no tiene cuentas ni telemetría y se usa sin backend. El audio y el catálogo viven en el dispositivo (OPFS / IndexedDB).
- **Computadora vinculada (opcional):** al vincular, los títulos, artistas, álbumes, fechas y lo que suena viajan a tu PC por Tailscale,
  y Chat envía tus mensajes a ChatGPT a través de esa PC. La clave del vínculo se guarda en IndexedDB, en el mismo origen que la biblioteca.
- **Origen compartido:** GitHub Pages sirve todos los repos de `dannybaanks.github.io` bajo el mismo origen. Otro proyecto
  publicado ahí podría, en teoría, leer el IndexedDB/OPFS de ISyMusic, incluida la clave del vínculo con tu PC. Mitigación actual: claves con prefijo `isymusic`
  y el SW solo borra cachés `isymusic-shell-*`. Mitigación real: dominio propio dedicado (pendiente).
- **App de iPhone (`native/`):** el puente solo atiende a la página de ISyMusic en el marco principal. Las claves de los modelos se escriben en una
  pantalla nativa, viven en el llavero y nunca llegan a la página. Lo que un modelo lee de internet pasa por la app: solo https público, sin cookies,
  con topes de tamaño y tiempo, y pide permiso para los sitios que no nombraste. Ese texto se trata como datos, no como instrucciones.
- **Canciones de YouTube:** se guarda la referencia (id, título, canal, dirección de la miniatura), nunca audio ni video.
- El Engine remoto (no publicado aún) se rige por `docs/ENGINE_CONTRACT.md` §Seguridad. La demo pública está
  **desactivada** hasta superar los gates G5 y tener autorización explícita.
- Reporta vulnerabilidades por issue privado / security advisory del repo.
