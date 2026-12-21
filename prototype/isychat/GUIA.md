# Probar Discovery con ISyChat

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

## Límites

Los hilos desaparecen al cerrar el proceso. No se han conectado el iPhone ni Tailscale. El inicio de sesión real necesita un identificador persistente del servidor personal, verificación del callback, del token de identidad y de los permisos concedidos. El historial debe aislarse por usuario y volver a enviarse solo con los permisos vigentes. La dirección de retorno 127.0.0.1 corresponde a la computadora que inicia la conexión.

La prueba de Chrome usa un origen local simulado porque Chrome falló al crear el iframe aislado desde una página sin origen. No hace falta desactivar el aislamiento.
