# ISyChat en Discovery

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

1. En **Discovery → ISyChat**, pulsa **Continuar con ChatGPT**. El navegador se abre en la computadora. El retorno a 127.0.0.1 solo funciona en esa máquina. Si no terminas en cinco minutos, repite el intento.
2. Autoriza el uso del plan si está disponible. El servicio prueba primero GPT-6.2-Sol con esfuerzo bajo si tu cuenta lo ofrece. Si el proveedor rechaza específicamente el modelo, prueba otro visible y recuerda el que devolvió texto durante la sesión del servicio. Las credenciales se guardan en `isychat/profile.json` dentro del directorio privado, con permisos 0600. No pegues direcciones de autorización ni credenciales en un chat.
3. Vuelve a ISyChat. Con la casilla de compartir activa, pregunta «¿De qué álbum es esta canción?». Solo se permite consultar los datos de la pista elegida. El reproductor funciona localmente con o sin este servicio.
4. Para desconectar, usa **Cerrar sesión de ChatGPT**. Si la revocación falla, retira el acceso también desde la configuración de ChatGPT. Para detener el servicio en terminal pulsa Ctrl+C. Si se inició como unidad temporal, usa `systemctl --user stop isychat`. Para desactivar únicamente esta ruta usa `tailscale serve --https=10444 off`.

Si ves **Volver a comprobar**, verifica Tailscale, la sincronización del teléfono y que el servicio siga abierto. Si el puerto está ocupado, comprueba `systemctl --user is-active isychat` antes de iniciar otra copia. La unidad temporal dura hasta que termina la sesión del gestor de usuario. Tras reiniciar, vuelve a iniciar el servicio.

## Si el chat no responde

**Alcanzaste el límite** indica que debes consultar [Gestionar uso](https://chatgpt.com/settings/usage). Revisa el límite de ISyMusic y el de tu plan. Puedes seguir escuchando música y conservar el borrador mientras esperas. Cuando tengas uso disponible, vuelve a pulsar Enviar. El servidor conserva la sesión y detiene los reintentos al recibir el límite.

Cada mensaje permite hasta seis llamadas en total entre solicitudes al modelo y consultas locales a la música. El máximo es un límite de seguridad. Un mensaje sencillo normalmente requiere una sola solicitud al modelo. Las respuestas de GPT usan la cuota compartida de ChatGPT. Reproducir música local funciona sin usarla.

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

En una PC personal con ISyMCP iniciado en el puerto local 8791 y la sesión web abierta, arranca el servicio con `ISYCHAT_ASK=1 node daemon.mjs`. Esta opción está desactivada por defecto. Habilítala solo si quieres que el teléfono vinculado pueda enviar consultas a la cuenta abierta en el navegador de la PC, que puede ser distinta de la cuenta de OAuth. Para desactivarla inicia de nuevo el servicio sin esa variable.

En la caja de ISyChat, escribe `/sol Recomiéndame tres canciones parecidas`. Marca la casilla de compartir para incluir título, artista y álbum. Cada consulta crea una conversación independiente que puede quedar guardada en ChatGPT.com y en el historial local de ISyMCP. Se pide Sol 6.2 Instantánea sin activar herramientas locales. Se aplican los límites de la cuenta web.

Sin el prefijo, ISyChat usa OAuth y excluye los turnos web del contexto. Si se alcanza un límite se conserva el borrador. Nunca se reenvía automáticamente por la otra vía. Si hay un corte, revisa el historial de la PC antes de repetir una consulta web.

## Límites

El hilo de ChatKit de la prueba vive en memoria. La PWA usa su propio diálogo y un historial temporal independiente de ChatGPT.com. Las pruebas simuladas no demuestran que la cuenta tenga acceso al plan.

La prueba de Chrome usa un origen local simulado porque Chrome falló al crear el iframe aislado desde una página sin origen. No hace falta desactivar el aislamiento.
