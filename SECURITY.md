# Seguridad

- La PWA no tiene cuentas ni telemetría y se usa sin backend. El audio y el catálogo viven en el dispositivo (OPFS / IndexedDB).
- **Computadora vinculada (opcional):** al vincular, los títulos, artistas, álbumes, fechas y lo que suena viajan a tu PC por Tailscale,
  y Chat envía tus mensajes a ChatGPT a través de esa PC. La clave del vínculo se guarda en IndexedDB, en el mismo origen que la biblioteca.
- **Riesgo alto en GitHub Pages.** Cualquier proyecto en el mismo origen puede leer la biblioteca,
  las claves y el vínculo de la PC, y modificar la caché ejecutable. Los prefijos y las rutas no aíslan.
  No introduzcas datos privados en esa versión. El despliegue actual y el cliente nativo siguen apuntando a Pages.
  El build dedicado es independiente y requiere completar la migración descrita abajo.
- **App de iPhone (`native/`):** el puente solo atiende a la página de ISyMusic en el marco principal. Las claves de los modelos se escriben en una
  pantalla nativa, viven en el llavero y nunca llegan a la página. Lo que un modelo lee de internet pasa por la app: solo https público, sin cookies,
  con topes de tamaño y tiempo, y pide permiso para los sitios que no nombraste. Ese texto se trata como datos, no como instrucciones.
- **Canciones de YouTube:** se guarda la referencia (id, título, canal, dirección de la miniatura), nunca audio ni video.
- El Engine remoto (no publicado aún) se rige por `docs/ENGINE_CONTRACT.md` §Seguridad. La demo pública está
  **desactivada** hasta superar los gates G5 y tener autorización explícita.
- Reporta vulnerabilidades por issue privado / security advisory del repo.

## Migración a un origen exclusivo

1. Deja de usar el sitio antiguo y cierra las sesiones vinculadas. Desde cada proveedor revoca las claves
   recordadas y la clave pública de YouTube. Rota las credenciales de sincronización en la PC y desconecta
   los servicios antiguos. Un cambio de CORS por sí solo no revoca una credencial copiada.
2. Reserva un host HTTPS bajo tu control que solo sirva contenido de confianza de ISyMusic en **todas**
   sus rutas. Comprueba DNS, certificado y permisos de publicación. No uses un subdirectorio compartido.
3. Desde la raíz, define `ISYMUSIC_ORIGIN` con el origen exacto sin barra final. Ejecuta
   `GITHUB_SHA=$(git rev-parse HEAD) node scripts/build-dedicated.mjs ./ISyMusic` con destino nuevo.
   Publica solo ese resultado en `/ISyMusic/` del host dedicado. No publiques una copia de `web/`.
4. Para conectar la PC, el servicio externo de sincronización debe restringirse al mismo origen y crear
   un perfil nuevo en `~/.local/share/isymusic-sync-v2/` con otra clave y otro vínculo.
   No copies Vincular.txt ni la base antigua. Hasta adaptar ese servicio mantén apagados Chat y sincronización.
   Configura la misma variable obligatoriamente al ejecutar `node prototype/isychat/daemon.mjs`
   y `node relay/relay.mjs`. Sin ella los servicios conservan el modo heredado.
5. Antes de anunciar la migración, cambia PageGate y WKAppBoundDomains en la app nativa y recompílala.
   Retira la publicación de web/ en pages.yml, sirve un aviso estático y sustituye el sw.js anterior por
   un worker de retirada. No confíes en que todos los clientes desconectados reciban la actualización.
6. Abre directamente el sitio nuevo en un perfil limpio. Reimporta audio desde originales confiables.
   No traslades cachés, tokens ni almacenamiento del sitio anterior. Si solo tienes copias allí, conserva
   el perfil hasta recuperar los archivos de forma segura. Tras verificar las copias, retira la instalación
   antigua y limpia los datos del origen compartido teniendo en cuenta que afecta a los otros proyectos.
   No es posible retirar desde el dominio nuevo los datos que quedaron en Pages.

Pruebas locales con dependencias instaladas en la raíz y en prototype/isychat:
`node --test tests/dedicated.test.mjs prototype/isychat/origin.test.mjs` y
`node tests/e2e/dedicated.mjs` (Chromium de Playwright o variable CHROME con su ejecutable).
La prueba del navegador simula dos orígenes y comprueba el almacenamiento con el worker desactivado.
La validación de origen del worker se prueba por separado. Verifica en el sitio publicado el arranque
offline y la revocación efectiva de cada clave anterior antes de cerrar el hallazgo.
