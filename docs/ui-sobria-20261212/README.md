# Paleta sobria · 2026-12-12

Rama `polish/ui-sobria-20261212`. Cada imagen de `comparar/` muestra el antes a la izquierda y el después a la derecha (Chromium, viewport de iPhone 13). No sustituye probar la PWA instalada en el iPhone.

## Qué cambió

- **Sin «Disponible sin conexión»** en el pie del reproductor. La cola queda sola, en gris.
- **Grafito neutro** como base (`--bg #0e0e10`, `--bg2 #17171a`, `--bg3 #222226`), sin el tinte morado.
- **Naranja `#e07a4f`, más apagado,** solo para lo que suena o se pulsa: la onda y la barra de progreso, el indicador de la pestaña activa, el botón principal, el ambiente elegido y la letra tocada en el índice A–Z.
- **Verde salvia `#7fb894`** para lo que confirma: favoritos, aviso de actualización, estados «OK» y géneros en Discovery.
- Fuera: el ámbar de los rótulos, el cian y el morado, las barras arcoíris del logo, el brillo naranja del botón de reproducir, el borde de color del minirreproductor y las manchas de color del fondo.
- Rojo y amarillo de error y aviso pasan a tokens propios (`--danger`, `--warn`) en lugar de reutilizar las barras del logo.
- Las portadas generadas y la paleta de canciones sin portada son menos saturadas.
- Artista y álbum del reproductor sin subrayado permanente, separados por «·».
- Las tres direcciones (Atelier, Editorial, Observatorio) usan el mismo par naranja y verde.

## Comprobar

```bash
npm test
```

Capturas: `node ~/.cache/isymusic-ui-shots/capture.mjs . web <carpeta-salida>`.
