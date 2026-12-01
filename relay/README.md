# Relay NIM (opcional, para Discovery)

Discovery necesita dos datos: tu **API key de NVIDIA** y la **URL de tu relay**. Este documento explica el segundo.

## Qué es y por qué hace falta

NVIDIA NIM (`integrate.api.nvidia.com`) no envía cabeceras CORS, así que Safari y Chrome bloquean cualquier llamada
directa desde la PWA (comprobado, ver `docs/DISCOVERY.md`). El relay es un programa de ~30 líneas, sin dependencias,
que corre en **tu** ordenador:

- Acepta solo `POST /v1/chat/completions` (y `GET /health` para comprobar que está vivo). Cualquier otra ruta da 404.
- Reenvía siempre al mismo destino: `https://integrate.api.nvidia.com/v1/chat/completions`. No es un proxy genérico.
- Solo responde a peticiones con origen `https://dannybaanks.github.io` (configurable con `ALLOW_ORIGIN`).
- Tu clave viaja en la cabecera `Authorization`, se reenvía y **no se guarda ni se registra**. El log solo tiene fecha, ruta y tamaño.
- Escucha únicamente en `127.0.0.1` (loopback): desde fuera no se ve hasta que tú lo publicas.

## Puesta en marcha (Tailscale, recomendado)

Requisitos: Node 18 o superior en el ordenador, y Tailscale en el ordenador y en el teléfono con la misma cuenta.

1. **Arranca el relay** desde la carpeta del repositorio y déjalo abierto:

   ```bash
   node relay/relay.mjs
   # NIM relay en http://127.0.0.1:8797 (origin https://dannybaanks.github.io)
   ```

2. **Publícalo en tu red privada** (tailnet), en el mismo ordenador:

   ```bash
   tailscale serve --bg --set-path /nim 8797
   tailscale serve status        # muestra la dirección https://<tu-pc>.<tu-red>.ts.net/nim
   ```

   Si Tailscale pide activar HTTPS / MagicDNS, actívalo en el panel de administración. Solo los dispositivos de tu
   tailnet pueden abrir esa dirección.

3. **En el teléfono**: abre la app de Tailscale, conéctate y comprueba en Safari
   `https://<tu-pc>.<tu-red>.ts.net/nim/health`. Debe responder `{"error":null}`.

4. **En ISyMusic → Discovery**, pega:

   ```
   https://<tu-pc>.<tu-red>.ts.net/nim
   ```

   Sin `/v1/chat/completions` al final (la app lo añade; si lo pegas, la app lo quita).

## Formatos de URL aceptados

| Caso | URL que se pega |
|---|---|
| Tailscale Serve con `--set-path /nim` | `https://mi-pc.tail1234.ts.net/nim` |
| Tailscale Serve en la raíz (`tailscale serve --bg 8797`) | `https://mi-pc.tail1234.ts.net` |
| Otro proxy o túnel HTTPS propio | `https://relay.midominio.com` (la ruta base que lleve al relay) |
| Abrir la app en el mismo ordenador del relay | `http://127.0.0.1:8797` |

Se rechazan: direcciones `http://` que no sean locales y la propia dirección de NVIDIA (`integrate.api.nvidia.com`),
que no funcionaría por CORS.

## Variables

| Variable | Por defecto | Uso |
|---|---|---|
| `PORT` | `8797` | Puerto local. Si lo cambias, cambia también el de `tailscale serve`. |
| `ALLOW_ORIGIN` | `https://dannybaanks.github.io` | Origen permitido. Para desarrollo local, por ejemplo `http://localhost:8080`. |

## Problemas frecuentes

| Mensaje en la app | Causa probable |
|---|---|
| "no se pudo contactar el relay" (en Safari: *Load failed*) | Relay apagado, ordenador dormido o Tailscale desconectado en el teléfono. |
| "el relay respondió 404" | Ruta incorrecta: con `--set-path /nim` la URL debe terminar en `/nim`. |
| "el relay rechaza esta app" | `ALLOW_ORIGIN` no coincide con el origen desde el que abres la PWA. |
| "NVIDIA rechazó la clave" | Clave inválida, caducada o sin acceso al modelo. |
| "el relay no pudo llegar a NVIDIA" | El ordenador del relay no tiene internet o NVIDIA tardó más de 120 s. |

## Seguridad

- El relay no es persistente: si reinicias el ordenador, vuelve a lanzar `node relay/relay.mjs`
  (`tailscale serve --bg` sí se mantiene).
- No lo expongas a internet con Tailscale Funnel ni con un túnel público sin revisarlo: cualquiera con una clave de
  NVIDIA podría usarlo a tu costa de ancho de banda.
- El Xeon u otra máquina compartida solo deberían alojarlo con consentimiento explícito.
