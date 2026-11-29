# ISyMusic x ISyWebKit — arquitectura actual y mapa de integración

Fecha: 2026-11-29. Base: código en disco, no reportes previos.
Etiquetas: **DEMONSTRATED** / **INFERRED** / **NOT_DEMONSTRATED** / **UNSUPPORTED** (§14).

Misión: comprender ambos proyectos y determinar la arquitectura mínima de integración.
**No** se reestructura ISyMusic (§12), **no** se reimplementa el empaquetador (§8),
**no** se convierte ISyWebKit en otro reproductor (§3).

---

## 1. Estado real de cada proyecto

### ISyMusic — reproductor y frontend

| Aspecto | Estado | Evidencia |
|---|---|---|
| PWA publicada | DEMONSTRATED | `github.com/DannyBaanks/ISyMusic` + Pages, CI verde |
| Suite de tests | DEMONSTRATED | 24/24 (`node --test tests/*.test.mjs`) |
| Reproducción en iPhone físico | DEMONSTRATED | confirmado por Danny 2026-11-28 (`docs/HANDOFF.md`) |
| Biblioteca local (IndexedDB + OPFS) | DEMONSTRATED | `web/db.js`, importador en `web/app.js` |
| Enriquecimiento MusicBrainz | DEMONSTRATED | `web/enrich.js`, `tests/live_mb.mjs` |
| Discovery / Nemotron via relay | DEMONSTRATED (relay) | 10/10 tests; E2E 8/8 recs |
| Discovery desde el iPhone de punta a punta | NOT_DEMONSTRATED | falta clave + relay vivo (`HANDOFF`) |
| EQ DSP en iPhone | NOT_DEMONSTRATED | `HANDOFF` lo declara |
| Soporte de pista externa | **no existe** | §3 de este informe |

Tamaño: 1.7 MB, 1412 líneas JS (`app.js` 952, `meta.js` 163, `discovery.js` 141, `db.js` 68, `enrich.js` 71, `sw.js` 17).

### ISyWebKit — micronavegador / proveedor multimedia

| Aspecto | Estado | Evidencia |
|---|---|---|
| Código V0 completo | DEMONSTRATED | `git log` main @ `60c9c36` |
| Tests core en Linux | DEMONSTRATED | `swift test` 33/33 (Swift 6.4.2) |
| Compilado para iOS (arm64) | DEMONSTRATED | IPA 0.1.0 en `Evidence/build/` |
| Instalado en el iPhone | DEMONSTRATED | 2026-11-28 22:37 via iloader |
| Ejecutado y navegando YouTube Music | **NOT_DEMONSTRATED** | Fase B pendiente |
| Selectores de metadatos contra el sitio real | **NOT_DEMONSTRATED** | Fase C pendiente |
| Bloqueador de anuncios eficaz | **NOT_DEMONSTRATED** | `@state#5856` lo declara |
| Contrato JSON `music-provider.v1` | DEMONSTRATED (unit) | fixture `expected_contract.json` |
| Repo publicado | **no** | sin remoto `origin` |

## 2. El acoplamiento que falta

Hoy no hay ninguna conexión entre ambos: ISyMusic no sabe que ISyWebKit existe, e
ISyWebKit no tiene consumidor. El único lazo es conceptual (ambos son de Danny).

Lo que ya está alineado **sin haberse coordinado**:

- ISyWebKit emite `track.changed / metadata.updated / playback.changed / capabilities.changed`
  — exactamente los eventos que el COMPOSE §9 pide.
- Su `ProviderCapabilities.v0` declara `search: true, metadata: true` y el resto `false`,
  que es la política correcta: capacidades verificadas, no deseadas (§6).
- `PlaybackSnapshot.owner` ya es siempre `external_provider`: la propiedad del stream
  queda explícita de origen.

## 3. Punto único de divergencia (la buena noticia)

ISyMusic no está acoplado a archivos locales en todas partes: está acoplado en **un**
sitio, `loadTrack()` (`web/app.js`).

```
if (loadedId !== t.id) {
  const f = await loadAudio(t);     // asume archivo local
  ...
  audio.src = objURL;
}
```

El resto (`playList`, `next`, `prev`, `toggle`, `S.queue`) opera sobre **ids**, no sobre
archivos. Es decir: la cola ya es agnóstica. Solo la carga asume archivo.

**Conclusión (INFERRED):** la integración mínima es una rama por `owner` en `loadTrack()`,
más un campo `owner`/`source_type` en el track. No hace falta tocar cola, biblioteca,
búsqueda ni Discovery.

## 4. Mapa de integración

```
                       ISyMusic (PWA)
  ┌──────────────────────────────────────────────────────┐
  │  UI · biblioteca · búsqueda · Discovery · MediaSession│
  │                        │                              │
  │                   S.queue (ids)                        │
  │                        │                              │
  │                  loadTrack(t)                          │
  │                    ╱        ╲                          │
  │        owner=local          owner=external_provider    │
  │            │                          │                │
  │       loadAudio(t)            provider-bridge.js       │
  │      ┌─────┴─────┐                    │                │
  │   OPFS        IndexedDB               │                │
  │   (audio)      (blob)                 │                │
  └───────────────────────────────────────┼────────────────┘
                                          │  music-provider.v1
                                          │  (eventos + snapshot)
                              ┌───────────┴───────────┐
                              │      ISyWebKit        │
                              │  WKWebView + Bridge   │
                              │  ProviderBridge.swift │
                              └───────────┬───────────┘
                                          │
                                 music.youtube.com
                                 (UI y stream del proveedor)
```

Regla de propiedad (§15): ISyMusic nunca posee el stream externo; ISyWebKit nunca posee
la biblioteca ni la UI musical.

## 5. Las tres alternativas del §8 (empaquetador PWA → IPA)

No se implementa ninguna: se evalúan para el responsable del empaquetador.

| | A: PWA + app complementaria | B: ISyMusic como IPA con ISyWebKit embebido | C: contenedor con dos WebKit |
|---|---|---|---|
| Viabilidad | **Alta** — es el estado actual + bridge | Media — exige empaquetar y coordinar ciclo de release | Baja-media |
| Comunicación | URL scheme / `postMessage` entre apps; **limitada por iOS** | Bridge directo en proceso (`WKScriptMessageHandler`) | Dos `WKWebView` con relay explícito |
| Persistencia de sesión | La de Safari/PWA (storage propio) | Storage del contenedor | Cada WebKit aísla su storage |
| Aislamiento de orígenes | Natural (apps distintas) | Hay que aislarlo a mano | Natural por `WKWebView` separado |
| Multimedia | Dos reproductores → riesgo de solape | Un solo `AVAudioSession` → controlable | Dos sesiones → hay que coordinar |
| Compat. iOS | Máxima | Restringida por firma/perfil | Media |
| Reutilización de código | **Total** | Alta | Media |
| Dependencia del empaquetador | **Ninguna** | Total | Alta |

**Recomendación (INFERRED): A primero.** Requiere cero cambios en el empaquetador, cero
riesgos de certificado y conserva la PWA actual. Es la única que entrega algo verificable
sin depender de trabajo de terceros.

Advertencia que el COMPOSE ya señala y confirmo: **empaquetar un PWA como IPA no da acceso
al DOM ni a las sesiones de Safari.** El contenedor tiene su propio storage. Cualquier
diseño que asuma "mi PWA empaquetada ya está logueada en YouTube" es **UNSUPPORTED**.

Lo que el empaquetador debería exponer para B/C, si algún día se elige:
1. `WKScriptMessageHandler` con nombre estable (`isyprovider`).
2. Permitir añadir un target Swift al bundle.
3. Declarar y conservar el `WKNavigationDelegate` propio (no imponer navegación).
4. `AVAudioSession` configurable (categoría y activación).
5. Scheme handler si se sirve el frontend local.

## 6. Bridge nativo — interfaz mínima (§9)

Estado: **prototipo JS hecho y probado** (`web/provider-bridge.js`, 14 tests).
El lado Swift ya existe (`ProviderBridge.swift`, `ProviderEvent.swift`).

Eventos del contrato, con `seq` y `timestampMS` para ordenar y detectar pérdidas:
`provider.ready · provider.error · search.results · track.changed · metadata.updated ·
playback.changed · capabilities.changed`.

`search.results` es el único que ISyWebKit todavía no emite.

Transporte independiente: el módulo JS recibe `post` inyectable. Con
`WKScriptMessageHandler` sería `post = (m) => webkit.messageHandlers.isyprovider.postMessage(m)`;
en los tests es un array. **Sin transporte, el bridge es inerte** y la PWA funciona igual.

## 7. Matriz de capacidades verificadas

Solo lo que tiene evidencia en disco. Todo lo demás es `false` en el contrato.

| Capacidad | ISyMusic local | YouTube Music vía ISyWebKit |
|---|---|---|
| Búsqueda | DEMONSTRATED (local) | **NOT_DEMONSTRATED** (declarada `true`, sin validar en sitio) |
| Metadatos | DEMONSTRATED | **NOT_DEMONSTRATED** (fixtures sintéticos) |
| Reproducción | DEMONSTRATED (iPhone) | **NOT_DEMONSTRATED** |
| Pausa / seek / next / previous | DEMONSTRATED (local) | **UNSUPPORTED en V0** (`false` en el contrato) |
| Offline | DEMONSTRATED | **UNSUPPORTED** (stream del proveedor) |
| Análisis de audio / DSP | DEMONSTRATED (EQ, no en iPhone) | **UNSUPPORTED** (sin muestras autorizadas) |
| Persistencia de sesión | DEMONSTRATED | **NOT_DEMONSTRATED** |

## 8. Pruebas y regresión

- `tests/provider-bridge.test.mjs` — 14 tests, datos sintéticos, sin red ni dispositivo.
- Suite completa: **24/24**.
- Ningún archivo existente fue modificado: los tres añadidos son nuevos.
  Por eso el riesgo de regresión sobre la UI que otros agentes puedan estar tocando es nulo.

## 9. Handoff

**Para el responsable de ISyMusic:**
1. Añadir `owner`/`source_type` al track y una rama en `loadTrack()` (§3).
2. Al entrar en `external_provider`: `audio.pause()` antes de ceder el control.
3. No aplicar EQ ni `setPositionState` a audio externo.
4. La pestaña de música en línea es UI nueva: no bloquea el bridge.

**Para el responsable del empaquetador:**
1. Alternativa A no exige nada de ti.
2. Para B/C, exponer los cinco puntos del §5.
3. No prometer acceso a sesiones de Safari: es UNSUPPORTED.

**Para ISyWebKit:**
1. Emitir `search.results`.
2. Fase B/C en dispositivo: hoy bloqueada por WDA.
3. Publicar el repo (no tiene remoto).

## 10. Lo que no se hizo, y por qué

- **No** se tocó `web/app.js`: hay riesgo de conflicto con otros agentes (§12).
- **No** se implementó el lado Swift del bridge: sin dispositivo no hay forma de
  demostrarlo, y añadir código no verificado contradice §14.
- **No** se ejecutó la matriz de paridad: WDA no arranca (bloqueo de dispositivo).
