# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

**Terceros.** Cualquier persona que tenga su música en archivos y quiera escucharla en el iPhone sin cuentas, sin anuncios y sin depender de una nube.

- Superficie declarada: **iPhone con Safari**, instalada desde la pantalla de inicio (Compartir → Añadir a pantalla de inicio). Android y escritorio no son objetivo: el toque largo degrada a clic derecho, pero no se prueban ni se prometen.
- Situación de uso: la biblioteca ya existe (descargas, copias de seguridad, discos propios) y se importa desde la app Archivos en una sola sesión; después se escucha sin conexión.
- Quien no tiene archivos los consigue con **ISyTube** (repo aparte, `../yt-playlist-pwa`), que descarga playlists de YouTube en M4A listos para importar aquí.

## Product Purpose

Reproductor de música local-first para iPhone: importar archivos, guardarlos en el propio teléfono y escucharlos con los controles que el sistema ya entiende (Centro de control, pantalla de bloqueo, auriculares) sin cuentas, sin analítica y sin servidores imprescindibles.

Éxito = **instala y escucha sin ayuda ajena**: importa, suena y sobrevive a actualizaciones, bloqueo de pantalla y modo avión sin soporte humano.

## Positioning

El paquete **ISyTube → ISyMusic** cubre un ciclo completo que ninguna app de música cubre sin cuenta: bajar audio de YouTube en M4A con portada 1:1 y metadatos incrustados, importarlo en el iPhone como archivos propios, y escucharlo para siempre sin red.

Lo que un vecino no puede copiar con honestidad:

- **Identidad por SHA-256 del archivo.** Reimportar no duplica; remix, directo y remaster son pistas distintas por definición.
- **Honestidad de señal.** Si la onda no está decodificada del archivo real, la interfaz lo dice; nunca se simula una reacción al audio que no existe.
- **El audio no sale del dispositivo.** Las únicas peticiones son opcionales y del usuario: identificación de metadatos, Discovery con su propia clave y la computadora vinculada para Chat y sincronización.
- **Sin servidores imprescindibles para escuchar.** GitHub Pages entrega el shell; la biblioteca vive en el teléfono.

## Operating Context

- Instalación desde la URL pública de GitHub Pages: `https://dannybaanks.github.io/ISyMusic/`. Compartir → Añadir a pantalla de inicio → abrir desde el icono.
- Importación desde la app Archivos (o Ajustes → Importar música); una carpeta entera se importa seleccionando todo. Los duplicados por SHA-256 se ignoran.
- El **almacenamiento va atado al origen**: cambiar de dominio o puerto deja la biblioteca fuera de alcance. La URL se decide antes de importar.
- Safari exige **contexto seguro**: sin HTTPS no hay Service Worker, OPFS ni `crypto.subtle`. `http://<ip-local>` no sirve; Tailscale Serve u otro HTTPS sí.
- Enriquecimiento opcional con MusicBrainz + Cover Art Archive e iTunes Search API (solo título, artista y duración; iTunes se puede desactivar).
- Discovery opcional: clave NVIDIA del usuario a través de un relay HTTPS propio (`relay/relay.mjs`, documentado en `relay/README.md` y `docs/DISCOVERY.md`), normalmente expuesto con `tailscale serve`.
- Actualizaciones por Service Worker: aviso *Versión nueva lista · Aplicar*, o aplicación automática al abrir si no suena ni importa nada. IndexedDB y OPFS no se tocan.
- Respaldo JSON de catálogo, playlists e historial (sin audio ni portadas); restaurar requiere importar primero los archivos.
- Desarrollo: Node 22+, FFmpeg en `PATH`, `npm ci`, `npm test`, `npm run e2e`.

## Capabilities and Constraints

Confirmado en el repositorio:

- **Stack fijo:** HTML + CSS + JavaScript vanilla (módulos ES), **cero dependencias de runtime y sin paso de build**. Pruebas con `node --test` y E2E con Playwright/Chromium; CI estampa el build y publica `web/` en Pages. Cambiar de framework rompería la promesa de «nada que compilar» del README y del flujo de instalación.
- **Datos:** catálogo en IndexedDB; audio en OPFS, o Blob en IndexedDB si Safari no deja escribir en OPFS (nunca en ambos). Importación con reversión y un solo propietario del `<audio>`.
- **Shell:** una caché por build (`isymusic-shell-<versión>-<sha>`), precache verificado contra `build.json`, sin `skipWaiting` salvo migración; el Service Worker solo borra cachés `isymusic-shell-*` y jamás IndexedDB ni OPFS.
- **Reproductor:** cola, aleatorio, repetir, favoritos, playlists, historial, Media Session, onda real por pista, barra A–Z con zoom al mantener, tres modos de biblioteca, edición de título/artista/álbum con reescritura opcional de etiquetas ID3v2/MP4 y SHA-256 nuevo.
- **Metadatos:** MusicBrainz + Cover Art Archive primero, iTunes como alternativa; caché persistente; un álbum editado a mano no se sobrescribe.
- **Proveedor YouTube opcional** (`web/youtube-official.js`): YouTube Data API v3 con clave del usuario e IFrame Player siempre visible, con sus controles y sus anuncios. No hay bloqueo de anuncios, player oculto ni scraping.
- **DSP desactivado en la PWA** (`FEATURES.dsp = false`): el ecualizador y el visualizador se retiraron el 2026-11-30 porque en iPhone el audio se trababa al salir y volver a la app. El código y las preferencias guardadas se conservan.
- **Lo que una PWA no da:** aparecer en la app Música, Siri, CarPlay ni widgets. Eso exige una app nativa, que vive en `ios/` (SwiftUI, IPA sin firmar desde GitHub Actions) y convive con la PWA sin cambiarla; ver `ios/README.md`.
- **Decisiones abiertas:** P2P está documentado solo como frontera de confianza (`docs/P2P_READINESS.md`), sin implementar. No hay i18n: la interfaz está en español.

## Brand Commitments

- **Nombre y familia:** ISyMusic, dentro de la familia ISy (ISyTube, ISyMCP, ISyCode). Mismo prefijo, misma voz.
- **Idioma:** interfaz, README y documentación en español; el tono es directo, técnico y sin promesas que no estén demostradas.
- **Iconografía:** gato cibernético con onda acústica (SVG + 180/192/512) y splash con ese logo.
- **Licencia:** MIT.
- **Identidad visual conmutable** (direcciones `kinetica` / `editorial` / `cosmos`, ocho ambientes del reproductor): existe y está descrita en `docs/RADICAL_VISUAL_IDENTITY.md`; su documentación canónica corresponde a DESIGN.md, no a este archivo.

## Evidence on Hand

- `docs/assets/screen-home.png`, `screen-library.png`, `screen-player.png`, `screen-edit.png`: capturas reales tomadas en iPhone físico con la PWA instalada.
- `docs/v2/*.png` + `docs/v2/results.json`: capturas y resultados del E2E en Chromium móvil.
- `docs/V2-REPORT.md`, `docs/HANDOFF.md`, `docs/DISCOVERY.md`, `docs/ARCHITECTURE-INTEGRATION.md`, `docs/PARITY_ACCEPTANCE.md`: estado por capacidad con etiquetas DEMONSTRATED / INFERRED / NOT_DEMONSTRATED / BLOCKED.
- README: tabla de estado de verificación (instalación, importación, reproducción offline, barra A–Z y edición en iPhone físico = DEMONSTRATED; WebKit automatizado en CI = NOT_DEMONSTRATED).
- Suite: pruebas unitarias y de contrato (`npm test`) y E2E en Chromium (`npm run e2e`), ambas en cada PR. La aceptación en Windows está en `docs/PARITY_ACCEPTANCE.md`.
- App publicada y verificada: `https://dannybaanks.github.io/ISyMusic/` con identidad de build servida en `build.json`.
- **Ausencias que no se deben fabricar:** no hay usuarios, testimonios, métricas de uso ni datos de retención; no hay medición de batería ni de rendimiento en iPhone físico; WebKit no corre en CI.

## Product Principles

1. **El archivo es la verdad.** Identidad, onda, portada y metadatos salen del archivo guardado; lo que no se puede demostrar se etiqueta, no se simula.
2. **Primero no romper la reproducción.** Ante cualquier duda entre una función nueva y que la música siga sonando al bloquear la pantalla, gana la música.
3. **Local-first de verdad.** Sin cuentas, sin analítica, sin servidores obligatorios; toda salida a la red es opcional, explicada y del usuario.
4. **Nada que compilar para usarlo.** Abrir la URL e instalarla debe seguir siendo el camino completo.
5. **Lo demostrado se dice; lo demás también.** Cada capacidad lleva su etiqueta de verificación y su evidencia.

## Accessibility & Inclusion

No hay un estándar formal acordado para el producto. Prácticas ya presentes en el código y que futuras pantallas deben conservar:

- `prefers-reduced-motion: reduce` respeta y detiene animaciones y canvases.
- Todo gesto de toque largo tiene alternativa explícita (botón `···`, menús accesibles por teclado/lector) y nunca es la única vía.
- Controles con `aria-label` en español, `role="radiogroup"` en el selector de ambientes y regiones `role="alert"`/`role="status"` para errores y actualizaciones.
