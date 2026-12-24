# Chat de ISyMusic

## Conectar la computadora

En Linux, abre una sesión gráfica con navegador predeterminado, Node 24, Tailscale y la sincronización de ISyMusic ya vinculada. El teléfono debe haber sincronizado al menos una vez. Desde esta carpeta, instala las dependencias del servicio si faltan y arráncalo en una terminal.

```sh
npm install
node daemon.mjs
```

Desde otra terminal habilita la ruta privada en un puerto libre. Mantén el puerto 10443 de sincronización tal como está.

```sh
tailscale serve --bg --https=10444 http://127.0.0.1:47839
```

Solo la PWA de `https://dannybaanks.github.io` con el vínculo activo puede solicitar la conexión desde el navegador. No habilites Funnel para este puerto. El servicio lee la identidad del teléfono en `music.sqlite` y deriva una credencial independiente de la clave de vinculación. Mantén privado el directorio `~/.local/share/isymusic-sync/`.

1. En **Chat**, pulsa **Continuar con ChatGPT**. El navegador se abre en la computadora. El retorno a 127.0.0.1 solo funciona en esa máquina. Si no terminas en cinco minutos, repite el intento.
2. Autoriza el uso del plan si está disponible. En el modo OAuth, el servicio prueba primero GPT-6.2-Sol con esfuerzo bajo si tu cuenta lo ofrece. Si el proveedor rechaza específicamente el modelo, prueba otro visible y recuerda el que devolvió texto durante la sesión del servicio. Las credenciales se guardan en `isychat/profile.json` dentro del directorio privado, con permisos 0600. No pegues direcciones de autorización ni credenciales en un chat.
3. Vuelve a **Chat**. Pulsa **+**, adjunta una canción y pregunta «¿De qué álbum es esta canción?». Solo se permite consultar los datos de la pista elegida. El reproductor funciona localmente con o sin este servicio.
4. Para desconectar, toca el nombre del modelo y elige **Cerrar sesión de ChatGPT**. Si la revocación falla, retira el acceso también desde la configuración de ChatGPT. Para detener el servicio en terminal pulsa Ctrl+C. Si se inició con systemd, usa `systemctl --user stop isychat`. Para desactivar únicamente esta ruta usa `tailscale serve --https=10444 off`.

Si Chat no conecta, muestra una causa con su código y reintenta solo mientras lo tienes abierto.

| Código | Qué pasa |
| --- | --- |
| `SIN_INTERNET` | El teléfono no llega a internet. |
| `TAILSCALE_APAGADO` | La computadora contesta por Funnel en el puerto 10000, pero no por la red privada. Activa Tailscale en el teléfono. |
| `PC_NO_RESPONDE` | Ninguna dirección contesta. La computadora está apagada, suspendida o sin internet. Sin Funnel en el puerto 10000 también puede ser Tailscale. |
| `CHAT_CAIDO` | La computadora contesta, pero el servicio de Chat falla. |
| `PC_OCUPADA` | El servicio atiende otra petición. |
| `SIN_VINCULO` | La clave del teléfono ya no es válida. Vincúlalo otra vez. |

Si el puerto está ocupado, comprueba `systemctl --user is-active isychat` antes de iniciar otra copia. 

## Iniciar con la computadora

`isychat.service` inicia el modo Sol desde `~/Development/ISyCo_Git/ISyMusic-qr21`. Si usas otra carpeta, cambia las dos rutas del archivo.

```sh
install -m 644 prototype/isychat/isychat.service ~/.config/systemd/user/isychat.service
systemctl --user daemon-reload
systemctl --user enable --now isychat
```

Si había una unidad temporal con el mismo nombre, detenla antes de instalar. Para que arranque sin iniciar sesión, activa `loginctl enable-linger`. Sol también necesita que ISyMCP esté encendido. Para quitar el arranque automático usa `systemctl --user disable --now isychat`.

## Respuestas en curso

La PWA solicita `application/x-ndjson` en `/ask`. Los clientes anteriores reciben el JSON final habitual. El modo OAuth admite fragmentos de texto y llamadas del lector musical. Sol obtiene avances del estado local de ISyMCP cuando coinciden la conversación, su URL y el mensaje pendiente. En hilos nuevos o si el puente no publica avances, Chat mantiene una animación hasta la respuesta final.

Al adjuntar una pista, **Leer la ficha de la canción** consulta los datos que has compartido. **Consultar a Sol** indica que el puente está atendiendo tu solicitud. Solo se muestran operaciones adicionales si llegan eventos identificados del turno. Las llamadas internas del sitio que el puente no reporta quedan fuera del registro. El contenido de la respuesta no activa herramientas.

## Si el chat no responde

**Alcanzaste el límite** indica que debes consultar [Gestionar uso](https://chatgpt.com/settings/usage). Revisa el límite de ISyMusic y el de tu plan. Puedes seguir escuchando música y conservar el borrador mientras esperas. Cuando tengas uso disponible, vuelve a pulsar Enviar. El servidor conserva la sesión y detiene los reintentos al recibir el límite.

En el modo OAuth, cada mensaje permite hasta seis llamadas en total entre solicitudes al modelo y consultas locales a la música. El máximo es un límite de seguridad. Un mensaje sencillo normalmente requiere una sola solicitud al modelo. Las respuestas de GPT usan la cuota compartida de ChatGPT. Reproducir música local funciona sin usarla.

## Pruebas de desarrollo

`node --test session.test.mjs` comprueba la selección del modelo, la detección de límites y el número máximo de llamadas con respuestas simuladas.

`node --test account.test.mjs` comprueba el retorno local, la firma, los permisos, la renovación y la revocación contra un proveedor simulado. El acceso real requiere el consentimiento del titular y un plan compatible.

### Tarjeta de muestra aislada

```sh
node browser.mjs ../../../ISyMCP-cards-live ../../tests/e2e/out/isychat/final.png
```

**Usa solo una copia de confianza de ISyMCP.** Bun ejecuta su código para generar la tarjeta. Esta prueba nunca necesita credenciales ni acceso a tu música.

Ejecuta los comandos desde `prototype/isychat` con Node 24, las dependencias de ISyMusic y de esta carpeta instaladas, Chrome, Bun y uv. La ruta del primer comando apunta al repositorio de ISyMCP con `src/music/view.ts`. Se probó con la versión 8f0ccf7 de ese repositorio. La página de prueba está aislada de la red. El botón flotante abre una pregunta fija y la tarjeta de álbum en un iframe. El script comprueba el cambio de destino, el bloqueo de reproducción sin conexión y la reapertura.

```text
MCP Apps handshake, album, iPhone disabled offline, web selection OK
```

## Comprobaciones independientes

`node oauth.mjs` consulta la configuración pública de OpenAI y solicita una redirección anónima, sin seguirla.

```text
OIDC discovery OK, PKCE S256, callback on 127.0.0.1
Anonymous authorize: 302 login path: true redirect error: false plan eligibility: unverified
```

`node probe.mjs` ejecuta el SDK de OpenAI con respuestas simuladas y consulta el lector real de Discovery sobre una biblioteca de prueba.

```text
{"title":"In The Zone","artist":"Airbird & Napolian","album":"Mr. Foolish"}
```

`uv run chatkit_probe.py` crea un hilo de ChatKit Server y recupera un widget equivalente en otra instancia que comparte el mismo almacén en memoria.

```text
ChatKit thread created and reloaded from memory with album card and action
```

| Resultado | Interpretación |
|---|---|
| 302 y login path true | Se llegó a la pantalla de acceso. Falta validar el consentimiento y la elegibilidad de la cuenta. |
| INCOMPLETE | El flujo terminó sin confirmación. Descarta ese turno. |
| UNKNOWN_TOOL | Discovery rechazó una función fuera de la lista de lectura. |
| ChatKit y MCP Apps correctos | Son dos interfaces independientes. El widget de ChatKit solo declara la acción. La interacción en Chrome utiliza MCP Apps. |

## Preguntar a Sol en ChatGPT.com

En una PC personal con una versión compatible de ISyMCP iniciada en el socket Unix `~/.codex-web-http/isymcp.sock` y la sesión web abierta, arranca el servicio con `ISYCHAT_ASK=1 node daemon.mjs`. El directorio `.codex-web-http` debe pertenecer al usuario y tener modo `0700`; ISyChat rechaza enlaces simbólicos, directorios accesibles por otros usuarios y archivos que no sean sockets del propietario. Esta opción está desactivada por defecto. Habilítala solo si quieres que el teléfono vinculado pueda enviar consultas a la cuenta abierta en el navegador de la PC, que puede ser distinta de la cuenta de OAuth. Para desactivarla inicia de nuevo el servicio sin esa variable.

Al migrar desde la conexión por el puerto 8791, reinicia ISyMCP para crear el socket y rotar el token existente antes de volver a habilitar Ask. ISyChat conserva las rutas HTTP internas del puente, pero no envía credenciales ni mensajes mediante TCP local.

Con el puente habilitado, Sol 6.2 Instantánea es la opción predeterminada. Escribe tu pregunta sin prefijo. La sesión de OAuth sigue siendo necesaria para acceder al servicio. El mensaje se dirige a la cuenta web de la PC y se aplican sus límites. Las herramientas locales de Ask permanecen desactivadas.

El primer mensaje crea un hilo. El servicio asocia su URL al dispositivo y a la identidad vinculada. Los mensajes siguientes vuelven al mismo hilo, incluso al preguntar desde el reproductor. El menú **Conversaciones** muestra hasta 40 hilos y la vista recupera hasta 40 mensajes recientes. Pulsa **Nuevo chat** para empezar otro. Las consultas pueden quedar guardadas en ChatGPT.com y en el historial local de ISyMCP.

Si se alcanza un límite, se conserva el borrador. El servicio no cambia de vía automáticamente. Si hay un corte, revisa el hilo antes de reenviar. Si la primera respuesta de un chat nuevo tarda más de 100 segundos, el servicio busca en el historial local de ISyMCP el registro de ese mensaje exacto y vincula el hilo cuando termina. Mientras tanto no acepta otro envío, hasta un máximo de cuatro minutos. Si pulsas **Nuevo chat**, la respuesta tardía se añade a **Conversaciones** sin cambiar de hilo. Si el vínculo a la conversación ya no está disponible, selecciona otro hilo o crea uno nuevo.

## Descargar una canción desde el chat

1. Pide a Sol la canción o el álbum, por ejemplo «ponme aquí la tarjeta para descargar esa canción».
2. En la tarjeta, pulsa **Descargar**, elige una versión y compruébala con **Ver en YouTube**.
3. Marca la autorización y pulsa **Descargar**. La canción se descarga en tu computadora y pasa a este dispositivo.

Para recibirla necesitas **Recibir canciones nuevas** activo en **Ajustes → Descargas** e ISyMusic en pantalla. La tarjeta dura 24 horas. Si Sol abre una tarjeta que no se puede mostrar aquí, verás un aviso con el enlace a ChatGPT. Las tarjetas de respuestas anteriores a esta versión no se recuperan.

La PWA consulta la tarjeta en `/card` del servicio de sincronización con la clave de tu vínculo. Envía solo la clave de la tarjeta, el número de pista y la versión elegida.

## Límites

En el modo Sol el índice privado conserva hasta 40 respuestas por conversación con los nombres y estados de actividad, sin argumentos ni imágenes. El puente añade a cada mensaje de ChatGPT.com una referencia aleatoria del turno, porque Sol decide cuándo abrir una tarjeta. ISyMCP debe admitir `chatRef` en `music_match_tracks` y `music_suggest_cover`, o la misma referencia en `query` con `music_open_player`. Actualiza las herramientas del conector al cambiar la versión. La PWA recibe la propuesta vinculada mientras siga vigente y usa el reproductor incluido para mostrarla. Ningún enlace escrito por el modelo carga componentes. Una propuesta ajena, reemplazada o caducada no se aplica.

El modo OAuth sin puente mantiene un historial temporal independiente de ChatGPT.com. La prueba de ChatKit usa memoria y respuestas simuladas. En la PWA, las tarjetas de álbum usan el componente incluido con ISyMusic y datos de tu biblioteca. Si falta el componente sin conexión, verás la lista local de pistas.

La prueba de Chrome usa un origen local simulado porque Chrome falló al crear el iframe aislado desde una página sin origen. No hace falta desactivar el aislamiento.

## Probar las tarjetas que sirve ISyMCP

Desde esta carpeta, con Bun, Chrome, FFmpeg y ambas copias de confianza con dependencias instaladas, ejecuta el siguiente comando. Para WebKit de Playwright añade `ENGINE=webkit` al inicio.

```sh
node card-browser.mjs ../../../ISyMCP-cards-live
```

La prueba crea una biblioteca aislada bajo `tests/e2e/out/isychat`, consulta las herramientas y el recurso MCP de la copia indicada y monta el HTML en la vista Chat mediante AppBridge. Simula la descarga de un archivo vencido y después entrega el icono local como imagen válida. Comprueba la vista previa de **Guardar portada** y los botones del álbum. No envía mensajes ni guarda nada en tu biblioteca. Los resultados de herramientas se entregan directamente al componente durante la prueba. La respuesta escrita de Sol por sí sola carece de esos datos.
