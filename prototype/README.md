# Prototipo de la esfera

`orb.html` es un laboratorio visual separado de la PWA publicada. Desde la raíz del repositorio:

```sh
python3 -m http.server 8642
# Abrir http://localhost:8642/prototype/orb.html
```

El prototipo usa un motor **2D aproximado** sobre una cuadrícula circular: transporte de densidad, presión, límites, emisión y remolinos. No es humo físico tridimensional ni una simulación científica. Los tres tintes se transportan de forma independiente y la imagen se calcula con Canvas; la simulación se detiene cuando está pausada, oculta o hay movimiento reducido.

Pulsa «Simular un golpe» para aplicar una fuerza a la zona con mayor densidad medida, o cambia la emisión con el control de cantidad. La emisión cero no borra instantáneamente el humo existente. El botón no analiza audio. Puedes elegir una imagen local para extraer tres colores: se procesa en el navegador, sin guardar ni subir la imagen. Si Canvas 2D no está disponible, se muestra la versión visual anterior, sin físicas.


La PWA contiene el mismo diseño oculto: `FEATURES.dsp` sigue en `false`, sin crear un AudioContext ni activar el ecualizador. El visualizador puede consumir el analizador existente si se habilita una futura ruta de audio; los transitorios graves son una aproximación, no una detección perfecta de beats. La activación en iPhone, el rendimiento y el audio de fondo aún requieren validación física.
