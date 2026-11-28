# ISyMusic Engine — contrato v1 (borrador, NO implementado)

Estado: **NOT_DEMONSTRATED**. Este documento es el contrato que deben cumplir el motor personal y la demo.
La PWA funciona completa sin ningún motor.

## Modos
| Modo | Transporte | Quién lo usa |
|---|---|---|
| Offline | ninguno | todos (por defecto) |
| Personal | Tailscale Serve (HTTPS de la tailnet), listener propio | el dueño de la máquina |
| Community demo | Tailscale Funnel u otro HTTPS público, **otro proceso y contenedor** | visitantes, con límites |

Nunca el mismo listener para personal y demo. Nunca exponer ISyMCP.
Pendiente de probar: que Safari en la PWA de `github.io` pueda llamar a un `*.ts.net` de la tailnet (CORS + acceso a red privada).

## API
```
GET  /v1/health        -> {status:"ok", version}
GET  /v1/capabilities  -> {inputs:["file","url"], sources:[...allowlist], outputs:["m4a"], contract:1}
GET  /v1/limits        -> límites vigentes y ocupación REAL (cola, jobs activos); nunca cifras inventadas
POST /v1/jobs          {source:{kind:"url"|"upload", url?}, idempotency_key}  -> 202 {id, owner_token(solo una vez)}
GET  /v1/jobs/{id}                 Authorization: Bearer <owner_token>
POST /v1/jobs/{id}/cancel          mata el grupo de procesos del job (kill -TERM -pgid, luego KILL)
GET  /v1/jobs/{id}/manifest
GET  /v1/jobs/{id}/artifact        soporta Range / 206 para reanudar
```
- `idempotency_key` (UUID generado por la PWA y persistido antes de enviar): reintentos tras error de red ambiguo
  devuelven el mismo job, no crean otro.
- Cada job solo es visible con su `owner_token`. Sin listado global de jobs.

Estados: `QUEUED → VALIDATING → PROCESSING → METADATA → READY` · terminales `FAILED | CANCELLED | EXPIRED`.
Respuesta de estado: `{id, state, progress:{step, pct|null}, error?:{code, detail}, expires_at}`.

## Manifest
```json
{"contract":1,"job":"…","title":"…","artist":"…","album":null,"duration":213.4,
 "format":"m4a","mime":"audio/mp4","size":5123456,"sha256":"…","cover":{"mime":"image/jpeg","embedded":true},
 "provenance":{"source":"<host permitido>","tool":"ffmpeg x.y","identified_by":"tags|acoustid|manual|none"}}
```
Metadatos inciertos ⇒ `null`, nunca inventados; la PWA ofrece edición manual antes de importar.
Remix / live / remaster = grabaciones distintas.

## Cliente (PWA)
1. Persistir `{engine, id, owner_token, idempotency_key}` en IndexedDB **antes** de mostrar progreso.
2. Al reabrir: consultar jobs pendientes, reanudar descarga con `Range` desde los bytes ya guardados.
3. Calcular SHA-256 local; si no coincide con el manifest, descartar. Solo entonces crear la pista.
4. Una descarga incompleta nunca aparece en la biblioteca.

## Engine (recomendación)
Python + FFmpeg/FFprobe (subprocess con lista fija de argumentos, sin shell), Chromaprint `fpcalc` + AcoustID/MusicBrainz
opcionales con rate-limit, Cover Art Archive. Sin LLM. Jobs en SQLite + directorio temporal por job, limpieza por TTL.

## Límites iniciales de la demo (propuestos, no medidos)
1 job concurrente · cola 5 · 2 CPU · 1024 MiB RAM · sin GPU · entrada/salida 50 MiB · timeout 120 s ·
tmp 1 GiB · TTL artefacto 15 min · 3 jobs/hora/cliente + tope global. Rechazar con 503 si PSI de memoria/CPU alto.

## Seguridad de la demo (gate G5)
Usuario sin privilegios, contenedor rootless con rootfs read-only, tmpfs exclusivo, sin montajes personales, sin docker
socket, sin GPU, sin credenciales, sin cookies. Fuentes: allowlist explícita de contenido libre/autorizado.
SSRF: resolver DNS una vez, fijar IP, rechazar loopback/RFC1918/link-local/CGNAT 100.64/10 (tailnet)/metadata, revalidar
cada redirección; además egress firewall en el contenedor (la validación de app no basta). Kill switch: parar el
servicio Funnel sin tocar el resto del Xeon.
