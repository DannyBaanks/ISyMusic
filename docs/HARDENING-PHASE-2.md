# ISyMusic — Hardening Phase II (Evidencia y Matriz de Hallazgos)

- **Baseline:** `bd92220f920cb479516f74970e4d155ad805194c` (`main`)
- **Rama de trabajo:** `fix/isymusic-hardening-phase-2`
- **Entorno:** Node `v24.22.2`, npm `11.19.1`, `fake-indexeddb@6.2.5`, `playwright@1.57.0`
- **Restricciones cumplidas:** sin merge a `main`, sin push, sin deploy, sin modificar repos externos (`ip2pwa`, `ISyWebKit`, `iLoader Music`), `FEATURES.dsp = false` preservado y prototipo de visualizador fluido (PR #9) intacto.

## Matriz de hallazgos

| ID | Track | Severidad | Defecto | Corrección | Archivos | Test de regresión | Notas / Limitaciones |
|---|---|---|---|---|---|---|---|
| 1.1 | A (A01–A04) | Alto | DEMONSTRATED | DEMONSTRATED | `web/backup.js`, `web/app.js`, `web/sw.js` | `tests/backup.test.mjs` | Validación fail-closed antes de mutar IDB + `esc()` en todos los `data-*`. Riesgo residual: la API key de Discovery en `kv` sigue accesible a JS del mismo origen si apareciera otro XSS o un repo malicioso en `dannybaanks.github.io`. |
| 1.2 | B (B01–B04) | Alto → **Medio (parcialmente refutado)** | **PARCIALMENTE REFUTADO** (signo negativo imposible: máx `0x1FFFFFFF > 0`); **DEMONSTRATED** (bits altos `& 0x80` no rechazados y límites en `meta.js`/`tag-write.js`) | DEMONSTRATED | `web/tag-write.js`, `web/meta.js` | `tests/id3-adversarial.test.mjs` | Refutación matemática: `0xFF << 21 = 0x1FE00000` (bit 28 < bit 31). Se implementó `readSyncsafe` fail-closed + límites de cabecera/tramas + fuzzing determinista de 200 casos. |
| 1.3 | C (C02, C08) | Alto | DEMONSTRATED | DEMONSTRATED | `web/db.js`, `web/importer.js`, `web/app.js` | `tests/storage-recovery.test.mjs` | Reclamación explícita de huérfano solo cuando no está en `tracks` ni en `kv/rehash` pendiente; `wipeLibraryData()` limpia huérfanos OPFS/`blobs` preservando `kv/discovery`. |
| 1.4 | D (D01–D05) | Alto | DEMONSTRATED | DEMONSTRATED | `web/queue-ops.js`, `web/playback.js`, `web/app.js` | `tests/player-state.test.mjs`, `tests/dupes.test.mjs` | `renderSeq` descarta renders obsoletos; `queueRemoveTrack` ajusta `qi` y limpia playlists/historial/enriquecimiento; `loader.reset()` pausa y limpia `media.src`; Fisher-Yates en `queueShuffleToggle` preservando `enqueue`. |
| 2.1 | G (G01, G02, G05) | Medio | DEMONSTRATED | DEMONSTRATED | `.github/workflows/pages.yml` | `tests/ci-sw-policy.test.mjs` | `deploy` ahora exige `needs: [test, browser]` y `node --check` cubre `web/ipa/*.js`, `web/ipa/catalog/*.js` y `relay/*.mjs`. |
| 2.2 | F (F01–F04) | Medio | DEMONSTRATED | DEMONSTRATED | `web/ipa/runtime.js` | `tests/ipa-runtime.test.mjs` | `resolveArtifactUrl` restringe `?artifact=` a rutas relativas `.ipa`/`.zip` del mismo origen; instancia WASM desechable por inspección (`inspect.wasm` no exporta `free`); `parseAbiInt64` valida `i64` sin truncar. |
| 2.3 | E (E01–E03) | Medio | DEMONSTRATED | DEMONSTRATED | `web/discovery.js`, `web/enrich.js` | `tests/discovery-enrich.test.mjs` | `kind: 'library'` habilitado solo con consentimiento y metadatos canónicos; MBID normalizado contra `seen`; `escapeLucene` en queries a MusicBrainz. |
| 2.4 | C/E/H (C04–C07, E04–E06, H01–H02) | Medio | DEMONSTRATED | DEMONSTRATED | `web/db.js`, `web/tag-write.js`, `web/enrich.js`, `web/app.js` | `tests/storage-recovery.test.mjs`, `tests/discovery-enrich.test.mjs`, `tests/contracts-resources.test.mjs` | `audioBackend()` comparte promesa; `deleteAudio` transaccional en `tracks+covers` reportando `audioError`; `rehashTrack` marca `rehashCommitted` tras commit boundary; `mbFetch` serializado con `parseRetryAfter` (segundos + HTTP-date); `bmp.close()` + LRU `coverURL` + `revokeObjectURL` en exportación. |
| 3.x | G/H/I (G03, H03, I01–I03) | Bajo | DEMONSTRATED | DEMONSTRATED | `web/sw.js`, `web/app.js`, `web/ipa-link.js`, `web/provider-bridge.js`, `relay/relay.mjs` | `tests/ci-sw-policy.test.mjs`, `tests/contracts-resources.test.mjs` | Allowlist explícita en SW + manejo de `QuotaExceededError`; `noopOrb` cuando `!FEATURES.dsp` (0 listeners); `title` con `data-ipa-entry`; allowlist estricta en `CAPABILITIES_CHANGED`; `413` con `Connection: close` + `req.destroy()` y guard de `up.body` en `relay.mjs`. |

## Limitaciones y riesgos residuales

- **Validación física en iPhone (Safari iOS):** `NOT_DEMONSTRATED` en esta sesión (solo Node + Chromium headless). No se declara conformancia física de iOS a partir de Chromium.
- **Origen compartido de GitHub Pages (`dannybaanks.github.io`):** documentado en `SECURITY.md`; la mitigación real sigue siendo dominio dedicado.
- **Concurrencia multi-pestaña:** `importLock` protege dentro de una pestaña; entre múltiples pestañas simultáneas se mitiga parcialmente con `onversionchange`/`onblocked` en IndexedDB y verificación en `canReclaimOrphan`, pero no hay Web Locks globales en iOS/IPWA.
