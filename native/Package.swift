// swift-tools-version: 6.0
import PackageDescription

// Shell nativo de ISyMusic para LiveContainer (AppLoader).
// ISyMusic es una PWA offline-first: toda la lógica vive en web/. Este paquete
// solo la hospeda en un WKWebView a pantalla completa, con almacenamiento
// persistente propio dentro del contenedor de la app.
//
// Se compila solo con el SDK de iOS (xtool en Linux / Xcode en macOS):
//   native/scripts/build-ipa.sh
// En Linux `swift test` no aplica: no hay capa Core pura que probar aquí.
let package = Package(
    name: "ISyMusic",
    platforms: [.iOS(.v16)],
    products: [
        // xtool exige un único producto *library* con el mismo nombre que
        // `product` en xtool.yml; el @main del target produce el ejecutable.
        .library(name: "ISyMusic", targets: ["ISyMusic"])
    ],
    targets: [
        .target(
            name: "ISyMusic",
            path: "App",
            swiftSettings: [.swiftLanguageMode(.v5)]
        )
    ]
)
