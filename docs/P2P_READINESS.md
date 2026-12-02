# ISyMusic — Preparación Arquitectónica para Capacidades P2P (Track J)

> **Estado:** Documento de diseño y fronteras de confianza. **No se implementa P2P en esta fase.** No existen listeners P2P, trackers ni servicios de distribución en el código actual.

## 1. Principio rector: separación de confianza

La biblioteca personal importada localmente y cualquier contenido recibido de un par externo **no comparten el mismo nivel de confianza**:

| Dominio | Confianza | Mutación permitida |
|---|---|---|
| Biblioteca local (`tracks`, `opfs:isymusic-audio`, `blobs`) | Datos del usuario | Lectura/escritura bajo `importLock` y transacciones verificadas |
| Contenido recibido por P2P (futuro) | **No confiable** | Solo staging/cuarentena aislada hasta superar admisión |
| Base de datos musical externa (MusicBrainz / Cover Art Archive) | Metadatos informativos | Solo enriquecimiento; **jamás concede autorización de distribución** |

## 2. Componentes actuales reutilizables en la tubería de admisión

1. **Identificación por contenido (`SHA-256`):** la identidad de pista basada en hash de bytes permite verificación de integridad extremo a extremo y deduplicación determinista sin confiar en nombres de archivo.
2. **Detección estructural y parsing fail-closed (`web/playback.js:sniffContainer`, `web/meta.js`, `web/tag-write.js`):** `readSyncsafe` fail-closed, validación de límites de cabecera/tramas y detección de contenedor por magic bytes permiten rechazar archivos malformados antes de admitirlos.
3. **Validación estricta de esquemas (`web/backup.js`):** el patrón de validación previa a mutaciones (límites de tamaño, profundidad, tipos, rechazo de claves peligrosas y secretos) sirve como plantilla para manifiestos de intercambio entre pares.
4. **Commit transaccional con reversión y recuperación de huérfanos (`web/importer.js`, `web/db.js`):** `commitTrack()` + `canReclaimOrphan` + `deleteAudio` recuperable proporcionan la base para limpiar transferencias incompletas sin corromper la biblioteca existente.
5. **Renderizado con escape contextual (`web/app.js`):** todos los metadatos y claves dinámicas pasan por escape contextual antes de tocar el DOM.

## 3. Fronteras obligatorias antes de implementar P2P

- **Cuarentena física:** las transferencias incompletas o sin verificar deben residir en un almacén/directorio temporal separado (`p2p-staging`), nunca en `isymusic-audio` ni en `tracks`.
- **Control de tamaños y cuotas:** verificación de tamaño declarado vs. bytes reales y presupuesto de cuota (`navigator.storage.estimate()`) antes y durante la recepción.
- **Separación admisión vs. distribución:** que una pista exista en la biblioteca o coincida en MusicBrainz no implica permiso para compartirla; cualquier publicación requerirá selección explícita por el usuario y metadatos de origen claros.
- **Privacidad de credenciales:** `kv/discovery` y cualquier secreto local nunca deben exponerse a rutas de sincronización o respaldo.
