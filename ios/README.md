# ISyMusic para iOS (app nativa)

Versión nativa de ISyMusic en SwiftUI. Convive con la PWA de `web/`, que sigue igual.

## Qué trae esta primera versión

- **Cuatro pestañas:** Inicio, Biblioteca, Buscar y Ajustes.
- **Importar:** desde Archivos (canciones sueltas o una carpeta completa) y con "Abrir en ISyMusic" desde otras apps, como AppLoader. Los archivos se copian a la app; los originales no se tocan. Reimportar el mismo archivo no lo duplica (SHA-256, igual que la PWA).
- **Biblioteca:** canciones con barra A–Z, artistas, álbumes, favoritos y búsqueda.
- **Gestos de iPhone:** deslizar una canción para "Siguiente", "Quitar" o "Favorito", y mantenerla pulsada para el menú.
- **Reproductor nativo:** sigue sonando con la pantalla bloqueada, controles en la pantalla bloqueada y el Centro de control, audífonos, AirPlay, volumen, cola editable, aleatorio y repetir.
- **Misma paleta sobria** que la PWA: grafito, naranja para lo que suena y verde salvia para favoritos.

La música se ve en Archivos → En mi iPhone → ISyMusic → Música.

## Lo que falta (siguientes PR)

- La onda de la canción como barra de posición.
- Playlists y metadatos en línea (MusicBrainz / iTunes).
- Discovery (constelación) y ambientes del reproductor, reutilizando la parte web dentro de la app.
- Traer playlists e historial desde el respaldo JSON de la PWA.

## Cómo sacar la IPA

GitHub Actions la compila sola en cada cambio de `ios/` (flujo `ios-ipa`). Descarga el artefacto
**ISyMusic-unsigned-ipa** desde la pestaña Actions del repo y fírmala con AppLoader, como tus otras IPA.
Con una cuenta gratis de Apple, la firma dura 7 días.

En una Mac también se puede generar el proyecto a mano:

```sh
cd ios
brew install xcodegen
xcodegen generate
open ISyMusic.xcodeproj
```

Requisitos: iOS 16 o más nuevo, solo iPhone.
