# Handoff — integración ISyMusic x ISyWebKit (2026-11-29)

Sesión: AutoClaw. Alcance: COMPOSE 2026-11-29 §12 (comprensión + arquitectura mínima +
prototipo). **No** se reestructuró ISyMusic, **no** se tocó el empaquetador.

## Qué quedó hecho y verificado

| Entrega | Archivo | Evidencia |
|---|---|---|
| Contrato reconciliado | `docs/PROVIDER_CONTRACT.md` | derivado de código real, no inventado |
| Prototipo del bridge | `web/provider-bridge.js` | inerte sin contenedor nativo |
| Tests del bridge | `tests/provider-bridge.test.mjs` | 14/14 |
| Suite completa | — | **24/24** |
| Arquitectura + mapa | `docs/ARCHITECTURE-INTEGRATION.md` | cifras verificadas en disco |

Commits: `ad777fb` (contrato + bridge + tests), `03bd3ae` (arquitectura).
Ningún archivo existente fue modificado; los 4 son nuevos. Riesgo de conflicto con
otros agentes: nulo para la UI (no se tocó `web/app.js`).

## Hallazgo que ahorra trabajo

`music-provider.v1` **ya estaba implementado** en ISyWebKit, con fixture y 33/33 tests.
No hacía falta diseñar un contrato: hacía falta reconciliarlo. Eso es lo que hay en
`docs/PROVIDER_CONTRACT.md`.

Segundo hallazgo: ISyMusic solo asume "archivo local" en **una** función (`loadTrack`).
La cola (`S.queue`, `playList`, `next`, `prev`) ya opera sobre ids. La integración mínima
es una rama por `owner`, no una reestructuración.

## Siguiente paso concreto, en orden

1. **Desbloquear el dispositivo** (bloquea todo lo demás). Ver abajo.
2. `loadTrack()`: rama `owner === 'external_provider'` (pausar `audio`, ceder control).
3. `owner`/`source_type` al crear/importar tracks; las canciones locales ya no cambian.
4. ISyWebKit: emitir `search.results`.
5. Solo con dispositivo vivo: Fase B (matriz de paridad) y Fase C (selectores reales).

## Bloqueo del dispositivo (transferido a Danny)

Estado a 2026-11-29 05:30, verificado:

- `usbmuxd` **ve el iPhone en USB** (`lsusb`: `05ac:12a8`), pero **no lo enumera**
  (`iphone-control devices` → "No device connected over USB").
- `ddi/` vacío; WDA no monta la imagen: `developer disk image: device socket io failed`.
- Causa: el daemon arrancó 22:44:40 y usbmuxd se reinició 23:11:21 → túnel viejo.
  **Ya corregido**: daemon reiniciado con pid nuevo.
- **WDA re-firmado** 2026-11-29 05:24 → perfil válido hasta 2026-12-06.
- Persiste el fallo de enumeración: es el `@fail#2fbc` conocido, requiere manos humanas
  (desbloquear el iPhone, aceptar "Confiar", re-enchufar o `systemctl restart usbmuxd`;
  `sudo -n` no está disponible para el agente).

## Lo que NO está demostrado (no confundir)

- Que YouTube Music funcione en el iPhone dentro de ISyWebKit: **NOT_DEMONSTRATED**.
- Que los selectores de metadatos acierten contra el sitio real: **NOT_DEMONSTRATED**.
- Que el bloqueador de anuncios sirva: **NOT_DEMONSTRATED**.
- Que el bridge funcione con WebKit real: solo con datos sintéticos (**INFERRED**).
- Acceso a sesiones de Safari desde un IPA: **UNSUPPORTED**.

## Memoria compartida

ISyMem quedó separado en tres proyectos, como pedía §11:
`isymusic` (reproductor) · `isywebkit` (proveedor) · `isycode` (entorno agéntico).
Las anclas de ISyMusic se movieron de `isycode` a `isymusic` conservando id, fecha y texto.
