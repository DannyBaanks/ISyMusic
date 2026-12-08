# Logo de respaldo y etiquetas de mosaico — 2026-12-07

Danny pidió que las canciones sin portada usen el gatito oficial en el reproductor. Después señaló en dos capturas físicas que el nombre del álbum invadía su etiqueta y la duración en mosaico. `iphone-mosaic-before.jpg` muestra MELODY OF CERTAIN DAMAGED LEMONS desbordando la tarjeta y el desplazamiento horizontal resultante.

## Corrección

El reproductor carga `icons/icon-512.png`, ya precacheado por el Service Worker, como respaldo local con un único Blob URL por sesión. Ese mismo recurso se usa en la carátula DOM, el fondo y el análisis que alimenta las físicas. Las portadas reales siguen teniendo prioridad. No se escriben etiquetas, blobs de portada ni `hasCover` en la biblioteca para fingir una portada real. El minirreproductor y las vistas de biblioteca conservan su representación actual.

En mosaico, la etiqueta del álbum y la duración comparten una franja de rejilla con columnas `minmax(0,1fr) auto`. El texto tiene un límite real y puntos suspensivos; la duración conserva su espacio. El álbum completo permanece en los metadatos y en el atributo title. También se comprueban las tarjetas actuales que muestran la onda; antes esa variante se saltaba en el comprobador por carecer de `.tx b`.

## Verificación

Primera ejecución: 253 pruebas unitarias y 112 comprobaciones E2E, exit 0. La batería final añade preservación de una portada real de bytes distintos al logo, comprobación de que el respaldo no se guardó como portada y contención del álbum exacto reportado y de 512 caracteres, en los tres modos a 390/320 px. Se guarda por separado para conservar la primera salida.

No hay shaders, archivos de música, dependencias, motores ni Service Worker modificados. La captura inicial es de iPhone físico; las comprobaciones finales de dispositivo se registrarán tras desplegar.

La segunda ejecución falló en la nueva comprobación por importar get/all desde el módulo en lugar del objeto exportado db (12/13, exit 1). Se corrigió el espacio de nombres del ensayo y se conservó e2e-final.log. No fue un fallo de la aplicación. La ejecución verificada posterior queda en e2e-verified.log.

Ejecución verificada: **113/113 E2E, exit 0** y **253/253 unitarias**. El logo coincide por hash con el asset local; no existe blob persistido ni hasCover en la canción sin portada. La portada incrustada de otra pista coincide con sus bytes almacenados y difiere del logo. Se adjuntan las capturas verificadas de mosaico 390/320 y respaldo reactivo.
