# Aceptación — completar en el repo destino

Proyecto: ISyMusic (build-info v1 / Service Worker / tag-write)
Commit de baseline: el clon local tras el autosync, antes de los cambios de paridad
Origen: Linux (POSIX) → Destino: Windows nativo (`win32`, Node 24)
Procedencia de plantillas: `CrossPlatform-Parity/templates/PARITY_ACCEPTANCE.md`

## Adaptaciones (contrato + adaptador, sin duplicar el producto)

1. `scripts/stamp-build.mjs`. Los marcadores `@@BUILD_START@@` / `@@INTEGRITY_START@@`
   se buscan con `\r?\n`. El checkout de Windows convierte a CRLF
   (`core.autocrlf=true`), así que la regex que exigía `\n` no encontraba el
   marcador y la estampación fallaba. Ahora el mismo fichero vale en Linux y
   Windows.
2. `tests/update.test.mjs`. El helper que inyecta el build en el Service Worker
   simulado usa el mismo `\r?\n`; sin él el SW de prueba arrancaba sin build y
   fallaban las comprobaciones de precache.
3. `tests/tag-write.test.mjs`. `p.split('/').pop()` asumía separador POSIX y
   devolvía la ruta absoluta como nombre de archivo en Windows
   (`out-C:\...\f.m4a`). Se usa `basename()` de `node:path`.
4. `fake-indexeddb` instalado como dependencia de desarrollo (`npm install
   --no-save`): los tests de almacenamiento la requieren y no estaba en el
   entorno Windows. Sin ella esos dos ficheros no se pueden ejecutar aquí.

## Resultados

| Caso/contrato | Windows nativo | Evidencia |
| --- | --- | --- |
| `stamp-build` con marcadores | DEMONSTRATED (corregido) | `scripts/stamp-build.mjs`, `\r?\n` |
| SW simulado en tests | DEMONSTRATED (corregido) | `tests/update.test.mjs` |
| Nombres de archivo multiplataforma | DEMONSTRATED (corregido) | `tests/tag-write.test.mjs`, `basename` |
| Suite completa | **251 passed, 0 failed** | `node --test tests/*.test.mjs` |

Antes: 244 tests con 5 fallos (3 de rutas, 2 de marcadores CRLF).
Restricciones de seguridad que no pueden degradarse: el estampado sigue
verificando que todo el precache existe antes de publicar; sin cambio.

Veredicto: **PASS** — la suite pasa en Windows sobre el mismo núcleo.