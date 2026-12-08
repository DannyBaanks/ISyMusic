# Corrección de visualizador y selector — 2026-12-07

Base auditada: 69c4077. Implementación: 83f0295, rama fix/player-surface-and-menu. No se ha publicado en main.

## Cambio

- El canvas de material ahora es hijo del escenario de pantalla completa, debajo de la viñeta existente. Sale del recorte de `.p-main`, que sigue desplazando los controles. La viñeta y el oscurecimiento existentes mantienen la legibilidad; no se añadieron degradados ni desenfoques para esconder bordes.
- La presentación usa un cuadrado proporcional que cubre el viewport con un pequeño excedente geométrico; el desplazamiento máximo existente del espectro no descubre su borde inferior. Los bordes del material quedan fuera de pantalla también en horizontal.
- Se restableció la geometría cuadrada anterior de `.p-cover`. No se cambió el archivo de imagen, sus metadatos ni sus filtros. El material animado se presenta aparte, como fondo; sus físicas y su señal de audio son las originales.
- El buffer principal y las texturas auxiliares tienen un límite de 960 px por lado, independiente del tamaño CSS y de DPR. El shader y el canvas de escenario mantienen el código y la resolución originales de 420×420.
- El selector es un botón de icono plano y una lista vertical de nueve nombres, con marca de selección. Sin esfera, cápsula, paleta de mini tarjetas, pulsación decorativa ni autocierre por tiempo. Los cambios se anuncian al lector de pantalla sin una cápsula visual adicional. Menú con roles ARIA, foco, flechas, Inicio/Fin, Enter y Escape.
- FIX-01 se conserva; sus pruebas de toque largo ahora inyectan eventos táctiles emulados de Chromium, sin presentarlos como prueba física.
- FIX-02 conserva el endurecimiento y verifica los tres modos reales tanto a 390 como a 320 px. Exige filas presentes y el botón de modo seleccionado; no acepta un resultado vacío.

## Verificación automatizada

- `npm test`: 253/253, exit 0 (`unit-final.log`), incluidas dos pruebas nuevas de cobertura y límite de resolución.
- `e2e-clean.log`: **110/110, exit 0** (`e2e-clean-exit.txt`). Las primeras pasadas terminaron con señal 143 tras escribir resultados; se preservan como intentos anteriores. Se cerraron explícitamente las páginas, el navegador y las conexiones del servidor antes de salir.
- Matriz de superficie: 390×844, 390×797, 320×568, 844×390 y 1280×900. Cuatro materiales por tamaño; agua verifica también el alfa pintado en ambos extremos del canvas, no solo cajas CSS. Las ocho físicas existentes siguen animando y recibiendo impulsos en las pruebas previas de la batería.
- Capturas Chromium comparables antes/después: mismo archivo `comparacion.m4a`, posición 0:08, pausa, perfil iPhone 13. Las capturas de las primeras iteraciones conservan un aviso transitorio que se retiró en el pulido final. `chromium-before-*` y `chromium-after-*`.
- Rendimiento Chromium, misma pista y viewport, ventanas de 6 s con audio activo: Campo espectral 359 frames RAF antes/después, media 16.67 ms; Humo 358→360 frames, media 16.76→16.67 ms. Cero long tasks en las cuatro ventanas. Esta evidencia solo cubre Chromium local, no batería o temperatura en iPhone.
- WebKit de Playwright instalado, pero la importación no avanzó: ese entorno no ofrece `navigator.storage.estimate` y el código existente lo usa al importar. Se conserva `diagnose-webkit.log`; no se presenta como validación WebKit aprobada ni se extiende esta corrección al subsistema de almacenamiento.

## Restricciones preservadas

`stage-shader.js`, `stage-2d.js`, `visual-identity.js`, `pulse.js`, `photo-smoke.js`, audio, cola, archivo de portada y Service Worker no se modificaron. En `cover-fx.js` solo cambian el montaje del canvas, medición/composición, tamaños de buffers y exposición de esa geometría al diagnóstico; los ocho algoritmos de material se conservan.

## Reproducir

```bash
npm test
E2E_OUT=docs/player-surface-20261207/chromium-verified node tests/e2e/run.mjs
node docs/player-surface-20261207/preview.mjs
node docs/player-surface-20261207/compare.mjs
node docs/player-surface-20261207/benchmark.mjs
```

El servidor QA sirve `/before/` desde el commit 69c4077 y `/after/` desde el árbol actual, con la misma pista sintética. La inyección de importación y bloqueo de SW solo existe en ese servidor de pruebas; no se incorpora a `web/`. No sirve la biblioteca real ni credenciales. La guía de uso está en `GUIA.md`.

## iPhone físico

Se obtuvieron pares en Safari del iPhone13,2 con iOS 18.7.8, mismo archivo sintético, mismo ambiente Campo espectral, posición 0:08 y pausa: `iphone-before-spectrum.jpg` y `iphone-after-spectrum.jpg`. Antes hay una tarjeta recortada; después la superficie llega a los bordes sin un marco independiente. `iphone-menu.jpg` muestra la lista sobria operativa; tocar «Humo procedural» la cerró y cambió el ambiente (`iphone-after-smoke-playing.jpg`).

La versión corregida se examinó mediante HTTPS temporal; no es una actualización de la PWA instalada. La inspección física verifica composición y selección. La prueba de reproducción en esa vista previa no conservó avance visible (volvió a 0:00 y a pausa); no se usa para afirmar audio ni rendimiento físico aprobados. El avance de audio y la señal reactiva sí se verificaron en Chromium; el código de audio no cambió. La validación de audio y actualización en PWA standalone sigue NOT_DEMONSTRATED hasta publicar y probar el build.

El primer intento de automatización se bloqueó en «Enable UI Automation»; Danny introdujo su código directamente en el teléfono. No se leyó ni guardó ese código.

## Pulido y cierre

Se retiró también la cápsula transitoria de cambio de ambiente: el aviso queda solo para lectores de pantalla. `comparison-final/` contiene las capturas finales y su JSON; todas las comparaciones usan el mismo audio y posición. La batería completa se cerró con exit 0 después de corregir su liberación de recursos. Las capturas de las iteraciones anteriores se conservan con su contexto.
