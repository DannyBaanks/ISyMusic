# Bola con bruma y reproductor a pantalla completa (2026-11-30)

## Qué cambia
- `web/orb-mist.js`: la bola ahora contiene una bruma fluida (deformación de dominio sobre ruido fbm, WebGL)
  con respaldo en Canvas 2D. La esfera tiene tamaño fijo; la música mueve la bruma:
  graves = pliegue/remolino, medios = velocidad del flujo, agudos = brillo del velo.
  Resolución interna reducida (máx. 300 px), sin asignaciones por frame, mismo tope de 30 Hz y mismas
  puertas de ciclo de vida que V2 (se detiene en pausa, oculto, cerrado, movimiento reducido, contexto no `running`).
- `web/palette.js`: extrae 4 colores de la portada (miniatura 40×40, agrupación por tono ponderada por saturación).
  Portadas en blanco y negro dan grises; sin portada se usa el tono del degradado generado. Caché por URL.
  `app.js` la aplica en `updateUI` junto al fondo difuminado; la transición entre canciones es gradual.
- `web/viewport.js` + CSS V3: el reproductor usa `--app-h`. En la PWA de iPhone (standalone) algunas versiones
  de iOS informan un alto ~47 px menor que la pantalla (el de la barra de estado) y `position:fixed; inset:0`
  se queda corto por abajo. Se usa el alto de la pantalla cuando el déficit es ≤ 100 px. La portada se encoge
  para que meta, barra, controles y cola quepan sin desplazar; la cola queda anclada abajo.

## Estado de evidencia
- DEMONSTRATED (Chromium headless, Linux): WebGL y respaldo 2D renderizan sin errores; paleta extraída de una
  portada de prueba; reproductor llena 390×844, 390×667 y 390×797 simulando el alto corto de iOS (pie a 10 px del borde, sin scroll).
- NOT_DEMONSTRATED: aspecto, rendimiento y el ajuste de alto en un iPhone físico.

## Pruebas
`tests/orb-mist.test.mjs` (paleta, flujo, mezcla de paleta, alto de pantalla, CSS, precache, `setPalette`).
