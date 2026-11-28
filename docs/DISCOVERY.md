# Discovery (NVIDIA NIM) — estado 2026-11-28

## D0 · CORS desde GitHub Pages — FAIL (DEMONSTRATED, curl)
```
OPTIONS https://integrate.api.nvidia.com/v1/chat/completions
  Origin: https://dannybaanks.github.io, ACR-Method: POST, ACR-Headers: authorization,content-type
  -> HTTP/2 200, SIN Access-Control-Allow-Origin (solo `vary`)
POST (Bearer inválido) -> 401, SIN Access-Control-Allow-Origin
```
⇒ Safari/Chrome bloquean la llamada directa desde la PWA. No se evade (nada de proxies públicos ni desactivar protecciones).
Pendiente de confirmar en navegador real (Chrome escritorio + Safari iOS), pero sin ACAO no hay forma de que pase.

## Consecuencia de diseño
Hace falta un **relay mínimo autohospedable** (`relay/`, por hacer):
- Solo reenvía `POST /v1/chat/completions` a `https://integrate.api.nvidia.com` (host fijo, sin parámetros de destino).
- La clave llega en `Authorization` del usuario, se reenvía y **no se guarda ni se loguea**. Decirlo en la UI: la clave pasa por el relay.
- CORS solo para `https://dannybaanks.github.io`. Límite de tamaño y tiempo. Streaming SSE passthrough.
- Opciones: el usuario lo corre en su PC (Tailscale Serve) o un Cloudflare Worker propio. **No** relay público en el Xeon sin
  consentimiento explícito y revisión de seguridad.

## Siguiente orden (del compose)
P0 UI: pestaña Discovery (brújula), onboarding (botón a https://build.nvidia.com/settings/api-keys), campo de clave oculto en
memoria, URL de relay, botón "Probar conexión" (modelo `nvidia/nemotron-3.5-super-vl-120b-a12b`, reasoning low).
P1 Listening Intelligence: ya existen `plays`, `lastPlayed`, `fav`, `history` en tracks; falta skips tempranos (<30 s),
tiempo escuchado y "completa" (>=80 %) sin duplicar por pause/seek. Perfil local compacto.
P2 harness: tool calling con 7 herramientas (library_query, taste_profile, catalog_search vía `web/enrich.js` mbFetch,
fetch allowlist MusicBrainz/ListenBrainz/CAA, artwork_inspect, recommend, request_import→CAPABILITY_UNAVAILABLE).
Presupuestos: 12 tool calls/turno, 8 iteraciones. Política Sentinel fija en código (MODIFY/DELETE/SHELL/PRIVATE_NET = DENY).
