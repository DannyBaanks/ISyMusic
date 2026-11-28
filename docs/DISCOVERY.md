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

## 2026-11-28 (2) — implementado (commit siguiente a 41ca0e2)
| Gate | Estado |
|---|---|
| D0 relay: preflight con ACAO, clave inválida → 403 de NVIDIA con CORS, origen ajeno 403, otras rutas 404, log sin cabeceras | DEMONSTRATED (curl) |
| D0 modelo exacto vía relay: 200 en 0.8 s (NVIDIA reporta `private/nvidia/nemotron-3.5-super-120b-a12b`) | DEMONSTRATED |
| D1 tool calling nativo (finish_reason=tool_calls, tool_call_id) | DEMONSTRATED (real) |
| D1 desconocidas/args inválidos/presupuesto/consentimiento/clave fuera de mensajes | DEMONSTRATED con modelo simulado (`tests/discovery.test.mjs`) |
| D2 E2E real: 13 tool calls, 8/8 recomendaciones con mbid verificado, 205 s | DEMONSTRATED (node, `tests/live_discovery.mjs`) |
| D4 UI navegador escritorio: onboarding, conectar, consentimiento, actividad [OK]/[>>], Detener | DEMONSTRATED (Playwright, capturas en docs/) |
| Clave no persiste sin consentimiento | DEMONSTRATED (IndexedDB inspeccionado) |
| Safari iOS, streaming, artwork_inspect (visión), fetch genérico | NOT_DEMONSTRATED / no implementado |

Pendiente: mostrar recomendaciones guardadas aunque la clave no esté en memoria (hoy el onboarding las tapa);
artwork_inspect; fetch allowlist; streaming; MusicBrainz es el cuello de botella (1 req/s, ~200 s por corrida) — cachear
consultas en IndexedDB; probar en iPhone con relay vía `tailscale serve`.
Listening Intelligence añadida en app.js: sesión por pista, segundos solo con avance continuo (<2 s), plays≥30 s,
completes (ended o ≥80 %), skips (<30 s), listenSec. Toggle para desactivarla en Discovery → Privacidad.
