# Encuadre completo de portada — seguimiento 2026-12-07

Sustituye la composición tipo cover de b84ed99 / PR #22. Danny indicó que una portada real se veía recortada y desplazada, aunque el ejemplo centrado del gato no lo evidenciaba. Al recibir ese comentario, Pages todavía servía 69c4077; b84ed99 terminó de desplegarse mientras se preparaba esta corrección.

La superficie del material sigue fuera de `.p-main` y a todo el ancho. Su cuadrado ahora mide exactamente el ancho del viewport, con x=0: los lados izquierdo y derecho de la imagen quedan presentes, sin ampliar al alto completo ni recortar sus costados. Se usa el centro vertical de la portada original como ancla, sin tomar su anchura/altura transformadas como lado del material. En vertical se acota la posición para mantener la imagen completa dentro de pantalla. En horizontal, el cuadrado a todo el ancho queda recortado verticalmente por el viewport, como una composición de fondo; no se promete mostrar una portada cuadrada completa en una pantalla apaisada manteniendo cobertura horizontal.

El buffer sigue limitado a 960 px por lado. No cambian shader, físicas, audio, controles, biblioteca ni la geometría de la carátula DOM. Se conserva el selector sobrio del PR #22.

Pruebas: `npm test` (253/253, `unit.log`); batería Chromium ampliada, con medición de píxeles pintados en ambos extremos dentro del área del material; se mantiene la matriz de cinco viewports y cuatro materiales. Las pruebas puras ahora exigen x=0 y lado=ancho, y que la portada quepa entera en vertical aun con anclas extremas. La prueba anterior que exigía un zoom para cubrir todo el alto dejó de representar el contrato y fue sustituida.

La captura `chromium/02d-materia-sound_spectrum.png` muestra el nuevo encuadre completo en el mismo fixture de la batería. La validación final de la portada real en la PWA instalada sigue pendiente hasta aplicar este build. El resultado del gato por sí solo no se presenta como cumplimiento físico.
