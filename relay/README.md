# Relay NIM (opcional, para Discovery)

NVIDIA NIM no envía cabeceras CORS, así que la PWA no puede llamarlo directo (ver `docs/DISCOVERY.md`).
Este relay reenvía únicamente `POST /v1/chat/completions` a `integrate.api.nvidia.com`.

```bash
ALLOW_ORIGIN=https://dannybaanks.github.io node relay/relay.mjs     # escucha en 127.0.0.1:8797
tailscale serve --bg --set-path /nim 8797                          # HTTPS privado en tu tailnet
```
En ISyMusic → Discovery → URL del relay: `https://<máquina>.<tailnet>.ts.net/nim`.

- Tu clave **pasa por el relay** en cada petición; el relay no la guarda ni la registra (solo loguea fecha, ruta y tamaño).
- Escucha solo en loopback. No lo expongas a internet (Funnel) sin revisarlo: cualquiera con una clave podría usarlo.
