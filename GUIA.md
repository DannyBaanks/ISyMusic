# ISyMusic — usar el reproductor

Abre una canción y toca el minirreproductor. Para cambiar el ambiente, toca el **icono de dos deslizadores de arriba a la derecha**, junto al icono de pantalla completa.

La **V de arriba a la izquierda** abre las opciones del reproductor. Desde ahí puedes elegir el color, consultar la canción, abrir la cola y volver del modo inmersivo.

## Medir la fluidez

Elige **V → Mostrar FPS**. Espera un par de segundos. El contador muestra por separado cuántos cuadros dibujan la portada y el fondo cada segundo. Un guion indica que ese motor no está activo. No mide los cuadros que llega a presentar la pantalla.

Para comparar, usa la misma canción y calidad, prueba **Cristal líquido** y **Cromo** y toca la portada. Con **V → Ocultar FPS** se apaga el contador. La app recuerda la elección en ese dispositivo.

## Preguntar sobre una canción

1. Abre el reproductor grande y toca el globo de diálogo de arriba a la derecha.
2. Elige **Recomiéndame algo parecido**, **Cuéntame su historia** o **¿Con qué la mezclarías?**. Puedes cambiar la sugerencia o escribir tu propia pregunta.
3. Comprueba la canción y toca la flecha de envío. Se abre **Chat** sin interrumpir la reproducción. Se comparten tu mensaje, el título, el artista y el álbum. El audio y la portada se quedan en el dispositivo.

También puedes abrir **Chat** directamente. Pulsa **+** para adjuntar una canción a tu siguiente mensaje. Para conversar, vincula la computadora en **Ajustes → Mis dispositivos**, conecta ambos equipos a Tailscale y activa el [servicio de ISyChat](prototype/isychat/GUIA.md). Si ves **Continuar con ChatGPT**, completa el acceso en la computadora.

Si arriba dice **Sol 6.2 Instantánea**, escribe normalmente. La conversación de ChatGPT se conserva aunque cambies de pista. Toca el nombre del modelo y **Abrir en ChatGPT** para verla en la web. Arriba a la izquierda puedes retomar conversaciones y a la derecha puedes iniciar un **Nuevo chat**.

Mientras esperas, la nota naranja identifica a **ISyMusic** y el gato verde a **ISyMCP**. Pulsa **Ver actividad** debajo de tu pregunta para revisar los pasos que informó el servicio en ese turno. En los chats de Sol, los pasos quedan junto a la respuesta al salir y volver. Los chats anteriores muestran solo los datos que aún se pueden comprobar. En el primer mensaje de Sol verás puntos animados mientras se vincula la conversación. Al continuar, el texto puede aparecer por partes. Si la conexión se corta, pulsa **Revisar el chat antes de reenviar**. Si Sol ya contestó, verás la respuesta y se quitará el borrador. Si sigue contestando, Chat espera sin volver a enviar.

## Explorar géneros en Discovery

En **Chat**, toca el nombre de la parte superior y elige **Explorar en Discovery → Todos los géneros**. Junto al selector verás cuántas canciones tienen género. Una canción con varias etiquetas aparece en cada género, pero cuenta una sola vez en ese total.

El mapa dibuja hasta seis géneros y catorce artistas a la vez. El selector incluye todos los géneros. Elige uno para ver sus artistas y, debajo del mapa, reproducir sus canciones. También puedes tocar un género del mapa y elegir **Ver canciones**.

Si faltan datos, entra en **Sin género → Revisar archivos locales**. La app vuelve a leer las etiquetas de las copias guardadas en el dispositivo y completa los huecos de la biblioteca. Conserva los géneros existentes y los archivos originales. Si una pista carece de etiqueta compatible seguirá en **Sin género**. Para usar el mapa local no necesitas configurar NVIDIA.

## Al volver del Centro de control

Si el reproductor del sistema abre otra app, vuelve a ISyMusic desde su icono o el selector de apps. Evita reinstalar la PWA para cambiar su orden. La biblioteca se guarda en el dispositivo.

Si el audio sigue en marcha y el navegador deja de comunicar la posición, **≈** indica que el tiempo visible es aproximado. La onda y los efectos siguen esa estimación hasta que llega una posición nueva. El audio y la posición guardada conservan el reloj del navegador.

La biblioteca se conserva al cambiar de ambiente. No uses «Quitar de la biblioteca» para cerrar un menú.

## Elegir un ambiente

La lista muestra los nueve ambientes con su nombre. Una marca identifica el actual. Toca otro nombre para aplicarlo y cerrar la lista. Toca fuera para cancelarla; la lista no desaparece sola mientras la lees.

Con teclado: abre el botón con Enter, recorre la lista con las flechas arriba/abajo, usa Inicio/Fin para ir a los extremos y Enter para elegir. Escape cierra la lista y devuelve el foco al botón; el reproductor sigue abierto.

El círculo luminoso y la cápsula con el nombre del ambiente ya no forman parte del selector. El efecto ocupa la pantalla detrás de los controles. La portada mantiene sus proporciones; la calidad Minimalista sigue mostrando la portada sin material animado.

## Canciones sin portada

En el reproductor aparece el gatito oficial de ISyMusic como respaldo. Los ambientes usan esa misma imagen. La portada real tiene prioridad cuando existe; el respaldo no cambia las etiquetas del archivo ni añade una portada a tu biblioteca.

En el mosaico, el nombre del álbum se abrevia dentro de su etiqueta con puntos suspensivos y deja un espacio separado para la duración.

## Menú de una canción

Mantén pulsada la fila para abrir sus opciones. Mientras esa fila reproduce, el botón visible de tres puntos se oculta. Con teclado sigue disponible y aparece al recibir foco. Al pausar vuelve a mostrarse.

## Comprobar un cambio de código

Desde la carpeta de ISyMusic:

```bash
npm test
```

Salida comprobada el 2026-12-07:

```text
ℹ tests 253
ℹ pass 253
ℹ fail 0
```

La batería del navegador debe escribir en una carpeta nueva para conservar las capturas anteriores:

```bash
E2E_OUT=docs/player-surface-20261207/chromium-verified node tests/e2e/run.mjs
```

Las comprobaciones de geometría no sustituyen mirar las capturas ni probar el iPhone. Un build de vista previa tampoco significa que la PWA instalada se haya actualizado. En **Ajustes → Opciones avanzadas** consulta «Build», «Caché activa» y «Service Worker».

## Encontrar un ajuste

Abre **Ajustes** y busca una palabra como «QR», «espacio», «portadas» o «permisos». La flecha superior vuelve a la pantalla anterior y conserva la búsqueda.

- **Mis dispositivos** muestra la conexión con tu computadora. Desde allí puedes sincronizar o desvincular.
- **Reproducción** cambia el orden y la repetición. En **Apariencia** eliges los colores y los efectos.
- **Mi biblioteca** reúne canciones, portadas, espacio y copias del catálogo. Guarda el audio por separado.
- **Descargas** permite recibir canciones en este dispositivo. **Asistente de IA** reúne los permisos de ChatGPT y el acceso a Discovery.
- **Privacidad y permisos** permite detener el registro de escuchas y revisar lo que compartes.
- **YouTube** incluye el acceso a tu cuenta. **Actualizaciones** comprueba si hay una versión nueva.
- **Opciones avanzadas** conserva el diagnóstico, la bitácora y las pruebas de AppLoader.

Si una tarjeta de ChatGPT te indica que falta un permiso, sigue la ruta en el dispositivo donde está tu música. El botón abre el ajuste en el navegador actual. Si tienes ISyMusic instalada en el iPhone, haz el cambio en esa app. Después déjala en pantalla y pulsa **Actualizar** en la tarjeta. Abrir el enlace por sí solo conserva tus permisos.

## Lo que solo hace la app instalada

La app de iPhone (carpeta `native/`) abre esta misma página, pero la música suena en el audio del iPhone. En Safari o como PWA nada de esto aparece.

- **Ecualizador:** en **Ajustes → Reproducción** o en el menú del reproductor. Sigue puesto con la pantalla bloqueada. No alcanza a YouTube ni a formatos que iOS no abre fuera de la página, como OGG.
- **Vibración con el bombo:** en **Ajustes → Reproducción**, apagada de fábrica.
- **Otros modelos en el chat:** toca **Usar otro modelo** y agrega cualquiera compatible con OpenAI. La clave se escribe en una pantalla del iPhone y se queda en su llavero. El modelo puede buscar en tu biblioteca, poner música, leer páginas y guardar notas. Si quiere abrir un sitio que no nombraste, te enseña la dirección y espera tu permiso.

Los efectos separan el bombo, la caja, los platillos, la voz y el bajo de cada canción, también en la PWA. Es un cálculo aproximado: falla más con distorsión fuerte o con bajos muy percusivos.

## Importar desde Música o iTunes en el iPhone

En **Biblioteca → + → Desde Música o iTunes**, permite el acceso, marca las canciones y confirma la selección. También puedes entrar desde **Ajustes → Mi biblioteca → Importar música**. Para elegir un MP3 o un M4A de una carpeta, toca **Desde Archivos**.

Conserva los originales. ISyMusic guarda una copia M4A en su propia biblioteca y el iPhone necesita espacio temporal para exportar una pista a la vez. La exportación de iOS puede volver a codificar el audio. Al repetir la selección se omiten las canciones que ya están guardadas con el mismo identificador de Música. Las listas de reproducción no se reconstruyen.

| Qué ves | Qué puedes hacer |
|---|---|
| Se abre Archivos directamente | El selector necesita la app nativa 0.3.0 o posterior y la página actualizada. Safari, la PWA y las versiones anteriores conservan el selector de archivos. |
| Falta una canción | Elige música local que iOS permita exportar. Las pistas protegidas y las que solo están en la nube quedan fuera. |
| PERMISSION | Revisa el acceso en Ajustes de iOS → Privacidad y seguridad → Contenido multimedia y Apple Music. |
| HOST | El contenedor debe declarar el permiso de Música. Usa Archivos o instala el IPA firmado como app independiente. Cada instalación puede tener su propia biblioteca. |
| EXPORT, READ o SIZE | Vuelve a intentarlo con espacio libre. Para una copia M4A mayor de 128 MiB usa el archivo original desde Archivos. |

La prueba automatizada simula el selector. Falta comprobar la autorización y la exportación en un iPhone físico.

## Guardar canciones de YouTube

En **Buscar → YouTube** busca o pega un enlace de YouTube o YouTube Music y toca **+**. La canción entra a tu biblioteca con su logo de YouTube y sirve en la cola, los favoritos y las playlists. Solo se guarda la referencia, así que necesita internet: sin conexión se ve apagada y la cola la salta.

Suena en el reproductor oficial, con su video siempre a la vista. Con el reproductor abierto eliges **Video** o **Portada**. YouTube no permite que otras apps lo toquen en segundo plano, y por eso se pausa al salir.

## Sincronizar con tu PC por Tailscale

Esta opción requiere el servicio privado de ISyMCP en tu PC. La app funciona sin él. Abre **Ajustes → Mis dispositivos** en la misma PWA en la que importaste tu música. Otra dirección puede tener otra biblioteca.

1. Conecta ambos dispositivos a tu red de Tailscale. Pulsa **Escanear QR**, permite la cámara y apunta al QR privado de tu PC. Los fotogramas se procesan en el teléfono. Si prefieres pegar la clave, copia la línea de `~/.local/share/isymusic-sync/Vincular.txt` en el campo de vinculación. Mantén la línea y el QR fuera del chat.
2. Si escaneaste un QR, comprueba el nombre del servidor. Toca **Vincular mi PC**. Espera a que aparezca la hora de sincronización. Solo se vincula una instalación a la vez.
3. Si quieres controlar la pista desde ChatGPT, ve a **Ajustes → Asistente de IA** y activa **Permitir que ChatGPT controle mi música**. Mantén ISyMusic visible y comprueba que la pista se pueda reproducir. El teléfono puede pedir que toques reproducir antes de reanudar el audio.
4. Para detener el intercambio, pulsa **Desvincular mi computadora**. Se descartan las escuchas pendientes del teléfono. Tu música sigue aquí y el historial ya enviado permanece en la PC.

La sincronización comparte con tu servidor el catálogo de hasta 10 000 canciones, título, artista, fecha de incorporación, estado de la pista actual y nuevas escuchas. La cuenta de ChatGPT que vinculaste en Edición puede consultarlos por ISyMCP. El audio se queda en el teléfono. La sincronización básica tampoco envía portadas.

### Abrir el reproductor en ChatGPT

Actualiza el servidor privado y las herramientas del complemento. Pide «Abre mi reproductor de ISyMusic con music_open_player». Si ya aparece una hora de sincronización, conserva la vinculación actual.

En **Ajustes → Asistente de IA** eliges qué puede hacer ChatGPT. Reproducir música y editar la biblioteca tienen permisos separados.

- **Compartir detalles y portadas** comparte los campos del catálogo, candidatos de MusicBrainz ya guardados, favoritos, hasta 25 pistas siguientes y miniaturas solicitadas por la tarjeta. Los detalles compartidos se guardan en la PC. Un disco ilustrado indica que falta una miniatura.
- **Permitir cambios en mi biblioteca** requiere la ficha activa. Selecciona hasta doce canciones en la tarjeta, pulsa **Editar**, completa los campos, revisa las diferencias y pulsa **Aplicar al catálogo**. Espera al recibo del teléfono. Para volver a los valores previos usa **Deshacer cambios** en el mismo hilo. Si hay un conflicto, prepara otra propuesta con los datos actualizados. El archivo de audio conserva sus etiquetas.
- **Permitir que ChatGPT controle mi música** permite pausar, reanudar o buscar una posición. Con la ficha activa también permite pasar a la pista anterior o siguiente y marcar favoritos. Puedes editar metadatos con el control de reproducción apagado.

Para reutilizar una portada personal, selecciona su canción de origen en Biblioteca, pulsa **Usar portada** y selecciona los destinos. Revisa ambas imágenes y confirma que tienes permiso para usarla. El historial de cambios y las copias de recuperación permanecen en los dispositivos.

### Escuchas y conexión

Una escucha se registra al acumular 30 segundos de reproducción o al finalizar la canción. Desactivar las estadísticas suspende el registro de escuchas. No se reconstruyen las fechas del historial previo. El servidor usa el día local de la PC.

Sin conexión, las escuchas quedan pendientes y la biblioteca se conserva en el teléfono. Abre de nuevo la app cuando tengas red. Si iOS la suspendió, pulsa **Sincronizar ahora** para forzar una comprobación. El control remoto solo opera con la pantalla de la app visible. Las órdenes caducan en ocho segundos.

Si adjuntas una canción sin portada y pides una, la propuesta aparece con **Guardar portada** cuando ISyMCP la vincula a ese mensaje. Tienes hasta una hora para guardarla. Si faltan permisos, pulsa **Abrir ajustes** y activa **Compartir detalles y portadas** y **Permitir cambios en mi biblioteca**. Si caducó o falta la tarjeta, **Pedir otra portada** prepara un borrador con la canción adjunta. Revísalo y pulsa enviar.

### Álbumes, portadas y reproducción desde el chat

Si faltan etiquetas o aparecen valores genéricos como «Track 04» y «Unknown Artist», usa nombres como `04 - Artista - Canción.mp3`. Las etiquetas válidas tienen prioridad. Conserva los nombres de las versiones, por ejemplo «Canción (Live)».

Con **Compartir detalles y portadas** y un servidor compatible con el protocolo 4, la app comparte también el artista del álbum y, cuando corresponde, el título y el artista deducidos del nombre. La ruta y el nombre físico completo quedan en el teléfono. Para los archivos antiguos, esta comparación respeta las ediciones manuales y deja intactos los datos guardados.

Pide a ChatGPT que muestre un álbum con `music_match_tracks` y que incluya la lista de canciones verificada. La tarjeta compara las pistas con la biblioteca sincronizada. Si hay versiones dudosas, abre **Biblioteca** para revisarlas.

- **Portadas.** Si falta la imagen, pide una propuesta con `music_suggest_cover` o pulsa **Elegir portada** para usar tu archivo. **Guardar portada** abre la comparación. Activa **Compartir detalles y portadas** y **Permitir cambios en mi biblioteca** en la PWA, confirma el permiso de uso y pulsa **Aplicar al catálogo**. Puedes deshacer el cambio desde la tarjeta.
- **iPhone.** Activa **Permitir que ChatGPT controle mi música** y deja la PWA visible. Pulsa el triángulo de una pista disponible. La orden caduca si cambia la canción o el teléfono deja de responder. Si Safari bloquea el audio, toca reproducir en el teléfono.
- **Reproductor web.** Una copia importada desde ISyTube se puede escuchar en la tarjeta durante 24 horas. Para una pista que solo existe en el iPhone, puedes elegir una copia idéntica en el navegador. El reproductor comprueba el archivo localmente.
- **Pistas que faltan.** Busca la versión, comprueba el enlace y usa **Importar con ISyTube** únicamente cuando tengas autorización para descargarla. También puedes abrir YouTube sin importar. Para recibir el archivo en el iPhone activa **Recibir canciones nuevas** en **Ajustes → Descargas** y mantén la app visible. Esto consume datos y espacio. El límite es de 18 MiB por M4A. La importación usa el mismo catálogo y control de duplicados que el selector de archivos.

Si cierras el chat durante una descarga, vuelve a la tarjeta y pulsa actualizar. Espera a que indique **En tu biblioteca** antes de reproducir en el iPhone. Desactiva **Recibir canciones nuevas** en **Ajustes → Descargas** si solo quieres escuchar en el navegador.
