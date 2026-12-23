<div align="center">

<a href="#capturas">
  <img src="docs/assets/hero.png" alt="ISyMusic: reproductor de música local para iPhone, instalable como PWA" width="100%" />
</a>

<br /><br />

<h1>ISyMusic</h1>

<p>
  <strong>Reproductor de música local para iPhone, instalable desde Safari. Sin cuentas, sin anuncios y sin servidores imprescindibles.</strong>
  <br />
  <sub>HTML + CSS + JavaScript vanilla (módulos ES) &middot; sin CDN de JavaScript &middot; IndexedDB + OPFS &middot; publicado en GitHub Pages</sub>
</p>

<p>
  <a href="https://dannybaanks.github.io/ISyMusic/"><img src="https://img.shields.io/badge/Abrir-dannybaanks.github.io%2FISyMusic-2FD36B?style=flat-square&labelColor=09090E" alt="Abrir la app" /></a>
  <img src="https://img.shields.io/badge/PWA-Safari%20iOS-0A84FF?style=flat-square&logo=safari&logoColor=white&labelColor=09090E" alt="PWA Safari iOS" />
  <img src="https://img.shields.io/badge/Audio-Local-15151E?style=flat-square&labelColor=09090E&color=FFD23F" alt="Audio local" />
  <a href="https://github.com/DannyBaanks/ISyMusic/actions/workflows/pages.yml"><img src="https://img.shields.io/github/actions/workflow/status/DannyBaanks/ISyMusic/pages.yml?branch=main&style=flat-square&label=CI&labelColor=09090E" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/Licencia-MIT-15151E?style=flat-square&labelColor=09090E" alt="MIT" /></a>
</p>

<p>
  <a href="#que-incluye">Características</a> &nbsp;&middot;&nbsp;
  <a href="#capturas">Capturas</a> &nbsp;&middot;&nbsp;
  <a href="#instalacion-rapida">Instalación</a> &nbsp;&middot;&nbsp;
  <a href="#isymcp">ChatGPT y QR</a> &nbsp;&middot;&nbsp;
  <a href="#guias-desplegables">Guía paso a paso</a> &nbsp;&middot;&nbsp;
  <a href="#arquitectura">Arquitectura</a> &nbsp;&middot;&nbsp;
  <a href="#seguridad-y-licencia">Seguridad y licencia</a>
</p>

</div>

---

<a id="que-incluye"></a>
<h2>Qué incluye ISyMusic</h2>

<table>
  <tr>
    <td width="33.3%" valign="top">
      <h3>01 &middot; Biblioteca local</h3>
      <p>Importas tus archivos desde la app Archivos y quedan guardados en el propio iPhone.</p>
      <ul>
        <li>Catálogo en IndexedDB y audio en OPFS (o Blob en IndexedDB si Safari no deja escribir en OPFS), nunca duplicado.</li>
        <li>Identidad por <strong>SHA-256</strong> del archivo: reimportar lo mismo no duplica.</li>
        <li>Lee etiquetas MP4/M4A e ID3v2 con portada; si no hay portada, genera una estable por álbum.</li>
      </ul>
    </td>
    <td width="33.3%" valign="top">
      <h3>02 &middot; Reproductor completo</h3>
      <p>Cola, aleatorio, repetir, favoritos, playlists e historial, con los controles del sistema.</p>
      <ul>
        <li>Media Session: título, artista, álbum, portada, anterior/siguiente y posición.</li>
        <li>Biblioteca en <strong>orden alfabético</strong> con barra <strong>A&ndash;Z</strong>: mantén pulsado para agrandarla y llegar a la Z.</li>
        <li>La fila que suena muestra la <strong>onda</strong> de la canción; tócala para saltar a ese punto.</li>
      </ul>
    </td>
    <td width="33.3%" valign="top">
      <h3>03 &middot; Metadatos bajo tu control</h3>
      <p>Edita título, artista y álbum, y si quieres también las etiquetas del archivo guardado.</p>
      <ul>
        <li>Identificación opcional con MusicBrainz + Cover Art Archive y, si no hay coincidencia clara, iTunes Search API.</li>
        <li>Solo se envían título, artista y duración. iTunes se puede desactivar en Ajustes → Mi biblioteca.</li>
        <li>Pregunta por una canción desde el reproductor y continúa en Chat.</li>
        <li>Discovery opcional: recomendaciones con tu propia clave a través de un relay HTTPS tuyo.</li>
      </ul>
    </td>
  </tr>
</table>

---

<a id="capturas"></a>
<h2>Capturas</h2>

<p><sub>Capturas reales tomadas en iPhone físico (PWA abierta desde la pantalla de inicio), presentadas en marco de dispositivo.</sub></p>

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/assets/screen-library.png" alt="Biblioteca con orden alfabético, onda en la fila que suena y barra A-Z agrandada" width="290" />
      <br />
      <strong>Biblioteca A&ndash;Z</strong>
      <br />
      <sub>Orden alfabético, onda real en la canción que suena y barra A&ndash;Z agrandada al mantener el dedo.</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/assets/screen-home.png" alt="Inicio con continuar escuchando y añadidas recientemente" width="290" />
      <br />
      <strong>Inicio</strong>
      <br />
      <sub>Aleatorio, favoritos, continuar escuchando y lo último que importaste, con el minirreproductor.</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/assets/screen-player.png" alt="Reproductor a pantalla completa" width="290" />
      <br />
      <strong>Reproductor</strong>
      <br />
      <sub>Portada, enlaces al artista y al álbum, barra de posición, cola y estado sin conexión.</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/assets/screen-edit.png" alt="Hoja de edición de título, artista y álbum" width="290" />
      <br />
      <strong>Editar información</strong>
      <br />
      <sub>Título, artista y álbum; opcionalmente reescribe las etiquetas del archivo y recalcula su SHA-256.</sub>
    </td>
  </tr>
</table>

---

<a id="instalacion-rapida"></a>
<h2>Instalación rápida</h2>

<p>No hay nada que compilar. Abre la app en Safari y añádela a la pantalla de inicio:</p>

<ol>
  <li>En el iPhone, abre <a href="https://dannybaanks.github.io/ISyMusic/"><code>https://dannybaanks.github.io/ISyMusic/</code></a> en <strong>Safari</strong>.</li>
  <li>Toca <kbd>Compartir</kbd> &rarr; <kbd>Añadir a pantalla de inicio</kbd> y abre ISyMusic desde el icono.</li>
  <li>Toca <kbd>+</kbd> en Biblioteca (o <kbd>Ajustes</kbd> &rarr; <kbd>Mi biblioteca</kbd> &rarr; <kbd>Importar música</kbd>), elige tus archivos en Archivos y listo.</li>
</ol>

<p>Para servirla desde tu propia máquina:</p>

```bash
git clone https://github.com/DannyBaanks/ISyMusic && cd ISyMusic/web
python3 -m http.server 8642 --bind 127.0.0.1
tailscale serve --bg 8642          # HTTPS dentro de tu tailnet: Safari lo exige para SW, OPFS y crypto.subtle
```

| Dónde la abres | Qué pasa |
|---|---|
| `https://dannybaanks.github.io/ISyMusic/` | Build publicado por CI desde `main`, con identidad (versión + SHA) y caché propia |
| Tu HTTPS (Tailscale u otro) | Mismo código de `web/` sin estampar: el build se ve como `dev` |
| `http://<ip-local>` | No sirve: Safari no da Service Worker, OPFS ni `crypto.subtle` sin contexto seguro |

<p><sub>El almacenamiento va ligado al <strong>origen</strong> (la URL). Si cambias de dominio o puerto, la biblioteca no se ve desde el nuevo: decide la URL antes de importar.</sub></p>

---

<a id="isymcp"></a>
<h2>Tu reproductor en ChatGPT con ISyMCP</h2>

Puedes consultar qué suena, las escuchas de hoy y las últimas canciones que agregaste. La música sigue sonando en el iPhone. Esta integración es opcional y requiere una PC con el servidor privado de ISyMCP y ambos dispositivos en tu red de Tailscale.

1. En la PC, ejecuta `python3 scripts/music-pair-qr.py` desde **ISyMCP** y pulsa **Mostrar QR privado**.
2. En el iPhone, abre **Ajustes → Mis dispositivos → Escanear QR**. Permite la cámara, comprueba el nombre del servidor y toca **Vincular mi PC**. También puedes pegar la línea de `Vincular.txt` en la app. El QR y esa línea contienen una clave privada. Mantenlos fuera del chat.
3. Si ya ves la hora de sincronización, conserva el vínculo. Actualiza las herramientas del complemento en ChatGPT con tu cuenta vinculada a Edición y prueba este mensaje.

> Abre mi reproductor de ISyMusic con `music_open_player`. Muéstrame la pista actual y cuándo se sincronizó. Deja la reproducción como está.

Al vincular, tu PC recibe el catálogo básico, la pista actual y las nuevas escuchas. La cuenta vinculada puede consultarlos. En **Ajustes → Asistente de IA** eliges si ChatGPT puede controlar o editar tu música. En **Ajustes → Descargas** eliges si quieres recibir canciones.

| Permiso | Qué habilita |
|---|---|
| **Compartir detalles y portadas** | Comparte detalles, favoritos, la cola y las miniaturas que pida la tarjeta. |
| **Permitir cambios en mi biblioteca** | Con la ficha activa, permite revisar, aplicar y deshacer cambios en el catálogo. Conserva las etiquetas del archivo de audio. |
| **Permitir que ChatGPT controle mi música** | Permite pausar, reanudar y saltar a otra posición con la app visible. Funciona independientemente del permiso de edición. |
| **Recibir canciones nuevas** | Incorpora al iPhone las descargas autorizadas desde la tarjeta, con la PWA visible. |

Pide un álbum con `music_match_tracks` para ver qué canciones ya tienes, escuchar una copia web o reproducir en el iPhone. Si falta una imagen, `music_suggest_cover` propone una portada que puedes revisar y guardar. La búsqueda e importación requieren ISyTube en la PC. [Cómo usar la tarjeta de álbum](GUIA.md#álbumes-portadas-y-reproducción-desde-el-chat).

Consulta la [guía de sincronización y recuperación](GUIA.md#sincronizar-con-tu-pc-por-tailscale) si iOS suspende la app o si quieres desvincular el teléfono. Los datos ya sincronizados permanecen en la PC.

---

<a id="guias-desplegables"></a>
<h2>Guía paso a paso</h2>

<details open>
<summary><strong>Uso diario</strong></summary>

<br />

- **Importar:** <kbd>+</kbd> en Biblioteca o <kbd>Ajustes</kbd> &rarr; <kbd>Mi biblioteca</kbd> &rarr; <kbd>Importar música</kbd>. Una carpeta entera se importa seleccionando todo. Los archivos repetidos (mismo SHA-256) se ignoran.
- **Ordenar:** Canciones se ordena por título por defecto (orden natural: «Canción 2» antes que «Canción 10»). El selector cambia a Recientes, Artista o Duración, y la app recuerda la elección.
- **Saltar a una letra:** toca o arrastra en la barra A&ndash;Z de la derecha. Si mantienes el dedo, se agranda a toda la altura y muestra la letra en un globo.
- **Menú de una canción:** mantén pulsada la fila o toca <kbd>&middot;&middot;&middot;</kbd>: reproducir ahora, a continuación o al final de la cola, favorito, añadir a playlist, ir al artista o al álbum, editar información, cambiar portada desde Fotos, buscar metadatos.
- **Reproductor:** toca el minirreproductor. Artista y álbum son enlaces a sus vistas. En la fila que suena, toca la onda para saltar a ese punto.
- **Editar la cola:** en *Cola de reproducción*, toca *Editar* para quitar canciones o arrastrarlas a otro lugar. También puedes quitar una desde su menú <kbd>&middot;&middot;&middot;</kbd>.
- **Canciones que no se pueden leer:** al avanzar, la app las salta y te avisa cuál fue. Si tú eliges una, se queda en ella y explica el fallo.
- **Sin selección de texto:** los toques largos no seleccionan texto, salvo en los campos donde se escribe y en los bloques técnicos que se pueden copiar.

</details>

<details>
<summary><strong>Metadatos, portadas y edición</strong></summary>

<br />

- **Al importar** se leen etiquetas MP4/M4A (`ilst`, `covr`, `mvhd`) e ID3v2 (`APIC`). Sin etiquetas, el nombre sale del archivo sin `[id]`, hashes ni sufijos `(1)`.
- **Ajustes &rarr; Mi biblioteca &rarr; Portadas y datos** identifica canciones con MusicBrainz y busca portada en Cover Art Archive. Si no hay coincidencia clara o falta portada, usa iTunes Search API (desactivable). Solo se envían título, artista y duración.
- **Editar información** cambia título, artista y álbum. Con *Guardar también en el archivo* reescribe las etiquetas de la copia guardada en la app y recalcula su SHA-256. El original de Archivos no se toca, y favoritos, historial y cola se conservan.
- Un álbum editado a mano no se sobrescribe en una identificación posterior.
- **Los álbumes siguen el número de disco y de pista** del archivo. Si falta, usan el nombre del archivo. En bibliotecas anteriores, el número se lee de la copia guardada al abrir la app.
- Dos álbumes con el mismo título y distinto artista aparecen por separado. Los recopilatorios sin artista de álbum se reconocen por sus números de pista.
- **Volver a los datos originales** recupera también la portada que trae el archivo.

</details>

<details>
<summary><strong>Chat y preguntas sobre tu música</strong></summary>

<br />

Toca el globo de diálogo en el reproductor para pedir música parecida, conocer la historia de la canción o escribir una pregunta. Al enviar se adjuntan título, artista y álbum. Desde **Chat** también puedes elegir una pista con **+**.

La [conexión privada de ISyChat](prototype/isychat/GUIA.md) requiere una computadora vinculada. Si habilitas el puente de ISyMCP, Sol responde en el mismo hilo de ChatGPT.com hasta que elijas otro o pulses **Nuevo chat**. Para abrir Discovery toca el nombre del modelo y selecciona **Explorar en Discovery**.

</details>

<details>
<summary><strong>Discovery (opcional)</strong></summary>

<br />

Discovery recomienda música a partir de tu biblioteca. Necesita red, tu clave NVIDIA y un relay HTTPS propio (`relay/relay.mjs`; ver [`relay/README.md`](relay/README.md) y [`docs/DISCOVERY.md`](docs/DISCOVERY.md)). El relay recibe la clave, así que úsalo solo si confías en él. La clave solo se guarda si eliges recordarla. El reproductor local no necesita Discovery ni red.

```bash
node relay/relay.mjs
tailscale serve --bg --set-path /nim 8797
```

</details>

<details>
<summary><strong>Actualizaciones, diagnóstico y respaldo</strong></summary>

<br />

- **Actualizaciones:** cada build tiene su caché `isymusic-shell-<versión>-<sha>`. El Service Worker nuevo queda en espera y aparece *Versión nueva lista &middot; Aplicar*. Al aplicar se guardan cola, pista, posición y si sonaba. IndexedDB y OPFS no se tocan. Si al abrir no hay nada sonando ni importándose, se aplica sola.
- **Ajustes &rarr; Opciones avanzadas:** versión, SHA, fecha del build, caché activa, estado del Service Worker, almacenamiento (OPFS o IndexedDB) y motor de audio. *Copiar diagnóstico* e historial local de errores (máximo 30).
- **Errores de reproducción tipados**, con un panel discreto: mensaje legible, detalles técnicos plegables, *Reintentar* y *Copiar diagnóstico*.
- **Respaldo JSON:** catálogo, playlists e historial, pero no el audio ni las portadas. Restaurar es parcial: aplica favoritos y reproducciones a pistas ya importadas, añade playlists con ID nuevo y combina el historial. Importa primero los archivos y después restaura.

</details>

<details>
<summary><strong>Desarrollo y pruebas</strong></summary>

<br />

Requisitos: Node 22+, npm y FFmpeg en `PATH`.

```bash
npm ci
npm test                          # unitarias e integración simulada (node --test)
npx playwright install chromium
npm run e2e                       # Chromium con viewport de iPhone; capturas en tests/e2e/out/
node scripts/readme-assets.mjs    # regenera las imágenes de este README (docs/assets/, 2x)
```

CI (`.github/workflows/pages.yml`) corre las pruebas Node y el E2E en Chromium, estampa el build (`scripts/stamp-build.mjs`) y publica `web/` en GitHub Pages desde `main`.

</details>

<details>
<summary><strong>Estado de verificación</strong></summary>

<br />

| Punto | Estado |
|---|---|
| Instalación como PWA en Inicio, importación de biblioteca real, reproducción sin conexión, barra A&ndash;Z con zoom, onda y edición de metadatos en iPhone físico | DEMONSTRATED (iPhone físico) |
| Parser M4A/MP3 (etiquetas, portada, duración) con archivos generados por FFmpeg | DEMONSTRATED (Node) |
| Importación, deduplicación, reproducción, cola, edición con reescritura de etiquetas, actualización entre builds y migración desde v7 | DEMONSTRATED (E2E Chromium en CI) |
| Orden alfabético, barra A&ndash;Z con salto hasta la Z en 312 pistas, sin selección de texto | DEMONSTRATED (E2E Chromium) |
| WebKit automatizado en CI | NOT_DEMONSTRATED (CI ejecuta Node + Chromium) |

</details>

<details>
<summary><strong>Problemas frecuentes</strong></summary>

<br />

| Síntoma | Causa probable | Qué hacer |
|---|---|---|
| La biblioteca aparece vacía en otra URL | El almacenamiento va ligado al origen | Abre siempre la misma URL; importa de nuevo si cambiaste de dominio |
| No se puede instalar ni importar desde una IP local | Safari exige HTTPS para SW, OPFS y `crypto.subtle` | Usa HTTPS (por ejemplo `tailscale serve`) |
| Un archivo no suena | Formato no soportado por Safari o archivo dañado | Mira el panel de error y *Copiar diagnóstico*; prueba a convertirlo a M4A/AAC |
| No aparece la versión nueva | El Service Worker nuevo espera a que no haya reproducción | Toca *Aplicar* en el aviso o *Ajustes* &rarr; *Actualizaciones* &rarr; *Buscar actualizaciones* |
| Discovery no responde | Falta la clave, el relay está caído o no hay red | Revisa el relay (`node relay/relay.mjs`) y la URL configurada |

</details>

---

<a id="arquitectura"></a>
<h2>Arquitectura</h2>

<p align="center"><img src="docs/assets/architecture.png" alt="Arquitectura: interfaz, reproducción, datos locales y shell en el dispositivo; servicios de red opcionales" width="100%" /></p>

| Archivo | Qué hace |
|---|---|
| `web/index.html` &middot; `app.css` &middot; `app.js` | Shell, pestañas (Inicio, Biblioteca, Buscar, Chat, Ajustes), minirreproductor, reproductor, estado y vistas |
| `web/pair-camera.js` &middot; `pair-qr-worker.js` | Lectura local del QR y cierre de la cámara |
| `web/private-sync.js` &middot; `catalog-sync.js` | Sincronización opcional, permisos y cambios reversibles del catálogo |
| `web/playback.js` | Cargador con generaciones (la última intención gana), errores tipados, detección de contenedor y diagnóstico |
| `web/queue-ops.js` | Cola, aleatorio y repetir, con restauración tras recargar |
| `web/wave.js` | Picos de la onda calculados desde el audio guardado, con caché |
| `web/longpress.js` | Toque largo y menú contextual |
| `web/db.js` | Catálogo en IndexedDB; audio en OPFS si Safari permite escribir, si no Blob en IndexedDB (nunca en ambos) |
| `web/importer.js` &middot; `meta.js` &middot; `tag-write.js` | Importación con SHA-256 y reversión, lectura de etiquetas MP4/ID3 y escritura verificada |
| `web/enrich.js` &middot; `sources.js` &middot; `itunes.js` &middot; `mb-cache.js` | MusicBrainz + Cover Art Archive primero, iTunes como alternativa, caché persistente |
| `web/sw.js` &middot; `update.js` &middot; `build-info.js` | Una caché por build con SHA-256 por recurso, ciclo de actualización seguro e identidad del build |
| `web/discovery.js` &middot; `relay/relay.mjs` | Discovery opcional y relay HTTPS mínimo (solo `POST /v1/chat/completions`) |

<p><sub>El DSP (ecualizador y visualizador) está deshabilitado en la PWA (<code>FEATURES.dsp = false</code>) por problemas de audio al volver a la app en iPhone. El código se conserva para trabajo futuro. Detalle en <code>docs/V2-REPORT.md</code>, <code>docs/ENGINE_CONTRACT.md</code> y <code>docs/HANDOFF.md</code>.</sub></p>

<details>
<summary><strong>Decisiones de diseño</strong></summary>

<br />

- Identidad = SHA-256 del archivo. Remix, directo o remaster tienen otro archivo y otro título: nunca se fusionan. Los «posibles duplicados» (mismo título y artista, archivo distinto) solo se muestran.
- Sin portada, se genera una con color estable por álbum o artista e iniciales. No se inventan metadatos.
- El hash lee el archivo completo en memoria una vez por importación, de uno en uno. Para archivos muy grandes sería mejor un hash incremental.
- Las listas largas se pintan por bloques. La barra A&ndash;Z pinta los bloques pendientes hasta la letra elegida.

</details>

---

<a id="seguridad-y-licencia"></a>
<h2>Seguridad, alcance y licencia</h2>

- **Privacidad:** la reproducción local funciona sin cuenta. Chat comparte tu mensaje y la ficha que adjuntes, sin enviar el audio ni la portada. Chat, la identificación de metadatos, Discovery y la sincronización con ISyMCP son servicios de red opcionales. Los fotogramas de la cámara se procesan en el teléfono.
- **Integridad del shell:** los hashes por recurso detectan archivos que no corresponden al Service Worker publicado. **No** autentican un servidor completamente comprometido. GitHub Pages comparte origen con otros proyectos del mismo usuario: ver [`SECURITY.md`](SECURITY.md).
- **Límites conocidos:** OPFS e IndexedDB no comparten transacción. Quedan escenarios de interrupción y de varias pestañas a la vez por validar.
- **Lo que una PWA no da:** aparecer en la app Música, Siri, CarPlay o widgets. Eso exige una app nativa.
- **Rollback:** Pages publica `web/` desde `main`. Un `git revert <commit>` y push genera un build nuevo que el iPhone detecta y aplica igual. La biblioteca no se toca en las actualizaciones.

Licencia [MIT](LICENSE). El escáner incluye [jsQR](web/vendor/jsQR.js) bajo [Apache 2.0](web/vendor/jsQR-LICENSE.txt).

<div align="center">
<br />
<sub>
  <a href="https://dannybaanks.github.io/ISyMusic/">Abrir ISyMusic</a> &nbsp;&middot;&nbsp;
  <a href="SECURITY.md">Seguridad</a> &nbsp;&middot;&nbsp;
  <a href="docs/DISCOVERY.md">Discovery</a> &nbsp;&middot;&nbsp;
  <a href="relay/README.md">Relay</a> &nbsp;&middot;&nbsp;
  <a href="https://github.com/DannyBaanks/ISyMusic/issues">Issues</a>
</sub>
</div>
