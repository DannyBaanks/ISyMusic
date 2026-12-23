# COMPOSE — ISyMusic: Radical Visual Identity

**Destinatario:** Gemini 4 Argon  
**Proyecto:** ISyMusic  
**Estado:** Implementado y verificado (240+ pruebas unitarias y de contratos en verde).

---

## 1. Tres direcciones artísticas exploradas

Para romper por completo con la estética genérica de Spotify (fondo `#121214`, tarjetas rectangulares uniformes y verde `#2fd36b`), se diseñaron e implementaron **tres direcciones artísticas vivas y conmutables** dentro de `web/visual-identity.js` y `web/app.css`:

| Dirección | Identificador | Concepto estético | Paleta principal | Carácter |
| :--- | :--- | :--- | :--- | :--- |
| **1. Atelier Cinético** *(Seleccionada por defecto)* | `kinetica` | Instrumento acústico de titanio cálido, luz incandescente y escultura sonora táctil inspirado en alta relojería e instrumentos modulares. | Obsidiana cálida (`#09080d`), grafito violáceo (`#13111a`), coral incandescente (`#ff5e3a`) y ámbar (`#f5b841`). | Escultórico, cálido, físico y cinético. |
| **2. Archivo Editorial** | `editorial` | Catálogo suizo de galería con titulares serif en cursiva, litografía de ondas de alta precisión y bordes arquitectónicos (`--r: 6px`). | Papel carbón (`#11100e`), tinta cálida (`#1a1815`), bermellón editorial (`#e84a27`) y pergamino (`#d9c398`). | Tipográfico, curatorial y analógico. |
| **3. Observatorio Lumínico** | `cosmos` | Cristal dicroico profundo, refracción espectral y cartografía estelar para sesiones nocturnas inmersivas. | Vacío abisal (`#05070e`), azul observatorio (`#0c1020`), magma solar (`#ff7a45`) y cian espectral (`#4de1ff`). | Espacial, atmosférico y cristalino. |

En la app estas direcciones aparecen con nombres cortos: **Grafito** (`kinetica`), **Tierra** (`editorial`) y **Gris frío** (`cosmos`). El ambiente `procedural_smoke` se muestra como **Humo** y `sound_spectrum` como **Trazos**.

### Por qué se eligió *Atelier Cinético* (`kinetica`) como identidad principal
*Atelier Cinético* ofrece el equilibrio más reconocible entre **instalación artística digital** e **instrumento musical ergonómico en iPhone**:
1. Elimina el negro neutro y el verde corporativo en favor de una superficie de titanio cálido donde el pigmento real de cada portada (`--vis-c1`, `--vis-c2`, `--vis-c3`, `--vis-accent`) tiñe la iluminación ambiental sin comprometer el contraste tipográfico.
2. Transforma el reproductor en un monolito flotante con halo reactivo y selector táctil directo de 8 ambientes visuales.

---

## 2. La música como materia visual (Honestidad de señal)

ISyMusic aplica una regla estricta de **honestidad acústica**:
- **Jamás reactiva `FEATURES.dsp`** (`FEATURES.dsp === false`) ni conecta `HTMLAudioElement` a un `AudioContext` en tiempo real, garantizando que Safari/iOS nunca corte el audio al pasar a segundo plano o bloquear la pantalla.
- **Extracción cromática real (`extractTrackAtmosphere`)**: muestrea los píxeles reales de la portada (`paletteFromImage` / `paletteFromPixels`) o calcula una tríada armónica determinista a partir de los metadatos de la pista cuando no tiene imagen embebida.
- **Envolvente acústica real (`computeRealWaveformSignal`)**: lee los picos reales decodificados del archivo local mediante `OfflineAudioContext` (`WAVES`) en la posición exacta `audio.currentTime / audio.duration`, derivando energía instantánea, cuerpo grave (`bass`), articulación media (`mid`), curvatura aguda (`high`) y ataque (`transient`).
- **Etiqueta de señal transparente (`[data-signal-tag]`)**: muestra `SEÑAL ACÚSTICA REAL · ONDA ACTIVA` únicamente cuando una pista con onda real está sonando, `ONDA REAL · EN PAUSA` cuando está pausada, y `ATMÓSFERA CROMÁTICA` cuando aún no hay onda decodificada.

---

## 3. Reproductor principal y los 8 ambientes visuales

El reproductor (`#player`) incorpora un escenario multicapa (`.p-stage`) con motor dual **WebGL GLSL (`canvas.p-stage-gl`) + Canvas 2D (`canvas.p-stage-2d`)** y 8 ambientes seleccionables en vivo desde el propio reproductor o desde Ajustes:

1. **Cristal líquido (`liquid_crystal`)**: cáusticas nemáticas birrefringentes moduladas por la energía real de la onda.
2. **Obsidiana (`obsidian`)**: monolito de vidrio volcánico facetado con fisuras incandescentes reactivas a los graves.
3. **Plasma (`plasma`)**: campo ionizado de metaballs e interferencia armónica.
4. **Humo procedural (`procedural_smoke`)**: simulación euleriana de fluidos 2D (`smoke-sim.js`) impulsada por los transitorios de la canción.
5. **Espacio profundo (`deep_space`)**: campo estelar con paralaje 3D, lente gravitacional y portada circular orbital.
6. **Cromo (`chrome`)**: superficie de mercurio líquido con reflejos anisotrópicos.
7. **Espectro sonoro (`sound_spectrum`)**: arquitectura armónica polar construida con los picos reales de la pista alrededor de la portada.
8. **Minimalismo editorial (`editorial_minimal`)**: lámina de exhibición tipográfica con litografía multicapa de la onda real.

---

## 4. Biblioteca musical: Compacto, Vinilos y Mosaico

La biblioteca conserva su velocidad para miles de pistas, las ondas interactivas (`.wave`) y el carril alfabético derecho (`#azrail`), añadiendo un selector instantáneo de tres modos visuales:

- **Compacto (`compact`)**: alta densidad para colecciones grandes con búsqueda instantánea A–Z.
- **Vinilos (`vinyl`)**: fundas físicas asimétricas con disco de vinilo expuesto que gira y asoma al sonar, número de catálogo (`FORMATO · AÑO`) y álbum destacado.
- **Mosaico (`mosaic`)**: galería cromática donde las portadas son protagonistas y las canciones favoritas o más escuchadas reciben un marco de afinidad luminoso (`data-featured="1"`).

---

## 5. Discovery: Constelación Sonora

Discovery incorpora la **Constelación de Afinidad (`buildDiscoveryConstellation`)**:
- Representa en un mapa orbital SVG interactivo los **géneros reales** de la biblioteca (anillo interior), los **artistas locales más escuchados** (anillo medio) y los **hallazgos reales de NVIDIA Discovery** (anillo exterior).
- Solo traza enlaces (`const-edge`) cuando existe una relación real verificada: pertenencia al mismo género en los metadatos del archivo (`genre_membership`), álbum compartido (`shared_album`) o semilla explícita en la razón de recomendación (`recommendation_seed`).
- Tocar un nodo de artista abre su discografía local; tocar un género filtra la búsqueda local.

---

## 6. Rendimiento adaptativo

El motor visual detecta automáticamente las capacidades del dispositivo (`detectDeviceQuality`) y ofrece tres niveles manuales en **Ajustes → Identidad visual y atmósfera**:
- **Minimalista (`minimal`)**: 0 FPS en canvas (atmósfera cromática CSS pura, consumo mínimo).
- **Dinámico (`dynamic`)**: 30 FPS con físicas moderadas optimizadas para batería móvil.
- **Inmersivo (`immersive`)**: 60 FPS con shaders WebGL GLSL y partículas completas.
- **Pausa estricta**: 0 `requestAnimationFrame` activos cuando el reproductor está cerrado, la pestaña está en segundo plano (`document.hidden`) o `prefers-reduced-motion: reduce` está activo.
